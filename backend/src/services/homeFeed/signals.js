/**
 * What the home page knows about listening. One contract, two implementations (Prisma/PostgreSQL and in-memory for dev + tests).
 *   weekPlays(userId, now)         Map(songId -> counted plays in the last 7 days)
 *   topArtists(userId, limit, now) artist names from this person's most played songs (last 90 days)
 *   globalTrending(limit, now)     [{ song, plays }] most played songs across everyone (last 14 days)
 *   recentSongs(userId, limit)     the person's latest distinct songs, newest first
 *   trendingSnapshot(now)          { events, favoritesCount, playlistAddsCount } for real trending calculation
 *   userProfileSignals(userId, now){ history, favorites, playEvents, playlists } for personalized ranking
 *   publicPlaylists(limit)         curated/public playlists for "Recommended Playlists"
 */
import { db, usingPostgres, getPrismaClient } from '../../prisma/client.js';
import { memoryEvents } from '../related/signalsStore.js';

const DAY = 86400e3;
export const WINDOWS = { weekDays: 7, tasteDays: 90, trendingDays: 14 };
const COUNTED = [{ completed: true }, { listenedSec: { gte: 30 } }];
const isCounted = (e) => e.completed || (e.listenedSec ?? 0) >= 30;

/** A song row from the database in the same shape the music providers use. */
export const toFeedSong = (s) => s && ({
  id: s.id,
  title: s.title,
  artist: s.artist,
  singers: Array.isArray(s.singers) && s.singers.length ? s.singers.join(', ') : s.artist,
  composer: s.composer ?? s.music ?? undefined,
  album: s.album ?? s.movie ?? null,
  year: s.year != null ? String(s.year) : undefined,
  duration: s.duration || 0,
  image: s.image ?? null,
  streamUrl: s.streamUrl ?? null,
  source: 'audio',
});

const LIKE_POINTS = 3;
const artistNames = (songs, counts, limit, liked = new Set()) => {
  const score = new Map();
  for (const s of songs) {
    const plays = (counts.get(s.id) || 0) + (liked.has(s.id) ? LIKE_POINTS : 0) || 1;
    const names = String(s.artist || '').split(/[,&]/).map((x) => x.trim()).filter(Boolean);
    for (const n of names.slice(0, 2)) score.set(n, (score.get(n) || 0) + plays);
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([n]) => n);
};

export function createMemorySignals() {
  const counted = (userId, since) => memoryEvents.filter((e) => (userId == null || e.userId === userId) && new Date(e.playedAt).getTime() >= since && isCounted(e));
  const tally = (events) => events.reduce((m, e) => m.set(e.songId, (m.get(e.songId) || 0) + 1), new Map());
  return {
    kind: 'memory',
    async weekPlays(userId, now = Date.now()) { return tally(counted(userId, now - WINDOWS.weekDays * DAY)); },
    async topArtists(userId, limit = 3, now = Date.now()) {
      const counts = tally(counted(userId, now - WINDOWS.tasteDays * DAY));
      const liked = new Set([...db.favorites.values()].filter((f) => f.userId === userId).map((f) => f.songId));
      const ids = new Set([...counts.keys(), ...liked]);
      return artistNames([...ids].map((id) => toFeedSong(db.songs.get(id))).filter(Boolean), counts, limit, liked);
    },
    async globalTrending(limit = 30, now = Date.now()) {
      const counts = tally(counted(null, now - WINDOWS.trendingDays * DAY));
      return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
        .map(([id, plays]) => ({ song: toFeedSong(db.songs.get(id)), plays })).filter((x) => x.song);
    },
    async recentSongs(userId, limit = 30) {
      const seen = new Set();
      const out = [];
      for (const h of [...db._historyItems].filter((x) => x.userId === userId).sort((a, b) => new Date(b.playedAt) - new Date(a.playedAt))) {
        const s = toFeedSong(db.songs.get(h.songId));
        if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
        if (out.length >= limit) break;
      }
      return out;
    },
    async trendingSnapshot(now = Date.now()) {
      const cutoff = now - WINDOWS.trendingDays * DAY;
      const events = memoryEvents.filter((e) => new Date(e.playedAt).getTime() >= cutoff);
      const favoritesCount = new Map();
      for (const f of db.favorites.values()) {
        favoritesCount.set(f.songId, (favoritesCount.get(f.songId) || 0) + 1);
      }
      const playlistAddsCount = new Map();
      for (const ps of db.playlistSongs?.values?.() || []) {
        playlistAddsCount.set(ps.songId, (playlistAddsCount.get(ps.songId) || 0) + 1);
      }
      return { events, favoritesCount, playlistAddsCount };
    },
    async userProfileSignals(userId, now = Date.now()) {
      if (!userId) return { history: [], favorites: [], playEvents: [], playlists: [] };
      const history = [...db._historyItems]
        .filter((x) => x.userId === userId)
        .sort((a, b) => new Date(b.playedAt) - new Date(a.playedAt))
        .slice(0, 120)
        .map((h) => ({ ...h, song: toFeedSong(db.songs.get(h.songId)) }))
        .filter((h) => h.song);
      const favorites = [...db.favorites.values()]
        .filter((f) => f.userId === userId)
        .map((f) => ({ ...f, song: toFeedSong(db.songs.get(f.songId)) }))
        .filter((f) => f.song);
      const sinceMs = now - WINDOWS.tasteDays * DAY;
      const playEvents = memoryEvents
        .filter((e) => e.userId === userId && new Date(e.playedAt).getTime() >= sinceMs)
        .slice(-300)
        .map((e) => ({ ...e, song: toFeedSong(db.songs.get(e.songId)) }));
      const playlists = [...db.playlists.values()]
        .filter((p) => p.userId === userId)
        .map((p) => ({
          ...p,
          songs: [...(db.playlistSongs?.values?.() || [])]
            .filter((ps) => ps.playlistId === p.id)
            .map((ps) => toFeedSong(db.songs.get(ps.songId)))
            .filter(Boolean),
        }));
      return { history, favorites, playEvents, playlists };
    },
    async publicPlaylists(limit = 10) {
      return [...db.playlists.values()]
        .filter((p) => p.isPublic)
        .slice(0, limit)
        .map((p) => ({ id: p.id, name: p.name, description: p.description || '', songCount: p.songCount || 0, image: p.coverImage || null }));
    },
  };
}

export function createPrismaSignals(prisma) {
  const since = (days, now) => new Date(now - days * DAY);
  const songsByIds = async (ids) => (ids.length ? prisma.song.findMany({ where: { id: { in: ids } } }) : []);
  return {
    kind: 'prisma',
    async weekPlays(userId, now = Date.now()) {
      const rows = await prisma.playEvent.groupBy({ by: ['songId'], where: { userId, playedAt: { gte: since(WINDOWS.weekDays, now) }, OR: COUNTED }, _count: { _all: true } });
      return new Map(rows.map((r) => [r.songId, r._count._all]));
    },
    async topArtists(userId, limit = 3, now = Date.now()) {
      const rows = await prisma.playEvent.groupBy({ by: ['songId'], where: { userId, playedAt: { gte: since(WINDOWS.tasteDays, now) }, OR: COUNTED }, _count: { _all: true }, orderBy: { _count: { songId: 'desc' } }, take: 60 });
      const counts = new Map(rows.map((r) => [r.songId, r._count._all]));
      const likedRows = await prisma.favorite.findMany({ where: { userId }, select: { songId: true }, orderBy: { createdAt: 'desc' }, take: 60 }).catch(() => []);
      const liked = new Set(likedRows.map((r) => r.songId));
      return artistNames((await songsByIds([...new Set([...counts.keys(), ...liked])])).map(toFeedSong), counts, limit, liked);
    },
    async globalTrending(limit = 30, now = Date.now()) {
      const rows = await prisma.playEvent.groupBy({ by: ['songId'], where: { playedAt: { gte: since(WINDOWS.trendingDays, now) }, OR: COUNTED }, _count: { _all: true }, orderBy: { _count: { songId: 'desc' } }, take: limit });
      const byId = new Map((await songsByIds(rows.map((r) => r.songId))).map((s) => [s.id, s]));
      return rows.map((r) => ({ song: toFeedSong(byId.get(r.songId)), plays: r._count._all })).filter((x) => x.song);
    },
    async recentSongs(userId, limit = 30) {
      const rows = await prisma.listeningHistory.findMany({ where: { userId }, orderBy: { playedAt: 'desc' }, take: limit * 3, include: { song: true } });
      const seen = new Set();
      const out = [];
      for (const r of rows) {
        const s = toFeedSong(r.song);
        if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
        if (out.length >= limit) break;
      }
      return out;
    },
    async trendingSnapshot(now = Date.now()) {
      const events = await prisma.playEvent.findMany({
        where: { playedAt: { gte: since(WINDOWS.trendingDays, now) }, OR: COUNTED },
        select: { songId: true, userId: true, completed: true, listenedSec: true, playedAt: true },
        take: 1500,
        orderBy: { playedAt: 'desc' },
      }).catch(() => []);
      const favGroups = await prisma.favorite.groupBy({ by: ['songId'], _count: { _all: true }, orderBy: { _count: { songId: 'desc' } }, take: 200 }).catch(() => []);
      const plGroups = await prisma.playlistSong.groupBy({ by: ['songId'], _count: { _all: true }, orderBy: { _count: { songId: 'desc' } }, take: 200 }).catch(() => []);
      return {
        events,
        favoritesCount: new Map(favGroups.map((r) => [r.songId, r._count._all])),
        playlistAddsCount: new Map(plGroups.map((r) => [r.songId, r._count._all])),
      };
    },
    async userProfileSignals(userId, now = Date.now()) {
      if (!userId) return { history: [], favorites: [], playEvents: [], playlists: [] };
      const [historyRows, favRows, eventRows, plRows] = await Promise.all([
        prisma.listeningHistory.findMany({ where: { userId }, orderBy: { playedAt: 'desc' }, take: 80, include: { song: true } }).catch(() => []),
        prisma.favorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 80, include: { song: true } }).catch(() => []),
        prisma.playEvent.findMany({ where: { userId, playedAt: { gte: since(WINDOWS.tasteDays, now) } }, orderBy: { playedAt: 'desc' }, take: 250 }).catch(() => []),
        prisma.playlist.findMany({ where: { userId }, take: 15, include: { songs: { take: 30, include: { song: true } } } }).catch(() => []),
      ]);
      const eventSongIds = [...new Set(eventRows.map((e) => e.songId).filter(Boolean))];
      const eventSongs = eventSongIds.length && prisma.song?.findMany
        ? await prisma.song.findMany({ where: { id: { in: eventSongIds } } }).catch(() => [])
        : [];
      const eventSongMap = new Map(eventSongs.map((s) => [s.id, s]));
      return {
        history: historyRows.map((h) => ({ ...h, song: toFeedSong(h.song) })).filter((h) => h.song),
        favorites: favRows.map((f) => ({ ...f, song: toFeedSong(f.song) })).filter((f) => f.song),
        playEvents: eventRows.map((e) => ({ ...e, song: toFeedSong(eventSongMap.get(e.songId) || null) })),
        playlists: plRows.map((p) => ({ ...p, songs: (p.songs || []).map((ps) => toFeedSong(ps.song)).filter(Boolean) })),
      };
    },
    async publicPlaylists(limit = 10) {
      const rows = await prisma.playlist.findMany({
        where: { isPublic: true },
        orderBy: { updatedAt: 'desc' },
        take: limit,
        include: { _count: { select: { songs: true } } },
      }).catch(() => []);
      return rows.map((p) => ({ id: p.id, name: p.name, description: p.description || '', songCount: p._count?.songs || 0, image: p.coverImage || null }));
    },
  };
}

let prismaSignals;
let memorySignals;
export const getHomeSignals = () => (usingPostgres() ? (prismaSignals ??= createPrismaSignals(getPrismaClient())) : (memorySignals ??= createMemorySignals()));
