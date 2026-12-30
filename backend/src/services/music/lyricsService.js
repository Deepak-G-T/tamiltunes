/**
 * Lyrics Service V2 — retrieves, confidence-matches, sanitizes, and caches authorized lyrics.
 * Provider priority:
 * 1. Track inline lyrics (DB / curated / catalog)
 * 2. `syncedlyrics` Python microservice (when LYRICS_SERVICE_URL is configured)
 * 3. Direct LRCLIB API (zero-dependency synced LRC + plain fallback, confidence-matched)
 * 4. Existing JioSaavn lyrics endpoint for `saavn_` tracks
 *
 * Never scrapes restricted websites, never fabricates lyrics, never returns wrong-song matches.
 */
import { LruCacheService } from '../cacheService.js';
import { decodeHtmlEntities } from './songMetadata.js';
import { fetchSyncedLyricsService, fetchLrclibLyrics } from './lyricsProviders.js';

const LRC_TIMESTAMP_RE = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;
const ENHANCED_WORD_RE = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/;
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
  // Preserve enhanced word-level LRC timestamps like <00:12.34> while stripping HTML tags
  const withoutTags = withNewlines.replace(/<(?!\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>)[^>]*>/g, '');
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

export function formatLyricsPayload(songId, rawLyrics, source = 'verified-provider', extra = {}) {
  const clean = sanitizeLyricsText(rawLyrics);
  if (!clean) {
    return {
      success: true,
      songId,
      available: false,
      format: 'none',
      lyrics: null,
      synced: false,
      enhanced: false,
      source: 'unavailable',
      ...(extra.transientError ? { transientError: true } : {}),
    };
  }
  const synced = LRC_TIMESTAMP_RE.test(clean);
  const enhanced = synced && ENHANCED_WORD_RE.test(clean);
  return {
    success: true,
    songId,
    available: true,
    format: enhanced ? 'enhanced' : synced ? 'lrc' : 'plain',
    lyrics: clean,
    synced,
    enhanced,
    source,
    ...(Number.isFinite(extra.matchScore) ? { matchScore: extra.matchScore } : {}),
  };
}

function buildTargetMetadata(song, queryHints = null) {
  const title = song?.title || queryHints?.title || '';
  const artist = song?.artist || song?.singers || queryHints?.artist || '';
  const album = song?.album || song?.movie || queryHints?.album || '';
  const rawDur = Number(song?.duration || queryHints?.duration);
  const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : null;
  return {
    title: typeof title === 'string' ? title.trim().slice(0, 200) : '',
    artist: typeof artist === 'string' ? artist.trim().slice(0, 200) : '',
    album: typeof album === 'string' ? album.trim().slice(0, 200) : '',
    duration,
    durationEstimated: Boolean(song?.durationEstimated),
  };
}

export async function resolveSongLyrics(
  songId,
  {
    cache = lyricsCache,
    getSongFn = null,
    getProviderLyricsFn = null,
    fetchSyncedLyricsFn = fetchSyncedLyricsService,
    fetchLrclibFn = fetchLrclibLyrics,
    queryHints = null,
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
      let song = null;
      let anyTransientError = false;

      // 1. Check track object (DB / curated / provider cache)
      if (typeof getSongFn === 'function') {
        song = await getSongFn(cleanId).catch(() => null);
        if (song?.lyrics && typeof song.lyrics === 'string' && song.lyrics.trim()) {
          const payload = formatLyricsPayload(cleanId, song.lyrics, song.provider || 'catalog');
          if (payload.available) {
            cache.set(cleanId, payload, 3600);
            return payload;
          }
        }
      }

      const target = buildTargetMetadata(song, queryHints);

      // 2. External synced lyrics providers (syncedlyrics microservice -> direct LRCLIB)
      if (target.title) {
        if (typeof fetchSyncedLyricsFn === 'function') {
          const syncedRes = await Promise.resolve(fetchSyncedLyricsFn(target)).catch(() => ({ found: false, transientError: true }));
          if (syncedRes?.transientError) anyTransientError = true;
          if (syncedRes?.found && syncedRes?.lyrics) {
            const payload = formatLyricsPayload(cleanId, syncedRes.lyrics, syncedRes.source || 'syncedlyrics', {
              matchScore: syncedRes.matchScore,
            });
            if (payload.available) {
              cache.set(cleanId, payload, 3600);
              return payload;
            }
          }
        }

        if (typeof fetchLrclibFn === 'function') {
          const lrcRes = await Promise.resolve(fetchLrclibFn(target)).catch(() => ({ found: false, transientError: true }));
          if (lrcRes?.transientError) anyTransientError = true;
          if (lrcRes?.found && lrcRes?.lyrics) {
            const payload = formatLyricsPayload(cleanId, lrcRes.lyrics, lrcRes.source || 'lrclib', {
              matchScore: lrcRes.matchScore,
            });
            if (payload.available) {
              cache.set(cleanId, payload, 3600);
              return payload;
            }
          }
        }
      }

      // 3. Authorized JioSaavn plain lyrics fallback for saavn_ tracks
      if (cleanId.startsWith('saavn_') && typeof getProviderLyricsFn === 'function') {
        const raw = await Promise.resolve(getProviderLyricsFn(cleanId.slice('saavn_'.length))).catch(() => {
          anyTransientError = true;
          return null;
        });
        const payload = formatLyricsPayload(cleanId, raw, 'jiosaavn');
        if (payload.available) {
          cache.set(cleanId, payload, 3600);
          return payload;
        }
      }

      const unavailable = formatLyricsPayload(cleanId, null, 'unavailable', {
        transientError: anyTransientError,
      });
      // Do NOT negative-cache transient errors for long so users can Retry immediately
      if (!anyTransientError) {
        cache.set(cleanId, unavailable, 300);
      }
      return unavailable;
    } finally {
      inFlight.delete(cleanId);
    }
  })();

  inFlight.set(cleanId, promise);
  return promise;
}
