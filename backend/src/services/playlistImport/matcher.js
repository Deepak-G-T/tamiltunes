/**
 * Playlist import matching engine.
 * Matches input song titles and artists against the TamilTunes catalogue.
 * Uses phonetic Tanglish normalizer, artist matching, compilation de-prioritization,
 * and canonical deduplication.
 */

import { titleSimilarity, isCompilation, primaryArtist, clusterSongs, compareVersions, movieOf } from '../related/identity.js';
import { isCompilationAlbumName, isValidSongArtworkUrl } from '../music/songMetadata.js';
import { detectLanguage } from '../music/searchHelpers.js';
import { musicService } from '../music/providerManager.js';
import { isYouTubeTrack, matchYouTubeTrack } from './youtubeMatching.js';

export const HIGH_CONFIDENCE_THRESHOLD = 0.85;
export const UNCERTAIN_THRESHOLD = 0.40;
export const MAX_CANDIDATES = 3;
export const DEFAULT_CONCURRENCY = 2;
export const DAILY_LOOKUP_LIMIT_PER_USER = 2000;

/** Strips Spotify/CSV parentheticals, "- From ...", "- Language: ...", trailing " - Subtitle", and hashtags. */
export function cleanImportTitle(title) {
  return String(title || '')
    .replace(/\s*-\s*Language:.*$/i, '')
    .replace(/\s*[(-]\s*From\s+["']?[^)"']+["']?\)?/gi, '')
    .replace(/\s+\((?:Original\s+(?:Motion\s+Picture\s+)?Soundtrack|Original\s+Background\s+Score|Soundtrack\s+Version)\)\s*$/i, '')
    .replace(/\s+-\s+.*$/, '')
    .replace(/#\S+/g, '')
    .replace(/\.{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// In-memory tracker for daily lookups per user
const userLookups = new Map();

export function checkAndIncrementLookups(userId, count) {
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  let entry = userLookups.get(userId);

  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + DAY_MS };
    userLookups.set(userId, entry);
  }

  if (entry.count + count > DAILY_LOOKUP_LIMIT_PER_USER) {
    const error = new Error(`Daily search lookup limit reached (2,000 lookups per day). Used ${entry.count}/${DAILY_LOOKUP_LIMIT_PER_USER}.`);
    error.status = 429;
    throw error;
  }

  entry.count += count;
  return entry.count;
}

/** Reset lookup tracker (for tests) */
export function _resetLookups() {
  userLookups.clear();
}

const DERIVATIVE_RE = /\b(?:remix|lo-?fi|slowed|reverb|sped\s*up|unplugged|acoustic|karaoke|instrumental|8d|mashup|cover|reprise|live|ringtone)\b/i;

function isDerivativeVersion(song) {
  const text = `${song?.title || ''} ${song?.album || ''}`;
  return DERIVATIVE_RE.test(text);
}

/** Helper: checks if candidate shares any artist with input query */
export function checkArtistOverlap(inputArtist, candidate) {
  if (!inputArtist || !candidate) return false;
  const parts = String(inputArtist)
    .split(/[,;&/|]+|\b(?:feat\.?|ft\.?|with|and)\b/i)
    .map((p) => p.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((p) => p.length > 2);
  const words = String(inputArtist)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);
  const tokens = [...new Set([...parts, ...words])];
  if (tokens.length === 0) return false;

  const candidateArtists = [
    candidate.artist,
    candidate.singers,
    candidate.composer,
    primaryArtist(candidate),
  ].flat().filter(Boolean).map((a) => String(a).toLowerCase().replace(/[^a-z0-9]/g, ''));

  return candidateArtists.some((cand) =>
    cand && tokens.some((t) => cand.includes(t) || t.includes(cand))
  );
}

/** Scores a candidate against input query item, preferring original album releases */
export function scoreCandidate(item, candidate) {
  if (!item || !candidate || !candidate.title) return 0;

  // ISRC exact match check (when both input & candidate provide ISRC)
  const inIsrc = String(item.isrc || '').trim().toUpperCase();
  const candIsrc = String(candidate.isrc || '').trim().toUpperCase();
  if (inIsrc && candIsrc && inIsrc === candIsrc) {
    return 1.0;
  }

  // Tanglish phonetic similarity (0..1) using cleaned import title
  const cleanTitle = cleanImportTitle(item.title) || item.title;
  const baseTitleSim = titleSimilarity({ title: cleanTitle }, candidate);
  if (baseTitleSim < 0.65) {
    // Reject completely different song titles even if artist/album overlaps
    return Math.round(Math.min(0.35, baseTitleSim) * 100) / 100;
  }
  let rawScore = baseTitleSim;

  const hasArtist = Boolean(item.artist && item.artist.trim().length > 0);
  const artistMatched = hasArtist && checkArtistOverlap(item.artist, candidate);
  if (hasArtist) {
    rawScore += artistMatched ? 0.15 : -0.25;
  }

  // Composer match boost when available
  if (item.composer && candidate.composer && checkArtistOverlap(item.composer, { composer: candidate.composer })) {
    rawScore += 0.10;
  }

  // Album / movie preference: match requested album, penalize clearly different movies so identical titles from different films don't auto-match
  const candAlbumRaw = candidate.album || candidate.movie || '';
  const inMovie = movieOf({ album: item.album });
  const candMovie = movieOf({ album: candAlbumRaw });
  const inAlb = inMovie.replace(/[^a-z0-9]/g, '');
  const candAlb = candMovie.replace(/[^a-z0-9]/g, '');
  const albumMatched = Boolean(
    inAlb && candAlb && (
      inAlb.includes(candAlb) ||
      candAlb.includes(inAlb) ||
      titleSimilarity({ title: inMovie }, { title: candMovie }) >= 0.80
    )
  );

  if (inAlb && candAlb) {
    rawScore += albumMatched ? 0.15 : -0.35;
  }

  if ((isCompilation(candidate) || isCompilationAlbumName(candidate.album)) && !albumMatched) {
    rawScore -= 0.25;
  }

  // Duration comparison when both have positive duration (seconds)
  const inDur = Number(item.duration || 0);
  const candDur = Number(candidate.duration || 0);
  if (inDur > 0 && candDur > 0) {
    const diff = Math.abs(inDur - candDur);
    if (diff <= 6) rawScore += 0.08;
    else if (diff > 25) rawScore -= 0.35;
  }

  const queryAskedForDerivative = DERIVATIVE_RE.test(`${item.title || ''} ${item.album || ''}`);
  if (!queryAskedForDerivative && isDerivativeVersion(candidate)) {
    rawScore -= 0.35;
  }

  // Title-only query constraint: never accept title-only low-confidence match silently.
  // Cap score at 0.70 max so it is always marked as uncertain and requires user review!
  let score = hasArtist ? Math.min(1.0, rawScore) : Math.min(0.70, rawScore);
  score = Math.max(0.0, score);

  return Math.round(score * 100) / 100;
}

export function classifyConfidence(score) {
  if (score >= HIGH_CONFIDENCE_THRESHOLD) return 'high';
  if (score >= UNCERTAIN_THRESHOLD) return 'medium';
  return 'low';
}

/** Formats a candidate song for response with verified song-specific artwork only */
function formatCandidate(song, score) {
  const verifiedImage = isValidSongArtworkUrl(song.image) && !isCompilationAlbumName(song.album)
    ? song.image
    : null;
  const language = song.language ? String(song.language).trim().toLowerCase() : detectLanguage(song);
  const albumId = typeof song.albumId === 'string' && song.albumId.trim() ? song.albumId.trim() : null;
  const movie = typeof song.movie === 'string' && song.movie.trim() ? song.movie.trim() : null;
  return {
    id: song.id,
    title: song.title,
    artist: song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : ''),
    singers: Array.isArray(song.singers) ? song.singers.join(', ') : (song.singers || null),
    composer: song.composer || null,
    album: song.album || song.movie || '',
    ...(albumId ? { albumId } : {}),
    ...(movie ? { movie } : {}),
    image: verifiedImage,
    duration: song.duration || 0,
    language: language || undefined,
    canonicalId: song.canonicalId || song.id,
    provider: song.provider || song.source || 'jiosaavn',
    videoId: song.videoId || song.youtubeId || null,
    score,
    confidence: classifyConfidence(score),
  };
}

function isConfirmedNonTamil(song) {
  if (!song) return false;
  const lang = String(song.language || detectLanguage(song) || '').trim().toLowerCase();
  return Boolean(lang && lang !== 'tamil' && lang !== 'other' && lang !== 'unknown');
}

/** Matches a single item against the catalogue */
export async function matchOneSong(item, searchFn = (q) => musicService.search(q, 'songs', { fast: true }), cache = new Map()) {
  if (isYouTubeTrack(item)) {
    return matchYouTubeTrack(item, searchFn, cache, clusterSongs);
  }
  const firstArtist = String(item.artist || '').split(/[,;&/|]+/)[0].trim();
  const cleanTitle = cleanImportTitle(item.title) || String(item.title || '').trim();
  const query = [cleanTitle, firstArtist].filter(Boolean).join(' ').trim();
  if (!query) {
    return {
      status: 'not_found',
      query: item,
      selected: null,
      candidates: [],
    };
  }

  const cacheKey = query.toLowerCase();
  let foundSongs;

  const performSearch = async () => {
    let raw = await searchFn(query);
    let songs = Array.isArray(raw) ? raw : (raw?.songs || []);
    const seen = new Set(songs.map((s) => s?.id).filter(Boolean));
    const mergeSongs = (extra) => {
      for (const s of extra) {
        if (s && (!s.id || !seen.has(s.id))) {
          if (s.id) seen.add(s.id);
          songs.push(s);
        }
      }
    };
    if (firstArtist && cleanTitle && !songs.some((c) => scoreCandidate(item, c) >= HIGH_CONFIDENCE_THRESHOLD)) {
      const fallbackRaw = await searchFn(cleanTitle);
      mergeSongs(Array.isArray(fallbackRaw) ? fallbackRaw : (fallbackRaw?.songs || []));
    }
    const cleanAlbum = cleanImportTitle(item.album);
    if (cleanAlbum && cleanTitle && !songs.some((c) => scoreCandidate(item, c) >= HIGH_CONFIDENCE_THRESHOLD)) {
      const albumRaw = await searchFn(`${cleanTitle} ${cleanAlbum}`);
      mergeSongs(Array.isArray(albumRaw) ? albumRaw : (albumRaw?.songs || []));
    }
    const list = songs || [];
    const { canonicalOf } = clusterSongs(list);
    // Keep all versions until after scoreCandidate compares album and original vs remix/compilation
    return list.map((s) => (s ? { ...s, canonicalId: canonicalOf.get(s.id) || s.id } : s)).filter(Boolean);
  };

  try {
    let searchPromise;
    if (cache.has(cacheKey)) {
      searchPromise = cache.get(cacheKey);
    } else {
      searchPromise = performSearch();
      cache.set(cacheKey, searchPromise);
    }
    foundSongs = await searchPromise;
  } catch {
    // Upstream failure: mark as error "couldn't check - retry"
    return {
      status: 'error',
      query: item,
      error: "couldn't check - retry",
      selected: null,
      candidates: [],
    };
  }

  if (!foundSongs || foundSongs.length === 0) {
    return {
      status: 'not_found',
      query: item,
      selected: null,
      candidates: [],
    };
  }

  // Score each candidate; prefer original releases over compilations when both are viable matches
  const scored = foundSongs
    .map((c) => ({
      candidate: c,
      score: scoreCandidate(item, c),
      isComp: isCompilation(c) || isCompilationAlbumName(c?.album),
    }))
    .filter((x) => x.score >= UNCERTAIN_THRESHOLD)
    .sort((a, b) => {
      if (a.isComp !== b.isComp && Math.abs(a.score - b.score) <= 0.25 && Math.max(a.score, b.score) >= UNCERTAIN_THRESHOLD) {
        return a.isComp ? 1 : -1;
      }
      return (b.score - a.score) || compareVersions(a.candidate, b.candidate);
    });

  if (scored.length === 0) {
    return {
      status: 'not_found',
      query: item,
      selected: null,
      candidates: [],
    };
  }

  const topCandidates = scored.slice(0, MAX_CANDIDATES).map((x) => formatCandidate(x.candidate, x.score));
  const best = topCandidates[0];

  const status = best.score >= HIGH_CONFIDENCE_THRESHOLD ? 'matched' : 'uncertain';

  return {
    status,
    confidence: best.confidence,
    query: item,
    selected: best,
    candidates: topCandidates,
  };
}

/** Executes promises with bounded concurrency */
export async function mapConcurrent(items, concurrency, fn) {
  const results = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i], i);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

/** Batch matches an array of items */
export async function matchBatch(items, { userId = 'guest', concurrency = DEFAULT_CONCURRENCY, searchFn, cache = new Map(), tamilOnly = false } = {}) {
  if (!Array.isArray(items)) return [];

  // Enforce daily lookup limit per user
  if (userId) {
    checkAndIncrementLookups(userId, items.length);
  }

  const results = await mapConcurrent(items, concurrency, (item) => matchOneSong(item, searchFn, cache));
  if (!tamilOnly) return results;
  return results.map((r) => {
    if (!r || !r.selected) return r;
    if (isConfirmedNonTamil(r.selected)) {
      return {
        ...r,
        status: 'rejected_language',
        reviewReason: `Non-Tamil track (${r.selected.language || 'other'}) excluded for Tamil-only playlist`,
        selected: null,
      };
    }
    return r;
  });
}
