/**
 * Second-source album cross-check using the keyless iTunes Search API.
 * - 7-day cache
 * - Max 3 calls per request
 * - Never blocks responses (background/lazy batching)
 * - No match is neutral ("itunes_no_match"); real match disagreeing on film name or year (>1) gives "conflict".
 */
import { normalizeSongTitle, normalizeText, normalizeFilmName, filmNamesMatch, classifyCandidateRejection, isSingleReleaseAlbum } from './canonicalAlbum.js';

export const ITUNES_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ITUNES_CALLS_PER_REQUEST = 3;

const itunesCache = new Map(); // key -> { match, expiresAt }
let lastBackgroundItunes = null;

export function resetItunesCacheForTests() {
  itunesCache.clear();
  lastBackgroundItunes = null;
}

export function getLastBackgroundItunesForTests() {
  return lastBackgroundItunes;
}

function cacheKeyForSong(song) {
  return `${normalizeSongTitle(song?.title)}::${normalizeText(song?.artist || song?.singers)}`;
}

function parseYear(v) {
  const m = String(v || '').match(/\b(19\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : null;
}

export async function lookupItunesAlbum(song, {
  fetchFn = globalThis.fetch,
  now = Date.now(),
  cacheTtlMs = ITUNES_CACHE_TTL_MS,
  timeoutMs = 2500,
} = {}) {
  const key = cacheKeyForSong(song);
  if (!key || key === '::') return { matched: false, cached: false };

  const cached = itunesCache.get(key);
  if (cached && cached.expiresAt > now) {
    return { ...cached.match, cached: true };
  }

  if (typeof fetchFn !== 'function') return { matched: false, cached: false };

  const term = `${song?.title || ''} ${song?.artist || song?.singers || ''}`.trim();
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=in&media=music&entity=song&limit=5`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) return { matched: false, cached: false };
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const targetTitle = normalizeSongTitle(song?.title);
    const hit = results.find((r) => {
      const rTitle = normalizeSongTitle(r?.trackName);
      return rTitle && targetTitle && (rTitle === targetTitle || rTitle.includes(targetTitle) || targetTitle.includes(rTitle));
    });

    const match = hit
      ? {
          matched: true,
          albumName: hit.collectionName || null,
          filmName: normalizeFilmName(hit.collectionName || '') || null,
          year: parseYear(hit.releaseDate),
          collectionId: hit.collectionId ? String(hit.collectionId) : null,
          artwork: hit.artworkUrl100 || null,
        }
      : { matched: false };

    itunesCache.set(key, { match, expiresAt: now + cacheTtlMs });
    return { ...match, cached: false };
  } catch {
    return { matched: false, cached: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function crossCheckSongsWithItunes({
  songs = [],
  fetchFn = globalThis.fetch,
  maxCalls = MAX_ITUNES_CALLS_PER_REQUEST,
  now = Date.now(),
} = {}) {
  const cap = Math.min(MAX_ITUNES_CALLS_PER_REQUEST, Math.max(0, Number(maxCalls) || MAX_ITUNES_CALLS_PER_REQUEST));
  let calls = 0;
  const matches = new Map();

  for (const song of songs) {
    if (!song?.id) continue;
    const key = cacheKeyForSong(song);
    const cached = itunesCache.get(key);
    if (cached && cached.expiresAt > now) {
      matches.set(song.id, { ...cached.match, cached: true });
      continue;
    }
    if (calls >= cap) break;
    calls += 1;
    const res = await lookupItunesAlbum(song, { fetchFn, now });
    matches.set(song.id, res);
  }

  return { calls, matches };
}

export function scheduleItunesCrossCheck(opts = {}) {
  const p = crossCheckSongsWithItunes(opts).catch(() => null);
  lastBackgroundItunes = p;
  return p;
}

const ITUNES_OST_CUE_RE = /\b(?:original\s+(?:motion\s+picture\s+)?sound\s*track|ost|sound\s*track)\b|\(from\s+["']?[^)"']+["']?\)/i;

function looksLikeDifferentFilmSoundtrack(albumName) {
  const s = String(albumName || '').trim();
  if (!s) return false;
  // Colon-separated mood/theme collections (e.g. "Mazhaiyum Naanum: Saaral") are not film soundtracks
  if (/:/.test(s)) return false;
  return ITUNES_OST_CUE_RE.test(s);
}

export function applyItunesCrossCheck(resolved, itunesMatch, song = null) {
  if (!itunesMatch || !itunesMatch.matched) {
    return {
      ...resolved,
      reasons: [...(resolved.reasons || []), 'itunes_no_match'],
    };
  }
  if (resolved.status === 'single' || (resolved.reasons || []).includes('override_applied')) {
    return resolved;
  }

  // Apply provider compilation/anthology/dubbed rules to iTunes results (including song creator context)
  const itunesRejection = classifyCandidateRejection(
    { albumName: itunesMatch.albumName, year: itunesMatch.year, language: 'tamil' },
    song
  );
  if (itunesRejection) {
    return {
      ...resolved,
      reasons: [...(resolved.reasons || []), 'itunes_no_match'],
    };
  }

  const resolvedFilm = resolved.filmName || resolved.albumName || '';
  const itunesFilm = itunesMatch.filmName || itunesMatch.albumName || '';
  const itunesIsSingle = isSingleReleaseAlbum(itunesMatch.albumName, song, null);
  const filmMatches = Boolean(resolvedFilm && itunesFilm && filmNamesMatch(resolvedFilm, itunesFilm));

  if (filmMatches) {
    const earlierYear = (resolved.year && itunesMatch.year)
      ? Math.min(resolved.year, itunesMatch.year)
      : (resolved.year || itunesMatch.year || null);
    const yearUpdated = Boolean(resolved.year && itunesMatch.year && itunesMatch.year < resolved.year);
    const baseSources = Array.isArray(resolved.agreementSources) ? resolved.agreementSources : [];

    // A single-release cue in the song's title + iTunes returning the SAME single counts as ONE source, not two!
    if (resolved.isSingleRelease && itunesIsSingle) {
      const singleSources = [...new Set([...baseSources, 'itunes_single'])];
      return {
        ...resolved,
        year: earlierYear,
        status: 'unverified',
        agreementSources: singleSources,
        reasons: [
          ...(resolved.reasons || []),
          'same_single_one_source',
        ],
      };
    }

    const sources = [...new Set([...baseSources, 'itunes'])];
    const twoAgree = sources.length >= 2;
    const nextStatus = twoAgree
      ? (resolved.isSingleRelease ? 'verified_film' : 'verified')
      : resolved.status;

    return {
      ...resolved,
      year: earlierYear,
      status: nextStatus,
      agreementSources: sources,
      reasons: [
        ...(resolved.reasons || []).filter((r) => (twoAgree ? r !== 'single_source_only' : true)),
        yearUpdated ? 'itunes_earlier_year' : 'itunes_confirmed',
      ],
    };
  }

  // Flag mismatched film names across sources (e.g. "O.M: Operation Mole" vs "OM Chapter 1: Udhiram - The Blood Wood")
  // as conflict, NEVER verified.
  if (resolvedFilm && itunesFilm && !filmMatches) {
    // Only treat as neutral if primary is a verified multi-track film album AND iTunes returned a non-OST mood/theme collection
    const isVerifiedPrimary = resolved.trackListPassed === true || (resolved.reasons || []).includes('track_list_verified');
    if (isVerifiedPrimary && !looksLikeDifferentFilmSoundtrack(itunesMatch.albumName) && !/\b(?:chapter|part|vol|ost|soundtrack|from)\b/i.test(String(itunesMatch.albumName || ''))) {
      return {
        ...resolved,
        reasons: [...(resolved.reasons || []), 'itunes_no_match'],
      };
    }

    return {
      ...resolved,
      status: 'conflict',
      conflictCause: 'film_name_mismatch',
      conflictCandidate: {
        source: 'itunes',
        albumName: itunesMatch.albumName,
        filmName: itunesMatch.filmName,
        year: itunesMatch.year,
      },
      reasons: [...(resolved.reasons || []), 'itunes_conflict'],
    };
  }

  return {
    ...resolved,
    reasons: [...(resolved.reasons || []), 'itunes_no_match'],
  };
}
