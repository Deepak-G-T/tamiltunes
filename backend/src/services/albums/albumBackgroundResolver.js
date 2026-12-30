/**
 * Lazy, cached, non-blocking canonical album resolver for API responses.
 * - Request paths call attachStoredAlbumFields(songs) (sync, zero upstream calls).
 * - Unresolved songs are queued for background resolution in small rate-limited batches.
 * - Results are cached for 30 days and persisted with persistCanonicalAlbum so they survive restarts.
 */
import {
  TRACKLIST_CACHE_TTL_MS,
  MAX_TRACKLIST_BATCH,
  getAlbumDisplayFields,
  resolveCanonicalAlbum,
  verifyAlbumTracksLazy,
  persistCanonicalAlbum,
} from './canonicalAlbum.js';
import { lookupItunesAlbum } from './itunesCrossCheck.js';

const resolvedAlbumCache = new Map(); // songId -> { resolved, expiresAt }
const songAlbumIdCache = new Map(); // songId -> { albumId, expiresAt }
const pendingIds = new Set();
let activeRun = null;

export function resetResolvedAlbumCacheForTests() {
  resolvedAlbumCache.clear();
  songAlbumIdCache.clear();
  pendingIds.clear();
  activeRun = null;
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function resolveMissingAlbumIdLazy(song, { provider = null, rateLimitMs = 80, now = Date.now(), sleepFn = defaultSleep } = {}) {
  if (song?.albumId) return { albumId: String(song.albumId), calledProvider: false, cached: false };
  if (!song?.id) return { albumId: null, calledProvider: false, cached: false };
  const cached = songAlbumIdCache.get(song.id);
  if (cached && cached.expiresAt > now) {
    return { albumId: cached.albumId, calledProvider: false, cached: true };
  }
  if (!provider || typeof provider.getSong !== 'function' || String(song.id).startsWith('tt_')) {
    return { albumId: null, calledProvider: false, cached: false };
  }
  try {
    const detailed = await provider.getSong(song.id);
    const albumId = detailed?.albumId ? String(detailed.albumId) : null;
    songAlbumIdCache.set(song.id, { albumId, expiresAt: now + TRACKLIST_CACHE_TTL_MS });
    if (rateLimitMs > 0) await sleepFn(rateLimitMs);
    return { albumId, calledProvider: true, cached: false };
  } catch {
    return { albumId: null, calledProvider: true, cached: false };
  }
}

export function getStoredCanonicalAlbum(songId, now = Date.now()) {
  if (!songId) return null;
  const entry = resolvedAlbumCache.get(songId);
  if (entry && entry.expiresAt > now) return entry.resolved;
  return null;
}

/**
 * Synchronously attach fail-closed albumDisplay / albumStatus / albumArtwork fields.
 * Never blocks on provider or iTunes calls.
 */
export function attachStoredAlbumFields(song, now = Date.now()) {
  if (!song) return song;
  const stored = getStoredCanonicalAlbum(song.id, now);
  const fields = getAlbumDisplayFields(song, stored);
  return {
    ...song,
    ...fields,
    // Keep image as verified canonical artwork only when verified/verified_film; otherwise song's own cover
    image: (fields.albumStatus === 'verified' || fields.albumStatus === 'verified_film') && fields.albumArtwork
      ? fields.albumArtwork
      : (song.image || null),
  };
}

export function attachStoredAlbumFieldsList(songs, now = Date.now()) {
  if (!Array.isArray(songs)) return [];
  return songs.map((s) => attachStoredAlbumFields(s, now));
}

export function scheduleCanonicalAlbumResolution(
  songs = [],
  {
    provider = null,
    database = null,
    itunesFetchFn = undefined,
    maxPerBatch = MAX_TRACKLIST_BATCH,
    rateLimitMs = 80,
    now = Date.now(),
  } = {}
) {
  if (!Array.isArray(songs) || songs.length === 0) return null;
  const cap = Math.min(MAX_TRACKLIST_BATCH, Math.max(1, Number(maxPerBatch) || MAX_TRACKLIST_BATCH));
  const unresolved = [];
  for (const s of songs) {
    if (!s?.id) continue;
    if (getStoredCanonicalAlbum(s.id, now)) continue;
    if (pendingIds.has(s.id)) continue;
    pendingIds.add(s.id);
    unresolved.push(s);
    if (unresolved.length >= cap) break;
  }
  if (unresolved.length === 0) return activeRun;

  const task = (async () => {
    try {
      for (const song of unresolved) {
        try {
          let effectiveAlbumId = song.albumId ? String(song.albumId) : null;
          if (!effectiveAlbumId && provider) {
            const lookup = await resolveMissingAlbumIdLazy(song, { provider, rateLimitMs, now });
            effectiveAlbumId = lookup.albumId;
          }
          const effectiveSong = effectiveAlbumId ? { ...song, albumId: effectiveAlbumId } : song;
          const candidates = effectiveAlbumId
            ? [{ albumId: effectiveAlbumId, albumName: effectiveSong.album || '', year: effectiveSong.year, label: effectiveSong.label, language: effectiveSong.language, image: effectiveSong.image }]
            : [];
          const { verified } = provider && candidates.length > 0
            ? await verifyAlbumTracksLazy({ albums: candidates, provider, maxPerBatch: 1, rateLimitMs, now })
            : { verified: candidates };
          const itunesMatch = await lookupItunesAlbum(effectiveSong, {
            ...(itunesFetchFn ? { fetchFn: itunesFetchFn } : {}),
            now,
          }).catch(() => ({ matched: false }));
          const resolved = resolveCanonicalAlbum(effectiveSong, verified.length > 0 ? verified : candidates, { itunesMatch });
          resolvedAlbumCache.set(song.id, { resolved, expiresAt: now + TRACKLIST_CACHE_TTL_MS });
          if (database) {
            await persistCanonicalAlbum(database, effectiveSong, resolved, { now: new Date(now) }).catch(() => null);
          }
        } catch {
          // Non-fatal background failure
        } finally {
          pendingIds.delete(song.id);
        }
      }
    } finally {
      activeRun = null;
    }
  })();

  activeRun = task;
  return task;
}
