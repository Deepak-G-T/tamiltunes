/**
 * Deterministic Tamil -> Tanglish (Latin) transliteration & lyrics language helpers.
 * Pure, dependency-free, never mutates the original Tamil source, never fabricates lyrics.
 * Uses Unicode code-point escapes to keep UI source files ASCII-safe.
 */

const TAMIL_CHAR_RE = /[\u0B80-\u0BFF]/;
const LATIN_CHAR_RE = /[A-Za-z]/;
const PULLI = '\u0BCD';
const AYTHAM = '\u0B83';

export const LYRICS_LANG_KEY = 'tamiltunes_lyrics_lang';
export const LYRICS_LANG_OPTIONS = [
  { id: 'tamil', label: '\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD' },
  { id: 'tanglish', label: 'Tanglish' },
  { id: 'english', label: 'English' },
];

const INDEPENDENT_VOWELS = {
  '\u0B85': 'a',
  '\u0B86': 'aa',
  '\u0B87': 'i',
  '\u0B88': 'ee',
  '\u0B89': 'u',
  '\u0B8A': 'oo',
  '\u0B8E': 'e',
  '\u0B8F': 'ae',
  '\u0B90': 'ai',
  '\u0B92': 'o',
  '\u0B93': 'oa',
  '\u0B94': 'au',
};

const VOWEL_SIGNS = {
  '\u0BBE': 'aa',
  '\u0BBF': 'i',
  '\u0BC0': 'ee',
  '\u0BC1': 'u',
  '\u0BC2': 'oo',
  '\u0BC6': 'e',
  '\u0BC7': 'ae',
  '\u0BC8': 'ai',
  '\u0BCA': 'o',
  '\u0BCB': 'o',
  '\u0BCC': 'au',
};

const BASE_CONSONANTS = {
  '\u0B95': 'k',
  '\u0B99': 'ng',
  '\u0B9A': 's',
  '\u0B9C': 'j',
  '\u0B9E': 'gn',
  '\u0B9F': 't',
  '\u0BA3': 'n',
  '\u0BA4': 'th',
  '\u0BA8': 'n',
  '\u0BA9': 'n',
  '\u0BAA': 'p',
  '\u0BAE': 'm',
  '\u0BAF': 'y',
  '\u0BB0': 'r',
  '\u0BB1': 'r',
  '\u0BB2': 'l',
  '\u0BB3': 'l',
  '\u0BB4': 'zh',
  '\u0BB5': 'v',
  '\u0BB6': 'sh',
  '\u0BB7': 'sh',
  '\u0BB8': 's',
  '\u0BB9': 'h',
};

const isTamilConsonant = (ch) => Boolean(ch && BASE_CONSONANTS[ch]);

function consonantSound(ch, prevCon, prevWasPulli, nextCh, nextIsPulli, isWordStart) {
  // Contextual pronunciation rules for common Tamil clusters
  if (ch === '\u0B95') { // ka
    // ng + ka -> nga (since \u0B99 already emitted 'ng')
    if (prevWasPulli && prevCon === '\u0B99') return '';
    if (prevWasPulli && prevCon === '\u0B95') return 'k';
    if (!isWordStart && !prevWasPulli && !nextIsPulli) return 'g';
    return 'k';
  }
  if (ch === '\u0B9A') { // sa/cha/ja
    if (prevWasPulli && prevCon === '\u0B9E') return 'j'; // nj + sa -> nja (e.g. nenjamae)
    if (prevWasPulli && (prevCon === '\u0B9A' || prevCon === '\u0B9F' || prevCon === '\u0BB1')) return 'ch';
    if (nextIsPulli && nextCh === '\u0B9A') return 'ch';
    if (isWordStart && (nextCh === '\u0BBF' || nextCh === '\u0BC0')) return 'ch'; // word-initial si/see -> chi/chee (e.g. chinna)
    return 's';
  }
  if (ch === '\u0B9F') { // ta/da
    if (prevWasPulli && (prevCon === '\u0BA3' || prevCon === '\u0BA9' || prevCon === '\u0BA8')) return 'd'; // n + ta -> nda (e.g. aendaa)
    if (prevWasPulli && prevCon === '\u0B9F') return 't';
    if (!isWordStart && !prevWasPulli && !nextIsPulli) return 'd';
    return 't';
  }
  if (ch === '\u0BA4') { // tha/dha
    if (prevWasPulli && prevCon === '\u0BA4') return 'th'; // geminate tth -> th (e.g. natchaththiram)
    if (prevWasPulli && (prevCon === '\u0BA8' || prevCon === '\u0BA9' || prevCon === '\u0BA3')) return 'dh'; // nasal + tha -> ndha (e.g. sandhosham)
    if (!isWordStart && !prevWasPulli && !nextIsPulli && prevCon !== '\u0B9F') return 'dh'; // intervocalic -> dh (e.g. kaadhal, pudhu)
    return 'th';
  }
  if (ch === '\u0BAA') { // pa/ba
    if (prevWasPulli && (prevCon === '\u0BA9' || prevCon === '\u0BAE' || prevCon === '\u0BA8')) return 'b';
    return 'p';
  }
  if (ch === '\u0BB1') { // rra
    if (prevWasPulli && prevCon === '\u0BA9') return 'dr';
    if (prevWasPulli && prevCon === '\u0BB1') return 'tr';
    if (nextIsPulli && nextCh === '\u0BB1') return 't';
    return 'r';
  }
  if (ch === '\u0B9E') { // nya/gna
    if (nextIsPulli && nextCh === '\u0B9A') return 'n';
    return 'gn';
  }
  return BASE_CONSONANTS[ch] || ch;
}

/** Transliterates a single Tamil word (or mixed line) into readable Tanglish. */
export function transliterateTamilToTanglish(input) {
  if (typeof input !== 'string' || !input) return '';
  if (!TAMIL_CHAR_RE.test(input)) return input;

  let out = '';
  let i = 0;
  let prevCon = null;
  let prevWasPulli = false;
  let isWordStart = true;

  while (i < input.length) {
    const ch = input[i];

    // Special Grantha conjunct: ka + pulli + ssa -> ksh
    if (ch === '\u0B95' && input[i + 1] === PULLI && input[i + 2] === '\u0BB7') {
      const matra = input[i + 3];
      if (matra === PULLI) {
        out += 'ksh';
        i += 4;
        prevCon = '\u0BB7';
        prevWasPulli = true;
      } else if (matra && VOWEL_SIGNS[matra]) {
        out += `ksh${VOWEL_SIGNS[matra]}`;
        i += 4;
        prevCon = null;
        prevWasPulli = false;
      } else {
        out += 'ksha';
        i += 3;
        prevCon = null;
        prevWasPulli = false;
      }
      isWordStart = false;
      continue;
    }

    if (INDEPENDENT_VOWELS[ch]) {
      out += INDEPENDENT_VOWELS[ch];
      prevCon = null;
      prevWasPulli = false;
      isWordStart = false;
      i += 1;
      continue;
    }

    if (ch === AYTHAM) {
      out += 'k';
      prevCon = null;
      prevWasPulli = false;
      isWordStart = false;
      i += 1;
      continue;
    }

    if (isTamilConsonant(ch)) {
      const next = input[i + 1];
      const nextIsPulli = next === PULLI;
      const con = consonantSound(ch, prevCon, prevWasPulli, nextIsPulli ? input[i + 2] : next, nextIsPulli, isWordStart);
      if (nextIsPulli) {
        out += con;
        prevCon = ch;
        prevWasPulli = true;
        i += 2;
      } else if (next && VOWEL_SIGNS[next]) {
        out += con + VOWEL_SIGNS[next];
        prevCon = null;
        prevWasPulli = false;
        i += 2;
      } else {
        out += `${con}a`;
        prevCon = null;
        prevWasPulli = false;
        i += 1;
      }
      isWordStart = false;
      continue;
    }

    // Non-Tamil characters (spaces, punctuation, English, digits, newlines) pass through verbatim
    out += ch;
    prevCon = null;
    prevWasPulli = false;
    isWordStart = /[\s.,!?;:()[\]"'\-/\n]/.test(ch);
    i += 1;
  }

  return out;
}

/** Preserves line breaks and blank verse lines while transliterating Tamil text to Tanglish. */
export function transliterateLyricsText(text) {
  if (typeof text !== 'string' || !text) return '';
  return text.split('\n').map((line) => transliterateTamilToTanglish(line)).join('\n');
}

/** Detects whether lyrics lines contain Tamil script, Latin script, or a mix. */
export function detectLyricsScript(text) {
  if (typeof text !== 'string' || !text.trim()) return 'unknown';
  const hasTamil = TAMIL_CHAR_RE.test(text);
  const hasLatin = LATIN_CHAR_RE.test(text);
  if (hasTamil && hasLatin) return 'mixed';
  if (hasTamil) return 'tamil';
  if (hasLatin) return 'latin';
  return 'unknown';
}

export function getSavedLyricsLang() {
  try {
    const v = globalThis.localStorage?.getItem(LYRICS_LANG_KEY);
    if (v === 'tamil' || v === 'tanglish' || v === 'english') return v;
  } catch { /* private browsing */ }
  return 'tamil';
}

export function saveLyricsLang(lang) {
  if (lang !== 'tamil' && lang !== 'tanglish' && lang !== 'english') return;
  try { globalThis.localStorage?.setItem(LYRICS_LANG_KEY, lang); } catch { /* ignore */ }
}
