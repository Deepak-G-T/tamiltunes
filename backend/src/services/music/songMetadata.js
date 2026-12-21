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

export function resolveMovieAndAlbum({ title, rawMovie, rawAlbum }) {
  const movieCand = decodeHtmlEntities(rawMovie || '');
  const albumCand = decodeHtmlEntities(rawAlbum || '');
  const validMovie = movieCand && movieCand.toLowerCase() !== 'unknown' ? movieCand : null;
  const validAlbum = albumCand && albumCand.toLowerCase() !== 'unknown' ? albumCand : null;

  const nonRepeatMovie = validMovie && !isSingleTitleRepeat(validMovie, title) ? validMovie : null;
  const nonRepeatAlbum = validAlbum && !isSingleTitleRepeat(validAlbum, title) ? validAlbum : null;
  const titleMovie = extractMovieFromTitle(title);

  const movie = nonRepeatMovie || nonRepeatAlbum || titleMovie || null;
  const album = nonRepeatAlbum || null;
  return { movie, album };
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

  const actorOnlyNames = new Set(
    (Array.isArray(artistMap?.artists) ? artistMap.artists : [])
      .filter((a) => {
        const tokens = String(a?.role || '').toLowerCase().split(/[,/&]+/).map((r) => r.trim()).filter(Boolean);
        return tokens.length > 0 && tokens.every((t) => t === 'starring' || t === 'actor' || t === 'actress' || t === 'director');
      })
      .map((a) => decodeHtmlEntities(a.name).toLowerCase())
      .filter(Boolean)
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
  };
}
