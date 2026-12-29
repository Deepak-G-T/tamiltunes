import { z } from 'zod';
import { db } from '../prisma/client.js';

export const queueEventSchema = z.object({
  songId: z.string().trim().min(1, 'songId is required').max(200),
  type: z.enum(['play', 'complete', 'skip', 'like', 'unlike']),
  playedSeconds: z.number().min(0).max(86400).optional().default(0),
  source: z.string().trim().max(80).optional(),
});

const PLAY_DEDUPE_WINDOW_MS = 5000;

export const recordQueueEvent = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { songId, type, playedSeconds = 0, source = null } = req.body;

    // Ignore duplicate play events for the same song within 5 seconds
    if (type === 'play') {
      const cutoff = new Date(Date.now() - PLAY_DEDUPE_WINDOW_MS);
      const recent = await db.queueEvent.findFirst({
        where: {
          userId,
          songId,
          type: 'play',
          createdAt: { gte: cutoff },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (recent) {
        return res.status(200).json({
          success: true,
          deduplicated: true,
          event: recent,
        });
      }
    }

    const event = await db.queueEvent.create({
      data: {
        userId,
        songId,
        type,
        playedSeconds: Math.floor(playedSeconds),
        source,
      },
    });

    return res.status(201).json({
      success: true,
      deduplicated: false,
      signal: type === 'skip' ? (playedSeconds < 30 ? 'negative' : 'neutral') : 'recorded',
      event,
    });
  } catch (err) {
    next(err);
  }
};
