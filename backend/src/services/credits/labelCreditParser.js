import { decodeHtmlEntities, dedupeCreditNames, normalizeReleaseYear } from '../music/songMetadata.js';

const IGNORE_LINE_RE = /^(?:starring|cast|actors?|actress|director|directed\s+by|producer|produced\s+by|dop|cinematography|editor|editing|banner|studio|label|audio\s+label|subscribe|follow)\b/i;

const ROLE_RULES = [
  { key: 'singers', re: /^(?:singers?|sung\s+by|vocals?|vocalists?)\s*[:\-–]\s*(.+)$/i },
  { key: 'composer', re: /^(?:music\s*(?:director|by|composed\s+by)?|composed\s+by|composer)\s*[:\-–]\s*(.+)$/i },
  { key: 'lyricist', re: /^(?:lyrics?|lyricist|penned\s+by|written\s+by)\s*[:\-–]\s*(.+)$/i },
  { key: 'movie', re: /^(?:movie|film|album|soundtrack)\s*[:\-–]\s*(.+)$/i },
  { key: 'year', re: /^(?:year|release\s*year)\s*[:\-–]\s*(.+)$/i },
];

function cleanCreditValue(raw) {
  const cleaned = decodeHtmlEntities(raw)
    .replace(/\s*[|•].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^(?:na|n\/a|none|unknown|-+)$/i.test(cleaned)) return null;
  return cleaned;
}

/**
 * Parse structured credit lines from an official music-label YouTube video description.
 * Keeps singer, composer, lyricist, movie, and year strictly separated and ignores cast/actors.
 */
export function parseLabelDescriptionCredits(description) {
  const out = {
    singers: null,
    composer: null,
    lyricist: null,
    movie: null,
    year: null,
  };
  if (!description || typeof description !== 'string') return out;

  const lines = description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (IGNORE_LINE_RE.test(line)) continue;
    for (const { key, re } of ROLE_RULES) {
      const m = line.match(re);
      if (!m?.[1]) continue;
      const val = cleanCreditValue(m[1]);
      if (!val) break;

      if (key === 'year') {
        if (!out.year) out.year = normalizeReleaseYear(val);
      } else if (key === 'movie') {
        if (!out.movie) out.movie = val;
      } else if (!out[key]) {
        const names = dedupeCreditNames(val.split(/[,&/]|\band\b/i));
        if (names.length) out[key] = names.join(', ');
      }
      break;
    }
  }
  return out;
}
