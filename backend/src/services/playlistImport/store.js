/**
 * Database storage for playlist imports.
 * Records only numeric counts and source type.
 * Enforces the 10 imports/day limit per user.
 */

import { db } from '../../prisma/client.js';

export const MAX_DAILY_IMPORTS = 10;

/** Count how many imports user performed in the last 24 hours */
export async function getDailyImportCount(userId, dbClient = db) {
  if (!userId) return 0;
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return dbClient.playlistImport.count({
    where: {
      userId,
      createdAt: { gte: oneDayAgo },
    },
  });
}

/** Record an import event (counts only) */
export async function recordImport({ userId, totalSongs, matched, uncertain, notFound, source, playlistId }, dbClient = db) {
  return dbClient.playlistImport.create({
    data: {
      userId,
      totalSongs: Number(totalSongs) || 0,
      matched: Number(matched) || 0,
      uncertain: Number(uncertain) || 0,
      notFound: Number(notFound) || 0,
      source: String(source || 'text'),
      playlistId: playlistId || null,
    },
  });
}
