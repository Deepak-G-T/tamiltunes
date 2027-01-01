/**
 * Unified song metadata normalization for JioSaavn and internal song objects.
 * Never fabricates missing release years, composers, or lyricists.
 */

export const decodeHtmlEntities = (value) => {
  if (value == null) return '';
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&copy;/g, '©')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Deduplicate artist/credit names case-insensitively while preserving first-seen casing.
 */
export function dedupeCreditNames(names = []) {
  const seen = new Set();
  const out = [];
  for (const raw of names) {
    const clean = decodeHtmlEntities(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Parse comma-separated strings or artistMap arrays into deduplicated names.
 */
export function parseCreditNames(input) {
  if (!input) return [];
  if (Array.isArray(input)) {
    const flat = input.flatMap((item) => {
      if (typeof item === 'string') return item.split(',');
      if (item && typeof item.name === 'string') return item.name.split(',');
      return [];
    });
    return dedupeCreditNames(flat);
  }
  if (typeof input === 'string') {
    return dedupeCreditNames(input.split(','));
  }
  return [];
}

/**
 * Parse a genuine 4-digit release year (1900-2100), or null when unavailable.
 * Never fabricates a fallback year.
 */
export function normalizeReleaseYear(value) {
  if (value == null || value === '') return null;
  const match = String(value).match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  return year >= 1900 && year <= 2100 ? year : null;
}

const squashForCompare = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Fallback parser for movie/soundtrack hints embedded in titles such as:
 *   FA FA FA (From "O.M: Operation Mole")
 *   Track Name From "Movie Name"
 * Never alters the original song title.
 */
export function extractMovieFromTitle(title) {
  const clean = decodeHtmlEntities(title);
  if (!clean) return null;

  const patterns = [
    /\(\s*from\s+["“'‘]([^"”'’()]+)["”'’]\s*\)/i,
    /\[\s*from\s+["“'‘]([^"”'’[\]]+)["”'’]\s*\]/i,
    /\bfrom\s+["“'‘]([^"”'’]+)["”'’]/i,
    /\(\s*from\s+([^()]+?)\s*\)/i,
  ];
  for (const re of patterns) {
    const m = clean.match(re);
    if (m?.[1]) {
      const candidate = decodeHtmlEntities(m[1]).trim();
      if (candidate && candidate.toLowerCase() !== 'unknown') return candidate;
    }
  }
  return null;
}

function isSingleTitleRepeat(candidate, title) {
  const candSq = squashForCompare(candidate);
  const titleSq = squashForCompare(title);
  if (!candSq || !titleSq) return false;
  if (candSq === titleSq) return true;
  const baseTitle = String(title || '').replace(/\s*(?:[([].*$|\bfrom\s+["“'‘].*$)/i, '').trim();
  const baseSq = squashForCompare(baseTitle);
  return Boolean(baseSq) && candSq === baseSq;
}

const COMPILATION_ALBUM_RE = /^(?:this\s+is|all\s+out|love\s+of|sound\s+of)\s+\S|\b(?:best of|greatest hits|super\s*hits|top\s*\d+|top\s+hits|hit\s+songs|hits\s+of|evergreen|jukebox|mashup|non[- ]?stop|chartbusters?|anthology|rewind|mega\s+hits|golden\s+hits|retro\s+hits|party\s+hits|romantic\s+hits|melody\s+hits|sad\s+songs|love\s+songs|wedding\s+songs|devotional\s+hits|collection\s+of|hits\s+vol\.?\s*\d*|vol\.?\s*\d+\s+hits|(?:hits|songs)\s+(?:19|20)\d{2}|(?:19|20)\d{2}\s+(?:hits|songs)|special\s+20\d{2}|certified\s+bangers|bangers|essentials?|spotlight|vibes|party\s+mix|radio\s+mix|dj\s+mix|top\s+picks|curated\s+by|editorial|playlist|kondattam|trend\s*setter)\b|\bhits$/i;
const SOUNDTRACK_ALBUM_RE = /\b(?:original\s+(?:motion\s+picture\s+)?soundtrack|ost)\b/i;

const PLACEHOLDER_ARTWORK_RE = /images\.unsplash\.com\/photo-1511671782779|\/artists\//i;

export function isValidSongArtworkUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/svg+xml')) return false;
  if (PLACEHOLDER_ARTWORK_RE.test(trimmed)) return false;
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/');
}
const RERELEASE_RE = /\b(?:remaster(?:ed)?|deluxe(?:\s+edition)?|anniversary(?:\s+edition)?|expanded(?:\s+edition)?|re-?release|reissue)\b/i;
const REMIX_RE = /\b(?:remix(?:ed)?|lo-?fi|slowed|reverb|sped\s*up|8d|mashup|dj\s*mix|club\s*mix|trap\s*mix|flip)\b/i;
const COVER_RE = /\b(?:cover|tribute)\b/i;
const LIVE_RE = /\b(?:live(?:\s+(?:at|in|from|version|performance))?|unplugged|concert)\b/i;
const INSTRUMENTAL_RE = /\b(?:instrumental|karaoke|bgm|ringtone)\b/i;

export function isCompilationAlbumName(name) {
  const clean = decodeHtmlEntities(name || '');
  if (!clean || SOUNDTRACK_ALBUM_RE.test(clean)) return false;
  return COMPILATION_ALBUM_RE.test(clean);
}

export function classifyReleaseType({ title = '', album = '', movie = '' } = {}) {
  const t = decodeHtmlEntities(title);
  const a = decodeHtmlEntities(album);
  const combined = `${t} ${a}`.trim();
  if (REMIX_RE.test(combined)) return 'remix';
  if (COVER_RE.test(combined)) return 'cover';
  if (LIVE_RE.test(combined)) return 'live';
  if (INSTRUMENTAL_RE.test(combined)) return 'instrumental';
  if (RERELEASE_RE.test(combined)) return 're-release';
  if (isCompilationAlbumName(a)) return 'compilation';
  if (SOUNDTRACK_ALBUM_RE.test(a) || Boolean(extractMovieFromTitle(t)) || Boolean(movie && !isCompilationAlbumName(movie))) {
    return 'soundtrack';
  }
  if (a && isSingleTitleRepeat(a, t)) return 'single';
  return a ? 'album' : 'single';
}

export function resolveMovieAndAlbum({ title, rawMovie, rawAlbum }) {
  const movieCand = decodeHtmlEntities(rawMovie || '');
  const albumCand = decodeHtmlEntities(rawAlbum || '');
  const validMovie = movieCand && movieCand.toLowerCase() !== 'unknown' ? movieCand : null;
  const validAlbum = albumCand && albumCand.toLowerCase() !== 'unknown' ? albumCand : null;

  const nonRepeatMovie = validMovie && !isSingleTitleRepeat(validMovie, title) && !isCompilationAlbumName(validMovie) ? validMovie : null;
  const nonRepeatAlbum = validAlbum && !isSingleTitleRepeat(validAlbum, title) ? validAlbum : null;
  const albumIsCompilation = Boolean(nonRepeatAlbum && isCompilationAlbumName(nonRepeatAlbum));
  const titleMovie = extractMovieFromTitle(title);

  // Never let a compilation album name overwrite the movie/soundtrack name when a verified movie hint exists
  const movie = nonRepeatMovie || (!albumIsCompilation ? nonRepeatAlbum : null) || titleMovie || null;
  const album = nonRepeatAlbum || (!validAlbum ? titleMovie : null) || null;
  return { movie, album };
}

/**
 * Resolve conflicting metadata field-by-field without letting compilation or lower-confidence
 * sources overwrite verified original release fields.
 */
export function mergeMetadataFieldByField(primary, secondary, { confidence = 0 } = {}) {
  if (!primary) return secondary || null;
  if (!secondary || confidence < 0.85) return primary;

  const primaryType = classifyReleaseType(primary);
  const secondaryType = classifyReleaseType(secondary);
  const primaryIsCompilation = primaryType === 'compilation' || primaryType === 're-release';
  const secondaryIsOriginal = secondaryType === 'soundtrack' || secondaryType === 'album' || secondaryType === 'single';

  const pickAlbum = primaryIsCompilation && secondaryIsOriginal && secondary.album
    ? secondary.album
    : (primary.album || secondary.album || null);
  const pickMovie = primaryIsCompilation && secondaryIsOriginal && secondary.movie
    ? secondary.movie
    : (primary.movie || secondary.movie || null);
  const primaryHasValidArt = isValidSongArtworkUrl(primary.image) && !primaryIsCompilation;
  const secondaryHasValidArt = isValidSongArtworkUrl(secondary.image) && !isCompilationAlbumName(secondary.album);
  const pickImage = (primaryIsCompilation && secondaryIsOriginal && secondaryHasValidArt)
    ? secondary.image
    : (primaryHasValidArt ? primary.image : (secondaryHasValidArt ? secondary.image : (isValidSongArtworkUrl(primary.image) ? primary.image : null)));

  const pickArtist = (!primary.artist || primary.artist === 'Tamil Artist' || (primaryIsCompilation && secondaryIsOriginal)) && secondary.artist
    ? secondary.artist
    : (primary.artist || secondary.artist || null);

  return {
    ...primary,
    album: pickAlbum,
    movie: pickMovie,
    image: pickImage,
    artist: pickArtist,
    singers: primary.singers || secondary.singers || null,
    composer: primary.composer || secondary.composer || null,
    lyricist: primary.lyricist || secondary.lyricist || null,
    year: primary.year || secondary.year || null,
    metadataSource: secondaryIsOriginal && primaryIsCompilation ? 'merged' : (primary.metadataSource || 'provider'),
  };
}

function extractRoleNames(artistMap, roles) {
  if (!Array.isArray(artistMap?.artists)) return [];
  const wanted = new Set(Array.isArray(roles) ? roles : [roles]);
  return dedupeCreditNames(
    artistMap.artists
      .filter((a) => {
        const tokens = String(a?.role || '')
          .toLowerCase()
          .split(/[,/&]+/)
          .map((r) => r.trim())
          .filter(Boolean);
        return tokens.some((t) => wanted.has(t));
      })
      .map((a) => a.name)
  );
}

/**
 * Normalize raw JioSaavn song payload into the unified TamilTune song metadata shape.
 */
export function normalizeJioSaavnMetadata(raw) {
  if (!raw) return null;

  const title = decodeHtmlEntities(raw.song || raw.title || raw.name);
  const canonicalTitle = title;

  const { movie, album } = resolveMovieAndAlbum({
    title,
    rawMovie: raw.movie || raw.more_info?.movie || '',
    rawAlbum: raw.album || raw.more_info?.album || raw.album_name || raw.more_info?.album_name || '',
  });

  const artistMap = raw.more_info?.artistMap;
  const singersFromMap = extractRoleNames(artistMap, ['singer', 'singers', 'vocalist', 'vocals']);
  const primaryFromMap = parseCreditNames(artistMap?.primary_artists);
  const featuredFromMap = parseCreditNames(artistMap?.featured_artists);
  const explicitSingers = parseCreditNames(raw.singers || raw.more_info?.singers);
  const legacyPrimary = parseCreditNames(raw.primary_artists || raw.more_info?.primary_artists);

  const rawComposer = dedupeCreditNames([
    ...extractRoleNames(artistMap, ['music', 'music director', 'composer']),
    ...parseCreditNames(artistMap?.music),
    ...parseCreditNames(
      raw.music ||
      raw.more_info?.music ||
      raw.music_director ||
      raw.more_info?.music_director ||
      raw.composer ||
      raw.more_info?.composer
    ),
  ]);
  const composer = rawComposer.length ? rawComposer.join(', ') : null;

  const rawLyricist = dedupeCreditNames([
    ...extractRoleNames(artistMap, ['lyricist', 'lyrics', 'writer']),
    ...parseCreditNames(artistMap?.lyricist),
    ...parseCreditNames(
      raw.lyricist ||
      raw.more_info?.lyricist ||
      raw.lyrics_by ||
      raw.more_info?.lyrics_by
    ),
  ]);
  const lyricist = rawLyricist.length ? rawLyricist.join(', ') : null;

  const nonActorRoles = new Set(['singer', 'singers', 'vocalist', 'vocals', 'music', 'music director', 'composer', 'lyricist', 'lyrics', 'writer']);
  const nonActorNames = new Set(
    (Array.isArray(artistMap?.artists) ? artistMap.artists : [])
      .filter((a) => {
        const tokens = String(a?.role || '').toLowerCase().split(/[,/&]+/).map((r) => r.trim()).filter(Boolean);
        return tokens.some((t) => nonActorRoles.has(t));
      })
      .map((a) => decodeHtmlEntities(a.name).toLowerCase())
      .filter(Boolean)
  );
  const actorOnlyNames = new Set(
    (Array.isArray(artistMap?.artists) ? artistMap.artists : [])
      .filter((a) => {
        const tokens = String(a?.role || '').toLowerCase().split(/[,/&]+/).map((r) => r.trim()).filter(Boolean);
        return tokens.length > 0 && tokens.every((t) => t === 'starring' || t === 'actor' || t === 'actress' || t === 'director');
      })
      .map((a) => decodeHtmlEntities(a.name).toLowerCase())
      .filter((n) => n && !nonActorNames.has(n))
  );
  const filterNonActors = (list) => list.filter((n) => !actorOnlyNames.has(n.toLowerCase()));

  const displayArtists = filterNonActors(
    dedupeCreditNames([
      ...(primaryFromMap.length ? primaryFromMap : legacyPrimary),
      ...singersFromMap,
      ...featuredFromMap,
    ])
  );

  // Singers credit: prefer verified role-tagged singers or explicit `singers`, never composers/actors
  const verifiedSingers = filterNonActors(
    dedupeCreditNames(
      singersFromMap.length
        ? [...singersFromMap, ...featuredFromMap]
        : explicitSingers.length
          ? [...explicitSingers, ...featuredFromMap]
          : displayArtists
    )
  );

  // Never fall back singers to composer: keep roles strictly separated.
  const primaryArtist = displayArtists[0] || verifiedSingers[0] || null;
  const featuredArtists = featuredFromMap.length
    ? featuredFromMap.filter((n) => n.toLowerCase() !== (primaryArtist || '').toLowerCase())
    : displayArtists.slice(1);

  const artist = displayArtists.length ? displayArtists.join(', ') : 'Tamil Artist';
  const singers = verifiedSingers.length ? verifiedSingers.join(', ') : null;

  const year = normalizeReleaseYear(raw.year ?? raw.more_info?.year ?? raw.release_date ?? raw.more_info?.release_date);
  const providerId = raw.id != null ? String(raw.id) : null;
  const isrc = decodeHtmlEntities(raw.isrc || raw.more_info?.isrc || '') || null;
  const releaseType = classifyReleaseType({ title, album: album || '', movie: movie || '' });

  return {
    providerId,
    title,
    canonicalTitle,
    primaryArtist,
    featuredArtists,
    artist,
    singers,
    composer,
    lyricist,
    album,
    movie,
    year,
    isrc,
    releaseType,
    metadataSource: 'jiosaavn',
  };
}
