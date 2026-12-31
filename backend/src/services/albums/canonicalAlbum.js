/**
 * Canonical Film Album Resolver
 * Links Tamil songs to their original film OST album or marks them single/unverified/conflict.
 * Zero per-song hardcoding in rules; overrides live in data/albumOverrides.json (Step 2).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyItunesCrossCheck } from './itunesCrossCheck.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OVERRIDES_PATH = path.resolve(__dirname, '../../../data/albumOverrides.json');

export const ALBUM_RULE_VERSION = 1;
export const TRACKLIST_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_TRACKLIST_BATCH = 10;

const COMPILATION_RE = /\b(compilation|jukebox|best\s+of|greatest\s+hits|hits\s+of|tamil\s+hits|2\s*-?\s*in\s*-?\s*1|golden\s+classic|tribute|mashup|megamix|dj\s+mix|remix|edm\s+version|cover\s+version|instrumental\s+cover|unplugged|lo-?fi|slowed(?:\s+and\s+reverbed?)?|reverb(?:ed)?|karaoke|instrumental|vol\.?\s*\d+|volume\s+\d+|non-?stop|top\s+\d+|super\s*hits|bangers|mixtape|in\s+the\s+words\s+of|gym\s+blast|workout|fitness|cardio)\b/i;
const SOFT_ANTHOLOGY_RE = /\b(special|collection|evergreen|celebrating|setter|diaries|hits|beats|words\s+of|kondattam|vibration|all\s+about|love\s+notes|lullabies|songs|themes|classics)\b/i;
const ANTHOLOGY_THEME_RE = /^(?:this\s+is\s+|best\s+of\s+|hits\s+of\s+|all\s+about\s*:?\s*|celebrating\s+|in\s+the\s+words\s+of\s+)/i;
const CREATOR_ANTHOLOGY_RE = /\b(?:a\.?\s*r\.?\s*rahman|rahman|anirudh|ilaiyaraaja|yuvan|harris(?:\s+jayaraj)?|mani\s+ratnam|sujatha|dhanush|thalapathy\s+vijay|vijay|suriya|maddy|na\.?\s*muthukumar)\b/i;
const ANTHOLOGY_MOOD_PAIR_RE = /^[^-]+\s*&\s*[^-]+$/i;
const DUBBED_LANG_RE = /\b(hindi|telugu|malayalam|kannada|bengali|bhojpuri|marathi|punjabi|gujarati|dubbed)\b/i;
const ENGLISH_SOUNDTRACK_RE = /\benglish\s+(?:soundtrack|ost|motion\s+picture|version)\b/i;
const INDIE_CUE_RE = /\b(think\s+indie|indie\s+single|independent\s+single)\b/i;

const OFFICIAL_LABELS = new Set([
  'sony music',
  'sony music india',
  'sony music south',
  'think music',
  't-series',
  'lahari music',
  'saregama',
  'saregama tamil',
  'aditya music',
  'sun pictures',
  'wunderbar studios',
  'muzik 247',
  'dillywood',
  'divo',
  'ayngaran',
  'pyramid',
  'echo',
  'agi music',
  'five star audio',
  'star music',
]);

const trackListCache = new Map(); // albumId -> { tracks, expiresAt }
let overridesCache = null;

export function resetTrackListCacheForTests() {
  trackListCache.clear();
}

export function resetAlbumOverridesCacheForTests() {
  overridesCache = null;
}

export function loadAlbumOverrides(filePath = DEFAULT_OVERRIDES_PATH) {
  if (filePath === DEFAULT_OVERRIDES_PATH && overridesCache !== null) {
    return overridesCache;
  }
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    if (filePath === DEFAULT_OVERRIDES_PATH) overridesCache = list;
    return list;
  } catch {
    return [];
  }
}

export function findAlbumOverride(song, overrides = loadAlbumOverrides()) {
  if (!song || !Array.isArray(overrides) || overrides.length === 0) return null;
  const active = overrides.filter((o) => o && !o.example);
  if (active.length === 0) return null;
  if (song.id) {
    const byId = active.find((o) => o?.songId && o.songId === song.id);
    if (byId) return byId;
  }
  const sTitle = normalizeSongTitle(song.title);
  const sArtist = normalizeText(song.artist || song.singers);
  if (!sTitle) return null;
  return active.find((o) => {
    if (!o?.title) return false;
    if (normalizeSongTitle(o.title) !== sTitle) return false;
    if (!o.artist) return true;
    const oArtist = normalizeText(o.artist);
    return sArtist.includes(oArtist) || oArtist.includes(sArtist);
  }) || null;
}

/**
 * Fail-closed display fields for API and UI consumers.
 * Never falls back to raw provider album text when unverified or conflict.
 * Exposes filmName as albumDisplay for both "verified" and "verified_film".
 */
export function getAlbumDisplayFields(song, resolved = null) {
  const status = resolved?.status || song?.albumStatus || 'unverified';
  const filmOrAlbum = resolved?.filmName || resolved?.albumName || song?.filmName || null;
  const isVerifiedLike = status === 'verified' || status === 'verified_film';
  const albumDisplay = isVerifiedLike
    ? (filmOrAlbum || null)
    : (status === 'single' ? 'Single' : null);
  const albumArtwork = isVerifiedLike && resolved?.artwork
    ? resolved.artwork
    : (song?.image || null);
  return {
    albumDisplay,
    albumArtwork,
    albumStatus: status,
    canonicalAlbumId: resolved?.albumId ?? song?.canonicalAlbumId ?? null,
    filmName: isVerifiedLike ? filmOrAlbum : null,
  };
}

export function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/&amp;|&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSongTitle(title) {
  return String(title || '')
    .replace(/&quot;|&#039;|&amp;/g, ' ')
    .replace(/\(from\s+[^)]+\)/gi, '')
    .replace(/\[from\s+[^\]]+\]/gi, '')
    .replace(/\s*-\s*from\s+["']?[^"']+["']?$/gi, '')
    .replace(/\([^)]*(?:remix|lo-?fi|slowed|reverb|unplugged|acoustic|karaoke|instrumental|edm|version)[^)]*\)/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractFromFilmCue(title) {
  const s = String(title || '').replace(/''/g, '"');
  const m = s.match(/(?:\(|\[|\b)from\s+["']?([^)"'\]]+)["']?(?:\)|\])?/i);
  return m ? m[1].trim() : '';
}

/**
 * Normalize a film / OST album name:
 * strips trailing "- Single" / "- EP", song title before 'From "X"',
 * "(Tamil)", "(Original Motion Picture Soundtrack)", "From ...", "Vol. N", punctuation.
 * Tamil-language "(Tamil)" is stripped cleanly and NOT treated as dubbed.
 */
export function normalizeFilmName(name) {
  let s = String(name || '')
    .replace(/&quot;|&#039;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s*-\s*(?:single|ep)\s*$/gi, '');

  // If 'From "X"' is present anywhere (e.g. 'Badass (From "Leo") - Single'), use X as the film name
  const fromCue = extractFromFilmCue(s);
  if (fromCue) {
    s = fromCue;
  }

  s = s
    .replace(/\((?:tamil|original\s+(?:motion\s+picture\s+)?sound\s*track|ost|sound\s*track|deluxe|remastered|special\s+edition)\)/gi, ' ')
    .replace(/\[(?:tamil|original\s+(?:motion\s+picture\s+)?sound\s*track|ost|sound\s*track|slowed\s+and\s+reverbed?)\]/gi, ' ')
    .replace(/-\s*original\s+(?:motion\s+picture\s+)?sound\s*track\b/gi, ' ')
    .replace(/\boriginal\s+(?:motion\s+picture\s+)?sound\s*track\b/gi, ' ')
    .replace(/\bvol(?:ume)?\.?\s*\d+\b/gi, ' ')
    .replace(/\bfrom\s+["']?([^"']+)["']?/gi, '$1')
    .replace(/\s*-\s*(?:single|ep)\s*$/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

/** Loose transliteration key so "Vaaranam Aayiram" matches "Varanam Ayiram". */
export function looseTranslitKey(name) {
  const norm = normalizeFilmName(name);
  if (!norm) return '';
  return norm
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/ii+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/uu+/g, 'u')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/sh/g, 's')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/(.)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function filmNamesMatch(a, b) {
  const na = normalizeFilmName(a);
  const nb = normalizeFilmName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const la = looseTranslitKey(a);
  const lb = looseTranslitKey(b);
  return Boolean(la && lb && la === lb);
}

function parseYear(v) {
  if (v === null || v === undefined || v === '') return null;
  const m = String(v).match(/\b(19\d\d|20\d\d)\b/);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1900 && y <= 2100 ? y : null;
}

function isOfficialLabel(label) {
  const norm = normalizeText(label);
  if (!norm) return false;
  for (const official of OFFICIAL_LABELS) {
    if (norm === official || norm.includes(official)) return true;
  }
  return false;
}

function trackAppearsInAlbum(song, candidate) {
  const tracks = candidate?.tracks || candidate?.songs;
  if (!Array.isArray(tracks)) return { checked: false, found: true };
  // Prefer exact song ID match when track objects carry IDs
  const hasTrackIds = Boolean(song?.id) && tracks.some((t) => t && typeof t === 'object' && t.id);
  if (hasTrackIds) {
    return { checked: true, found: tracks.some((t) => t && typeof t === 'object' && String(t.id) === String(song.id)) };
  }
  const targetTitle = normalizeSongTitle(song?.title);
  if (!targetTitle) return { checked: true, found: false };

  const found = tracks.some((t) => {
    const tTitle = normalizeSongTitle(typeof t === 'string' ? t : t?.title || t?.name);
    if (!tTitle) return false;
    return tTitle === targetTitle;
  });
  return { checked: true, found };
}

export function hasMultiFilmTrackList(tracks) {
  if (!Array.isArray(tracks) || tracks.length < 2) return false;
  const films = new Set();
  for (const t of tracks) {
    if (!t || typeof t === 'string') {
      const cue = extractFromFilmCue(typeof t === 'string' ? t : '');
      const nf = normalizeFilmName(cue);
      if (nf) films.add(looseTranslitKey(nf));
      continue;
    }
    const cue = extractFromFilmCue(t.title || t.name || '');
    const raw = cue || t.filmName || t.album || '';
    const nf = normalizeFilmName(raw);
    if (nf && !COMPILATION_RE.test(raw)) {
      films.add(looseTranslitKey(nf));
    }
  }
  return films.size >= 2;
}

function hasCreatorNameInTitle(albumName, song = null) {
  const name = String(albumName || '');
  if (CREATOR_ANTHOLOGY_RE.test(name)) return true;
  if (!song) return false;
  const normAlbum = normalizeText(name);
  const peopleRaw = [song.composer, song.actor, song.director, song.singers, song.artist]
    .filter(Boolean)
    .flatMap((v) => String(v).split(/[,&/;]+/))
    .map((v) => normalizeText(v))
    .filter((v) => v.length >= 4);
  return peopleRaw.some((person) => normAlbum.includes(person));
}

export function isCompilationOrAnthology({ albumName = '', tracks = null, song = null, year = null, filmYear = null } = {}) {
  const name = String(albumName || '').trim();
  if (!name) return false;
  if (COMPILATION_RE.test(name) || ANTHOLOGY_THEME_RE.test(name)) return true;
  if (hasMultiFilmTrackList(tracks)) return true;

  const songCue = extractFromFilmCue(song?.title || '');
  const matchesCue = Boolean(songCue && filmNamesMatch(name, songCue));

  // Soft anthology tokens (special, collection, evergreen, celebrating, setter, diaries, hits, beats, ...)
  // NEVER reject on their own: require a second structural signal!
  if (SOFT_ANTHOLOGY_RE.test(name) && !matchesCue) {
    const albumYr = parseYear(year);
    const refYr = parseYear(filmYear) || parseYear(song?.year);
    const farLater = Boolean(albumYr && refYr && (albumYr - refYr) >= 5);
    const hasCreator = hasCreatorNameInTitle(name, song);
    if (farLater || hasCreator || hasMultiFilmTrackList(tracks)) {
      return true;
    }
  }

  // Mood/theme "&" pairs (e.g. "Mazhai & Kaadhal")
  if (ANTHOLOGY_MOOD_PAIR_RE.test(name) && !matchesCue) {
    if (/\b(?:kaadhal|mazhai|love|sad|melody|mass|rahman|harris|yuvan|anirudh|ilaiyaraaja)\b/i.test(name)) {
      return true;
    }
  }

  // Creator/actor name combined with separator or soft anthology signal
  if (hasCreatorNameInTitle(name, song) && !matchesCue) {
    if (/[-:]/.test(name) || SOFT_ANTHOLOGY_RE.test(name)) {
      return true;
    }
  }
  return false;
}

const SINGLE_RELEASE_TAG_RE = /(?:-\s*single\b|-\s*ep\b|\(\s*extended\s*\)|\b-\s*extended\b)/i;

/**
 * Returns true if the album is a single-release (must NEVER become the displayed album):
 * - normalized album name (without From/Tamil/Single/EP/Extended) equals normalized song title
 * - contains "- Single", "- EP", "(Extended)", or "- Extended"
 * - has a verified/loaded track list of 1-2 tracks
 */
export function isSingleReleaseAlbum(albumName, song = null, tracks = null) {
  const raw = String(albumName || '').trim();
  if (!raw) return false;
  if (SINGLE_RELEASE_TAG_RE.test(raw)) return true;
  if (Array.isArray(tracks) && tracks.length >= 1 && tracks.length <= 2) return true;

  if (song?.title) {
    const cleanAlb = String(raw)
      .replace(/&quot;|&#039;|&amp;/g, ' ')
      .replace(/\(\s*from\s+["']?[^)"']+["']?\s*\)|\[\s*from\s+["']?[^\]"']+["']?\s*\]/gi, ' ')
      .replace(/\(\s*tamil\s*\)/gi, ' ')
      .replace(/\(\s*extended\s*\)|\b-\s*extended\b/gi, ' ')
      .replace(/\s*-\s*(?:single|ep)\s*$/gi, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanTitle = normalizeSongTitle(song.title)
      .replace(/\(\s*tamil\s*\)/gi, ' ')
      .replace(/\bextended\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanAlb && cleanTitle && cleanAlb === cleanTitle) return true;
  }
  return false;
}

const TAMIL_SUFFIX_RE = /\(\s*tamil\s*\)/i;
const NON_TAMIL_ORIGINAL_LANG_RE = /^(?:hindi|telugu|malayalam|kannada|bengali|bhojpuri|marathi|punjabi|gujarati|english|urdu|odia|oriya)$/i;

export function classifyCandidateRejection(candidate, song = null) {
  const name = String(candidate?.albumName || candidate?.name || candidate?.album || '');
  const label = String(candidate?.label || '');
  const lang = String(candidate?.language || '').toLowerCase().trim();
  const origLang = String(candidate?.originalLanguage || candidate?.more_info?.original_language || '').toLowerCase().trim();
  const tracks = candidate?.tracks || candidate?.songs || null;
  const year = candidate?.year ?? null;

  if (COMPILATION_RE.test(name) || isCompilationOrAnthology({ albumName: name, tracks, song, year })) {
    return 'rejected_compilation';
  }
  if (DUBBED_LANG_RE.test(name)) return 'rejected_dubbed_language';
  if (TAMIL_SUFFIX_RE.test(name) && origLang && NON_TAMIL_ORIGINAL_LANG_RE.test(origLang)) {
    return 'rejected_dubbed_language';
  }
  if (lang && lang !== 'tamil' && lang !== 'unknown') return 'rejected_non_tamil_language';
  if (ENGLISH_SOUNDTRACK_RE.test(name) || ENGLISH_SOUNDTRACK_RE.test(label)) return 'rejected_english_soundtrack';
  return null;
}

function isIndieSingleSong(song, validCandidates) {
  const rawAlbum = String(song?.album || '');
  const titleCue = extractFromFilmCue(song?.title);
  if (INDIE_CUE_RE.test(rawAlbum) || INDIE_CUE_RE.test(String(song?.title || ''))) {
    return !titleCue || INDIE_CUE_RE.test(titleCue);
  }
  const normTitle = normalizeSongTitle(song?.title);
  const normAlbum = normalizeFilmName(rawAlbum);
  if (!titleCue && normTitle && normAlbum && normTitle === normAlbum) {
    // Self-titled single unless a verified multi-track film OST says otherwise
    const hasMultiTrackFilm = validCandidates.some((c) => {
      const tracks = c?.tracks || c?.songs;
      return Array.isArray(tracks) && tracks.length >= 3 && !filmNamesMatch(c.albumName || c.name, song?.title);
    });
    if (!hasMultiTrackFilm) return true;
  }
  return false;
}

/**
 * Resolve the canonical film album for a song from candidate albums.
 * @param {object} song
 * @param {Array<object>} candidates
 * @param {object} [opts] Optional { itunesMatch, override, corpusHint }
 */
export function resolveCanonicalAlbum(song, candidates = [], opts = {}) {
  const reasons = [];
  const list = Array.isArray(candidates) ? candidates : [];
  const logger = opts.logger || console;

  // 0. Manual overrides always win and are logged when applied
  const override = opts.override !== undefined
    ? opts.override
    : findAlbumOverride(song, opts.overrides);
  if (override) {
    const matchedCand = list.find(
      (c) => (override.albumId && (c.albumId === override.albumId || c.id === override.albumId))
        || (override.filmName && filmNamesMatch(c.albumName || c.name || c.album, override.filmName))
    );
    const reasonText = override.reason || 'manual_override';
    logger?.info?.(`[canonicalAlbum] override applied for ${song?.id || song?.title}: ${reasonText}`);
    const filmName = override.filmName !== undefined
      ? override.filmName
      : (matchedCand?.filmName || override.albumName || matchedCand?.albumName || null);
    return {
      albumId: override.albumId || matchedCand?.albumId || matchedCand?.id || song?.albumId || null,
      albumName: override.albumName || matchedCand?.albumName || matchedCand?.name || filmName || song?.album || null,
      filmName,
      year: parseYear(override.year) || parseYear(matchedCand?.year) || parseYear(song?.year),
      label: override.label || matchedCand?.label || song?.label || null,
      artwork: override.artwork || matchedCand?.artwork || matchedCand?.image || song?.image || null,
      status: override.status || (filmName === null ? 'single' : 'verified'),
      albumRuleVersion: ALBUM_RULE_VERSION,
      reasons: ['override_applied', reasonText],
    };
  }

  // 1. Filter candidates by compilation/dubbed/English-soundtrack/track-list rules
  const rejectedReasons = [];
  const prelim = [];
  const cueFilm = extractFromFilmCue(song?.title) || opts?.corpusHint?.movie || '';
  const itunesYear = opts?.itunesMatch?.matched ? parseYear(opts.itunesMatch.year) : null;
  const itunesFilm = opts?.itunesMatch?.matched ? (opts.itunesMatch.filmName || opts.itunesMatch.albumName || '') : '';

  for (const cand of list) {
    const rej = classifyCandidateRejection(cand, song);
    if (rej) {
      rejectedReasons.push(`${rej}:${cand.albumName || cand.name || cand.albumId || 'unknown'}`);
      continue;
    }
    const tl = trackAppearsInAlbum(song, cand);
    if (tl.checked && !tl.found) {
      rejectedReasons.push(`rejected_not_in_track_list:${cand.albumName || cand.name || cand.albumId || 'unknown'}`);
      continue;
    }
    const cName = cand.albumName || cand.name || cand.album || '';
    const cYear = parseYear(cand.year);
    // If song has a 'From "<Film>"' cue and candidate does not match it while either failing track-list check or being a much later year than a matching iTunes film, reject
    if (cueFilm && !filmNamesMatch(cName, cueFilm)) {
      const laterThanItunes = Boolean(itunesYear && cYear && (cYear - itunesYear) >= 2 && itunesFilm && filmNamesMatch(itunesFilm, cueFilm));
      if (!tl.checked || laterThanItunes) {
        rejectedReasons.push(`rejected_mismatch_from_cue:${cName}`);
        continue;
      }
    }
    prelim.push({ ...cand, _trackListVerified: tl.checked && tl.found });
  }

  // Reject soundtrack/re-release albums whose year is far later (>= 5 yrs) than an original album when one exists
  const valid = prelim.filter((cand) => {
    const y = parseYear(cand.year);
    if (!y) return true;
    const cName = cand.albumName || cand.name || cand.album || '';
    const hasEarlierSibling = prelim.some((other) => {
      if (other === cand) return false;
      const oy = parseYear(other.year);
      return oy && (y - oy) >= 5 && filmNamesMatch(cName, other.albumName || other.name || other.album || '');
    });
    const SOUNDTRACK_RERELEASE_RE = /\b(?:original\s+sound\s*track|sound\s*track|ost|re-?release)\b/i;
    const songYear = parseYear(song?.year);
    const laterThanMatchingItunes = Boolean(
      itunesYear && itunesFilm && (y - itunesYear) >= 5
      && filmNamesMatch(cName, itunesFilm)
      && SOUNDTRACK_RERELEASE_RE.test(cName)
    );
    const laterThanSongYear = Boolean(
      songYear && (y - songYear) >= 5 && SOUNDTRACK_RERELEASE_RE.test(cName)
    );
    if (hasEarlierSibling || laterThanMatchingItunes || laterThanSongYear) {
      rejectedReasons.push(`rejected_rerelease_year:${cName}(${y})`);
      return false;
    }
    return true;
  });

  // 2. Indie / single check (never force indie into a film)
  if (isIndieSingleSong(song, valid)) {
    const first = valid[0] || list[0] || {};
    return {
      albumId: first.albumId || first.id || song?.albumId || null,
      albumName: first.albumName || first.name || song?.album || null,
      filmName: null,
      year: parseYear(first.year) || parseYear(song?.year),
      label: first.label || song?.label || null,
      artwork: first.artwork || first.image || song?.image || null,
      status: 'single',
      albumRuleVersion: ALBUM_RULE_VERSION,
      reasons: ['indie_or_single'],
      rejectedReasons,
    };
  }

  if (valid.length === 0) {
    const allCompilationRejected = list.length > 0 && rejectedReasons.every((r) => r.startsWith('rejected_compilation:'));
    const hasRejectedRerelease = rejectedReasons.some((r) => r.startsWith('rejected_rerelease_year:'));
    return {
      albumId: hasRejectedRerelease ? null : (song?.albumId || null),
      albumName: hasRejectedRerelease ? null : (song?.album || null),
      filmName: cueFilm || null,
      year: hasRejectedRerelease && itunesYear ? itunesYear : parseYear(song?.year),
      label: song?.label || null,
      artwork: song?.image || null,
      status: 'unverified',
      agreementSources: cueFilm ? ['from_cue'] : [],
      albumRuleVersion: ALBUM_RULE_VERSION,
      reasons: [allCompilationRejected ? 'compilation_only' : 'no_valid_ost_candidate'],
      rejectedReasons,
    };
  }

  // 3. Rank valid candidates: track-list verified -> film cue / OST match -> earliest year -> official label
  valid.sort((a, b) => {
    const aVer = a._trackListVerified ? 1 : 0;
    const bVer = b._trackListVerified ? 1 : 0;
    if (bVer !== aVer) return bVer - aVer;

    const aName = a.albumName || a.name || a.album || '';
    const bName = b.albumName || b.name || b.album || '';
    const aCue = cueFilm ? (filmNamesMatch(aName, cueFilm) ? 1 : 0) : 0;
    const bCue = cueFilm ? (filmNamesMatch(bName, cueFilm) ? 1 : 0) : 0;
    if (bCue !== aCue) return bCue - aCue;

    const aYear = parseYear(a.year) ?? 9999;
    const bYear = parseYear(b.year) ?? 9999;
    if (aYear !== bYear) return aYear - bYear;

    const aOff = isOfficialLabel(a.label) ? 1 : 0;
    const bOff = isOfficialLabel(b.label) ? 1 : 0;
    if (bOff !== aOff) return bOff - aOff;

    const aLbl = a.label ? 1 : 0;
    const bLbl = b.label ? 1 : 0;
    return bLbl - aLbl;
  });

  const best = valid[0];
  const bestName = best.albumName || best.name || best.album || '';
  const bestTracks = best.tracks || best.songs || null;
  const bestIsSingle = isSingleReleaseAlbum(bestName, song, bestTracks);
  const rawFilmFromAlbum = best.filmName || normalizeFilmName(bestName) || null;
  const filmName = bestIsSingle
    ? (cueFilm || null)
    : (best.filmName || bestName.replace(/\((?:tamil|original\s+motion\s+picture\s+soundtrack|ost)\)/gi, '').trim() || rawFilmFromAlbum);
  const bestYear = parseYear(best.year) || parseYear(song?.year);

  // Count "provider" as an independent source ONLY when:
  // (a) a real getAlbum track-list check passed AND the album is NOT a single-release, OR
  // (b) the provider's album name matches the film name from the cue AND the album is NOT a single-release.
  // A single-release album MUST NEVER become the displayed album.
  const hasRealTrackList = best._trackListVerified === true;
  const albumMatchesCueNotSingle = Boolean(!bestIsSingle && cueFilm && filmNamesMatch(bestName, cueFilm));
  const providerCountsAsSource = Boolean(!bestIsSingle && (hasRealTrackList || albumMatchesCueNotSingle));

  const agreementSources = providerCountsAsSource
    ? ['provider']
    : (bestIsSingle && cueFilm ? ['from_cue'] : []);
  if (hasRealTrackList) reasons.push('track_list_verified');
  else reasons.push('missing_track_list_verification');
  if (bestIsSingle) reasons.push('single_release_album');
  if (albumMatchesCueNotSingle) reasons.push('from_cue_matches_album');
  reasons.push('single_source_only');

  if (isOfficialLabel(best.label)) reasons.push('official_label');

  const LONE_OST_RE = /\b(?:original\s+sound\s*track|sound\s*track|ost|re-?release)\b/i;
  const isLoneModernOstRerelease = Boolean(
    valid.length === 1 &&
    LONE_OST_RE.test(bestName) &&
    bestYear && bestYear >= 2024 &&
    !(itunesYear && itunesYear < bestYear)
  );
  if (isLoneModernOstRerelease) {
    reasons.push('lone_modern_ost_rerelease');
  }

  const resolved = {
    albumId: bestIsSingle ? null : (best.albumId || best.id || null),
    albumName: bestIsSingle ? null : (bestName || null),
    filmName,
    year: bestYear,
    label: best.label || null,
    artwork: bestIsSingle ? (song?.image || null) : (best.artwork || best.image || song?.image || null),
    status: 'unverified',
    agreementSources,
    isSingleRelease: bestIsSingle,
    trackListPassed: hasRealTrackList && !bestIsSingle,
    albumRuleVersion: ALBUM_RULE_VERSION,
    reasons,
    rejectedReasons,
  };

  const checked = opts.itunesMatch ? applyItunesCrossCheck(resolved, opts.itunesMatch, song) : resolved;
  if (isLoneModernOstRerelease && checked.status === 'verified') {
    return {
      ...checked,
      status: 'unverified',
      reasons: [...new Set([...(checked.reasons || []), 'lone_modern_ost_rerelease'])],
    };
  }
  return checked;
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Lazy background track-list verification (max 10 provider calls/batch, 30-day cache).
 * Never called synchronously in request paths.
 */
export async function verifyAlbumTracksLazy({
  albums = [],
  provider = null,
  maxPerBatch = MAX_TRACKLIST_BATCH,
  rateLimitMs = 80,
  cacheTtlMs = TRACKLIST_CACHE_TTL_MS,
  now = Date.now(),
  sleepFn = defaultSleep,
} = {}) {
  if (!provider || typeof provider.getAlbum !== 'function') {
    return { providerCalls: 0, cacheHits: 0, verified: [] };
  }
  const cap = Math.min(MAX_TRACKLIST_BATCH, Math.max(0, Number(maxPerBatch) || MAX_TRACKLIST_BATCH));
  let providerCalls = 0;
  let cacheHits = 0;
  const verified = [];

  for (const album of albums) {
    const albumId = album?.albumId || album?.id;
    if (!albumId) continue;

    const cached = trackListCache.get(albumId);
    if (cached && cached.expiresAt > now) {
      cacheHits += 1;
      verified.push({ ...album, tracks: cached.tracks });
      continue;
    }

    if (providerCalls >= cap) break;
    if (providerCalls > 0 && rateLimitMs > 0) await sleepFn(rateLimitMs);

    providerCalls += 1;
    try {
      const detail = await provider.getAlbum(albumId);
      const tracks = detail?.songs || detail?.tracks || [];
      trackListCache.set(albumId, { tracks, expiresAt: now + cacheTtlMs });
      verified.push({ ...album, tracks, label: album.label || detail?.label, year: album.year || detail?.year });
    } catch {
      // Non-fatal
    }
  }

  return { providerCalls, cacheHits, verified };
}

/**
 * Persist canonical album resolution on a song record (works with Prisma and in-memory fallback).
 */
export async function persistCanonicalAlbum(database, song, resolved, { now = new Date() } = {}) {
  if (!database?.song?.upsert || !song?.id || !resolved) return null;
  const payload = {
    canonicalAlbumId: resolved.albumId ?? null,
    filmName: resolved.filmName ?? null,
    albumStatus: resolved.status || 'unverified',
    albumCheckedAt: now instanceof Date ? now : new Date(now),
    albumRuleVersion: resolved.albumRuleVersion ?? ALBUM_RULE_VERSION,
  };
  return database.song.upsert({
    where: { id: song.id },
    create: {
      id: song.id,
      title: song.title || 'Unknown',
      artist: song.artist || song.singers || 'Unknown',
      album: song.album || null,
      year: song.year ? Number(song.year) || null : null,
      language: song.language || 'tamil',
      duration: Number(song.duration) || 0,
      image: song.image || null,
      ...payload,
    },
    update: payload,
  });
}
