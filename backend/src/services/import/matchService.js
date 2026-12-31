import { scoreCandidate, normalizeQuery, rerankSongs } from '../search/matcher.js';
import { collapseSongGroups, songGroupKey } from '../dedupe/songGroups.js';

export const IMPORT_MAX_ROWS = 300;
export const IMPORT_BATCH_SIZE = 20;
export const IMPORT_CONCURRENCY = 3;
export const IMPORT_MATCH_TITLE_MIN = 75;
export const IMPORT_MATCH_ARTIST_MIN = 10; // out of SCORE_WEIGHTS.ARTIST_MAX (20)

const rowCache = new Map();
const ROW_CACHE_TTL_MS = 10 * 60 * 1000;
const ROW_CACHE_MAX = 2000;

export function clearImportMatchCache() {
  rowCache.clear();
}

function getCacheKey(row) {
  return `${normalizeQuery(row?.title)}|${normalizeQuery(row?.artist)}|${normalizeQuery(row?.album)}`;
}

function toSafeCandidate(song, details) {
  if (!song) return null;
  const verifiedAlbum =
    song.albumStatus === 'verified' || song.albumStatus === 'verified_film';
  const albumDisplay = verifiedAlbum
    ? (song.albumDisplay || song.filmName || null)
    : null;
  return {
    id: song.id,
    title: song.title,
    artist: song.artist || song.singers || '',
    singers: song.singers || '',
    albumDisplay, // Fail-closed: NEVER expose raw unverified provider album text
    albumStatus: song.albumStatus || 'unverified',
    image: song.image || '',
    duration: song.duration || 0,
    streamUrl: song.streamUrl || '',
    groupKey: songGroupKey(song),
    score: details ? details.score : 0,
  };
}

function computeConfidence(details) {
  if (!details) return 0;
  // Normalize roughly onto [0, 1] using title (100) + artist (20) + album (10)
  const raw = Math.max(0, details.score);
  return Number(Math.min(1, raw / 120).toFixed(3));
}

function classifyRowMatch(row, bestDetails) {
  if (!bestDetails) return 'not_found';
  if (bestDetails.titleScore < 35) return 'not_found';
  const hasArtistInput = Boolean(normalizeQuery(row?.artist));
  const titleOk = bestDetails.titleScore >= IMPORT_MATCH_TITLE_MIN;
  const artistOk = hasArtistInput && bestDetails.artistScore >= IMPORT_MATCH_ARTIST_MIN;
  if (titleOk && artistOk) return 'matched';
  return 'ambiguous';
}

export async function matchSingleRow(row, { provider, cache = rowCache, titleMin = IMPORT_MATCH_TITLE_MIN, artistMin = IMPORT_MATCH_ARTIST_MIN }) {
  const key = getCacheKey(row);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < ROW_CACHE_TTL_MS) {
    return { ...cached.result, row, cached: true };
  }

  const query = [row.title, row.artist].filter(Boolean).join(' ').trim() || row.title;
  let songs = [];
  try {
    const found = await provider.searchTracks(query, { type: 'songs' });
    songs = Array.isArray(found?.songs) ? found.songs : [];
  } catch {
    songs = [];
  }

  const collapsed = collapseSongGroups(songs).map((g) => g.best).filter(Boolean);
  const ranked = rerankSongs(row, collapsed);

  const top = ranked[0] || null;
  const status = !top || top.titleScore < 35
    ? 'not_found'
    : (top.titleScore >= titleMin && Boolean(normalizeQuery(row?.artist)) && top.artistScore >= artistMin)
      ? 'matched'
      : 'ambiguous';

  const best = status === 'not_found' ? null : toSafeCandidate(top.song, top);
  const alternatives = status === 'not_found'
    ? []
    : ranked.slice(1, 4).map((r) => toSafeCandidate(r.song, r));
  const confidence = status === 'not_found' ? 0 : computeConfidence(top);

  const result = {
    row: { title: row.title, ...(row.artist ? { artist: row.artist } : {}), ...(row.album ? { album: row.album } : {}) },
    status,
    best,
    alternatives,
    confidence,
  };

  if (cache.size >= ROW_CACHE_MAX) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, { at: Date.now(), result });
  return result;
}

/**
 * Match up to 300 rows in batches of 20 with max provider concurrency of 3.
 * Yields to the event loop between batches so long imports never block requests.
 * Never logs row contents.
 */
export async function matchImportRows(rows, opts = {}) {
  const {
    provider,
    concurrency = IMPORT_CONCURRENCY,
    batchSize = IMPORT_BATCH_SIZE,
    cache = rowCache,
    titleMin = IMPORT_MATCH_TITLE_MIN,
    artistMin = IMPORT_MATCH_ARTIST_MIN,
  } = opts;

  const list = Array.isArray(rows) ? rows.slice(0, IMPORT_MAX_ROWS) : [];
  const results = new Array(list.length);
  const safeConcurrency = Math.max(1, Math.min(IMPORT_CONCURRENCY, concurrency));

  for (let start = 0; start < list.length; start += batchSize) {
    const end = Math.min(start + batchSize, list.length);
    let cursor = start;
    const workers = Array.from({ length: Math.min(safeConcurrency, end - start) }, async () => {
      while (cursor < end) {
        const idx = cursor++;
        results[idx] = await matchSingleRow(list[idx], { provider, cache, titleMin, artistMin });
      }
    });
    await Promise.all(workers);
    if (end < list.length) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return results;
}

export { classifyRowMatch, toSafeCandidate };
