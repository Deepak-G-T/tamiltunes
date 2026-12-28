import {
  transliterateTamil,
  transliterateIndic,
  phoneticText,
  titleSimilarity,
  clusterSongs,
  compareVersions,
  isCompilation,
  DURATION_TOLERANCE,
} from '../related/identity.js';
import { normalizeTamilText, stripTamilStopwords, expandTamilSynonyms } from './tamilSearch.js';

const TAMIL_SCRIPT_RE = /[\u0b80-\u0bff]/;
const DEVANAGARI_SCRIPT_RE = /[\u0900-\u097f]/;
const TELUGU_SCRIPT_RE = /[\u0c00-\u0c7f]/;
const KANNADA_SCRIPT_RE = /[\u0c80-\u0cff]/;
const MALAYALAM_SCRIPT_RE = /[\u0d00-\u0d7f]/;
const INDIC_SCRIPT_RE = /[\u0b80-\u0bff\u0900-\u097f\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f]/;
const FILLER_SUFFIX_RE = /\s+\b(?:song|songs|mp3|audio|video|lyrics)\b$/i;
const FROM_MOVIE_PAREN_RE = /\s*[\[(]\s*(?:from\s+["“']?([^"”'\])]+)["”']?|([^)\]]+))\s*[\])]/gi;
const FROM_MOVIE_DASH_RE = /\s*[-–—]\s*from\s+["“']?([^"”']+?)["”']?\s*$/i;
const DROP_LANGS = new Set(['telugu', 'hindi', 'kannada', 'malayalam']);
const DROP_TITLE_TAG_RE = /\[(telugu|hindi|kannada|malayalam)\]/i;

export const SUPPORTED_LANGUAGES = ['tamil', 'telugu', 'hindi', 'malayalam', 'kannada', 'english'];
export const SEARCH_FILTER_LANGUAGES = ['all', ...SUPPORTED_LANGUAGES];
const KNOWN_LANG_SET = new Set(SUPPORTED_LANGUAGES);

export function normalizeSearchLang(lang) {
  const l = String(lang || '').toLowerCase().trim();
  if (!l || l === 'all') return 'all';
  return KNOWN_LANG_SET.has(l) ? l : 'all';
}

/**
 * Reliable language detection:
 * 1) Provider language field (when known and not 'unknown'/'other')
 * 2) Unicode script detection (Tamil, Devanagari/Hindi, Telugu, Kannada, Malayalam)
 * 3) Title / album heuristics
 * 4) Fallback to 'other'
 */
export function detectLanguage(song) {
  if (!song) return 'other';
  const metaText = `${song.title || ''} ${song.album || ''}`;
  const scriptText = `${metaText} ${song.artist || ''} ${song.singers || ''}`;

  // Explicit Tamil dubbing tag or Tamil script overrides mislabeled provider metadata
  if (TAMIL_SCRIPT_RE.test(scriptText) || /[\[(-\s]tamil[\])\s]*$/i.test(metaText) || /\((?:from\s+["'][^"']*tamil[^"']*["']|tamil)\)|\[tamil\]/i.test(metaText)) {
    return 'tamil';
  }

  const rawLang = String(song.language || song.more_info?.language || '').toLowerCase().trim();
  if (rawLang && rawLang !== 'unknown' && rawLang !== 'other') {
    return rawLang;
  }

  if (DEVANAGARI_SCRIPT_RE.test(scriptText)) return 'hindi';
  if (TELUGU_SCRIPT_RE.test(scriptText)) return 'telugu';
  if (KANNADA_SCRIPT_RE.test(scriptText)) return 'kannada';
  if (MALAYALAM_SCRIPT_RE.test(scriptText)) return 'malayalam';

  if (/\btamil\b/i.test(metaText)) return 'tamil';
  if (/\btelugu\b/i.test(metaText)) return 'telugu';
  if (/\bhindi\b/i.test(metaText)) return 'hindi';
  if (/\bmalayalam\b/i.test(metaText)) return 'malayalam';
  if (/\bkannada\b/i.test(metaText)) return 'kannada';
  if (/\benglish\b/i.test(metaText)) return 'english';

  return 'other';
}

/** Extracts a movie hint from "(From \"Movie\")" or "- From \"Movie\"" if present. */
export function extractSearchMovieHint(query) {
  const raw = String(query || '').trim();
  const paren = raw.match(/\(\s*from\s+["“']?([^"”')]+)["”']?\s*\)|\[\s*from\s+["“']?([^"”'\]]+)["”']?\s*\]/i);
  const dash = raw.match(FROM_MOVIE_DASH_RE);
  const hint = paren?.[1] || paren?.[2] || dash?.[1] || '';
  return hint.replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Removes "(From \"...\")", "[...]", trailing "- From ...", and extra punctuation for cleaner catalogue search. */
export function cleanSearchTitle(query) {
  return String(query || '')
    .replace(FROM_MOVIE_PAREN_RE, ' ')
    .replace(FROM_MOVIE_DASH_RE, ' ')
    .replace(FILLER_SUFFIX_RE, '')
    .replace(/["“”'‘’`!?:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generates up to 3 search query variants:
 *  1) Original trimmed query
 *  2) Clean title (brackets / "(From ...)" / punctuation / filler stripped) or Indic->Latin transliteration
 *  3) Title + movie hint, phonetic spelling, or compound form
 */
export function buildSearchQueryVariants(query) {
  const raw = String(query || '').trim();
  if (!raw) return [];

  const out = [];
  const push = (q) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (clean && !out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
  };

  push(raw);

  const stripped = raw.replace(FILLER_SUFFIX_RE, '').trim();
  if (stripped && stripped.toLowerCase() !== raw.toLowerCase()) {
    push(stripped);
  }

  const cleanTitle = cleanSearchTitle(raw);
  const movieHint = extractSearchMovieHint(raw);
  if (cleanTitle && cleanTitle.toLowerCase() !== raw.toLowerCase()) {
    push(cleanTitle);
    if (movieHint) {
      push(`${cleanTitle} ${movieHint}`);
    }
  }

  if (TAMIL_SCRIPT_RE.test(raw)) {
    const cleanedTamil = stripTamilStopwords(normalizeTamilText(raw));
    const synVariants = expandTamilSynonyms(cleanedTamil || raw);
    for (const tv of synVariants) {
      if (tv && tv !== raw) push(tv);
      const latin = transliterateTamil(tv);
      const phon = phoneticText(latin);
      if (phon) push(phon);
      // Tamil script transliterates intervocalic ட as 't' and க as 'k', while Tanglish often uses 'd' and 'g'
      if (phon && phon.includes('t')) {
        push(phon.replace(/t/g, 'd'));
      }
    }
  } else if (INDIC_SCRIPT_RE.test(raw)) {
    const latin = transliterateIndic(raw).replace(/\s+/g, ' ').trim();
    const phon = phoneticText(latin);
    if (phon) push(phon);
    if (latin) push(latin);
  } else {
    const phon = phoneticText(stripped || raw);
    if (phon) push(phon);
    // Alternate: collapse spaces for compound Tanglish words (e.g. "kodana kodi" -> "kodanakodi")
    if (phon && phon.includes(' ') && out.length < 3) {
      push(phon.replace(/\s+/g, ''));
    }
  }

  return out.slice(0, 3);
}

export function isClearlyTamil(song) {
  if (!song) return false;
  const text = `${song.title || ''} ${song.album || ''}`;
  if (TAMIL_SCRIPT_RE.test(text)) return true;
  if (String(song.language || '').toLowerCase() === 'tamil') return true;
  return /\btamil\b/i.test(text);
}

export function shouldDropLanguage(song, queryLower = '') {
  if (!song) return true;
  if (
    queryLower.includes('telugu') ||
    queryLower.includes('hindi') ||
    queryLower.includes('kannada') ||
    queryLower.includes('malayalam')
  ) {
    return false;
  }
  const lang = String(song.language || '').toLowerCase();
  const title = String(song.title || '');
  if (DROP_TITLE_TAG_RE.test(title)) return true;
  if (isClearlyTamil(song)) return false;
  return DROP_LANGS.has(lang);
}

function queryRelevanceScore(song, queryVariants) {
  if (!song) return 0;
  let bestSim = 0;
  const songPhon = phoneticText(song.title || '');
  const songCompact = songPhon.replace(/\s+/g, '');

  for (const v of queryVariants) {
    const sim = titleSimilarity({ title: v }, song);
    if (sim > bestSim) bestSim = sim;

    const vPhon = phoneticText(v);
    const vCompact = vPhon.replace(/\s+/g, '');
    if (vPhon && songPhon === vPhon) bestSim = Math.max(bestSim, 1.0);
    else if (vCompact && songCompact === vCompact) bestSim = Math.max(bestSim, 0.98);
    else if (vPhon && songPhon.includes(vPhon)) bestSim = Math.max(bestSim, 0.85);
    else if (vCompact && songCompact.includes(vCompact)) bestSim = Math.max(bestSim, 0.82);

    // Also match album / movie name
    const albPhon = phoneticText(song.album || '');
    if (vPhon && albPhon && (albPhon === vPhon || albPhon.includes(vPhon))) {
      bestSim = Math.max(bestSim, 0.72);
    }
  }

  // Slight tie-break preference: playable > unplayable, original > compilation
  const playableBoost = song.isPlayable === false || !song.streamUrl ? -0.05 : 0.05;
  const compPenalty = isCompilation(song) ? -0.04 : 0.02;
  return bestSim + playableBoost + compPenalty;
}

/**
 * Deduplicates by provider id first, groups canonical duplicates (keeping different languages separate),
 * attaches `otherVersions` (plus cross-language dubs with a language tag) to each group's best version,
 * and ranks by language preference (Tamil first for "All") and phonetic relevance.
 */
export function groupSearchResults(songs, query, options = {}) {
  const langFilter = normalizeSearchLang(options?.lang);
  const byId = new Map();
  for (const s of songs || []) {
    if (s && s.id && !byId.has(s.id)) {
      const detected = detectLanguage(s);
      byId.set(s.id, { ...s, language: detected });
    }
  }
  let deduped = [...byId.values()];
  if (langFilter !== 'all') {
    deduped = deduped.filter((s) => s.language === langFilter);
  }
  if (deduped.length === 0) return [];

  const variants = buildSearchQueryVariants(query);
  const { groups } = clusterSongs(deduped);

  const toVersionItem = (v, canonicalId, extra = {}) => ({
    id: v.id,
    title: v.title,
    artist: v.artist,
    singers: v.singers,
    album: v.album,
    duration: v.duration,
    image: v.image,
    year: v.year,
    language: v.language || detectLanguage(v),
    playCount: Number(v.playCount) || 0,
    streamUrl: v.streamUrl,
    isPlayable: v.isPlayable !== false && Boolean(v.streamUrl),
    canonicalId,
    ...extra,
  });

  const grouped = groups.map((g) => {
    const sorted = [...g.songs].sort(compareVersions);
    const best = sorted[0];
    const otherVersions = sorted.slice(1).map((v) => toVersionItem(v, g.canonicalId));
    return {
      ...best,
      language: best.language || detectLanguage(best),
      canonicalId: g.canonicalId,
      isPlayable: best.isPlayable !== false && Boolean(best.streamUrl),
      otherVersions,
    };
  });

  // Cross-link dubs under the Tamil original's "Other versions" (when showing All) without merging canonical groups or replacing the original
  const dubIndicesToHide = new Set();
  if (langFilter === 'all' && grouped.length > 1) {
    const isDubPair = (a, b) => {
      if (!a || !b || a.language === b.language) return false;
      const sim = titleSimilarity(a, b);
      if (sim < 0.85) return false;
      const da = Number(a.duration) || 0;
      const db = Number(b.duration) || 0;
      if (da > 0 && db > 0 && Math.abs(da - db) > DURATION_TOLERANCE + 4) return false;
      return true;
    };
    for (const item of grouped) {
      if (item.language !== 'tamil') continue;
      for (let j = 0; j < grouped.length; j++) {
        const other = grouped[j];
        if (other === item || !isDubPair(item, other)) continue;
        if (!item.otherVersions.some((v) => v.id === other.id)) {
          item.otherVersions.push(toVersionItem(other, other.canonicalId, { isDub: true }));
        }
        dubIndicesToHide.add(j);
      }
    }
  }

  const visible = dubIndicesToHide.size > 0
    ? grouped.filter((_, idx) => !dubIndicesToHide.has(idx))
    : grouped;

  visible.sort((a, b) => {
    if (langFilter === 'all') {
      const aTamil = a.language === 'tamil' ? 1 : 0;
      const bTamil = b.language === 'tamil' ? 1 : 0;
      if (bTamil !== aTamil) return bTamil - aTamil;
    }
    return queryRelevanceScore(b, variants) - queryRelevanceScore(a, variants);
  });
  return visible;
}
