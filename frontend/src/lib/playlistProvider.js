export function provider(url) {
  if (/^spotify:playlist:[A-Za-z0-9]{22}$/.test(url.trim())) return 'Spotify';
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port)
      return '';
    if (
      [
        'open.spotify.com',
        'spotify.link',
        'spotify.app.link',
        'spoti.fi',
      ].includes(u.hostname)
    )
      return 'Spotify';
    if (
      ['music.youtube.com', 'www.youtube.com', 'youtube.com'].includes(
        u.hostname
      )
    )
      return 'YouTube Music';
  } catch {
    return '';
  }
  return '';
}
