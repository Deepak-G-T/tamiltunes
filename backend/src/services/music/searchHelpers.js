import {
  transliterateTamil,
  phoneticText,
  titleSimilarity,
  clusterSongs,
  compareVersions,
  isCompilation,
} from '../related/identity.js';

const TAMIL_SCRIPT_RE = /[\u0b80-\u0bff]/;
const FILLER_SUFFIX_RE = /\s+\b(?:song|songs|mp3|audio|video|lyrics)\b$/i;
const DROP_LANGS = new Set(['telugu', 'hindi', 'kannada', 'malayalam']);
const DROP_TITLE_TAG_RE = /\[(telugu|hindi|kannada|malayalam)\]/i;

/**
 * Generates up to 3 search query variants:
 *  1) Original trimmed query
 *  2) Tamil->Latin transliteration (or filler-stripped / Tanglish-normalized form)
 *  3) Alternate Tanglish spelling (e.g. t<->d or space-collapsed)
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

  if (TAMIL_SCRIPT_RE.test(raw)) {
    const latin = transliterateTamil(raw);
    const phon = phoneticText(latin);
    if (phon) push(phon);
    // Tamil script transliterates intervocalic ட as 't' and க as 'k', while Tanglish often uses 'd' and 'g'
    if (phon && phon.includes('t')) {
      push(phon.replace(/t/g, 'd'));
    }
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
 * Deduplicates by provider id first, groups canonical duplicates without dropping any song,
 * attaches `otherVersions` to each group's best version, and ranks by phonetic relevance.
 */
export function groupSearchResults(songs, query) {
  const byId = new Map();
  for (const s of songs || []) {
    if (s && s.id && !byId.has(s.id)) {
      byId.set(s.id, s);
    }
  }
  const deduped = [...byId.values()];
  if (deduped.length === 0) return [];

  const variants = buildSearchQueryVariants(query);
  const { groups } = clusterSongs(deduped);

  const grouped = groups.map((g) => {
    const sorted = [...g.songs].sort(compareVersions);
    const best = sorted[0];
    const otherVersions = sorted.slice(1).map((v) => ({
      id: v.id,
      title: v.title,
      artist: v.artist,
      singers: v.singers,
      album: v.album,
      duration: v.duration,
      image: v.image,
      year: v.year,
      playCount: Number(v.playCount) || 0,
      streamUrl: v.streamUrl,
      isPlayable: v.isPlayable !== false && Boolean(v.streamUrl),
      canonicalId: g.canonicalId,
    }));
    return {
      ...best,
      canonicalId: g.canonicalId,
      isPlayable: best.isPlayable !== false && Boolean(best.streamUrl),
      otherVersions,
    };
  });

  grouped.sort((a, b) => queryRelevanceScore(b, variants) - queryRelevanceScore(a, variants));
  return grouped;
}
