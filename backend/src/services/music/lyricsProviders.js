/**
 * External Lyrics Providers for TamilTune Lyrics V2:
 * 1. `syncedlyrics` Python microservice (MIT: https://github.com/moehmeni/syncedlyrics)
 *    Covering Musixmatch, LRCLIB, NetEase, Megalobiz, Genius when `LYRICS_SERVICE_URL` is configured.
 * 2. Direct LRCLIB public API (zero-dependency Node fallback, synced LRC + plain lyrics).
 */
import { config } from '../../config/env.js';
import {
  cleanLyricsTitle,
  extractPrimaryArtist,
  selectBestLyricsCandidate,
  scoreLyricsCandidate,
} from './lyricsMatcher.js';

const LRC_TIMESTAMP_RE = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;
const ENHANCED_WORD_RE = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/;
const LRCLIB_BASE = 'https://lrclib.net/api';

async function fetchWithTimeout(fetchFn, url, options = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call the isolated Python `syncedlyrics` microservice when configured.
 */
export async function fetchSyncedLyricsService(
  target = {},
  {
    baseUrl = config.lyricsServiceUrl,
    timeoutMs = config.lyricsTimeoutMs || 5000,
    fetchFn = (...args) => fetch(...args),
  } = {}
) {
  const cleanBase = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
  const track = cleanLyricsTitle(target.title || '');
  if (!cleanBase || !track) return { found: false, transientError: false };

  const artist = extractPrimaryArtist(target.artist || target.singers || '');
  const params = new URLSearchParams({
    track,
    artist,
    enhanced: 'true',
    timeout_sec: String(Math.max(1, Math.min(10, Math.round(timeoutMs / 1000)))),
  });

  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `${cleanBase}/lyrics?${params.toString()}`,
      { headers: { Accept: 'application/json' } },
      timeoutMs
    );
    if (res.status >= 500) {
      return { found: false, transientError: true };
    }
    if (!res.ok) return { found: false, transientError: false };

    const data = await res.json();
    if (!data?.found || typeof data?.lyrics !== 'string' || !data.lyrics.trim()) {
      return { found: false, transientError: false };
    }
    const raw = data.lyrics.trim();
    const synced = LRC_TIMESTAMP_RE.test(raw);
    const enhanced = synced && ENHANCED_WORD_RE.test(raw);
    return {
      found: true,
      lyrics: raw,
      synced,
      enhanced,
      source: 'syncedlyrics',
      matchScore: 0.85,
      transientError: false,
    };
  } catch {
    return { found: false, transientError: true };
  }
}

/**
 * Query LRCLIB public API directly (exact `/api/get` then confidence-scored `/api/search`).
 */
export async function fetchLrclibLyrics(
  target = {},
  {
    timeoutMs = config.lyricsTimeoutMs || 4500,
    fetchFn = (...args) => fetch(...args),
  } = {}
) {
  const track = cleanLyricsTitle(target.title || '');
  if (!track) return { found: false, transientError: false };

  const artist = extractPrimaryArtist(target.artist || target.singers || '');
  const album = cleanLyricsTitle(target.album || target.movie || '');
  const duration = Number(target.duration);
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'TamilTunes/1.0 (https://frontend-eosin-five-11.vercel.app)',
  };

  let hadTransientError = false;

  // 1. Try exact match when artist is known
  if (artist) {
    const getParams = new URLSearchParams({ track_name: track, artist_name: artist });
    if (album) getParams.set('album_name', album);
    if (Number.isFinite(duration) && duration > 20 && !target.durationEstimated) {
      getParams.set('duration', String(Math.round(duration)));
    }
    try {
      const res = await fetchWithTimeout(fetchFn, `${LRCLIB_BASE}/get?${getParams.toString()}`, { headers }, timeoutMs);
      if (res.ok) {
        const rec = await res.json();
        const evaluation = scoreLyricsCandidate(target, rec);
        const raw = (rec?.syncedLyrics && rec.syncedLyrics.trim()) || (rec?.plainLyrics && rec.plainLyrics.trim()) || '';
        if (raw && evaluation.accepted) {
          const synced = LRC_TIMESTAMP_RE.test(raw);
          const enhanced = synced && ENHANCED_WORD_RE.test(raw);
          return {
            found: true,
            lyrics: raw,
            synced,
            enhanced,
            source: 'lrclib',
            matchScore: evaluation.score,
            matchedTitle: rec.trackName || null,
            matchedArtist: rec.artistName || null,
            transientError: false,
          };
        }
      } else if (res.status >= 500 || res.status === 429) {
        hadTransientError = true;
      }
    } catch {
      hadTransientError = true;
    }
  }

  // 2. Fallback to confidence-scored `/api/search`
  const searchParams = new URLSearchParams({ track_name: track });
  if (artist) searchParams.set('artist_name', artist);

  try {
    const res = await fetchWithTimeout(fetchFn, `${LRCLIB_BASE}/search?${searchParams.toString()}`, { headers }, timeoutMs);
    if (!res.ok) {
      return { found: false, transientError: hadTransientError || res.status >= 500 || res.status === 429 };
    }
    const list = await res.json();
    const best = selectBestLyricsCandidate(target, Array.isArray(list) ? list : []);
    if (!best) return { found: false, transientError: false };

    const rec = best.candidate;
    const raw = (rec.syncedLyrics && rec.syncedLyrics.trim()) || (rec.plainLyrics && rec.plainLyrics.trim()) || '';
    if (!raw) return { found: false, transientError: false };
    const synced = LRC_TIMESTAMP_RE.test(raw);
    const enhanced = synced && ENHANCED_WORD_RE.test(raw);
    return {
      found: true,
      lyrics: raw,
      synced,
      enhanced,
      source: 'lrclib',
      matchScore: best.evaluation.score,
      matchedTitle: rec.trackName || null,
      matchedArtist: rec.artistName || null,
      transientError: false,
    };
  } catch {
    return { found: false, transientError: true };
  }
}
