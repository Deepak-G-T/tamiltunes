/**
 * Synchronized LRC & Plain-Text Lyrics Parser.
 * Pure, dependency-free module safe for Web, PWA, and Capacitor.
 */

const TIME_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_RE = /^\[[a-zA-Z]+:[^\]]*\]$/;

function parseFractionMs(rawFrac) {
  if (!rawFrac) return 0;
  const s = String(rawFrac);
  if (s.length === 1) return Number(s) * 100;
  if (s.length === 2) return Number(s) * 10;
  return Number(s.slice(0, 3));
}

/**
 * Parse raw lyrics string into either synced LRC lines or plain-text lines.
 * Never fabricates timestamps or lyrics.
 */
export function parseLyrics(raw) {
  if (typeof raw !== 'string') {
    return { synced: false, format: 'none', lines: [], offsetMs: 0 };
  }
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { synced: false, format: 'none', lines: [], offsetMs: 0 };
  }

  let offsetMs = 0;
  const rawLines = normalized.split('\n');
  const syncedEntries = [];
  const plainLines = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      const parsedOffset = Number(offsetMatch[1]);
      if (Number.isFinite(parsedOffset)) {
        offsetMs = Math.max(-30000, Math.min(30000, parsedOffset));
      }
      continue;
    }

    TIME_TAG_RE.lastIndex = 0;
    const matches = [...trimmed.matchAll(TIME_TAG_RE)];
    if (matches.length === 0) {
      if (META_TAG_RE.test(trimmed)) continue;
      plainLines.push({ timeSec: null, text: trimmed });
      continue;
    }

    const text = trimmed.replace(TIME_TAG_RE, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const mins = Number(m[1]);
      const secs = Number(m[2]);
      if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) continue;
      const ms = parseFractionMs(m[3]);
      syncedEntries.push({
        rawMs: (mins * 60 + secs) * 1000 + ms,
        text,
      });
    }
  }

  if (syncedEntries.length > 0) {
    const lines = syncedEntries
      .map((entry) => ({
        timeSec: Math.max(0, Number(((entry.rawMs + offsetMs) / 1000).toFixed(3))),
        text: entry.text,
      }))
      .sort((a, b) => a.timeSec - b.timeSec);
    return { synced: true, format: 'lrc', lines, offsetMs };
  }

  if (plainLines.length > 0) {
    return { synced: false, format: 'plain', lines: plainLines, offsetMs: 0 };
  }

  return { synced: false, format: 'none', lines: [], offsetMs: 0 };
}

/**
 * Binary search for the active synced lyric line at `currentTimeSec`.
 * Returns -1 when before the first timestamp or when lines are unsynced.
 */
export function findActiveLyricIndex(lines, currentTimeSec) {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  if (!Number.isFinite(currentTimeSec) || currentTimeSec < 0) return -1;
  if (typeof lines[0]?.timeSec !== 'number') return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = lines[mid]?.timeSec;
    if (typeof t !== 'number') return -1;
    if (t <= currentTimeSec + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
