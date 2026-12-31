import { z } from 'zod';
import { db } from '../prisma/client.js';
import { songGroupKey } from '../services/dedupe/songGroups.js';

export const createPlaylistSchema = z.object({
  name: z.string().min(1, 'Playlist name is required').max(100),
  description: z.string().optional(),
  isPublic: z.boolean().optional()
});

export const updatePlaylistSchema = z.object({
  name: z.string().min(1, 'Playlist name is required').max(100),
  description: z.string().optional(),
  isPublic: z.boolean().optional()
});

// Drop undefined keys so partial updates never overwrite stored values (the in-memory store spreads them)
const defined = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

export const addSongSchema = z.object({
  songId: z.string().min(1),
  title: z.string().min(1),
  artist: z.string().optional(),
  album: z.string().optional(),
  image: z.string().optional(),
  duration: z.number().optional(),
  streamUrl: z.string().optional()
});

export const bulkAddSongsSchema = z.object({
  songs: z
    .array(
      z.object({
        songId: z.string().min(1).max(200),
        title: z.string().min(1).max(300).optional(),
        artist: z.string().max(300).optional(),
        album: z.string().max(300).optional(),
        image: z.string().max(1000).optional(),
        duration: z.number().finite().nonnegative().optional(),
        streamUrl: z.string().max(2000).optional()
      })
    )
    .min(1, 'At least one song is required')
    .max(300, 'Maximum 300 songs per bulk request')
});

export const getPlaylists = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    const [total, playlists] = await Promise.all([
      db.playlist.count({ where: { userId: req.user.id } }),
      db.playlist.findMany({
        where: { userId: req.user.id },
        ...(req.query.summary === '1'
          ? { select: { id: true, name: true, isPublic: true } }
          : { include: { songs: { include: { song: true } } } }),
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset
      })
    ]);

    const hasMore = offset + playlists.length < total;

    res.json({
      success: true,
      items: playlists,
      playlists,
      total,
      limit,
      offset,
      hasMore
    });
  } catch (err) {
    next(err);
  }
};

export const createPlaylist = async (req, res, next) => {
  try {
    const { name, description, isPublic } = req.body;

    const playlist = await db.playlist.create({
      data: defined({
        name,
        description,
        isPublic: isPublic ?? false,
        userId: req.user.id
      })
    });

    res.status(201).json({
      success: true,
      playlist
    });
  } catch (err) {
    next(err);
  }
};

export const getPlaylistById = async (req, res, next) => {
  try {
    const { id } = req.params;

    const playlist = await db.playlist.findUnique({
      where: { id },
      include: {
        songs: {
          include: { song: true },
          orderBy: { position: 'asc' }
        }
      }
    });

    // Private playlists are visible to their owner only. 404 (not 403) so existence is not leaked.
    if (!playlist || (!playlist.isPublic && playlist.userId !== req.user?.id)) {
      return res.status(404).json({
        success: false,
        message: 'Playlist not found'
      });
    }

    // Never return the owner's user row (in-memory store attaches it, including the password hash)
    const { user: _owner, ...safe } = playlist;
    if (playlist.userId === req.user?.id) {
      safe.sourceTracks = (await db.playlistMetadata.findUnique({ where: { playlistId: id } }))?.tracks || [];
    }
    res.json({
      success: true,
      playlist: safe
    });
  } catch (err) {
    next(err);
  }
};

export const updatePlaylist = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, description, isPublic } = req.body;

    const existing = await db.playlist.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Playlist not found' });
    }

    if (existing.userId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to edit this playlist' });
    }

    const updated = await db.playlist.update({
      where: { id },
      data: defined({ name, description, isPublic })
    });

    res.json({
      success: true,
      playlist: updated
    });
  } catch (err) {
    next(err);
  }
};

export const deletePlaylist = async (req, res, next) => {
  try {
    const { id } = req.params;

    const existing = await db.playlist.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Playlist not found' });
    }

    if (existing.userId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this playlist' });
    }

    await db.playlist.delete({ where: { id } });

    res.json({
      success: true,
      message: 'Playlist deleted successfully'
    });
  } catch (err) {
    next(err);
  }
};

export const addSongToPlaylist = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { songId, title, artist, album, image, duration, streamUrl } = req.body;

    const playlist = await db.playlist.findUnique({ where: { id } });
    if (!playlist) {
      return res.status(404).json({ success: false, message: 'Playlist not found' });
    }

    if (playlist.userId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to modify this playlist' });
    }

    // Ensure song is persisted in Song table
    await db.song.upsert({
      where: { id: songId },
      create: {
        id: songId,
        title,
        artist: artist || 'Tamil Artist',
        album,
        image,
        duration: duration || 210,
        streamUrl,
        isPlayable: true
      },
      update: {
        title,
        artist: artist || 'Tamil Artist',
        album,
        image
      }
    });

    // Add relation
    const item = await db.playlistSong.create({
      data: {
        playlistId: id,
        songId
      }
    });

    res.status(201).json({
      success: true,
      item
    });
  } catch (err) {
    next(err);
  }
};

export const bulkAddSongsToPlaylist = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { songs } = req.body;

    const playlist = await db.playlist.findUnique({
      where: { id },
      include: { songs: { include: { song: true } } }
    });
    if (!playlist) {
      return res.status(404).json({ success: false, message: 'Playlist not found' });
    }
    if (playlist.userId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to modify this playlist' });
    }

    const result = await db.$transaction(async (tx) => {
      const existingIds = new Set();
      const existingGroupKeys = new Set();
      for (const ps of playlist.songs || []) {
        if (ps.songId) existingIds.add(ps.songId);
        const s = ps.song || { id: ps.songId };
        const gk = songGroupKey(s);
        if (gk) existingGroupKeys.add(gk);
      }

      let added = 0;
      let skipped = 0;
      let nextPosition = (playlist.songs || []).length;

      for (const entry of songs) {
        const songId = entry.songId;
        const gk = songGroupKey({
          id: songId,
          title: entry.title || '',
          artist: entry.artist || ''
        });

        if (existingIds.has(songId) || (gk && existingGroupKeys.has(gk))) {
          skipped++;
          continue;
        }

        if (entry.title) {
          await tx.song.upsert({
            where: { id: songId },
            create: {
              id: songId,
              title: entry.title,
              artist: entry.artist || 'Tamil Artist',
              album: entry.album,
              image: entry.image,
              duration: entry.duration || 210,
              streamUrl: entry.streamUrl,
              isPlayable: true
            },
            update: {
              title: entry.title,
              artist: entry.artist || 'Tamil Artist',
              album: entry.album,
              image: entry.image
            }
          });
        }

        await tx.playlistSong.create({
          data: {
            playlistId: id,
            songId,
            position: nextPosition++
          }
        });

        existingIds.add(songId);
        if (gk) existingGroupKeys.add(gk);
        added++;
      }

      return { added, skipped };
    });

    res.status(201).json({
      success: true,
      added: result.added,
      skipped: result.skipped
    });
  } catch (err) {
    next(err);
  }
};

export const removeSongFromPlaylist = async (req, res, next) => {
  try {
    const { id, songId } = req.params;

    const playlist = await db.playlist.findUnique({ where: { id } });
    if (!playlist) {
      return res.status(404).json({ success: false, message: 'Playlist not found' });
    }

    if (playlist.userId !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to modify this playlist' });
    }

    await db.playlistSong.delete({
      where: {
        playlistId_songId: {
          playlistId: id,
          songId
        }
      }
    });

    res.json({
      success: true,
      message: 'Song removed from playlist'
    });
  } catch (err) {
    next(err);
  }
};
