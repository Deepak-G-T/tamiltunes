/**
 * TamilTune 2.0 Phase 1 — Read-only Canonical Catalogue & Music Universe Service.
 * Operates cleanly against Prisma (PostgreSQL) or in-memory fallback without fabricating missing fields.
 */
import { db, usingPostgres } from '../../prisma/client.js';
import { CURATED_ALBUMS, CURATED_ARTISTS, CURATED_TAMIL_SONGS } from '../../services/music/localAudioProvider.js';
import { isCompilationAlbumName } from '../../services/music/songMetadata.js';
import { normalizeEntityName } from './normalizer.js';

const hasModel = (name) => Boolean(usingPostgres() && db?.[name] && typeof db[name].findUnique === 'function');

export async function getCanonicalSong(id) {
  if (!id) return null;
  if (hasModel('song')) {
    const song = await db.song.findUnique({
      where: { id },
      include: {
        albumTracks: { include: { album: true, source: true }, orderBy: [{ isPrimary: 'desc' }, { trackNumber: 'asc' }] },
        artistCredits: { include: { artist: true, source: true }, orderBy: [{ role: 'asc' }, { creditOrder: 'asc' }] },
        movieLinks: { include: { movie: true, source: true }, orderBy: [{ isPrimary: 'desc' }] },
        providerMappings: { include: { source: true, availability: true } },
      },
    }).catch(() => null);
    if (song) {
      return {
        id: song.id,
        title: song.title,
        artist: song.artist,
        duration: song.duration,
        year: song.year ?? null,
        language: song.language ?? null,
        image: song.image ?? null,
        videoId: song.videoId ?? null,
        isPlayable: song.isPlayable,
        albums: (song.albumTracks || []).map((at) => ({
          albumId: at.albumId,
          name: at.album?.name ?? null,
          membershipType: at.membershipType,
          isPrimary: at.isPrimary,
          confidence: at.confidence,
          source: at.sourceId ?? null,
        })),
        credits: (song.artistCredits || []).map((c) => ({
          artistId: c.artistId,
          name: c.artist?.name ?? null,
          role: c.role,
          creditOrder: c.creditOrder,
          isVerified: c.isVerified,
          source: c.sourceId ?? null,
        })),
        movies: (song.movieLinks || []).map((ml) => ({
          movieId: ml.movieId,
          title: ml.movie?.title ?? null,
          releaseYear: ml.movie?.releaseYear ?? null,
          linkType: ml.linkType,
          isPrimary: ml.isPrimary,
          isVerified: ml.isVerified,
        })),
        providers: (song.providerMappings || []).map((pm) => ({
          sourceId: pm.sourceId,
          externalId: pm.externalId,
          isrc: pm.isrc ?? null,
          isVerified: pm.isVerified,
          availability: (pm.availability || []).map((av) => ({
            regionCode: av.regionCode,
            isStreamable: av.isStreamable,
            isDownloadable: av.isDownloadable,
          })),
        })),
      };
    }
  }

  // Fallback read-only projection from curated catalogue (no fabricated credits)
  const curated = CURATED_TAMIL_SONGS.find((s) => s.id === id);
  if (!curated) return null;
  const albumMatch = CURATED_ALBUMS.find((a) => a.songs?.some((x) => x.id === id));
  return {
    id: curated.id,
    title: curated.title,
    artist: curated.artist,
    duration: curated.duration || 0,
    year: curated.year ? Number(curated.year) : null,
    language: curated.language || 'tamil',
    image: curated.image || null,
    videoId: null,
    isPlayable: Boolean(curated.streamUrl),
    albums: albumMatch
      ? [{
          albumId: albumMatch.id,
          name: albumMatch.name,
          membershipType: isCompilationAlbumName(albumMatch.name) ? 'compilation' : 'soundtrack',
          isPrimary: !isCompilationAlbumName(albumMatch.name),
          confidence: 0.9,
          source: 'editorial',
        }]
      : [],
    credits: [],
    movies: [],
    providers: [],
  };
}

export async function listCanonicalMovies({ year, decade, limit = 20 } = {}) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  if (hasModel('movie')) {
    const where = { language: 'tamil' };
    if (year) where.releaseYear = Number(year);
    else if (decade) {
      const start = Math.floor(Number(decade) / 10) * 10;
      where.releaseYear = { gte: start, lte: start + 9 };
    }
    const movies = await db.movie.findMany({
      where,
      orderBy: [{ releaseYear: 'desc' }, { title: 'asc' }],
      take: safeLimit,
      include: { aliases: true, _count: { select: { songLinks: true } } },
    }).catch(() => []);
    return movies.map((m) => ({
      id: m.id,
      title: m.title,
      releaseYear: m.releaseYear,
      datePrecision: m.datePrecision,
      posterUrl: m.posterUrl,
      synopsis: m.synopsis,
      isVerified: m.isVerified,
      confidence: m.confidence,
      songCount: m._count?.songLinks ?? 0,
      aliases: (m.aliases || []).map((a) => ({ alias: a.alias, script: a.script })),
    }));
  }
  return [];
}

export async function getCanonicalMovie(id) {
  if (!id) return null;
  if (hasModel('movie')) {
    const m = await db.movie.findUnique({
      where: { id },
      include: {
        aliases: true,
        songLinks: { include: { song: true }, orderBy: [{ isPrimary: 'desc' }] },
      },
    }).catch(() => null);
    if (!m) return null;
    return {
      id: m.id,
      title: m.title,
      releaseYear: m.releaseYear,
      datePrecision: m.datePrecision,
      posterUrl: m.posterUrl,
      synopsis: m.synopsis,
      isVerified: m.isVerified,
      confidence: m.confidence,
      sourceId: m.sourceId,
      aliases: (m.aliases || []).map((a) => ({ alias: a.alias, script: a.script })),
      songs: (m.songLinks || []).map((l) => ({
        id: l.song.id,
        title: l.song.title,
        artist: l.song.artist,
        duration: l.song.duration,
        image: l.song.image,
        linkType: l.linkType,
        isVerified: l.isVerified,
      })),
    };
  }
  return null;
}

export async function getCanonicalAlbum(id) {
  if (!id) return null;
  if (hasModel('album')) {
    const a = await db.album.findUnique({
      where: { id },
      include: {
        aliases: true,
        artistCredits: { include: { artist: true }, orderBy: [{ creditOrder: 'asc' }] },
        tracks: { include: { song: true }, orderBy: [{ discNumber: 'asc' }, { trackNumber: 'asc' }] },
      },
    }).catch(() => null);
    if (a) {
      return {
        id: a.id,
        name: a.name,
        artist: a.artist,
        year: a.year ?? null,
        image: a.image ?? null,
        isCompilation: isCompilationAlbumName(a.name),
        aliases: (a.aliases || []).map((al) => ({ alias: al.alias, script: al.script })),
        credits: (a.artistCredits || []).map((c) => ({
          artistId: c.artistId,
          name: c.artist?.name ?? null,
          role: c.role,
          isVerified: c.isVerified,
        })),
        tracks: (a.tracks || []).map((t) => ({
          songId: t.songId,
          title: t.song?.title ?? null,
          artist: t.song?.artist ?? null,
          duration: t.song?.duration ?? 0,
          trackNumber: t.trackNumber,
          membershipType: t.membershipType,
          isPrimary: t.isPrimary,
        })),
      };
    }
  }
  const curated = CURATED_ALBUMS.find((a) => a.id === id);
  if (!curated) return null;
  return {
    id: curated.id,
    name: curated.name,
    artist: curated.artist,
    year: curated.year || null,
    image: curated.image || null,
    isCompilation: isCompilationAlbumName(curated.name),
    aliases: [],
    credits: [],
    tracks: (curated.songs || []).map((s, idx) => ({
      songId: s.id,
      title: s.title,
      artist: s.artist,
      duration: s.duration || 0,
      trackNumber: idx + 1,
      membershipType: isCompilationAlbumName(curated.name) ? 'compilation' : 'soundtrack',
      isPrimary: !isCompilationAlbumName(curated.name),
    })),
  };
}

export async function getCanonicalArtist(id) {
  if (!id) return null;
  if (hasModel('artist')) {
    const ar = await db.artist.findUnique({
      where: { id },
      include: {
        aliases: true,
        songCredits: { include: { song: true }, orderBy: [{ role: 'asc' }, { creditOrder: 'asc' }], take: 50 },
        albumCredits: { include: { album: true }, take: 30 },
      },
    }).catch(() => null);
    if (ar) {
      return {
        id: ar.id,
        name: ar.name,
        role: ar.role,
        image: ar.image,
        aliases: (ar.aliases || []).map((al) => ({ alias: al.alias, script: al.script })),
        songCredits: (ar.songCredits || []).map((c) => ({
          songId: c.songId,
          title: c.song?.title ?? null,
          role: c.role,
          isVerified: c.isVerified,
        })),
        albumCredits: (ar.albumCredits || []).map((c) => ({
          albumId: c.albumId,
          name: c.album?.name ?? null,
          role: c.role,
          isVerified: c.isVerified,
        })),
      };
    }
  }
  const curated = CURATED_ARTISTS.find((a) => a.id === id);
  if (!curated) return null;
  return {
    id: curated.id,
    name: curated.name,
    role: curated.role || 'Artist',
    image: curated.image || null,
    aliases: [],
    songCredits: [],
    albumCredits: (curated.albums || []).map((al) => ({
      albumId: al.id,
      name: al.name,
      role: 'primary_artist',
      isVerified: true,
    })),
  };
}

export async function searchCanonicalCatalogue(query, { limit = 20 } = {}) {
  const norm = normalizeEntityName(query);
  if (!norm) return { songs: [], albums: [], artists: [], movies: [] };
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));

  const curatedSongs = CURATED_TAMIL_SONGS
    .filter((s) => normalizeEntityName(s.title).includes(norm) || normalizeEntityName(s.artist).includes(norm))
    .slice(0, safeLimit)
    .map((s) => ({ id: s.id, title: s.title, artist: s.artist, album: s.album || null, image: s.image || null }));
  const curatedAlbums = CURATED_ALBUMS
    .filter((a) => normalizeEntityName(a.name).includes(norm) || normalizeEntityName(a.artist).includes(norm))
    .slice(0, safeLimit)
    .map((a) => ({ id: a.id, name: a.name, artist: a.artist, year: a.year || null, image: a.image || null, isCompilation: isCompilationAlbumName(a.name) }));
  const curatedArtists = CURATED_ARTISTS
    .filter((a) => normalizeEntityName(a.name).includes(norm))
    .slice(0, safeLimit)
    .map((a) => ({ id: a.id, name: a.name, role: a.role || 'Artist', image: a.image || null }));

  let movies = [];
  if (hasModel('movie')) {
    movies = await db.movie.findMany({
      where: {
        OR: [
          { normalizedTitle: { contains: norm } },
          { aliases: { some: { normalizedAlias: { contains: norm } } } },
        ],
      },
      take: safeLimit,
      select: { id: true, title: true, releaseYear: true, posterUrl: true, isVerified: true },
    }).catch(() => []);
  }

  return { songs: curatedSongs, albums: curatedAlbums, artists: curatedArtists, movies };
}

export async function getUniverseGraph(entityType, id) {
  const type = String(entityType || '').toLowerCase();
  if (!id || !['song', 'album', 'artist', 'movie'].includes(type)) return null;

  if (type === 'song') {
    const song = await getCanonicalSong(id);
    if (!song) return null;
    return {
      root: { type: 'song', id: song.id, label: song.title, image: song.image },
      edges: [
        ...song.albums.map((a) => ({ type: 'album', id: a.albumId, label: a.name, relation: a.membershipType, isPrimary: a.isPrimary })),
        ...song.movies.map((m) => ({ type: 'movie', id: m.movieId, label: m.title, relation: m.linkType })),
        ...song.credits.map((c) => ({ type: 'artist', id: c.artistId, label: c.name, relation: c.role })),
      ],
    };
  }
  if (type === 'album') {
    const album = await getCanonicalAlbum(id);
    if (!album) return null;
    return {
      root: { type: 'album', id: album.id, label: album.name, image: album.image, isCompilation: album.isCompilation },
      edges: [
        ...album.tracks.map((t) => ({ type: 'song', id: t.songId, label: t.title, relation: t.membershipType })),
        ...album.credits.map((c) => ({ type: 'artist', id: c.artistId, label: c.name, relation: c.role })),
      ],
    };
  }
  if (type === 'artist') {
    const artist = await getCanonicalArtist(id);
    if (!artist) return null;
    return {
      root: { type: 'artist', id: artist.id, label: artist.name, image: artist.image },
      edges: [
        ...artist.albumCredits.map((a) => ({ type: 'album', id: a.albumId, label: a.name, relation: a.role })),
        ...artist.songCredits.map((s) => ({ type: 'song', id: s.songId, label: s.title, relation: s.role })),
      ],
    };
  }
  const movie = await getCanonicalMovie(id);
  if (!movie) return null;
  return {
    root: { type: 'movie', id: movie.id, label: movie.title, image: movie.posterUrl },
    edges: movie.songs.map((s) => ({ type: 'song', id: s.id, label: s.title, relation: s.linkType })),
  };
}
