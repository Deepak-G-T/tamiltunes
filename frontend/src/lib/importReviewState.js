/**
 * Pure review-state helpers for the 3-step Song Import flow.
 * - No auto-save: user must review and explicitly save.
 * - Unmatched CSV export escapes formula-injection cells starting with = + - @.
 */

export const IMPORTED_PLAYLIST_PREFIX = '[Imported]';

export function buildReviewItems(matchResults = []) {
  return matchResults.map((res, idx) => ({
    key: `row_${idx}`,
    row: res.row,
    status: res.status || 'not_found',
    best: res.best || null,
    alternatives: Array.isArray(res.alternatives) ? res.alternatives : [],
    confidence: typeof res.confidence === 'number' ? res.confidence : 0,
    selectedSong: res.status === 'matched' ? res.best : null,
    action: res.status === 'not_found' ? 'skip' : 'pending', // 'pending' | 'accept' | 'skip'
  }));
}

export function acceptItem(items, key) {
  return items.map((item) => {
    if (item.key !== key) return item;
    const song = item.selectedSong || item.best;
    if (!song) return item;
    return { ...item, selectedSong: song, action: 'accept' };
  });
}

export function skipItem(items, key) {
  return items.map((item) => (item.key === key ? { ...item, action: 'skip' } : item));
}

export function pickAlternative(items, key, song) {
  return items.map((item) => {
    if (item.key !== key || !song) return item;
    return { ...item, selectedSong: song, action: 'accept' };
  });
}

export function acceptAllMatched(items) {
  return items.map((item) => {
    if (item.status === 'matched' && item.best && item.action !== 'skip') {
      return { ...item, selectedSong: item.best, action: 'accept' };
    }
    return item;
  });
}

export function dedupeAcceptedBySongGroup(items) {
  const seen = new Set();
  const kept = [];
  let duplicatesSkipped = 0;
  for (const item of items) {
    if (item.action !== 'accept' || !item.selectedSong) continue;
    const song = item.selectedSong;
    const key = song.groupKey || `${String(song.title || '').toLowerCase().trim()}@@${String(song.artist || '').toLowerCase().trim()}`;
    if (seen.has(key)) {
      duplicatesSkipped++;
      continue;
    }
    seen.add(key);
    kept.push(song);
  }
  return { songs: kept, duplicatesSkipped };
}

/**
 * Escape a single CSV cell:
 * - Prefix cells starting with = + - @ with an apostrophe (') to prevent CSV formula injection.
 * - Quote cells containing commas, quotes, or newlines.
 */
export function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportUnmatchedCsv(items) {
  const unmatched = items.filter((item) => item.status === 'not_found' || item.action === 'skip');
  const header = 'Title,Artist,Album,Reason';
  const lines = unmatched.map((item) => {
    const reason = item.status === 'not_found' ? 'not_found' : 'skipped';
    return [
      escapeCsvCell(item.row?.title || ''),
      escapeCsvCell(item.row?.artist || ''),
      escapeCsvCell(item.row?.album || ''),
      escapeCsvCell(reason),
    ].join(',');
  });
  return [header, ...lines].join('\n');
}

export function markImportedDescription(description = '') {
  const trimmed = String(description || '').trim();
  if (trimmed.startsWith(IMPORTED_PLAYLIST_PREFIX)) return trimmed;
  return trimmed ? `${IMPORTED_PLAYLIST_PREFIX} ${trimmed}` : `${IMPORTED_PLAYLIST_PREFIX} Song list`;
}

export function isImportedPlaylist(playlist) {
  return String(playlist?.description || '').trim().startsWith(IMPORTED_PLAYLIST_PREFIX);
}
