/**
 * Smart Queue orchestrator supporting QUEUE_ALGO=v1|v2, 10-minute guest cache,
 * strict non-caching of authenticated user queues, and non-prod-only explainability.
 */
import { config } from '../../config/env.js';
import { db } from '../../prisma/client.js';
import { musicService } from '../music/providerManager.js';
import { videoLookup } from '../music/videoLookup.js';
import { retrieveCandidates, isTamilTrack, normalizeTitle } from './retrieval.js';
import { rankCandidates } from './ranker.js';
import { rerankCandidates } from './rerank.js';
import { areSameSongGroup, collapseSongGroups } from '../dedupe/songGroups.js';
import { attachStoredAlbumFieldsList, scheduleCanonicalAlbumResolution } from '../albums/albumBackgroundResolver.js';

export const GUEST_QUEUE_CACHE_TTL_MS = 10 * 60 * 1000;
const guestCache = new Map(); // key -> { items, stats, expiresAt }

export function resetQueueCacheForTests() {
  guestCache.clear();
}

function sanitizePublicSong(item, { includeExplain = false } = {}) {
  const { _retrieval, _score, _isUnseen, _isExploration, reasons, ...rest } = item;
  if (!includeExplain) return rest;
  return {
    ...rest,
    score: _score ?? 0,
    isExploration: Boolean(_isExploration),
    reasons: Array.isArray(reasons) ? reasons : [],
  };
}

/** v1 baseline: simple trending/home-feed fallback filtered to Tamil and song-group deduped. */
async function buildV1Queue({ seed, limit, provider, extraPool = [], excludeSongs = [] }) {
  const pool = [...extraPool];
  try {
    const feed = await provider?.getHomeFeed?.();
    if (feed && typeof feed === 'object') {
      for (const val of Object.values(feed)) {
        if (Array.isArray(val)) pool.push(...val);
      }
    }
  } catch { /* fallback to extraPool */ }

  const excluded = [seed, ...(Array.isArray(excludeSongs) ? excludeSongs.filter(Boolean) : [])];
  const validPool = pool.filter((s) => s?.id && isTamilTrack(s));
  const groups = collapseSongGroups(validPool);
  const out = [];
  for (const g of groups) {
    if (g.members.some((m) => excluded.some((k) => areSameSongGroup(k, m)))) continue;
    out.push({ ...g.best, reasons: ['v1 baseline feed'] });
    if (out.length >= limit) break;
  }
  return { items: out, stats: { poolSize: pool.length, untaggedMoodCount: pool.filter((x) => !x.moodTag).length } };
}

/**
 * Generate queue items for a seed song.
 * @param {object} opts
 */
export async function generateSmartQueue({
  seedId,
  seedSong = null,
  limit = 20,
  userId = null,
  explain = false,
  algo = config.queueAlgo,
  nodeEnv = process.env.NODE_ENV || config.nodeEnv,
  provider = musicService,
  database = db,
  extraPool = [],
  excludeSongs = [],
  now = Date.now(),
} = {}) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const effectiveAlgo = algo === 'v2' ? 'v2' : 'v1';
  const allowExplain = Boolean(explain && nodeEnv !== 'production');

  // Guest / non-user requests may use 10-minute cache; user-specific requests are NEVER cached.
  const isGuest = !userId;
  const cacheKey = `${effectiveAlgo}:${seedId}:${safeLimit}`;
  if (isGuest && guestCache.has(cacheKey)) {
    const hit = guestCache.get(cacheKey);
    if (hit.expiresAt > now) {
      return {
        algo: effectiveAlgo,
        seedFound: true,
        cached: true,
        stats: hit.stats,
        items: hit.items.map((it) => sanitizePublicSong(it, { includeExplain: allowExplain })),
      };
    }
    guestCache.delete(cacheKey);
  }

  let seed = seedSong;
  if (!seed && seedId) {
    seed = (await database?.song?.findUnique?.({ where: { id: seedId } }).catch(() => null))
      || (await provider?.getSong?.(seedId).catch(() => null));
  }
  if (!seed) {
    return { algo: effectiveAlgo, seedFound: false, cached: false, stats: { poolSize: 0, untaggedMoodCount: 0, upstreamCalls: 0 }, items: [] };
  }

  let combinedExcludes = Array.isArray(excludeSongs) ? [...excludeSongs] : [];
  if (userId && database?.listeningHistory?.findMany) {
    try {
      const recent = await database.listeningHistory.findMany({
        where: { userId },
        orderBy: { playedAt: 'desc' },
        take: 50,
        include: { song: true },
      });
      for (const h of recent || []) {
        if (h?.song) combinedExcludes.push(h.song);
        else if (h?.songId) combinedExcludes.push({ id: h.songId });
      }
    } catch { /* non-fatal */ }
  }

  let rawItems = [];
  let stats = { poolSize: 0, untaggedMoodCount: 0 };

  if (effectiveAlgo === 'v1') {
    const v1 = await buildV1Queue({ seed, limit: safeLimit, provider, extraPool, excludeSongs: combinedExcludes });
    rawItems = v1.items;
    stats = v1.stats;
  } else {
    const { candidates, stats: retStats } = await retrieveCandidates({
      seed,
      userId,
      db: database,
      provider,
      extraPool,
      excludeSongs: combinedExcludes,
      now,
    });
    stats = retStats;

    let events = [];
    if (userId && database?.queueEvent?.findMany) {
      events = await database.queueEvent.findMany({ where: { userId }, take: 200 }).catch(() => []);
    }

    const ranked = rankCandidates(candidates, { seed, events, now });
    rawItems = rerankCandidates(ranked, { limit: safeLimit });
  }

  const withVideos = videoLookup?.attach ? videoLookup.attach(rawItems) : rawItems;
  const withAlbumFields = attachStoredAlbumFieldsList(withVideos, now);
  scheduleCanonicalAlbumResolution(withAlbumFields, { provider, database, now });

  if (isGuest && withAlbumFields.length > 0) {
    guestCache.set(cacheKey, {
      items: withAlbumFields,
      stats,
      expiresAt: now + GUEST_QUEUE_CACHE_TTL_MS,
    });
  }

  return {
    algo: effectiveAlgo,
    seedFound: true,
    cached: false,
    stats,
    items: withAlbumFields.map((it) => sanitizePublicSong(it, { includeExplain: allowExplain })),
  };
}
