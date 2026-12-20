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

function extractRoleNames(artistMap, role) {
  if (!Array.isArray(artistMap?.artists)) return [];
  return dedupeCreditNames(
    artistMap.artists
      .filter((a) => String(a?.role || '').toLowerCase() === role)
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

  const albumRaw = decodeHtmlEntities(raw.album || raw.more_info?.album || '');
  const album = albumRaw && albumRaw.toLowerCase() !== 'unknown' ? albumRaw : null;

  const movieRaw = decodeHtmlEntities(raw.movie || raw.more_info?.movie || '');
  const movie = movieRaw && movieRaw.toLowerCase() !== 'unknown' ? movieRaw : album;

  const artistMap = raw.more_info?.artistMap;
  const primaryFromMap = parseCreditNames(artistMap?.primary_artists);
  const featuredFromMap = parseCreditNames(artistMap?.featured_artists);
  const singersFromMap = extractRoleNames(artistMap, 'singer');
  const legacySingers = parseCreditNames(raw.primary_artists || raw.singers);
  const subtitleArtists = parseCreditNames(raw.subtitle);

  const rawComposer = dedupeCreditNames([
    ...extractRoleNames(artistMap, 'music'),
    ...parseCreditNames(raw.music || raw.more_info?.music),
  ]);
  const composer = rawComposer.length ? rawComposer.join(', ') : null;

  const rawLyricist = dedupeCreditNames([
    ...extractRoleNames(artistMap, 'lyricist'),
    ...parseCreditNames(raw.lyricist || raw.more_info?.lyricist),
  ]);
  const lyricist = rawLyricist.length ? rawLyricist.join(', ') : null;

  const combinedSingers = dedupeCreditNames([
    ...(primaryFromMap.length ? primaryFromMap : legacySingers),
    ...singersFromMap,
    ...featuredFromMap,
  ]);

  const fallbackArtists = combinedSingers.length
    ? combinedSingers
    : (subtitleArtists.length ? subtitleArtists : rawComposer);

  const primaryArtist = fallbackArtists[0] || null;
  const featuredArtists = featuredFromMap.length
    ? featuredFromMap.filter((n) => n.toLowerCase() !== (primaryArtist || '').toLowerCase())
    : fallbackArtists.slice(1);

  const artist = fallbackArtists.length ? fallbackArtists.join(', ') : 'Tamil Artist';
  const singers = combinedSingers.length ? combinedSingers.join(', ') : (fallbackArtists.length ? artist : null);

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
