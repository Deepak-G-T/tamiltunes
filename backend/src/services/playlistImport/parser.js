/**
 * Parser for playlist import sources: text, CSV, and Spotify export JSON.
 * Enforces safety limits: max 2 MB raw content, max 500 songs.
 * Detects Spotify links and gives neutral guidance.
 */

export const MAX_IMPORT_BYTES = Number(process.env.IMPORT_MAX_BYTES) || 10 * 1024 * 1024; // 10 MB (configurable)
export const MAX_IMPORT_SONGS = Number(process.env.IMPORT_MAX_SONGS) || 5000; // supports 300, 500, 1000, 5000+ rows (configurable)
export const MIN_IMPORT_SONGS = 1;

export const SPOTIFY_LINK_REGEX = /(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?playlist\/[a-zA-Z0-9]+|spotify:playlist:[a-zA-Z0-9]+)/i;
export const YOUTUBE_MUSIC_LINK_REGEX = /https?:\/\/(?:(?:music\.youtube\.com|www\.youtube\.com|youtube\.com)\/(?:playlist|watch)\?[^\s]+|youtu\.be\/[a-zA-Z0-9_-]{11}(?:[?#][^\s]*)?)/i;
export const APPLE_MUSIC_LINK_REGEX = /https?:\/\/music\.apple\.com\/[^\s]*\/playlist\/[^\s]+/i;

export const SPOTIFY_LINK_MESSAGE = "A Spotify playlist link cannot be read directly. Please paste the song names as text, or upload a CSV file or the Spotify data export file.";
export const YOUTUBE_MUSIC_LINK_MESSAGE = "A YouTube Music playlist link cannot be read directly. Please paste the song names as text, or upload a CSV or exported playlist file.";
export const APPLE_MUSIC_LINK_MESSAGE = "An Apple Music playlist link cannot be read directly. Please paste the song names as text, or upload a CSV or exported playlist file.";

/** Detects if input is a Spotify playlist link */
export function isSpotifyLink(text) {
  if (typeof text !== 'string') return false;
  return SPOTIFY_LINK_REGEX.test(text.trim());
}

/** Parses a YouTube / YouTube Music / youtu.be URL, extracting watch video ID and playlist list ID separately. */
export function parseYouTubeMusicUrl(text) {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(/https?:\/\/(?:(?:music\.youtube\.com|www\.youtube\.com|youtube\.com)\/[^\s]+|youtu\.be\/[a-zA-Z0-9_-]{11}(?:[?#][^\s]*)?)/i);
  if (!m) return null;
  try {
    const u = new URL(m[0]);
    const host = u.hostname.toLowerCase();
    const isShortHost = host === 'youtu.be';
    const rawV = isShortHost ? u.pathname.replace(/^\/+/, '').split('/')[0] : u.searchParams.get('v');
    const videoId = rawV && /^[a-zA-Z0-9_-]{11}$/.test(rawV) ? rawV : null;
    const rawList = u.searchParams.get('list');
    const playlistId = rawList && /^[a-zA-Z0-9_-]+$/.test(rawList) ? rawList : null;
    const isMusicHost = host === 'music.youtube.com';
    if (!playlistId && !(videoId && (isMusicHost || isShortHost || u.pathname === '/watch'))) return null;
    return { matched: true, isMusicHost, videoId, playlistId };
  } catch {
    return null;
  }
}

export function isYouTubeMusicLink(text) {
  return Boolean(parseYouTubeMusicUrl(text));
}

export function isAppleMusicLink(text) {
  if (typeof text !== 'string') return false;
  return APPLE_MUSIC_LINK_REGEX.test(text.trim());
}

export function detectExternalPlaylistLink(text) {
  if (typeof text !== 'string') return null;
  if (isSpotifyLink(text)) {
    return { matched: true, service: 'spotify', label: 'Spotify Link Detected', message: SPOTIFY_LINK_MESSAGE, videoId: null, playlistId: null };
  }
  const yt = parseYouTubeMusicUrl(text);
  if (yt) {
    return { matched: true, service: 'youtube-music', label: 'YouTube Music Link Detected', message: YOUTUBE_MUSIC_LINK_MESSAGE, videoId: yt.videoId, playlistId: yt.playlistId };
  }
  if (isAppleMusicLink(text)) {
    return { matched: true, service: 'apple-music', label: 'Apple Music Link Detected', message: APPLE_MUSIC_LINK_MESSAGE, videoId: null, playlistId: null };
  }
  return null;
}

/** Strips leading track numbers like '1. ', '01 - ', '[1] ', '(1) ' */
function stripTrackNumber(str) {
  return str
    .replace(/^\[?\d+\]?[\.\-\)\s:]+\s*/, '')
    .trim();
}

/** Parses plain text input (one song per line) */
export function parseText(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const songs = [];

  for (const line of lines) {
    if (detectExternalPlaylistLink(line)) continue;
    const clean = stripTrackNumber(line);
    if (!clean) continue;

    // Check for dash separator: ' - ', ' – ', ' — '
    const dashMatch = clean.match(/^(.*?)\s*[\u2013\u2014\-]\s*(.*)$/);
    if (dashMatch && dashMatch[1] && dashMatch[2]) {
      songs.push({
        title: dashMatch[1].trim(),
        artist: dashMatch[2].trim(),
        album: '',
        raw: line,
      });
      continue;
    }

    // Check for comma separator: 'Title, Artist'
    const commaIdx = clean.indexOf(',');
    if (commaIdx > 0 && commaIdx < clean.length - 1) {
      songs.push({
        title: clean.slice(0, commaIdx).trim(),
        artist: clean.slice(commaIdx + 1).trim(),
        album: '',
        raw: line,
      });
      continue;
    }

    // Bare title
    songs.push({
      title: clean,
      artist: '',
      album: '',
      raw: line,
    });
  }

  return songs.slice(0, MAX_IMPORT_SONGS);
}

/** RFC-4180 compliant lightweight CSV parser handling quotes, commas, and newlines */
export function parseCsvRows(text) {
  const rows = [];
  let row = [''];
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '"') {
      if (inQuotes && next === '"') {
        row[row.length - 1] += '"';
        i += 2;
        continue;
      }
      inQuotes = !inQuotes;
      i++;
      continue;
    }

    if (!inQuotes && c === ',') {
      row.push('');
      i++;
      continue;
    }

    if (!inQuotes && (c === '\r' || c === '\n')) {
      if (c === '\r' && next === '\n') i++;
      // Save row if non-empty
      if (row.length > 1 || (row.length === 1 && row[0].trim().length > 0)) {
        rows.push(row.map((col) => col.trim()));
      }
      row = [''];
      i++;
      continue;
    }

    row[row.length - 1] += c;
    i++;
  }

  if (row.length > 1 || (row.length === 1 && row[0].trim().length > 0)) {
    rows.push(row.map((col) => col.trim()));
  }

  return rows;
}

const TITLE_HEADERS = ['track name', 'track_name', 'trackname', 'track', 'song name', 'song_name', 'songname', 'song', 'title', 'name', 'video title'];
const ARTIST_HEADERS = ['artist name(s)', 'artist names', 'artist_name', 'artistname', 'artist name', 'artists', 'artist', 'singers', 'singer', 'channel', 'channel name'];
const ALBUM_HEADERS = ['album name', 'album_name', 'albumname', 'album'];
const COMPOSER_HEADERS = ['composer', 'music director', 'music_director'];
const DURATION_MS_HEADERS = ['duration (ms)', 'duration_ms', 'durationms', 'track duration (ms)'];
const DURATION_SEC_HEADERS = ['duration', 'duration_sec', 'duration (s)'];
const ISRC_HEADERS = ['isrc', 'track isrc'];
const URI_HEADERS = ['track uri', 'spotify uri', 'uri', 'track url', 'spotify url', 'url', 'link'];

function toSpotifyTrackUrl(uriOrUrl) {
  const s = String(uriOrUrl || '').trim();
  if (!s) return null;
  if (/^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]+/i.test(s)) return s;
  const m = s.match(/^spotify:track:([a-zA-Z0-9]+)$/i);
  return m ? `https://open.spotify.com/track/${m[1]}` : null;
}

function parseDurationSec(rawMs, rawSec) {
  if (rawMs !== undefined && rawMs !== '') {
    const ms = Number(rawMs);
    if (Number.isFinite(ms) && ms > 0) return Math.round(ms / 1000);
  }
  if (rawSec !== undefined && rawSec !== '') {
    const str = String(rawSec).trim();
    if (/^\d+:\d{1,2}$/.test(str)) {
      const [m, s] = str.split(':').map(Number);
      return m * 60 + s;
    }
    const sec = Number(str);
    if (Number.isFinite(sec) && sec > 0) return Math.round(sec);
  }
  return 0;
}

/** Parses CSV file content into songs */
export function parseCsv(csvText) {
  if (!csvText || typeof csvText !== 'string') return [];
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rows = parseCsvRows(cleanText);
  if (rows.length === 0) return [];

  // Match headers
  const header = rows[0].map((h) => h.toLowerCase().trim());
  let titleCol = header.findIndex((h) => TITLE_HEADERS.includes(h));
  let artistCol = header.findIndex((h) => ARTIST_HEADERS.includes(h));
  let albumCol = header.findIndex((h) => ALBUM_HEADERS.includes(h));
  const composerCol = header.findIndex((h) => COMPOSER_HEADERS.includes(h));
  const durationMsCol = header.findIndex((h) => DURATION_MS_HEADERS.includes(h));
  const durationSecCol = header.findIndex((h) => DURATION_SEC_HEADERS.includes(h));
  const isrcCol = header.findIndex((h) => ISRC_HEADERS.includes(h));
  const uriCol = header.findIndex((h) => URI_HEADERS.includes(h));

  // If no title header recognized, check if first row is data or fallback to col 0 = title, col 1 = artist
  let startIdx = 1;
  if (titleCol === -1) {
    // Check if row 0 could be data
    titleCol = 0;
    artistCol = header.length > 1 ? 1 : -1;
    albumCol = header.length > 2 ? 2 : -1;
    startIdx = 0;
  }

  const songs = [];
  for (let r = startIdx; r < rows.length; r++) {
    const cols = rows[r];
    const rawTitle = cols[titleCol] || '';
    const cleanTitle = stripTrackNumber(rawTitle);
    if (!cleanTitle) continue;

    const artist = artistCol >= 0 && cols[artistCol] ? cols[artistCol] : '';
    const album = albumCol >= 0 && cols[albumCol] ? cols[albumCol] : '';
    const composer = composerCol >= 0 && cols[composerCol] ? cols[composerCol] : '';
    const duration = parseDurationSec(
      durationMsCol >= 0 ? cols[durationMsCol] : '',
      durationSecCol >= 0 ? cols[durationSecCol] : ''
    );
    const isrc = isrcCol >= 0 && cols[isrcCol] ? cols[isrcCol].trim().toUpperCase() : '';
    const sourceUrl = uriCol >= 0 && cols[uriCol] ? toSpotifyTrackUrl(cols[uriCol]) : null;

    songs.push({
      title: cleanTitle,
      artist,
      album,
      ...(composer ? { composer } : {}),
      ...(duration > 0 ? { duration } : {}),
      ...(isrc ? { isrc } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      raw: cols.join(' - '),
    });
  }

  return songs.slice(0, MAX_IMPORT_SONGS);
}

/** Parses Spotify data export JSON (Playlist1.json or generic playlist JSON) */
export function parseSpotifyJson(jsonText) {
  if (!jsonText || typeof jsonText !== 'string') return { name: '', songs: [] };
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON format');
  }

  let playlistName = '';
  let rawTracks = [];

  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.playlists) && parsed.playlists.length > 0) {
      // Playlist1.json format
      const pl = parsed.playlists[0];
      playlistName = pl.name || '';
      rawTracks = pl.items || [];
    } else if (Array.isArray(parsed.items)) {
      playlistName = parsed.name || '';
      rawTracks = parsed.items;
    } else if (Array.isArray(parsed)) {
      rawTracks = parsed;
    }
  }

  const songs = [];
  for (const item of rawTracks) {
    const track = item.track || item;
    const title = track.trackName || track.name || track.title || '';
    const cleanTitle = stripTrackNumber(title);
    if (!cleanTitle) continue;

    const artist = track.artistName || track.artists || track.artist || '';
    const album = track.albumName || track.album || '';
    const artistStr = typeof artist === 'string' ? artist : Array.isArray(artist) ? artist.map((a) => a.name || a).join(', ') : '';
    const duration = parseDurationSec(track.duration_ms ?? track.durationMs ?? track.msPlayed, track.duration);
    const isrc = String(track.external_ids?.isrc || track.isrc || '').trim().toUpperCase();
    const composer = String(track.composer || '').trim();
    const sourceUrl = toSpotifyTrackUrl(track.external_urls?.spotify || track.trackUri || track.uri);

    songs.push({
      title: cleanTitle,
      artist: artistStr,
      album: typeof album === 'string' ? album : album.name || '',
      ...(composer ? { composer } : {}),
      ...(duration > 0 ? { duration } : {}),
      ...(isrc ? { isrc } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      raw: `${cleanTitle} - ${artistStr}`,
    });
  }

  return {
    name: playlistName,
    songs: songs.slice(0, MAX_IMPORT_SONGS),
  };
}

/** Unified safe parse function */
export function parseImportPayload({ type, content }) {
  if (!content) {
    throw new Error('No content provided');
  }

  if (typeof content !== 'string') {
    throw new Error('Content must be a string');
  }

  const byteLength = Buffer.byteLength(content, 'utf8');
  if (byteLength > MAX_IMPORT_BYTES) {
    throw new Error(`File is too large (${(byteLength / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 2 MB.`);
  }

  const isStructuredFile = type === 'csv' || type === 'json' || type === 'spotify-json';
  const externalLink = isStructuredFile ? null : detectExternalPlaylistLink(content);
  if (externalLink) {
    return {
      isSpotifyLink: externalLink.service === 'spotify',
      isExternalLink: true,
      service: externalLink.service,
      message: externalLink.message,
      videoId: externalLink.videoId,
      playlistId: externalLink.playlistId,
      songs: [],
      name: '',
    };
  }

  let songs = [];
  let suggestedName = '';

  if (type === 'csv') {
    songs = parseCsv(content);
  } else if (type === 'json' || type === 'spotify-json') {
    const res = parseSpotifyJson(content);
    songs = res.songs;
    suggestedName = res.name;
  } else {
    // Default to text
    songs = parseText(content);
  }

  if (songs.length === 0) {
    throw new Error('No valid songs could be extracted from the provided input.');
  }

  return {
    isSpotifyLink: false,
    songs,
    suggestedName,
    total: songs.length,
  };
}
