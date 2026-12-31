/**
 * Shared search query normalizer, Tamil transliteration collapser, fuzzy matcher,
 * and candidate reranker used by both searchTracks and POST /api/import/match.
 *
 * Scoring invariant:
 * - Exact normalized title match ALWAYS scores strictly higher than a collapsed-
 *   transliteration match, which scores strictly higher than fuzzy/partial matches.
 * - Remix / slowed / cover / karaoke / reverb / lo-fi tracks are penalized unless
 *   the query explicitly asks for that variant.
 */

const FROM_CUE_RE = /\(\s*from\s+["']?[^)"']+["']?\s*\)|\[\s*from\s+["']?[^\]"']+["']?\s*\]|\s*-\s*from\s+["']?[^"']+["']?$/gi;
const VERSION_TAG_RE = /\b(remix|slowed|reverb(?:ed)?|cover|karaoke|lo-?fi|dj\s*mix|club\s*mix|mashup|dubstep|instrumental|unplugged|acoustic|live|reprise|8d)\b/gi;
const PENALIZED_VARIANT_RE = /\b(remix|slowed|reverb(?:ed)?|cover|karaoke|lo-?fi|dj\s*mix|club\s*mix|mashup|dubstep|8d)\b/i;

export const SCORE_WEIGHTS = {
  EXACT_TITLE: 100,
  COLLAPSED_TITLE: 82, // strictly below EXACT_TITLE so collapsed can NEVER beat exact
  TITLE_TOKEN_MAX: 65,
  ARTIST_MAX: 20,
  ALBUM_MAX: 10,
  POPULARITY_MAX: 5,
  VARIANT_PENALTY: 25,
};

export const DID_YOU_MEAN_THRESHOLD = 72;

export function normalizeQuery(input) {
  return String(input || '')
    .replace(/&quot;|&#039;|&amp;/g, ' ')
    .replace(FROM_CUE_RE, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Collapse common Tamil-to-English transliteration variants:
 * aa->a, ee->i, oo->u, th->t, zh->l, l/r->l (for loose phonetic matching),
 * kh->k, w->v, and consecutive duplicate letters.
 */
export function collapseTransliteration(input) {
  const base = normalizeQuery(input);
  if (!base) return '';
  return base
    .split(' ')
    .map((tok) =>
      tok
        .replace(/aa/g, 'a')
        .replace(/ee/g, 'i')
        .replace(/oo/g, 'u')
        .replace(/th/g, 't')
        .replace(/kh/g, 'k')
        .replace(/zh/g, 'l')
        .replace(/w/g, 'v')
        .replace(/[lr]/g, 'l')
        .replace(/(.)\1+/g, '$1')
    )
    .join(' ')
    .trim();
}

export function tokenize(input) {
  const norm = normalizeQuery(input);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

/**
 * Jaro-Winkler similarity in [0, 1].
 */
export function jaroWinkler(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (!s1 && !s2) return 1;
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;

  const len1 = s1.length;
  const len2 = s2.length;
  const matchDistance = Math.max(0, Math.floor(Math.max(len1, len2) / 2) - 1);

  const s1Matches = new Array(len1).fill(false);
  const s2Matches = new Array(len2).fill(false);

  let matches = 0;
  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, len2);
    for (let j = start; j < end; j++) {
      if (s2Matches[j]) continue;
      if (s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let t = 0;
  let k = 0;
  for (let i = 0; i < len1; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) t++;
    k++;
  }
  t /= 2;

  const jaro = (matches / len1 + matches / len2 + (matches - t) / matches) / 3;
  let prefix = 0;
  const maxPrefix = Math.min(4, len1, len2);
  for (let i = 0; i < maxPrefix; i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function extractRequestedVariants(query) {
  const matches = String(query || '').toLowerCase().match(VERSION_TAG_RE) || [];
  return new Set(matches.map((m) => m.replace(/\s+/g, '')));
}

export function isExactTitleMatch(query, title) {
  const nq = normalizeQuery(query);
  const nt = normalizeQuery(title);
  return Boolean(nq && nt && nq === nt);
}

function tokenCoverageScore(queryTokens, targetTokens) {
  if (queryTokens.length === 0 || targetTokens.length === 0) return 0;
  let sum = 0;
  for (const qt of queryTokens) {
    let best = 0;
    for (const tt of targetTokens) {
      if (qt === tt) {
        best = 1;
        break;
      }
      const sim = jaroWinkler(qt, tt);
      if (sim > best) best = sim;
    }
    sum += best >= 0.72 ? best : 0;
  }
  return sum / queryTokens.length;
}

function popularityBonus(song) {
  const raw = Number(song?.playCount ?? song?.play_count ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  // log-scaled tiebreak capped at POPULARITY_MAX (5)
  return Math.min(SCORE_WEIGHTS.POPULARITY_MAX, Math.log10(raw + 1) * 0.8);
}

/**
 * Compute detailed match score for a song against a query (or structured {title, artist, album}).
 * Keeps exact-normalized title score and collapsed-transliteration title score strictly separate:
 * a collapsed match can NEVER exceed or equal an exact normalized title match.
 */
export function scoreCandidate(queryOrRow, song) {
  const isRow = queryOrRow && typeof queryOrRow === 'object';
  const rawTitleQuery = isRow ? queryOrRow.title : queryOrRow;
  const rawArtistQuery = isRow ? queryOrRow.artist : '';
  const rawAlbumQuery = isRow ? queryOrRow.album : '';

  const nqTitle = normalizeQuery(rawTitleQuery);
  const cqTitle = collapseTransliteration(rawTitleQuery);
  const ntTitle = normalizeQuery(song?.title);
  const ctTitle = collapseTransliteration(song?.title);

  const exactTitleMatch = Boolean(nqTitle && ntTitle && nqTitle === ntTitle);
  const collapsedTitleMatch = !exactTitleMatch && Boolean(cqTitle && ctTitle && cqTitle === ctTitle);

  let titleScore = 0;
  let matchTier = 'fuzzy';
  if (exactTitleMatch) {
    titleScore = SCORE_WEIGHTS.EXACT_TITLE;
    matchTier = 'exact';
  } else if (collapsedTitleMatch) {
    titleScore = SCORE_WEIGHTS.COLLAPSED_TITLE;
    matchTier = 'collapsed';
  } else if (nqTitle && ntTitle) {
    const qTokens = nqTitle.split(' ').filter(Boolean);
    const tTokens = ntTitle.split(' ').filter(Boolean);
    const cqTokens = cqTitle.split(' ').filter(Boolean);
    const ctTokens = ctTitle.split(' ').filter(Boolean);

    const exactCov = tokenCoverageScore(qTokens, tTokens);
    const collapsedCov = tokenCoverageScore(cqTokens, ctTokens) * 0.9; // strictly discounted vs exact
    const bestCov = Math.max(exactCov, collapsedCov);
    titleScore = bestCov * SCORE_WEIGHTS.TITLE_TOKEN_MAX;
    if (ntTitle.includes(nqTitle)) {
      titleScore = Math.max(titleScore, SCORE_WEIGHTS.TITLE_TOKEN_MAX * 0.96);
    }
    if (exactCov >= collapsedCov && exactCov > 0) matchTier = 'partial_exact';
    else if (collapsedCov > 0) matchTier = 'partial_collapsed';
  }

  // Artist score
  const artistText = [song?.artist, song?.singers].filter(Boolean).join(' ');
  const artistTargetTokens = tokenize(artistText);
  const artistQueryTokens = tokenize(rawArtistQuery || rawTitleQuery);
  let artistScore = 0;
  if (rawArtistQuery) {
    const exactArtist = tokenCoverageScore(tokenize(rawArtistQuery), artistTargetTokens);
    const collapsedArtist = tokenCoverageScore(
      collapseTransliteration(rawArtistQuery).split(' ').filter(Boolean),
      collapseTransliteration(artistText).split(' ').filter(Boolean)
    ) * 0.9;
    artistScore = Math.max(exactArtist, collapsedArtist) * SCORE_WEIGHTS.ARTIST_MAX;
  } else if (artistQueryTokens.length > 0 && artistTargetTokens.length > 0) {
    artistScore = tokenCoverageScore(artistQueryTokens, artistTargetTokens) * (SCORE_WEIGHTS.ARTIST_MAX * 0.5);
  }

  // Film / album score
  const albumText = [song?.filmName, song?.albumDisplay, song?.album].filter(Boolean).join(' ');
  const albumQuery = rawAlbumQuery || rawTitleQuery;
  let albumScore = 0;
  if (albumText && albumQuery) {
    const aqTokens = tokenize(albumQuery);
    const atTokens = tokenize(albumText);
    const cov = tokenCoverageScore(aqTokens, atTokens);
    albumScore = cov * (rawAlbumQuery ? SCORE_WEIGHTS.ALBUM_MAX : SCORE_WEIGHTS.ALBUM_MAX * 0.5);
  }

  // Version penalty (unless query explicitly asked for that variant)
  const requestedVariants = extractRequestedVariants(isRow ? `${rawTitleQuery || ''} ${rawAlbumQuery || ''}` : rawTitleQuery);
  const trackText = `${song?.title || ''} ${song?.album || ''}`.toLowerCase();
  const trackHasPenalized = PENALIZED_VARIANT_RE.test(trackText);
  let variantPenalty = 0;
  if (trackHasPenalized) {
    const matchedTag = (trackText.match(PENALIZED_VARIANT_RE) || [])[1]?.replace(/\s+/g, '') || '';
    if (!requestedVariants.has(matchedTag) && requestedVariants.size === 0) {
      variantPenalty = SCORE_WEIGHTS.VARIANT_PENALTY;
    }
  }

  const popBonus = popularityBonus(song);
  const score = Number((titleScore + artistScore + albumScore + popBonus - variantPenalty).toFixed(4));

  return {
    score,
    matchTier,
    exactTitleMatch,
    collapsedTitleMatch,
    titleScore: Number(titleScore.toFixed(4)),
    artistScore: Number(artistScore.toFixed(4)),
    albumScore: Number(albumScore.toFixed(4)),
    popularityBonus: Number(popBonus.toFixed(4)),
    variantPenalty,
  };
}

export function rerankSongs(query, songs = []) {
  return songs
    .map((song, idx) => ({ song, idx, details: scoreCandidate(query, song) }))
    .sort((a, b) => {
      // Hard invariant: exact normalized title match always outranks collapsed transliteration match
      if (a.details.exactTitleMatch !== b.details.exactTitleMatch) {
        return a.details.exactTitleMatch ? -1 : 1;
      }
      if (b.details.score !== a.details.score) return b.details.score - a.details.score;
      return a.idx - b.idx;
    })
    .map(({ song, details }) => ({ song, ...details }));
}

export function suggestDidYouMean(query, scored = []) {
  if (!Array.isArray(scored) || scored.length === 0) return null;
  const top = scored[0];
  if (top.score >= DID_YOU_MEAN_THRESHOLD) return null;
  const nq = normalizeQuery(query);
  const nt = normalizeQuery(top.song?.title);
  if (!nq || !nt || nq === nt) return null;
  const sim = jaroWinkler(collapseTransliteration(nq), collapseTransliteration(nt));
  if (sim < 0.55) return null;
  return top.song.title;
}
