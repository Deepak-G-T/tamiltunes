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

const squashForCompare = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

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

export function isCompilationAlbumName(name) {
  const clean = decodeHtmlEntities(name || '');
  if (!clean || SOUNDTRACK_ALBUM_RE.test(clean)) return false;
  return COMPILATION_ALBUM_RE.test(clean);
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

  const movie = nonRepeatMovie || (!albumIsCompilation ? nonRepeatAlbum : null) || titleMovie || null;
  const album = nonRepeatAlbum || (!validAlbum ? titleMovie : null) || null;
  return { movie, album };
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
      creditMeta: null,
      duration: 0,
      image: '',
    };
  }

  const title = decodeHtmlEntities(song.canonicalTitle || song.title || song.name || '');
  const explicitSingers = parseCreditNames(song.singers);
  const primaryList = parseCreditNames(song.primaryArtist);
  const featuredList = parseCreditNames(song.featuredArtists);
  const singerSources = dedupeCreditNames(
    explicitSingers.length
      ? [...explicitSingers, ...featuredList]
      : [...primaryList, ...parseCreditNames(song.artist), ...featuredList]
  );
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

  const { movie, album } = resolveMovieAndAlbum({
    title,
    rawMovie: song.movie || '',
    rawAlbum: song.album || '',
  });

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
    creditMeta: song.creditMeta && typeof song.creditMeta === 'object' ? song.creditMeta : null,
    duration: Number(song.duration) || 0,
    image: song.image || '',
  };
}
