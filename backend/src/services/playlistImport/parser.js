/**
 * Parser for playlist import sources: text, CSV, and Spotify export JSON.
 * Enforces safety limits: max 2 MB raw content, max 500 songs.
 * Detects Spotify links and gives neutral guidance.
 */

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMPORT_SONGS = 500;
export const MIN_IMPORT_SONGS = 1;

export const SPOTIFY_LINK_REGEX = /(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?playlist\/[a-zA-Z0-9]+|spotify:playlist:[a-zA-Z0-9]+)/i;

export const SPOTIFY_LINK_MESSAGE = "A Spotify playlist link cannot be read directly. Please paste the song names as text, or upload a CSV file or the Spotify data export file.";

/** Detects if input is a Spotify playlist link */
export function isSpotifyLink(text) {
  if (typeof text !== 'string') return false;
  return SPOTIFY_LINK_REGEX.test(text.trim());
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
    if (isSpotifyLink(line)) continue;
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

const TITLE_HEADERS = ['track name', 'track_name', 'trackname', 'track', 'song name', 'song_name', 'songname', 'song', 'title', 'name'];
const ARTIST_HEADERS = ['artist name(s)', 'artist names', 'artist_name', 'artistname', 'artist name', 'artists', 'artist', 'singers', 'singer'];
const ALBUM_HEADERS = ['album name', 'album_name', 'albumname', 'album'];

/** Parses CSV file content into songs */
export function parseCsv(csvText) {
  if (!csvText || typeof csvText !== 'string') return [];
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) return [];

  // Match headers
  const header = rows[0].map((h) => h.toLowerCase().trim());
  let titleCol = header.findIndex((h) => TITLE_HEADERS.includes(h));
  let artistCol = header.findIndex((h) => ARTIST_HEADERS.includes(h));
  let albumCol = header.findIndex((h) => ALBUM_HEADERS.includes(h));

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

    songs.push({
      title: cleanTitle,
      artist,
      album,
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

    songs.push({
      title: cleanTitle,
      artist: typeof artist === 'string' ? artist : Array.isArray(artist) ? artist.map((a) => a.name || a).join(', ') : '',
      album: typeof album === 'string' ? album : album.name || '',
      raw: `${cleanTitle} - ${artist}`,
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

  if (isSpotifyLink(content)) {
    return {
      isSpotifyLink: true,
      message: SPOTIFY_LINK_MESSAGE,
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
