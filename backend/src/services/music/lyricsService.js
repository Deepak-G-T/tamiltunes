/**
 * Lyrics Service — retrieves, sanitizes, and caches authorized lyrics metadata.
 * - Never scrapes restricted websites or fabricates lyrics.
 * - Deduplicates concurrent requests by songId.
 */
import { LruCacheService } from '../cacheService.js';
import { decodeHtmlEntities } from './songMetadata.js';

const LRC_TIMESTAMP_RE = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;
const SONG_ID_RE = /^[A-Za-z0-9._:-]{1,200}$/;
const MAX_LYRICS_LEN = 32000;

export const lyricsCache = new LruCacheService(500, 3600); // 1h TTL for valid lyrics
const inFlight = new Map();

export function isValidLyricsSongId(songId) {
  return typeof songId === 'string' && SONG_ID_RE.test(songId.trim());
}

export function sanitizeLyricsText(raw) {
  if (typeof raw !== 'string') return '';
  const withNewlines = raw.replace(/<br\s*\/?>/gi, '\n');
  const withoutTags = withNewlines.replace(/<[^>]*>/g, '');
  const decoded = withoutTags
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => decodeHtmlEntities(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!decoded) return '';
  return decoded.slice(0, MAX_LYRICS_LEN);
}

export function formatLyricsPayload(songId, rawLyrics, source = 'verified-provider') {
  const clean = sanitizeLyricsText(rawLyrics);
  if (!clean) {
    return {
      success: true,
      songId,
      available: false,
      format: 'none',
      lyrics: null,
      synced: false,
      source: 'unavailable',
    };
  }
  const synced = LRC_TIMESTAMP_RE.test(clean);
  return {
    success: true,
    songId,
    available: true,
    format: synced ? 'lrc' : 'plain',
    lyrics: clean,
    synced,
    source,
  };
}

export async function resolveSongLyrics(
  songId,
  {
    cache = lyricsCache,
    getSongFn = null,
    getProviderLyricsFn = null,
  } = {}
) {
  const cleanId = String(songId || '').trim();
  if (!isValidLyricsSongId(cleanId)) {
    return null;
  }

  const cached = cache.get(cleanId);
  if (cached) {
    return { ...cached, cached: true };
  }

  if (inFlight.has(cleanId)) {
    return inFlight.get(cleanId);
  }

  const promise = (async () => {
    try {
      // 1. Check track object (DB / curated / provider cache) if it already has lyrics
      if (typeof getSongFn === 'function') {
        const song = await getSongFn(cleanId).catch(() => null);
        if (song?.lyrics && typeof song.lyrics === 'string' && song.lyrics.trim()) {
          const payload = formatLyricsPayload(cleanId, song.lyrics, song.provider || 'catalog');
          if (payload.available) {
            cache.set(cleanId, payload, 3600);
            return payload;
          }
        }
      }

      // 2. Authorized JioSaavn lyrics endpoint for saavn_ tracks
      if (cleanId.startsWith('saavn_') && typeof getProviderLyricsFn === 'function') {
        const raw = await Promise.resolve(getProviderLyricsFn(cleanId.slice('saavn_'.length))).catch(() => null);
        const payload = formatLyricsPayload(cleanId, raw, 'jiosaavn');
        if (payload.available) {
          cache.set(cleanId, payload, 3600);
          return payload;
        }
        // Short negative cache (5 min) to avoid hammering upstream on tracks without lyrics
        cache.set(cleanId, payload, 300);
        return payload;
      }

      const unavailable = formatLyricsPayload(cleanId, null, 'unavailable');
      cache.set(cleanId, unavailable, 300);
      return unavailable;
    } finally {
      inFlight.delete(cleanId);
    }
  })();

  inFlight.set(cleanId, promise);
  return promise;
}
