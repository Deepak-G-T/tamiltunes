/**
 * Unified frontend song metadata normalization.
 * Deduplicates artists, preserves provider IDs, and never fabricates missing credits or years.
 */

export function decodeHtmlEntities(value) {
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
}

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

export function normalizeReleaseYear(value) {
  if (value == null || value === '') return null;
  const match = String(value).match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  return year >= 1900 && year <= 2100 ? year : null;
}

export function inferProviderId(song) {
  if (!song) return null;
  if (song.providerId != null && String(song.providerId).trim()) {
    return String(song.providerId).trim();
  }
  const id = String(song.id || '');
  if (id.startsWith('saavn_')) return id.slice(6);
  if (id.startsWith('yt_')) return song.videoId || song.youtubeId || id.slice(3);
  return song.videoId || song.youtubeId || id || null;
}

export function normalizeSongMetadata(song) {
  if (!song) {
    return {
      id: '',
      provider: null,
      providerId: null,
      title: '',
      canonicalTitle: '',
      primaryArtist: null,
      featuredArtists: [],
      singersList: [],
      artist: 'Tamil Artist',
      singers: null,
      composerList: [],
      composer: null,
      lyricistList: [],
      lyricist: null,
      album: null,
      movie: null,
      year: null,
      duration: 0,
      image: '',
    };
  }

  const title = decodeHtmlEntities(song.canonicalTitle || song.title || song.name || '');
  const primaryList = parseCreditNames(song.primaryArtist);
  const featuredList = parseCreditNames(song.featuredArtists);
  const singerSources = dedupeCreditNames([
    ...primaryList,
    ...parseCreditNames(song.singers),
    ...parseCreditNames(song.artist),
    ...featuredList,
  ]);
  const singersList = singerSources.filter((n) => n.toLowerCase() !== 'tamil artist');
  const primaryArtist = primaryList[0] || singersList[0] || null;
  const featuredArtists = featuredList.length
    ? featuredList.filter((n) => n.toLowerCase() !== (primaryArtist || '').toLowerCase())
    : singersList.slice(1);

  const artist = singersList.length ? singersList.join(', ') : 'Tamil Artist';
  const singers = singersList.length ? singersList.join(', ') : null;

  const composerList = parseCreditNames(song.composer);
  const composer = composerList.length ? composerList.join(', ') : null;

  const lyricistList = parseCreditNames(song.lyricist);
  const lyricist = lyricistList.length ? lyricistList.join(', ') : null;

  const albumRaw = decodeHtmlEntities(song.album || '');
  const album = albumRaw && albumRaw.toLowerCase() !== 'unknown' ? albumRaw : null;
  const movieRaw = decodeHtmlEntities(song.movie || '');
  const movie = movieRaw && movieRaw.toLowerCase() !== 'unknown' ? movieRaw : album;

  const year = normalizeReleaseYear(song.year);
  const provider = song.provider || (String(song.id || '').startsWith('saavn_') ? 'jiosaavn' : (song.source === 'youtube' ? 'youtube' : null));
  const providerId = inferProviderId(song);

  return {
    id: song.id || '',
    provider,
    providerId,
    title,
    canonicalTitle: title,
    primaryArtist,
    featuredArtists,
    singersList,
    artist,
    singers,
    composerList,
    composer,
    lyricistList,
    lyricist,
    album,
    movie,
    year,
    duration: Number(song.duration) || 0,
    image: song.image || '',
  };
}
