/**
 * Synchronized LRC, Enhanced Word-Level Karaoke LRC & Plain-Text Lyrics Parser.
 * Pure, dependency-free module safe for Web, PWA, and Capacitor.
 */

const TIME_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG_RE = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_RE = /^\[[a-zA-Z]+:[^\]]*\]$/;

function parseFractionMs(rawFrac) {
  if (!rawFrac) return 0;
  const s = String(rawFrac);
  if (s.length === 1) return Number(s) * 100;
  if (s.length === 2) return Number(s) * 10;
  return Number(s.slice(0, 3));
}

function toMs(minsRaw, secsRaw, fracRaw) {
  const mins = Number(minsRaw);
  const secs = Number(secsRaw);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) return null;
  return (mins * 60 + secs) * 1000 + parseFractionMs(fracRaw);
}

/**
 * Parse enhanced word-level timestamps (`<mm:ss.xx>word`) within a single lyric line.
 * Returns { plainText, words: [{ timeSec, text }] | null }.
 * Never fabricates word timings when tags are absent.
 */
function parseEnhancedWords(lineText, offsetMs, lineStartMs) {
  WORD_TAG_RE.lastIndex = 0;
  const matches = [...lineText.matchAll(WORD_TAG_RE)];
  if (matches.length === 0) {
    return { plainText: lineText.trim(), words: null };
  }

  const words = [];
  const firstIdx = matches[0].index ?? 0;
  const prefix = lineText.slice(0, firstIdx).trim();
  if (prefix) {
    words.push({
      timeSec: Math.max(0, Number(((lineStartMs + offsetMs) / 1000).toFixed(3))),
      text: prefix,
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startMs = toMs(m[1], m[2], m[3]);
    const contentStart = (m.index ?? 0) + m[0].length;
    const contentEnd = i + 1 < matches.length ? (matches[i + 1].index ?? lineText.length) : lineText.length;
    const wordText = lineText.slice(contentStart, contentEnd).trim();
    if (!wordText || startMs === null) continue;
    words.push({
      timeSec: Math.max(0, Number(((startMs + offsetMs) / 1000).toFixed(3))),
      text: wordText,
    });
  }

  if (words.length === 0) {
    const stripped = lineText.replace(WORD_TAG_RE, '').replace(/\s{2,}/g, ' ').trim();
    return { plainText: stripped, words: null };
  }

  const plainText = words.map((w) => w.text).join(' ');
  return { plainText, words };
}

/**
 * Parse raw lyrics string into enhanced word-level LRC, line-level LRC, or plain-text lines.
 * Never fabricates timestamps or lyrics.
 */
export function parseLyrics(raw) {
  if (typeof raw !== 'string') {
    return { synced: false, enhanced: false, format: 'none', lines: [], offsetMs: 0 };
  }
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { synced: false, enhanced: false, format: 'none', lines: [], offsetMs: 0 };
  }

  let offsetMs = 0;
  const rawLines = normalized.split('\n');
  const syncedEntries = [];
  const plainLines = [];
  let hasEnhanced = false;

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
      plainLines.push({ timeSec: null, text: trimmed, words: null });
      continue;
    }

    const lineBody = trimmed.replace(TIME_TAG_RE, '').trim();
    if (!lineBody) continue;

    for (const m of matches) {
      const rawMs = toMs(m[1], m[2], m[3]);
      if (rawMs === null) continue;
      const { plainText, words } = parseEnhancedWords(lineBody, offsetMs, rawMs);
      if (!plainText) continue;
      if (words && words.length > 0) hasEnhanced = true;
      syncedEntries.push({
        rawMs,
        text: plainText,
        words: words && words.length > 0 ? words : null,
      });
    }
  }

  if (syncedEntries.length > 0) {
    const lines = syncedEntries
      .map((entry) => ({
        timeSec: Math.max(0, Number(((entry.rawMs + offsetMs) / 1000).toFixed(3))),
        text: entry.text,
        ...(entry.words ? { words: entry.words } : {}),
      }))
      .sort((a, b) => a.timeSec - b.timeSec);
    return {
      synced: true,
      enhanced: hasEnhanced,
      format: hasEnhanced ? 'enhanced' : 'lrc',
      lines,
      offsetMs,
    };
  }

  if (plainLines.length > 0) {
    return { synced: false, enhanced: false, format: 'plain', lines: plainLines, offsetMs: 0 };
  }

  return { synced: false, enhanced: false, format: 'none', lines: [], offsetMs: 0 };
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

/**
 * Binary search for the active word index inside an enhanced karaoke line.
 */
export function findActiveWordIndex(words, currentTimeSec) {
  if (!Array.isArray(words) || words.length === 0) return -1;
  if (!Number.isFinite(currentTimeSec) || currentTimeSec < 0) return -1;

  let lo = 0;
  let hi = words.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = words[mid]?.timeSec;
    if (typeof t !== 'number') return -1;
    if (t <= currentTimeSec + 0.04) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
