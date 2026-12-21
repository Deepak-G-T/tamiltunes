import { z } from 'zod';
import { db } from '../prisma/client.js';
import { parseImportPayload, SPOTIFY_LINK_MESSAGE } from '../services/playlistImport/parser.js';
import { matchBatch } from '../services/playlistImport/matcher.js';
import { getDailyImportCount, recordImport, MAX_DAILY_IMPORTS } from '../services/playlistImport/store.js';
import { resolveSongs } from '../services/queueState/resolve.js';
import { getSignalsStore } from '../services/related/signalsStore.js';
import { musicService } from '../services/music/providerManager.js';
import { withCanonical } from '../services/related/identity.js';
import { needsMetadataRepair } from '../services/music/metadataRepair.js';

export const parseSchema = z.object({
  type: z.enum(['text', 'csv', 'json', 'spotify-json']).default('text'),
  content: z.string().min(1, 'Content is required'),
});

export const matchBatchSchema = z.object({
  items: z.array(z.object({
    title: z.string().min(1),
    artist: z.string().optional().default(''),
    album: z.string().optional().default(''),
    composer: z.string().optional().default(''),
    duration: z.number().nonnegative().optional(),
    isrc: z.string().optional().default(''),
    sourceUrl: z.string().optional().nullable(),
    raw: z.string().optional(),
  })).min(1).max(50, 'Batch size must be at most 50 items'),
});

const songId = z.string().min(1).max(128);

export const commitImportSchema = z.object({
  name: z.string().trim().min(1, 'Playlist name is required').max(100, 'Playlist name must be 100 characters or less'),
  isPublic: z.boolean().optional().default(false),
  source: z.string().max(50).default('text'),
  songIds: z.array(songId).min(1, 'At least one song must be selected').max(500, 'Cannot import more than 500 songs'),
  counts: z.object({
    total: z.number().int().nonnegative().optional().default(0),
    matched: z.number().int().nonnegative().optional().default(0),
    uncertain: z.number().int().nonnegative().optional().default(0),
    notFound: z.number().int().nonnegative().optional().default(0),
  }).optional(),
});

/** Parse uploaded or pasted text/CSV/JSON content */
export const parseImport = async (req, res, next) => {
  try {
    const { type, content } = req.body;
    const result = parseImportPayload({ type, content });
    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message,
    });
  }
};

/** Match a batch of songs against the catalog */
export const matchImport = async (req, res, next) => {
  try {
    const { items } = req.body;
    const results = await matchBatch(items, { userId: req.user.id });
    res.json({
      success: true,
      results,
    });
  } catch (err) {
    if (err.status === 429) {
      return res.status(429).json({ success: false, message: err.message });
    }
    next(err);
  }
};

const resolveIo = {
  byIds: (ids) => getSignalsStore().songsByIds(ids),
  fetchOne: (id) => musicService.getSong(id),
  save: async (s) => {
    const existing = await db.song.findUnique({ where: { id: s.id } }).catch(() => null);
    if (!existing) {
      await db.song.create({
        data: {
          id: s.id,
          title: s.title,
          artist: s.artist || s.singers || 'Tamil Artist',
          album: s.album ?? null,
          image: s.image ?? null,
          duration: s.duration || 210,
          streamUrl: s.streamUrl ?? null,
          isPlayable: true,
        },
      });
      return;
    }
    if (needsMetadataRepair(existing) && !needsMetadataRepair(s)) {
      await db.song.update({
        where: { id: s.id },
        data: { album: s.album ?? existing.album, artist: s.artist || existing.artist, image: s.image || existing.image },
      });
    }
  },
};

/** Finalize and create the playlist from user-confirmed song IDs */
export const commitImport = async (req, res, next) => {
  try {
    const userId = req.user.id;

    // Check daily import limit (10 per day)
    const dailyCount = await getDailyImportCount(userId);
    if (dailyCount >= MAX_DAILY_IMPORTS) {
      return res.status(429).json({
        success: false,
        message: `Daily playlist import limit reached (${MAX_DAILY_IMPORTS} imports per day). Please try again tomorrow.`,
      });
    }

    const { name, isPublic, source, songIds, counts } = req.body;
    const uniqueIds = [...new Set(songIds)];

    // 1. Resolve and verify every songId exists in the catalog (never trust client metadata)
    const resolvedMap = await resolveSongs(uniqueIds, { ...resolveIo, maxLookups: uniqueIds.length });
    const validSongsInOrder = [];
    for (const id of songIds) {
      if (resolvedMap[id]) {
        validSongsInOrder.push(resolvedMap[id]);
      }
    }

    if (validSongsInOrder.length === 0) {
      return res.status(422).json({
        success: false,
        message: 'None of the selected songs could be found in the catalog.',
      });
    }

    // 2. Canonical deduplication: collapse versions of the same song so a duplicate is never added twice
    const withCanon = withCanonical(validSongsInOrder);
    const seenCanon = new Set();
    const finalSongs = [];

    for (const song of withCanon) {
      const cId = song.canonicalId || song.id;
      if (!seenCanon.has(cId)) {
        seenCanon.add(cId);
        finalSongs.push(song);
      }
    }

    // 3. Create the playlist
    const playlist = await db.playlist.create({
      data: {
        name: name.trim(),
        isPublic: Boolean(isPublic),
        userId,
      },
    });

    // 4. Create playlist songs in original order
    const rows = finalSongs.map((song, position) => ({
      playlistId: playlist.id,
      songId: song.id,
      position,
    }));

    if (typeof db.playlistSong.createMany === 'function') {
      await db.playlistSong.createMany({ data: rows, skipDuplicates: true });
    } else {
      for (const row of rows) {
        await db.playlistSong.create({ data: row });
      }
    }

    // 5. Save import history entry (counts only)
    await recordImport({
      userId,
      totalSongs: counts?.total || songIds.length,
      matched: counts?.matched || rows.length,
      uncertain: counts?.uncertain || 0,
      notFound: counts?.notFound || 0,
      source,
      playlistId: playlist.id,
    });

    res.status(201).json({
      success: true,
      playlist,
      added: rows.length,
      skipped: songIds.length - rows.length,
    });
  } catch (err) {
    next(err);
  }
};
