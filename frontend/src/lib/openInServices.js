/**
 * "Open in ..." links. These are plain search URLs on the other services' own sites/apps:
 * no API key, no scraping, no stream extraction. The song plays there, under that service's own terms.
 */
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export function buildSearchTerm({ title, artist, album } = {}) {
  return clean([title, artist || album].filter(Boolean).join(' '));
}

export function buildOpenLinks(meta = {}) {
  const term = buildSearchTerm(meta);
  if (!term) return [];
  const q = encodeURIComponent(term);
  return [
    { id: 'spotify', label: 'Open in Spotify', url: `https://open.spotify.com/search/${q}` },
    { id: 'youtube-music', label: 'Open in YouTube Music', url: `https://music.youtube.com/search?q=${q}` },
    { id: 'apple-music', label: 'Open in Apple Music', url: `https://music.apple.com/search?term=${q}` },
  ];
}
