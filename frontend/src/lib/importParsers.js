/**
 * Client-side parsers for importing song lists from pasted text, .txt, or .csv
 * (including Spotify export CSV: Track Name, Artist Name(s), Album Name).
 *
 * Limits: max 1 MB file size, max 300 rows. Audio files are rejected.
 */

export const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB
export const MAX_IMPORT_ROWS = 300;
export const IMPORT_BATCH_SIZE = 20;

const AUDIO_EXT_RE = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|aiff|alac|webm)$/i;

const TITLE_HEADERS = ['track name', 'title', 'track', 'song name', 'song'];
const ARTIST_HEADERS = ['artist name(s)', 'artist names', 'artist', 'artists', 'singer', 'singers'];
const ALBUM_HEADERS = ['album name', 'album', 'film', 'movie'];

export function stripBom(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

export function validateImportFile(file) {
  if (!file) return { ok: false, error: 'No file selected.' };
  const name = String(file.name || '');
  const type = String(file.type || '');
  if (type.startsWith('audio/') || AUDIO_EXT_RE.test(name)) {
    return { ok: false, error: 'Audio files cannot be uploaded. Please use a .txt or .csv song list.' };
  }
  if (typeof file.size === 'number' && file.size > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'File is too large. Maximum allowed size is 1 MB.' };
  }
  return { ok: true };
}

/**
 * RFC-4180-ish CSV line parser supporting quoted commas and escaped quotes ("").
 */
export function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function findHeaderIndex(headers, candidates) {
  const lower = headers.map((h) => String(h || '').toLowerCase().trim());
  for (const c of candidates) {
    const idx = lower.indexOf(c);
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseCsvText(rawText) {
  const clean = stripBom(rawText);
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { ok: true, rows: [] };

  const firstCells = parseCsvLine(lines[0]);
  const titleIdx = findHeaderIndex(firstCells, TITLE_HEADERS);
  const artistIdx = findHeaderIndex(firstCells, ARTIST_HEADERS);
  const albumIdx = findHeaderIndex(firstCells, ALBUM_HEADERS);

  const hasHeader = titleIdx !== -1;
  const startLine = hasHeader ? 1 : 0;
  const tCol = hasHeader ? titleIdx : 0;
  const aCol = hasHeader ? artistIdx : 1;
  const alCol = hasHeader ? albumIdx : 2;

  const rows = [];
  for (let i = startLine; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const title = String(cols[tCol] || '').trim();
    if (!title) continue;
    const artist = aCol >= 0 ? String(cols[aCol] || '').trim() : '';
    const album = alCol >= 0 ? String(cols[alCol] || '').trim() : '';
    rows.push({
      title,
      ...(artist ? { artist } : {}),
      ...(album ? { album } : {}),
    });
  }

  if (rows.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      error: `Too many rows (${rows.length}). Maximum allowed is ${MAX_IMPORT_ROWS} songs per import.`,
      rows: [],
    };
  }
  return { ok: true, rows };
}

export function parsePlainTextList(rawText) {
  const clean = stripBom(rawText);
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  for (const line of lines) {
    // Support "Title - Artist", "Title – Artist", or "Title — Artist"
    const m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (m) {
      rows.push({ title: m[1].trim(), artist: m[2].trim() });
    } else {
      rows.push({ title: line });
    }
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      error: `Too many rows (${rows.length}). Maximum allowed is ${MAX_IMPORT_ROWS} songs per import.`,
      rows: [],
    };
  }
  return { ok: true, rows };
}

export function parseImportInput(rawText, fileName = '') {
  const clean = stripBom(rawText);
  if (!clean.trim()) return { ok: false, error: 'Please paste songs or choose a .txt / .csv file.', rows: [] };
  const isCsv = /\.csv$/i.test(fileName) || (() => {
    const first = clean.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
    const cols = parseCsvLine(first);
    return findHeaderIndex(cols, TITLE_HEADERS) !== -1;
  })();
  return isCsv ? parseCsvText(clean) : parsePlainTextList(clean);
}

export function chunkRows(rows, size = IMPORT_BATCH_SIZE) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) {
    out.push(rows.slice(i, i + size));
  }
  return out;
}
