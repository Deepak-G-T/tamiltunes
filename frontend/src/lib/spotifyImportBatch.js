/**
 * Pure helpers for large Spotify playlist imports (300, 500, 1,000, 5,000+ rows).
 * - Processes matching in batches of 20.
 * - Preserves original Spotify track order (position).
 * - Detects duplicates by canonical ID or normalized title+artist key.
 * - Supports resumable matching after interruption without losing unmatched tracks.
 */

export const SPOTIFY_MATCH_BATCH_SIZE = 20;

export function normKey(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function trackDuplicateKey(track) {
  if (!track) return '';
  if (track.selected?.canonicalId) return `cid:${track.selected.canonicalId}`;
  if (track.selected?.id) return `id:${track.selected.id}`;
  const t = normKey(track.title || track.query?.title);
  const a = normKey(track.artist || track.query?.artist);
  return t ? `ta:${t}@@${a}` : '';
}

export function chunkInBatches(items, batchSize = SPOTIFY_MATCH_BATCH_SIZE) {
  const size = Math.max(1, Number(batchSize) || SPOTIFY_MATCH_BATCH_SIZE);
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Create initial ordered review state for all tracks.
 */
export function initSpotifyImportState(tracks = []) {
  return tracks.map((track, idx) => ({
    position: typeof track.position === 'number' ? track.position : idx,
    query: {
      title: track.title || '',
      artist: track.artist || '',
      album: track.album || '',
      duration: Number(track.duration) || 0,
      sourceUrl: track.sourceUrl || null,
      artwork: track.artwork || null,
      raw: track.raw || [track.title, track.artist].filter(Boolean).join(' - '),
    },
    status: 'pending', // 'pending' | 'matched' | 'uncertain' | 'not_found' | 'error'
    selected: null,
    candidates: [],
    skipped: false,
    duplicate: false,
    manual: false,
  }));
}

/**
 * Annotate duplicate flags while preserving original order.
 * First occurrence stays non-duplicate; subsequent identical tracks are marked duplicate: true.
 */
export function markDuplicatesInOrder(rows = []) {
  const seen = new Set();
  return rows.map((row) => {
    const key = trackDuplicateKey(row);
    if (!key) return { ...row, duplicate: false };
    if (seen.has(key)) {
      return { ...row, duplicate: true };
    }
    seen.add(key);
    return { ...row, duplicate: false };
  });
}

/**
 * Summarize matched, unmatched, duplicate, pending, and selected counts.
 */
export function summarizeSpotifyRows(rows = []) {
  let matched = 0;
  let unmatched = 0;
  let duplicates = 0;
  let pending = 0;
  let selected = 0;

  for (const r of rows) {
    if (r.duplicate) duplicates++;
    if (r.status === 'pending') pending++;
    else if (r.status === 'matched' || (r.selected && !r.skipped)) matched++;
    else unmatched++;

    if (!r.skipped && !r.duplicate && r.selected?.id) selected++;
  }
  return { total: rows.length, matched, unmatched, duplicates, pending, selected };
}

/**
 * Resumable batch runner: picks up from `startIndex` (first pending row),
 * processes `batchSize` (20) rows at a time, stops cleanly if `isAborted()` returns true,
 * and NEVER discards already-completed or unmatched rows.
 */
export async function runResumableMatching({
  rows,
  matchBatchFn,
  batchSize = SPOTIFY_MATCH_BATCH_SIZE,
  onProgress,
  isAborted = () => false,
  startIndex = 0,
}) {
  const next = rows.map((r) => ({ ...r }));
  let cursor = Math.max(0, startIndex);
  let interrupted = false;

  while (cursor < next.length) {
    if (isAborted()) {
      interrupted = true;
      break;
    }
    // Skip rows already processed so resume never re-calls the provider for finished batches
    if (next[cursor].status !== 'pending') {
      cursor++;
      continue;
    }

    const end = Math.min(cursor + batchSize, next.length);
    const slice = next.slice(cursor, end);
    const batchResults = await matchBatchFn(slice.map((r) => r.query));

    for (let i = 0; i < slice.length; i++) {
      const idx = cursor + i;
      const res = batchResults?.[i];
      if (!res) {
        next[idx] = { ...next[idx], status: 'not_found', selected: null, candidates: [] };
      } else {
        const picked = res.selected || (res.status === 'matched' ? res.candidates?.[0] : null) || null;
        next[idx] = {
          ...next[idx],
          status: res.status || (picked ? 'matched' : 'not_found'),
          selected: picked,
          candidates: Array.isArray(res.candidates) ? res.candidates : [],
        };
      }
    }

    cursor = end;
    if (onProgress) {
      onProgress({ done: cursor, total: next.length, rows: next });
    }
  }

  const annotated = markDuplicatesInOrder(next);
  return {
    rows: annotated,
    nextIndex: cursor,
    interrupted,
    summary: summarizeSpotifyRows(annotated),
  };
}

/**
 * Return selected song IDs strictly preserving original Spotify track order.
 */
export function getOrderedSelectedSongIds(rows = []) {
  return rows
    .filter((r) => !r.skipped && !r.duplicate && r.selected?.id)
    .sort((a, b) => a.position - b.position)
    .map((r) => r.selected.id);
}
