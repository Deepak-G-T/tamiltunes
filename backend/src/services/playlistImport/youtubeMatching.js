/**
 * YouTube / YouTube Music playlist track metadata parser and conservative matcher.
 * Isolates YouTube-specific title, channel, movie, and Tanglish normalization rules
 * from general radio/queue/playback identity logic.
 */

import { titleSimilarity, isCompilation, movieOf, compareVersions, isSameSong, isDerivativeRelease, pickBest } from '../related/identity.js';
import { checkArtistOverlap, HIGH_CONFIDENCE_THRESHOLD, UNCERTAIN_THRESHOLD } from './matcher.js';

const YOUTUBE_HOST_RE = /(?:^|\.)(?:music\.)?youtube\.com$|^youtu\.be$/i;

const DERIVATIVE_RE = /\b(?:remix|lo-?fi|slowed|reverb|sped\s*up|unplugged|acoustic|karaoke|instrumental|8d|mashup|cover|reprise|live|ringtone)\b/i;

const LABEL_EXACT_SET = new Set([
  'sonymusicsouthvevo',
  'sony music south',
  'sony music india',
  'sony music',
  'think music india',
  'think music',
  'sun tv',
  'sun music',
  'sun pictures',
  't series',
  't-series',
  't series tamil',
  't-series tamil',
  'aditya music',
  'aditya music tamil',
  'saregama tamil',
  'saregama music',
  'saregama',
  'lahari music',
  'divo music',
  'divo',
  'muzik247',
  'muzik 247',
  'zee music south',
  'zee music company',
  'zee music',
  'tips official',
  'tips tamil',
  'yrf',
  'junglee music',
  'junglee music tamil',
  'star music india',
  'eros now south',
  'eros now',
  'wunderbar studios',
  '2d entertainment',
  'lyca productions',
  'kjr studios',
  'red giant movies',
  'sathya jyothi films',
  'ags entertainment',
  'raaj kamal films international',
  'madras talkies',
  'ayngaran',
  'ap international',
  'aananda audio',
  'mango music',
  'trendmusic',
  'trend music',
  'vel records',
  'onerecord',
]);

const LABEL_PATTERN_RE = /(?:vevo$|\b(?:records|entertainment|studios|films|productions|tv|media|audios?|music\s*(?:india|south|tamil|telugu|malayalam|kannada|company|label)|pictures|channel|jukebox)\b)/i;

const VIDEO_NOISE_TAG_RE = /\b(?:official\s+(?:music\s+|lyric(?:al)?\s+|video\s+|audio\s+)?(?:video|audio|song|teaser|promo|trailer)|(?:full\s+)?(?:video|audio|lyric(?:al)?)\s+song|lyric(?:al)?\s+video|tamil\s+lyric(?:al)?\s+video|tamil\s+video\s+song|full\s+video|with\s+lyrics|lyrical|lyrics|4k\s*(?:video|uhd)?|hd\s*(?:video|audio)?|1080p|720p|hq|jukebox|promo|teaser|trailer|status\s+video)\b/gi;

const PURE_VIDEO_TAG_RE = /^(?:(?:official|full|tamil|telugu|hindi|malayalam|kannada|new|latest|hd|4k|1080p|hq|video|audio|lyric(?:al)?|song|with\s+lyrics|promo|teaser|trailer)\s*)+$/i;

const LANGUAGE_TAG_RE = /\b(?:tamil|telugu|hindi|malayalam|kannada)\b/gi;
const EXPLICIT_LANG_MARKER_RE = /(?:^|[\s\-|:(\[])(tamil|telugu|hindi|malayalam|kannada)(?=\s*(?:lyric(?:al)?|video|audio|song|version|dub(?:bed)?|ost|soundtrack|hits|mix|\)|\]|$|[-|:]))/gi;
const TITLE_TRACK_RE = /\btitle\s*(?:track|song)\b/i;
const TAMIL_COMPOUND_SUFFIX_RE = /^([a-z]{3,}?)(murugan|raja|rani|velan|singam|thambi|annan|pandi|pandiyan|kumar|nathan|selvan|sundaram|veeran|nayagan|swamy|samy|muthu|chella|kanmani|thangam)$/i;

function splitTamilCompound(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  // CamelCase split first
  const camel = s.replace(/([a-z])([A-Z])/g, '$1 $2');
  if (camel !== s) return camel;
  if (!s.includes(' ')) {
    const m = s.match(TAMIL_COMPOUND_SUFFIX_RE);
    if (m) return `${m[1]} ${m[2]}`;
  }
  return '';
}

function normalizeImportMovie(raw) {
  const baseMovie = movieOf({ album: raw });
  if (!baseMovie) return '';
  return baseMovie
    .replace(/\b(?:tamil|kollywood)\s*(?:soundtrack|version|album)?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extracts explicit language evidence without treating artist names or unrelated words as languages. */
export function extractExplicitLanguage(item = {}) {
  const direct = String(item.language || '').trim().toLowerCase();
  if (/^(tamil|telugu|hindi|malayalam|kannada|english|punjabi|marathi|bengali)$/.test(direct)) {
    return direct;
  }
  const fields = [item.rawTitle, item.title, item.album, item.movie];
  const found = new Set();
  for (const field of fields) {
    const str = String(field || '');
    if (!str) continue;
    EXPLICIT_LANG_MARKER_RE.lastIndex = 0;
    let m;
    while ((m = EXPLICIT_LANG_MARKER_RE.exec(str)) !== null) {
      found.add(m[1].toLowerCase());
    }
  }
  return found.size === 1 ? [...found][0] : '';
}

/** Returns true when both items carry explicit conflicting language evidence. */
export function hasExplicitLanguageConflict(a, b) {
  const la = extractExplicitLanguage(a);
  const lb = extractExplicitLanguage(b);
  return Boolean(la && lb && la !== lb);
}

const ROMAN_SEQUEL_MAP = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };

function extractSequelTokens(normMovie) {
  const tokens = String(normMovie || '').split(/\s+/).filter(Boolean);
  const out = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx];
    if (/^\d+$/.test(t)) {
      out.push(t);
    } else if (tokens.length > 1 && ROMAN_SEQUEL_MAP[t]) {
      out.push(ROMAN_SEQUEL_MAP[t]);
    }
  }
  return out.join('|');
}

/**
 * Conservative movie compatibility check.
 * Preserves sequel numbers/Roman numerals, prevents substring false positives (Rajinimurugan vs Rajinimurugan 2),
 * and supports safe spacing/Tanglish variants (Rajinimurugan vs Rajini Murugan).
 */
export function areMoviesCompatible(rawA, rawB) {
  const a = normalizeImportMovie(rawA);
  const b = normalizeImportMovie(rawB);
  if (!a || !b) return false;
  if (extractSequelTokens(a) !== extractSequelTokens(b)) return false;
  if (a === b) return true;
  if (a.length <= 2 || b.length <= 2) return false;
  const compactA = a.replace(/\s+/g, '');
  const compactB = b.replace(/\s+/g, '');
  if (compactA === compactB) return true;
  return tanglishTitleSimilarity(a, b) >= 0.90;
}

/** Returns true if a track or URL originates from YouTube or YouTube Music. */
export function isYouTubeTrack(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.provider === 'youtube' || item.provider === 'youtube-music' || item.isYouTube) return true;
  if (item.channel) return true;
  const rawUrl = item.sourceUrl || item.url || '';
  if (!rawUrl) return false;
  try {
    const u = new URL(String(rawUrl));
    return YOUTUBE_HOST_RE.test(u.hostname);
  } catch {
    return /youtube\.com|youtu\.be/i.test(String(rawUrl));
  }
}

/** Returns true if the YouTube channel name is a record label, TV network, studio, or generic uploader. */
export function isEntertainmentOrLabelChannel(channel) {
  const raw = String(channel || '').trim();
  if (!raw) return false;
  if (/\s*-\s*topic$/i.test(raw)) return false;
  const norm = raw.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return false;
  if (LABEL_EXACT_SET.has(norm) || LABEL_EXACT_SET.has(norm.replace(/\s+/g, ''))) {
    return true;
  }
  return LABEL_PATTERN_RE.test(raw);
}

/** Extracts a reliable artist from a YouTube channel only when it is an Artist - Topic channel. */
export function extractArtistFromChannel(channel) {
  const raw = String(channel || '').trim();
  if (!raw) return '';
  const topicMatch = raw.match(/^(.+?)\s*-\s*topic$/i);
  if (topicMatch) {
    const candidate = topicMatch[1].trim();
    return isEntertainmentOrLabelChannel(candidate) ? '' : candidate;
  }
  return '';
}

function stripNoiseTags(text) {
  return String(text || '')
    .replace(/#\S+/g, ' ')
    .replace(/\[[^\]]*\]/g, (m) => (DERIVATIVE_RE.test(m) ? ` ${m.slice(1, -1)} ` : ' '))
    .replace(/\(([^)]*)\)/g, (m, inner) => {
      if (/\bfrom\b/i.test(inner)) return m;
      if (DERIVATIVE_RE.test(inner)) return ` ${inner} `;
      if (VIDEO_NOISE_TAG_RE.test(inner) || PURE_VIDEO_TAG_RE.test(inner.trim())) return ' ';
      return ` ${inner} `;
    })
    .replace(VIDEO_NOISE_TAG_RE, ' ')
    .replace(/\.{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTrailingLanguageOrNoise(text) {
  return String(text || '')
    .replace(/\s*[-|:]\s*(?:official|full|lyric(?:al)?|video|audio|hd|4k).*$/i, '')
    .replace(/\s+(?:(?:tamil|telugu|hindi|malayalam|kannada|official|full)\s+)+(?:video|audio|song|lyrical|lyrics)\s*$/i, '')
    .replace(/\s+(?:video|audio|lyrical|lyrics)\s*$/i, '')
    .replace(/\s+(?:tamil|telugu|hindi|malayalam|kannada)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a YouTube / YouTube Music video title and channel into structured song metadata.
 * Preserves original rawTitle while producing clean title, alternateTitle, extractedMovie, and reliable artist.
 */
export function parseYouTubeTrackMetadata(track = {}) {
  const rawTitle = String(track.rawTitle || track.title || '').trim();
  const channel = String(track.channel || '').trim();
  const inputArtist = String(track.artist || '').trim();
  const inputAlbum = String(track.album || track.movie || '').trim();

  // Determine reliable artist: never trust record-label/TV channels passed as artist
  let artist = '';
  const topicArtist = extractArtistFromChannel(channel || inputArtist);
  if (topicArtist) {
    artist = topicArtist;
  } else if (inputArtist && !isEntertainmentOrLabelChannel(inputArtist) && inputArtist !== channel) {
    artist = inputArtist;
  }

  // Extract explicit "From <Movie>" first
  let extractedMovie = inputAlbum;
  let working = rawTitle;
  const fromMatch = working.match(/[(-]\s*from\s+["'“]?([^)"'”|]+)["'”]?\)?/i);
  if (fromMatch && fromMatch[1]) {
    if (!extractedMovie) extractedMovie = fromMatch[1].trim();
    working = working.replace(fromMatch[0], ' ').trim();
  }

  // Split by pipe `|` into primary title expression and trailing context segments
  const pipeParts = working.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  const primarySegment = pipeParts[0] || working;
  const trailingSegments = pipeParts.slice(1);

  // Analyze dash-separated primary segment FIRST: e.g.
  // "Paiya - Thuli Thuli Video" -> movie="Paiya", title="Thuli Thuli"
  // "Mersal - Aalaporan Thamizhan Tamil Lyric Video" -> movie="Mersal", title="Aalaporan Thamizhan"
  // "Arabic Kuthu - Official Video" -> title="Arabic Kuthu"
  // "Thuli Thuli (Official Video)" -> title="Thuli Thuli"
  let parsedTitle = '';
  let alternateTitle = '';
  let isTitleTrack = false;

  const dashParts = primarySegment.split(/\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (dashParts.length >= 2) {
    const leftRaw = dashParts[0];
    const rightRaw = dashParts.slice(1).join(' - ');
    const rightHasVideoTag = VIDEO_NOISE_TAG_RE.test(rightRaw) || /\b(?:video|lyric|lyrical|audio|song)\b/i.test(rightRaw);
    VIDEO_NOISE_TAG_RE.lastIndex = 0;

    const leftClean = stripTrailingLanguageOrNoise(stripNoiseTags(leftRaw));
    const rightClean = stripTrailingLanguageOrNoise(stripNoiseTags(rightRaw));

    if (TITLE_TRACK_RE.test(rightRaw) && leftClean) {
      // Explicit "Movie - Title Track" / "Movie - Title Song"
      isTitleTrack = true;
      parsedTitle = leftClean;
      if (!extractedMovie) extractedMovie = leftClean;
    } else if (!rightClean || PURE_VIDEO_TAG_RE.test(rightRaw.trim())) {
      // "Arabic Kuthu - Official Video" -> left is song title
      parsedTitle = leftClean;
    } else if (rightHasVideoTag && leftClean && rightClean) {
      // "Paiya - Thuli Thuli Video" or "Mersal - Aalaporan Thamizhan Tamil Lyric Video"
      // Left is movie/context, right (stripped of Video/Lyric Video) is song title.
      // Never put the movie name into alternateTitle so a movie name is never matched as a song title.
      parsedTitle = rightClean;
      if (!extractedMovie) extractedMovie = leftClean;
    } else if (leftClean && rightClean) {
      // Ambiguous "A - B": keep left as primary, right as alternate candidate
      parsedTitle = leftClean;
      alternateTitle = rightClean;
    } else {
      parsedTitle = leftClean || rightClean;
    }
  } else {
    const singleClean = stripTrailingLanguageOrNoise(stripNoiseTags(primarySegment));
    if (TITLE_TRACK_RE.test(primarySegment)) {
      const withoutTitleTrack = singleClean.replace(TITLE_TRACK_RE, '').replace(/[-|:\s]+$/, '').trim();
      if (withoutTitleTrack) {
        isTitleTrack = true;
        parsedTitle = withoutTitleTrack;
        if (!extractedMovie) extractedMovie = withoutTitleTrack;
      } else {
        parsedTitle = singleClean;
      }
    } else {
      parsedTitle = singleClean;
    }
  }

  // Extract movie candidate from trailing pipe segments if not already known
  if (!extractedMovie && trailingSegments.length > 0) {
    for (const seg of trailingSegments) {
      if (seg.includes(',')) continue;
      const cleanedSeg = stripNoiseTags(seg).replace(LANGUAGE_TAG_RE, '').trim();
      if (
        cleanedSeg &&
        cleanedSeg.length >= 2 &&
        cleanedSeg.length <= 50 &&
        !PURE_VIDEO_TAG_RE.test(cleanedSeg) &&
        !isEntertainmentOrLabelChannel(cleanedSeg)
      ) {
        extractedMovie = cleanedSeg;
        break;
      }
    }
  }

  if (!parsedTitle) {
    parsedTitle = stripNoiseTags(rawTitle) || rawTitle;
  }

  // Avoid keeping alternateTitle if it is identical to parsedTitle or extractedMovie
  if (alternateTitle && alternateTitle.toLowerCase() === parsedTitle.toLowerCase()) {
    alternateTitle = '';
  }

  const sourceLanguage = extractExplicitLanguage({ rawTitle, title: rawTitle, album: inputAlbum, language: track.language });

  return {
    ...track,
    rawTitle,
    title: parsedTitle,
    alternateTitle,
    artist,
    album: extractedMovie,
    movie: extractedMovie,
    channel,
    language: sourceLanguage,
    isTitleTrack,
    isYouTube: true,
  };
}

/**
 * Normalizes Tanglish / Tamil phonetic spelling variations for comparison.
 * Handles Paiya/Paiyaa, Aalaporan/Aalaporaan, Thuli/Thulli, Mazhaida/Mazhai Da.
 */
export function normalizeTanglish(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2019\u2018`\u00b4']/g, '')
    .replace(/[^a-z0-9\u0b80-\u0bff\s]/g, ' ')
    .replace(/\bfrom\b.*$/, '')
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/ii+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/uu+/g, 'u')
    .replace(/ae/g, 'e')
    .replace(/ai/g, 'ay')
    .replace(/au/g, 'ov')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function tanglishTitleSimilarity(a, b) {
  const baseSim = titleSimilarity({ title: a }, { title: b });
  const na = normalizeTanglish(a);
  const nb = normalizeTanglish(b);
  if (!na || !nb) return baseSim;
  if (na === nb) return 1.0;

  const ca = na.replace(/\s+/g, '');
  const cb = nb.replace(/\s+/g, '');
  if (ca && cb && ca === cb) return 0.98;

  // Normalized token overlap / Levenshtein via identity titleSimilarity on normalized forms
  const normSim = titleSimilarity({ title: na }, { title: nb });
  const compactSim = titleSimilarity({ title: ca }, { title: cb });
  return Math.max(baseSim, normSim, compactSim);
}

/** Scores a catalog candidate against a parsed YouTube track conservatively. */
export function scoreYouTubeCandidate(parsedTrack, candidate) {
  if (!parsedTrack || !candidate || !candidate.title) return 0;
  if (candidate.isPlayable === false || candidate.isHidden || candidate.deletedAt) return 0;

  const primaryTitle = parsedTrack.title || '';
  const altTitle = parsedTrack.alternateTitle || '';
  const simPrimary = primaryTitle ? tanglishTitleSimilarity(primaryTitle, candidate.title) : 0;
  const simAlt = altTitle ? tanglishTitleSimilarity(altTitle, candidate.title) : 0;
  const titleSim = Math.max(simPrimary, simAlt);

  // Explicit language conflict check (F-07): never auto-match a conflicting dub
  const sourceLang = parsedTrack.language || extractExplicitLanguage(parsedTrack);
  const candLang = extractExplicitLanguage(candidate);
  if (sourceLang && candLang && sourceLang !== candLang) {
    return 0.25;
  }

  // Never match a catalog song whose title is just the extracted movie name
  // when the parsed song title itself does not match (unless explicitly a Title Track).
  if (
    !parsedTrack.isTitleTrack &&
    parsedTrack.movie &&
    simPrimary < 0.72 &&
    tanglishTitleSimilarity(parsedTrack.movie, candidate.title) >= 0.85
  ) {
    return 0.20;
  }

  // Never match a different song even if from the same movie or channel
  if (titleSim < 0.72) {
    return Math.round(Math.min(0.35, titleSim) * 100) / 100;
  }

  let rawScore = titleSim;

  const hasArtist = Boolean(parsedTrack.artist && parsedTrack.artist.trim());
  const artistMatched = hasArtist && checkArtistOverlap(parsedTrack.artist, candidate);
  if (hasArtist) {
    rawScore += artistMatched ? 0.14 : -0.25;
  }

  const inMovieRaw = parsedTrack.movie || parsedTrack.album || '';
  const candAlbumRaw = candidate.album || candidate.movie || '';
  const inMovie = normalizeImportMovie(inMovieRaw);
  const candMovie = normalizeImportMovie(candAlbumRaw);

  let movieMatched = false;
  if (inMovie && candMovie) {
    movieMatched = areMoviesCompatible(inMovieRaw, candAlbumRaw);
    const sequelConflict = extractSequelTokens(inMovie) !== extractSequelTokens(candMovie);
    if (sequelConflict) {
      // Explicit sequel/number conflict (F-08): never auto-match
      return 0.30;
    }
    rawScore += movieMatched ? 0.14 : -0.35;
  }

  if (isCompilation(candidate) && !movieMatched) {
    rawScore -= 0.18;
  }

  const inDur = Number(parsedTrack.duration || 0);
  const candDur = Number(candidate.duration || 0);
  if (inDur > 0 && candDur > 0) {
    const diff = Math.abs(inDur - candDur);
    if (diff <= 6) rawScore += 0.08;
    else if (diff > 25) rawScore -= 0.35;
  }

  const queryAskedForDerivative = DERIVATIVE_RE.test(parsedTrack.rawTitle || parsedTrack.title || '');
  const candIsDerivative = DERIVATIVE_RE.test(`${candidate.title || ''} ${candidate.album || ''}`);
  if (!queryAskedForDerivative && candIsDerivative) {
    rawScore -= 0.35;
  }

  // Without reliable artist OR movie confirmation, cap below high confidence so weak matches require review
  const hasCorroboration = artistMatched || movieMatched;
  const maxCap = hasCorroboration ? 1.0 : 0.78;
  const finalScore = Math.max(0, Math.min(maxCap, rawScore));
  return Math.round(finalScore * 100) / 100;
}

/** Builds ordered, deduplicated search queries for multi-stage YouTube track matching. */
export function buildYouTubeSearchQueries(parsedTrack) {
  const queries = [];
  const seen = new Set();
  const push = (q) => {
    const trimmed = String(q || '').replace(/\s+/g, ' ').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(trimmed);
  };

  const title = parsedTrack.title || '';
  const movie = parsedTrack.movie || parsedTrack.album || '';
  const artist = parsedTrack.artist || '';

  if (parsedTrack.isTitleTrack && title) {
    push(title);
    const split = splitTamilCompound(title);
    if (split) push(split);
    push(`${title} Title Track`);
    if (split) push(`${split} Title Song`);
    return queries.slice(0, 4);
  }

  if (title && movie) push(`${title} ${movie}`);
  if (title && artist) push(`${title} ${artist}`);
  if (title) push(title);
  if (parsedTrack.alternateTitle && parsedTrack.alternateTitle !== title) {
    if (movie && movie.toLowerCase() !== parsedTrack.alternateTitle.toLowerCase()) {
      push(`${parsedTrack.alternateTitle} ${movie}`);
    }
    push(parsedTrack.alternateTitle);
  }
  const normTitle = normalizeTanglish(title);
  if (normTitle && normTitle !== title.toLowerCase()) {
    push(movie ? `${normTitle} ${normalizeTanglish(movie)}` : normTitle);
  }

  return queries;
}

function formatYouTubeCandidate(song, score) {
  const confidence = score >= HIGH_CONFIDENCE_THRESHOLD ? 'high' : score >= UNCERTAIN_THRESHOLD ? 'medium' : 'low';
  return {
    id: song.id,
    title: song.title,
    artist: song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : ''),
    album: song.album || song.movie || '',
    image: song.image || null,
    duration: song.duration || 0,
    canonicalId: song.canonicalId || song.id,
    provider: song.provider || song.source || 'jiosaavn',
    videoId: song.videoId || song.youtubeId || null,
    score,
    confidence,
  };
}

const VERSION_MARKER_RE = /\b(male|female|duet|solo|sad|happy|reprise|part\s*[12]|pt\.?\s*[12])\b/gi;

function extractVersionMarkers(song) {
  const text = `${song?.title || ''} ${song?.album || ''}`.toLowerCase();
  const matches = text.match(VERSION_MARKER_RE) || [];
  return [...new Set(matches.map((m) => m.replace(/\s+/g, ' ').trim()))].sort().join('|');
}

/**
 * Conservative recording identity check for playlist imports.
 * Prevents merging distinct songs from different movies, male/female versions,
 * or original vs derivative versions without altering global playback/radio identity.
 */
export function isSameImportRecording(a, b) {
  if (!a || !b) return false;
  if (a.id && a.id === b.id) return true;
  const la = extractExplicitLanguage(a);
  const lb = extractExplicitLanguage(b);
  if (la && lb && la !== lb) return false;
  if (isDerivativeRelease(a) !== isDerivativeRelease(b)) return false;

  const maMarkers = extractVersionMarkers(a);
  const mbMarkers = extractVersionMarkers(b);
  if (maMarkers !== mbMarkers) return false;

  const ma = normalizeImportMovie(a.album ?? a.movie ?? '');
  const mb = normalizeImportMovie(b.album ?? b.movie ?? '');
  if (ma && mb && !areMoviesCompatible(ma, mb) && !isCompilation(a) && !isCompilation(b)) {
    return false;
  }

  // If normalizeImportMovie matches (e.g., "I" vs "I - Tamil"), compare with normalized movie copies
  const aNorm = ma ? { ...a, album: ma } : a;
  const bNorm = mb ? { ...b, album: mb } : b;
  return isSameSong(aNorm, bNorm);
}

/** Conservative complete-linkage clustering for playlist import candidates and commits.
 * Prevents missing album metadata from transitively merging songs from different movies.
 */
export function clusterImportRecordings(songs) {
  const list = (songs || []).filter((s) => s && s.id);
  const parent = list.map((_, i) => i);
  const clusterMembers = list.map((s) => [s]);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const ri = find(i);
      const rj = find(j);
      if (ri === rj) continue;
      const compatible = clusterMembers[ri].every((a) =>
        clusterMembers[rj].every((b) => isSameImportRecording(a, b))
      );
      if (compatible) {
        parent[ri] = rj;
        clusterMembers[rj].push(...clusterMembers[ri]);
        clusterMembers[ri] = [];
      }
    }
  }
  const buckets = new Map();
  list.forEach((s, i) => {
    const r = find(i);
    if (!buckets.has(r)) buckets.set(r, []);
    buckets.get(r).push(s);
  });
  const canonicalOf = new Map();
  const deduped = [];
  const seen = new Set();
  for (const members of buckets.values()) {
    const best = pickBest(members);
    for (const m of members) canonicalOf.set(m.id, best.id);
  }
  for (const s of list) {
    const c = canonicalOf.get(s.id) || s.id;
    if (!seen.has(c)) {
      seen.add(c);
      deduped.push({ ...s, canonicalId: c });
    }
  }
  return { canonicalOf, deduped };
}

/**
 * Multi-stage conservative matcher for a single YouTube Music track.
 * Never auto-selects weak/uncertain suggestions (selected is null unless score >= HIGH_CONFIDENCE_THRESHOLD).
 */
export async function matchYouTubeTrack(item, searchFn, cache = new Map()) {
  const parsed = parseYouTubeTrackMetadata(item);
  const queries = buildYouTubeSearchQueries(parsed);

  if (queries.length === 0) {
    return { status: 'not_found', query: item, selected: null, candidates: [] };
  }

  const collected = [];
  const seenIds = new Set();
  const merge = (songs) => {
    for (const s of songs || []) {
      if (!s || s.isPlayable === false || s.isHidden || s.deletedAt) continue;
      if (s.id && seenIds.has(s.id)) continue;
      if (s.id) seenIds.add(s.id);
      collected.push(s);
    }
  };

  let hadError = false;
  for (const q of queries) {
    const cacheKey = `yt:${q.toLowerCase()}`;
    try {
      let promise = cache.get(cacheKey);
      if (!promise) {
        promise = Promise.resolve(searchFn(q)).then((raw) => (Array.isArray(raw) ? raw : (raw?.songs || [])));
        cache.set(cacheKey, promise);
      }
      const songs = await promise;
      merge(songs);
      if (collected.some((c) => scoreYouTubeCandidate(parsed, c) >= HIGH_CONFIDENCE_THRESHOLD)) {
        break;
      }
    } catch {
      hadError = true;
    }
  }

  if (collected.length === 0 && hadError) {
    return {
      status: 'error',
      query: item,
      error: "couldn't check - retry",
      selected: null,
      candidates: [],
    };
  }

  if (collected.length === 0) {
    return { status: 'not_found', query: item, selected: null, candidates: [] };
  }

  const { canonicalOf } = clusterImportRecordings(collected);
  const enriched = collected.map((s) => ({
    ...s,
    canonicalId: canonicalOf.get(s.id) || s.canonicalId || s.id,
  }));

  const scored = enriched
    .map((c) => ({ candidate: c, score: scoreYouTubeCandidate(parsed, c) }))
    .filter((x) => x.score >= UNCERTAIN_THRESHOLD)
    .sort((a, b) => (b.score - a.score) || compareVersions(a.candidate, b.candidate));

  if (scored.length === 0) {
    return { status: 'not_found', query: item, selected: null, candidates: [] };
  }

  const topCandidates = scored.slice(0, 3).map((x) => formatYouTubeCandidate(x.candidate, x.score));
  const best = topCandidates[0];
  const topScore = scored[0].score;
  const topTied = scored.filter((x) => Math.abs(x.score - topScore) < 1e-6);
  let hasAmbiguousTie = false;
  for (let i = 0; i < topTied.length && !hasAmbiguousTie; i++) {
    for (let j = i + 1; j < topTied.length; j++) {
      if (!isSameImportRecording(topTied[i].candidate, topTied[j].candidate)) {
        hasAmbiguousTie = true;
        break;
      }
    }
  }
  const isHighConfidence = !hasAmbiguousTie && best.score >= HIGH_CONFIDENCE_THRESHOLD;
  const reviewReason = isHighConfidence
    ? null
    : hasAmbiguousTie
      ? 'Multiple distinct recordings match this title — please choose one'
      : 'No movie or artist confirmation — please verify before importing';

  return {
    status: isHighConfidence ? 'matched' : 'uncertain',
    confidence: isHighConfidence ? best.confidence : 'medium',
    ambiguous: hasAmbiguousTie,
    reviewReason,
    query: item,
    // Never auto-select weak/uncertain or ambiguous tied suggestions for YouTube tracks
    selected: isHighConfidence ? best : null,
    candidates: topCandidates,
  };
}
