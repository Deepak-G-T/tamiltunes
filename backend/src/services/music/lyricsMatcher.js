/**
 * Confidence-based lyrics matching & Tamil transliteration normalizer.
 * Prevents displaying lyrics belonging to a different song just to avoid an empty screen.
 */

export const MIN_MATCH_SCORE = 0.58;

const NOISE_PATTERNS = [
  /\(\s*from\s+["'“”]?[^)"'“”]+["'“”]?\s*\)/gi,
  /\(\s*original\s+motion\s+picture\s+soundtrack\s*\)/gi,
  /\(\s*(?:tamil|telugu|malayalam|kannada|hindi|lyric(?:al)?\s+video|official\s+(?:video|audio|lyric\s+video)|audio|video|hd|4k|full\s+song|full\s+video|remastered(?:\s+\d{4})?|remix|lofi|lo-fi|slowed(?:\s*\+\s*reverb)?)\s*\)/gi,
  /\[\s*(?:official\s+(?:video|audio|lyric\s+video)|lyric(?:al)?\s+video|hd|4k|tamil|full\s+song)\s*\]/gi,
  /\s*[-–—|]\s*(?:single|ep|from\s+["'“”]?[^"'“”]+["'“”]?|official\s+(?:video|audio)|lyric\s+video)\s*$/gi,
  /\b(?:feat|ft)\.?\s+[^()[\]]+$/gi,
];

const MOVIE_EXTRACT_RE = /\(\s*from\s+["'“”]?([^)"'“”]+)["'“”]?\s*\)/i;

export function extractMovieHint(rawTitle) {
  if (typeof rawTitle !== 'string') return '';
  const m = rawTitle.match(MOVIE_EXTRACT_RE);
  return m ? m[1].trim() : '';
}

export function cleanLyricsTitle(rawTitle) {
  if (typeof rawTitle !== 'string') return '';
  let s = rawTitle.trim();
  for (const re of NOISE_PATTERNS) {
    s = s.replace(re, ' ');
  }
  return s.replace(/\s{2,}/g, ' ').trim();
}

export function normalizeText(str) {
  if (typeof str !== 'string') return '';
  return str
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Fold common Tamil-to-English transliteration spelling variations so
 * "Vaaranam Aayiram" ~ "Varanam Ayiram", "Kaadhal" ~ "Kadhal", "Azhagi" ~ "Alagi".
 */
export function normalizeTransliteration(str) {
  const base = normalizeText(str);
  if (!base) return '';
  return base
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/sh/g, 's')
    .replace(/ph/g, 'f')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/([a-z])\1+/g, '$1');
}

export function extractPrimaryArtist(rawArtist) {
  if (typeof rawArtist !== 'string') return '';
  const first = rawArtist.split(/[,;&/|]|\bfeat\.?\b|\bft\.?\b/i)[0] || '';
  return first.trim();
}

function tokenize(str) {
  return normalizeTransliteration(str)
    .split(/\s+/)
    .filter((t) => t.length >= 1);
}

export function tokenSimilarity(a, b) {
  const tokA = tokenize(a);
  const tokB = tokenize(b);
  if (tokA.length === 0 || tokB.length === 0) return 0;

  const setA = new Set(tokA);
  const setB = new Set(tokB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap += 1;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

function charBigramSimilarity(a, b) {
  const s1 = normalizeTransliteration(a).replace(/\s+/g, '');
  const s2 = normalizeTransliteration(b).replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const map = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = map.get(bg) || 0;
    if (count > 0) {
      matches += 1;
      map.set(bg, count - 1);
    }
  }
  return (2 * matches) / (s1.length + s2.length - 2);
}

export function titleSimilarity(a, b) {
  const na = normalizeTransliteration(cleanLyricsTitle(a));
  const nb = normalizeTransliteration(cleanLyricsTitle(b));
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  return Math.max(tokenSimilarity(na, nb), charBigramSimilarity(na, nb));
}

/**
 * Score a candidate lyrics record against the target track metadata.
 * Returns { score: 0..1, accepted: boolean, reasons: string[] }.
 */
export function scoreLyricsCandidate(target = {}, candidate = {}) {
  const reasons = [];
  const targetTitle = cleanLyricsTitle(target.title || '');
  const candidateTitle = cleanLyricsTitle(candidate.trackName || candidate.title || '');
  const tScore = titleSimilarity(targetTitle, candidateTitle);

  if (tScore < 0.65) {
    return { score: Number((tScore * 0.5).toFixed(3)), accepted: false, reasons: ['title_mismatch'] };
  }
  reasons.push(tScore >= 0.95 ? 'title_exact' : 'title_similar');

  let score = tScore * 0.60;

  // Artist check (up to 0.25)
  const targetArtists = String(target.artist || target.singers || '').trim();
  const targetPrimary = extractPrimaryArtist(targetArtists);
  const candArtist = String(candidate.artistName || candidate.artist || '').trim();
  if (targetPrimary && candArtist) {
    const aSim = Math.max(
      tokenSimilarity(targetPrimary, candArtist),
      tokenSimilarity(targetArtists, candArtist),
      normalizeTransliteration(candArtist).includes(normalizeTransliteration(targetPrimary)) ? 0.9 : 0
    );
    if (aSim >= 0.6) {
      score += 0.25 * Math.min(1, aSim);
      reasons.push('artist_match');
    } else if (aSim === 0) {
      score -= 0.18;
      reasons.push('artist_mismatch');
    }
  } else {
    score += 0.08; // neutral if target or candidate lacks artist metadata
  }

  // Album / Movie bonus (up to 0.08)
  const targetAlbum = cleanLyricsTitle(target.album || target.movie || extractMovieHint(target.title || ''));
  const candAlbum = cleanLyricsTitle(candidate.albumName || candidate.album || '');
  if (targetAlbum && candAlbum) {
    const albSim = titleSimilarity(targetAlbum, candAlbum);
    if (albSim >= 0.7) {
      score += 0.08;
      reasons.push('album_match');
    }
  }

  // Duration check (up to +0.12, heavy penalty if > 18s apart)
  const tDur = Number(target.duration);
  const cDur = Number(candidate.duration);
  if (Number.isFinite(tDur) && tDur > 20 && Number.isFinite(cDur) && cDur > 20 && !target.durationEstimated) {
    const diff = Math.abs(tDur - cDur);
    if (diff <= 2) {
      score += 0.12;
      reasons.push('duration_exact');
    } else if (diff <= 6) {
      score += 0.07;
      reasons.push('duration_close');
    } else if (diff <= 15) {
      score += 0.02;
    } else if (diff > 20) {
      score -= 0.30;
      reasons.push('duration_mismatch');
    }
  }

  // Slight preference for synced / enhanced lyrics among equally good matches
  if (candidate.syncedLyrics) score += 0.03;

  const clamped = Math.max(0, Math.min(1, Number(score.toFixed(3))));
  const accepted = clamped >= MIN_MATCH_SCORE && !reasons.includes('duration_mismatch');
  return { score: clamped, accepted, reasons };
}

/**
 * Pick the best verified lyrics candidate from a list.
 * Returns null if no candidate meets the confidence threshold.
 */
export function selectBestLyricsCandidate(target, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let best = null;
  for (const cand of candidates) {
    const hasLyrics = Boolean((cand?.syncedLyrics && cand.syncedLyrics.trim()) || (cand?.plainLyrics && cand.plainLyrics.trim()));
    if (!hasLyrics) continue;
    const evaluation = scoreLyricsCandidate(target, cand);
    if (!evaluation.accepted) continue;
    if (!best || evaluation.score > best.evaluation.score) {
      best = { candidate: cand, evaluation };
    }
  }
  return best;
}
