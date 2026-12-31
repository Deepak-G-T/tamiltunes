import { z } from 'zod';
import { db } from '../prisma/client.js';
import { parseImportPayload, SPOTIFY_LINK_MESSAGE, MAX_IMPORT_SONGS } from '../services/playlistImport/parser.js';
import { matchBatch } from '../services/playlistImport/matcher.js';
import { getDailyImportCount, recordImport, MAX_DAILY_IMPORTS, serializeImport } from '../services/playlistImport/store.js';
import { resolveSongs } from '../services/queueState/resolve.js';
import { getSignalsStore } from '../services/related/signalsStore.js';
import { musicService } from '../services/music/providerManager.js';
import { ImportError } from '../services/playlistImport/playlistUrlResolver.js';
import { withCanonical, isSameSong } from '../services/related/identity.js';
import { clusterImportRecordings, isSameImportRecording } from '../services/playlistImport/youtubeMatching.js';
import { needsMetadataRepair } from '../services/music/metadataRepair.js';
import { isCompilationAlbumName, isValidSongArtworkUrl } from '../services/music/songMetadata.js';
import { detectLanguage } from '../services/music/searchHelpers.js';

export const parseSchema = z.object({
  type: z.enum(['text', 'csv', 'json', 'spotify-json']).default('text'),
  content: z.string().min(1, 'Content is required'),
});

export const matchBatchSchema = z.object({
  tamilOnly: z.boolean().optional().default(false),
  items: z.array(z.object({
    title: z.string().min(1),
    artist: z.string().optional().default(''),
    album: z.string().optional().default(''),
    composer: z.string().optional().default(''),
    channel: z.string().optional().default(''),
    language: z.string().optional().default(''),
    duration: z.number().nonnegative().optional(),
    isrc: z.string().optional().default(''),
    sourceUrl: z.string().optional().nullable(),
    raw: z.string().optional(),
    rawTitle: z.string().optional(),
  })).min(1).max(50, 'Batch size must be at most 50 items'),
});

const songId = z.string().min(1).max(128);

export const commitImportSchema = z.object({
  name: z.string().trim().min(1, 'Playlist name is required').max(100, 'Playlist name must be 100 characters or less'),
  description: z.string().trim().max(500).optional().default(''),
  isPublic: z.boolean().optional().default(false),
  tamilOnly: z.boolean().optional().default(false),
  preserveDuplicates: z.boolean().optional().default(false),
  source: z.string().max(50).default('text'),
  destinationPlaylistId: z.string().trim().min(1).max(128).nullish(),
  allowDuplicateName: z.boolean().optional(),
  songIds: z.array(songId).min(1, 'At least one song must be selected').max(MAX_IMPORT_SONGS, `Cannot import more than ${MAX_IMPORT_SONGS} songs`),
  counts: z.object({
    total: z.number().int().nonnegative().optional().default(0),
    matched: z.number().int().nonnegative().optional().default(0),
    uncertain: z.number().int().nonnegative().optional().default(0),
    notFound: z.number().int().nonnegative().optional().default(0),
  }).optional(),
});

/** Parse uploaded or pasted text/CSV/JSON content */
export const parseImport = async (req, res) => {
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
    const { items, tamilOnly } = req.body;
    const results = await matchBatch(items, { userId: req.user.id, tamilOnly: Boolean(tamilOnly) });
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

    const { name, description, isPublic, source, songIds, counts, destinationPlaylistId, allowDuplicateName, tamilOnly, preserveDuplicates } = req.body;
    const uniqueIds = [...new Set(songIds)];

    // 1. Resolve and verify every songId exists in the catalog (never trust client metadata)
    const resolvedMap = await resolveSongs(uniqueIds, { ...resolveIo, maxLookups: uniqueIds.length });
    const validSongsInOrder = [];
    let rejectedLanguage = 0;
    for (const id of songIds) {
      let song = resolvedMap[id];
      if (!song) continue;
      if (isCompilationAlbumName(song.album) || !isValidSongArtworkUrl(song.image)) {
        const canonical = await musicService.resolveCanonicalSong?.(song).catch(() => null);
        if (canonical) song = canonical;
      }
      if (tamilOnly) {
        const lang = String(song.language || detectLanguage(song) || '').trim().toLowerCase();
        if (lang && lang !== 'tamil' && lang !== 'other' && lang !== 'unknown') {
          rejectedLanguage += 1;
          continue;
        }
      }
      validSongsInOrder.push(song);
    }

    if (validSongsInOrder.length === 0) {
      return res.status(422).json({
        success: false,
        message: rejectedLanguage > 0
          ? 'No verified Tamil songs were available to import.'
          : 'None of the selected songs could be found in the catalog.',
      });
    }

    // 2. Canonical deduplication: preserve legitimate repeated entries when requested,
    // otherwise deduplicate using strict recording identity without merging distinct versions.
    const isYouTubeSource = ['youtube', 'youtube-music'].includes(source);
    const dedupCheck = isYouTubeSource ? isSameImportRecording : isSameSong;
    let finalSongs;
    if (preserveDuplicates) {
      finalSongs = validSongsInOrder;
    } else {
      const withCanon = isYouTubeSource
        ? clusterImportRecordings(validSongsInOrder).deduped
        : withCanonical(validSongsInOrder);
      const seenCanon = new Set();
      finalSongs = [];
      for (const song of withCanon) {
        const cId = song.canonicalId || song.id;
        if (!seenCanon.has(cId)) {
          seenCanon.add(cId);
          finalSongs.push(song);
        }
      }
    }

    // v1.0.72 sends a destination or explicitly asks for a new playlist.
    // Older CSV clients omit both fields and retain their create behavior.
    const result = await serializeImport(userId, async (tx) => {
      let playlist;
      let existing = [];
      if (destinationPlaylistId) {
        const destination = await tx.playlist.findUnique({
          where: { id: destinationPlaylistId },
          include: { songs: { include: { song: true } } },
        });
        if (!destination || destination.userId !== userId)
          throw new ImportError(404, 'Destination playlist not found.');
        const { songs, ...summary } = destination;
        existing = songs;
        playlist = summary;
      } else if (allowDuplicateName !== true && (allowDuplicateName === false || destinationPlaylistId === null || ['spotify', 'youtube', 'youtube-music'].includes(source))) {
        const owned = await tx.playlist.findMany({
          where: { userId, name: { equals: name, mode: 'insensitive' } },
          select: { id: true, name: true },
        });
        const conflict = owned.find(p => p.name.trim().toLowerCase() === name.toLowerCase());
        if (conflict) return {
          success: false, code: 'DUPLICATE_PLAYLIST', existingPlaylistId: conflict.id,
          message: 'A playlist with this name already exists. Add to it or choose a new name.',
        };
      }

      const stored = await tx.song.findMany({ where: { id: { in: finalSongs.map(s => s.id) } } });
      const eligible = new Set(stored.filter(s => !s.isHidden && !s.deletedAt && s.isPlayable !== false).map(s => s.id));
      const available = finalSongs.filter(s => eligible.has(s.id));
      if (!available.length) throw new ImportError(422, 'No selected tracks are available.');
      const additions = preserveDuplicates && !destinationPlaylistId
        ? available
        : available.filter(s => !existing.some(link => link.songId === s.id || dedupCheck(link.song, s)));
      const duplicateSkipped = validSongsInOrder.length - finalSongs.length + available.length - additions.length;
      const stats = {
        added: additions.length,
        skipped: songIds.length - additions.length,
        duplicateSkipped,
        rejectedLanguage,
        unavailable: Math.max(0, songIds.length - additions.length - duplicateSkipped - rejectedLanguage),
      };
      if (!additions.length) return { success: true, created: false, playlist, ...stats, message: 'All available songs are already in this playlist.' };
      if (await getDailyImportCount(userId, tx) >= MAX_DAILY_IMPORTS)
        throw new ImportError(429, 'Daily import limit reached.');
      if (!playlist) playlist = await tx.playlist.create({ data: { name, ...(description ? { description } : {}), isPublic, userId } });
      const start = existing.reduce((max, link) => Math.max(max, link.position + 1), 0);
      const rows = additions.map((song, i) => ({ playlistId: playlist.id, songId: song.id, position: start + i }));
      if (tx.playlistSong.createMany) await tx.playlistSong.createMany({ data: rows });
      else for (const row of rows) await tx.playlistSong.create({ data: row });
      await recordImport({
        userId, totalSongs: counts?.total || songIds.length, matched: counts?.matched || rows.length,
        uncertain: counts?.uncertain || 0, notFound: counts?.notFound || 0, source, playlistId: playlist.id,
      }, tx);
      return { success: true, playlist, created: !destinationPlaylistId, ...stats };
    });
    res.status(result.created ? 201 : result.success ? 200 : 409).json(result);
  } catch (err) {
    if (err instanceof ImportError) return res.status(err.status).json({ success: false, message: err.message });
    next(err);
  }
};
