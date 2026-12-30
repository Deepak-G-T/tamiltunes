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
const pendingIds = new Set();
let activeRun = null;

export function resetResolvedAlbumCacheForTests() {
  resolvedAlbumCache.clear();
  pendingIds.clear();
  activeRun = null;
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
    // Keep image as verified canonical artwork only when verified; otherwise song's own cover
    image: fields.albumStatus === 'verified' && fields.albumArtwork ? fields.albumArtwork : (song.image || null),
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
          const candidates = song.albumId
            ? [{ albumId: song.albumId, albumName: song.album || '', year: song.year, label: song.label, language: song.language, image: song.image }]
            : [];
          const { verified } = provider
            ? await verifyAlbumTracksLazy({ albums: candidates, provider, maxPerBatch: 1, rateLimitMs, now })
            : { verified: candidates };
          const itunesMatch = await lookupItunesAlbum(song, {
            ...(itunesFetchFn ? { fetchFn: itunesFetchFn } : {}),
            now,
          }).catch(() => ({ matched: false }));
          const resolved = resolveCanonicalAlbum(song, verified.length > 0 ? verified : candidates, { itunesMatch });
          resolvedAlbumCache.set(song.id, { resolved, expiresAt: now + TRACKLIST_CACHE_TTL_MS });
          if (database) {
            await persistCanonicalAlbum(database, song, resolved, { now: new Date(now) }).catch(() => null);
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
