/**
 * Music Memory (real listening history analytics, forgotten songs, night sessions,
 * unsaved replays) & Music Time Machine (decade/composer/singer/movie exploration).
 */

const DAY_MS = 86400000;

export function analyzeMusicMemory({ history = [], playEvents = [], favorites = [], songsById = {}, query = '', now = Date.now() }) {
  const favSet = new Set(favorites.map((f) => f.songId || f.id));
  const q = String(query || '').trim().toLowerCase();

  // Aggregate real play counts & last played timestamps
  const stats = new Map();
  const nightSessions = [];
  const periods = { daily: 0, weekly: 0, monthly: 0, yearly: 0 };

  const record = (songId, ts, completed = true) => {
    if (!songId || !completed) return;
    const t = new Date(ts).getTime();
    if (!Number.isFinite(t)) return;
    const age = now - t;
    if (age <= DAY_MS) periods.daily += 1;
    if (age <= 7 * DAY_MS) periods.weekly += 1;
    if (age <= 30 * DAY_MS) periods.monthly += 1;
    if (age <= 365 * DAY_MS) periods.yearly += 1;

    const cur = stats.get(songId) || { count: 0, lastPlayedAt: 0, firstPlayedAt: t };
    cur.count += 1;
    cur.lastPlayedAt = Math.max(cur.lastPlayedAt, t);
    cur.firstPlayedAt = Math.min(cur.firstPlayedAt, t);
    stats.set(songId, cur);

    // IST night window (22:00 - 05:00 IST = UTC+5:30)
    const istHour = (new Date(t + 19800000).getUTCHours());
    if (istHour >= 22 || istHour < 5) {
      const s = songsById[songId];
      if (s) nightSessions.push({ ...s, playedAt: new Date(t).toISOString() });
    }
  };

  for (const h of history) record(h.songId || h.song?.id, h.playedAt || h.createdAt, true);
  for (const e of playEvents) record(e.songId, e.playedAt, Boolean(e.completed || (e.listenedSec || 0) >= 30));

  const allEntries = [];
  for (const [songId, st] of stats.entries()) {
    const song = songsById[songId];
    if (!song) continue;
    if (q) {
      const hay = `${song.title || ''} ${song.artist || ''} ${song.album || ''} ${song.composer || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    allEntries.push({ song, ...st, isFavorite: favSet.has(songId) });
  }

  const mostReplayed = [...allEntries].sort((a, b) => b.count - a.count).slice(0, 15);
  const forgottenSongs = allEntries
    .filter((e) => e.count >= 2 && now - e.lastPlayedAt >= 30 * DAY_MS)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
  const unsavedReplays = allEntries
    .filter((e) => e.count >= 2 && !e.isFavorite)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const artistCounts = new Map();
  for (const e of allEntries) {
    const name = e.song.artist || e.song.singers?.[0];
    if (name) artistCounts.set(name, (artistCounts.get(name) || 0) + e.count);
  }
  const favoriteArtists = [...artistCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, plays]) => ({ name, plays }));

  return {
    periods,
    totalUniqueTracks: allEntries.length,
    mostReplayed: mostReplayed.map((e) => ({ ...e.song, playCount: e.count, lastPlayedAt: new Date(e.lastPlayedAt).toISOString() })),
    forgottenSongs: forgottenSongs.map((e) => ({ ...e.song, playCount: e.count, lastPlayedAt: new Date(e.lastPlayedAt).toISOString(), explanation: `Played ${e.count} times previously, not heard in 30+ days` })),
    unsavedReplays: unsavedReplays.map((e) => ({ ...e.song, playCount: e.count, explanation: `Replayed ${e.count} times — not yet in Favourites` })),
    nightSessions: nightSessions.slice(0, 15),
    favoriteArtists,
  };
}

export function buildTimeMachine({ catalog = [], decade = '2000s', composer = '', singer = '', movie = '' }) {
  const ranges = {
    '1990s': [1990, 1999],
    '2000s': [2000, 2009],
    '2010s': [2010, 2019],
    '2020s': [2020, 2029],
  };
  const range = ranges[decade] || null;
  const compQ = String(composer || '').trim().toLowerCase();
  const singQ = String(singer || '').trim().toLowerCase();
  const movQ = String(movie || '').trim().toLowerCase();

  const tracks = catalog.filter((s) => {
    if (!s?.id) return false;
    const y = Number(s.year);
    if (range) {
      if (!Number.isInteger(y) || y < range[0] || y > range[1]) return false;
    }
    if (compQ && !String(s.composer || '').toLowerCase().includes(compQ)) return false;
    if (singQ) {
      const hay = `${s.artist || ''} ${(s.singers || []).join(' ')}`.toLowerCase();
      if (!hay.includes(singQ)) return false;
    }
    if (movQ && !String(s.movie || s.album || '').toLowerCase().includes(movQ)) return false;
    return true;
  });

  return {
    decade,
    filters: { composer: composer || null, singer: singer || null, movie: movie || null },
    tracks: tracks.slice(0, 40).map((t) => ({
      ...t,
      explanation: `${t.year ? `${t.year} · ` : ''}${t.movie || t.album || 'Verified Tamil release'}`,
    })),
  };
}
