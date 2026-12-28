/**
 * Strict Tamil-only language verification for AI Discovery & Tamil-only queues.
 * Never classifies a song as Tamil solely from singer, composer, or album name.
 */
const TAMIL_SCRIPT_RE = /[\u0b80-\u0bff]/;

export function isStrictTamilTrack(song) {
  if (!song) return false;
  const lang = String(song.language || '').trim().toLowerCase();
  if (lang === 'tamil' || lang === 'tam') return true;
  if (lang && lang !== 'unknown' && lang !== 'all') return false;
  const text = `${song.title || ''} ${song.lyrics || ''} ${song.lyricSnippet || ''} ${song.movie || ''} ${song.album || ''}`;
  return TAMIL_SCRIPT_RE.test(text);
}

export function filterStrictTamilQueue(songs = []) {
  return (Array.isArray(songs) ? songs : []).filter(isStrictTamilTrack);
}
