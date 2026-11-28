/**
 * Playlist import matching engine.
 * Matches input song titles and artists against the TamilTunes catalogue.
 * Uses phonetic Tanglish normalizer, artist matching, compilation de-prioritization,
 * and canonical deduplication.
 */

import { titleSimilarity, isCompilation, primaryArtist, withCanonical } from '../related/identity.js';
import { musicService } from '../music/providerManager.js';

export const HIGH_CONFIDENCE_THRESHOLD = 0.85;
export const UNCERTAIN_THRESHOLD = 0.40;
export const MAX_CANDIDATES = 3;
export const DEFAULT_CONCURRENCY = 4;
export const DAILY_LOOKUP_LIMIT_PER_USER = 2000;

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

/** Helper: checks if candidate shares artist with input query */
export function checkArtistOverlap(inputArtist, candidate) {
  if (!inputArtist || !candidate) return false;
  const inNorm = inputArtist.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!inNorm) return false;

  const candidateArtists = [
    candidate.artist,
    candidate.singers,
    candidate.composer,
    primaryArtist(candidate),
  ].flat().filter(Boolean).map((a) => String(a).toLowerCase().replace(/[^a-z0-9]/g, ''));

  for (const cand of candidateArtists) {
    if (!cand) continue;
    if (cand.includes(inNorm) || inNorm.includes(cand)) return true;
    // Check individual tokens
    const tokens = inNorm.split(/\s+/).filter((t) => t.length > 3);
    if (tokens.some((t) => cand.includes(t))) return true;
  }
  return false;
}

/** Scores a candidate against input query item */
export function scoreCandidate(item, candidate) {
  if (!item || !candidate || !candidate.title) return 0;

  // Tanglish phonetic similarity (0..1)
  const titleSim = titleSimilarity({ title: item.title }, candidate);
  let score = titleSim;

  const hasArtist = Boolean(item.artist && item.artist.trim().length > 0);
  if (hasArtist) {
    const matchesArtist = checkArtistOverlap(item.artist, candidate);
    if (matchesArtist) {
      score = Math.min(1.0, score + 0.15);
    } else {
      score = Math.max(0.0, score - 0.25);
    }
  } else {
    // Title-only query constraint: never accept title-only low-confidence match silently.
    // Cap score at 0.70 max so it is always marked as uncertain and requires user review!
    score = Math.min(0.70, score);
  }

  // De-prioritize compilations over original movie soundtrack releases
  if (isCompilation(candidate)) {
    score = Math.max(0.0, score - 0.15);
  } else if (item.album && candidate.album) {
    const inAlb = item.album.toLowerCase().replace(/[^a-z0-9]/g, '');
    const candAlb = candidate.album.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (inAlb && candAlb && (inAlb.includes(candAlb) || candAlb.includes(inAlb))) {
      score = Math.min(1.0, score + 0.10);
    }
  }

  return Math.round(score * 100) / 100;
}

/** Formats a candidate song for response */
function formatCandidate(song, score) {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : ''),
    album: song.album || song.movie || '',
    image: song.image || null,
    duration: song.duration || 0,
    canonicalId: song.canonicalId || song.id,
    score,
  };
}

/** Matches a single item against the catalogue */
export async function matchOneSong(item, searchFn = (q) => musicService.search(q, 'songs'), cache = new Map()) {
  const query = [item.title, item.artist].filter(Boolean).join(' ').trim();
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
    if ((!songs || songs.length === 0) && item.artist && item.title) {
      const fallbackRaw = await searchFn(item.title);
      songs = Array.isArray(fallbackRaw) ? fallbackRaw : (fallbackRaw?.songs || []);
    }
    return withCanonical(songs || []);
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
  } catch (err) {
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

  // Score each candidate
  const scored = foundSongs
    .map((c) => ({ candidate: c, score: scoreCandidate(item, c) }))
    .filter((x) => x.score >= UNCERTAIN_THRESHOLD)
    .sort((a, b) => b.score - a.score);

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
export async function matchBatch(items, { userId = 'guest', concurrency = DEFAULT_CONCURRENCY, searchFn, cache = new Map() } = {}) {
  if (!Array.isArray(items)) return [];

  // Enforce daily lookup limit per user
  if (userId) {
    checkAndIncrementLookups(userId, items.length);
  }

  return mapConcurrent(items, concurrency, (item) => matchOneSong(item, searchFn, cache));
}
