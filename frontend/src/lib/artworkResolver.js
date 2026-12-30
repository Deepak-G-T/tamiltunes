/**
 * Single source of truth for song-specific album artwork and canonical metadata resolution.
 *
 * Rules:
 * - Never use radio, playlist, artist profile, or compilation/collection covers as song artwork.
 * - Cache resolved artwork/metadata by stable track/provider ID and invalidate mismatched/stale entries.
 * - Match candidate tracks strictly by song identity (title, duration, artist/composer), never loosely by title alone.
 */
import api from '../services/api';
import { isCompilationAlbumName, inferProviderId, normalizeSongMetadata } from './songMetadata';
import { sameSong } from './songIdentity';

const PLACEHOLDER_OR_ARTIST_ART_RE = /images\.unsplash\.com\/photo-1511671782779|\/artists\//i;
const GENERIC_ARTIST_RE = /^(?:tamil artist|unknown artist|various artists)$/i;
const SAAVN_CDN_500_RE = /(saavncdn\.com|jiosaavn\.com).*500x500\.jpg/i;

export function getSizedArtworkUrl(url, size = 'thumb') {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (size === 'thumb' && SAAVN_CDN_500_RE.test(trimmed)) {
    return trimmed.replace(/500x500\.jpg/gi, '150x150.jpg');
  }
  return trimmed;
}

const artworkCache = new Map();
const inFlightResolutions = new Map();

export function isValidSongArtworkUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/svg+xml')) return false;
  if (PLACEHOLDER_OR_ARTIST_ART_RE.test(trimmed)) return false;
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/');
}

export function isCollectionOrPlaylistSong(song) {
  if (!song) return false;
  if (isCompilationAlbumName(song.album)) return true;
  if (song.artworkType && ['playlist', 'radio', 'artist', 'collection'].includes(String(song.artworkType).toLowerCase())) {
    return true;
  }
  return false;
}

export function getCanonicalTrackKey(songOrId) {
  if (!songOrId) return '';
  if (typeof songOrId === 'string') return songOrId.trim();
  const id = String(songOrId.id || '').trim();
  if (id) return id;
  const pid = inferProviderId(songOrId);
  if (pid && songOrId.provider) return `${songOrId.provider}_${pid}`;
  return pid || '';
}

export function getVerifiedSongArtwork(song) {
  if (!song) return null;
  if (song.artworkTrackId && song.id && song.artworkTrackId !== song.id) return null;
  if (isCollectionOrPlaylistSong(song)) return null;
  return isValidSongArtworkUrl(song.image) ? song.image.trim() : null;
}

function hasReliableArtist(song) {
  const artist = String(song?.artist || song?.singers || '').trim();
  return Boolean(artist) && !GENERIC_ARTIST_RE.test(artist);
}

export function needsCanonicalArtworkResolution(song) {
  if (!song || !song.id) return false;
  if (!getVerifiedSongArtwork(song)) return true;
  if (isCollectionOrPlaylistSong(song)) return true;
  if (!hasReliableArtist(song)) return true;
  return false;
}

export function getCachedCanonicalSong(song) {
  const key = getCanonicalTrackKey(song);
  if (!key) return null;
  const cached = artworkCache.get(key);
  if (!cached) return null;
  if (!isValidSongArtworkUrl(cached.image) || isCompilationAlbumName(cached.album) || (cached.artworkTrackId && cached.artworkTrackId !== key)) {
    artworkCache.delete(key);
    return null;
  }
  return mergeCanonicalMetadata(song, cached);
}

export function invalidateArtworkCache(songOrId) {
  const key = getCanonicalTrackKey(songOrId);
  if (key) artworkCache.delete(key);
}

export function clearArtworkCache() {
  artworkCache.clear();
  inFlightResolutions.clear();
}

export function mergeCanonicalMetadata(baseSong, canonical) {
  if (!baseSong) return canonical || null;
  if (!canonical) return baseSong;
  const verifiedArt = getVerifiedSongArtwork(canonical);
  const baseHasVerifiedArt = Boolean(getVerifiedSongArtwork(baseSong));
  const useCanonicalAlbum =
    Boolean(canonical.album) &&
    !isCompilationAlbumName(canonical.album) &&
    (isCompilationAlbumName(baseSong.album) || !baseSong.album);
  const useCanonicalArtist =
    hasReliableArtist(canonical) &&
    (isCollectionOrPlaylistSong(baseSong) || !hasReliableArtist(baseSong));

  return {
    ...baseSong,
    ...(verifiedArt && (!baseHasVerifiedArt || isCollectionOrPlaylistSong(baseSong))
      ? { image: verifiedArt, artworkTrackId: baseSong.id || canonical.id }
      : {}),
    ...(useCanonicalAlbum ? { album: canonical.album } : {}),
    ...(canonical.movie && (isCompilationAlbumName(baseSong.album) || !baseSong.movie) ? { movie: canonical.movie } : {}),
    ...(useCanonicalArtist
      ? {
          artist: canonical.artist,
          ...(canonical.singers ? { singers: canonical.singers } : {}),
          ...(canonical.primaryArtist ? { primaryArtist: canonical.primaryArtist } : {}),
        }
      : {}),
    ...(!baseSong.composer && canonical.composer ? { composer: canonical.composer } : {}),
    ...(!baseSong.lyricist && canonical.lyricist ? { lyricist: canonical.lyricist } : {}),
    ...(!baseSong.year && canonical.year ? { year: canonical.year } : {}),
    ...((!baseSong.duration || baseSong.durationEstimated) && canonical.duration > 0
      ? { duration: canonical.duration, durationEstimated: false }
      : {}),
    metadataSource: canonical.metadataSource || baseSong.metadataSource || 'canonical',
  };
}

/**
 * Prepare a song for immediate display when playback starts:
 * - Applies any verified cached canonical metadata/artwork.
 * - Strips unverified compilation/radio/playlist/artist artwork so the player shows a neutral
 *   fallback instead of displaying the wrong collection cover.
 */
export function sanitizeSongForImmediateDisplay(song) {
  if (!song) return null;
  const cached = getCachedCanonicalSong(song);
  if (cached && getVerifiedSongArtwork(cached)) {
    return cached;
  }
  const verifiedArt = getVerifiedSongArtwork(song);
  if (verifiedArt === song.image) return song;
  return {
    ...song,
    image: verifiedArt,
  };
}

export function isStrictCanonicalMatch(target, candidate) {
  if (!target || !candidate) return false;
  if (!getVerifiedSongArtwork(candidate)) return false;
  if (target.id && candidate.id === target.id) {
    return !isCollectionOrPlaylistSong(candidate);
  }
  const normTarget = normalizeSongMetadata(target);
  const normCand = normalizeSongMetadata(candidate);
  if (normTarget.language && normCand.language && normTarget.language !== 'other' && normCand.language !== 'other' && normTarget.language !== normCand.language) {
    return false;
  }
  return sameSong(
    { ...target, title: normTarget.title, artist: normTarget.artist, singers: normTarget.singers, album: normTarget.album },
    { ...candidate, title: normCand.title, artist: normCand.artist, singers: normCand.singers, album: normCand.album }
  );
}

const defaultFetchSongById = async (id) => {
  const { data } = await api.get(`/music/song/${encodeURIComponent(id)}`);
  return data?.data || data?.song || null;
};

const defaultSearchSongs = async (query, lang = 'all') => {
  const { data } = await api.get('/music/search', {
    params: { query, type: 'songs', lang: lang || 'all' },
  });
  return data?.data?.songs || data?.songs || [];
};

/**
 * Resolve canonical song-specific metadata and album artwork for a track.
 * Deduplicates concurrent requests per track key and caches verified results.
 */
export async function resolveCanonicalSong(song, deps = {}) {
  if (!song || !song.id) return { song, resolved: false };
  const trackKey = getCanonicalTrackKey(song);

  const cached = getCachedCanonicalSong(song);
  if (cached && !needsCanonicalArtworkResolution(cached)) {
    return { song: cached, resolved: true, fromCache: true };
  }

  if (!needsCanonicalArtworkResolution(song)) {
    const verified = { ...song, artworkTrackId: song.id };
    artworkCache.set(trackKey, verified);
    return { song: verified, resolved: true, fromCache: false };
  }

  if (inFlightResolutions.has(trackKey)) {
    const shared = await inFlightResolutions.get(trackKey);
    return {
      song: shared ? mergeCanonicalMetadata(song, shared) : sanitizeSongForImmediateDisplay(song),
      resolved: Boolean(shared && getVerifiedSongArtwork(shared)),
      deduped: true,
    };
  }

  const fetchSongById = deps.fetchSongById || defaultFetchSongById;
  const searchSongs = deps.searchSongs || defaultSearchSongs;

  const task = (async () => {
    try {
      const byId = await fetchSongById(song.id).catch(() => null);
      if (byId && isStrictCanonicalMatch(song, byId)) {
        const merged = mergeCanonicalMetadata(song, byId);
        if (getVerifiedSongArtwork(merged)) {
          artworkCache.set(trackKey, { ...merged, artworkTrackId: song.id });
          return merged;
        }
      }

      const meta = normalizeSongMetadata(song);
      const cleanTitle = meta.title.replace(/\s*[([].*?[)\]]/g, ' ').replace(/\s+/g, ' ').trim();
      const artistHint = hasReliableArtist(song) ? String(meta.primaryArtist || '').trim() : '';
      const query = [cleanTitle, artistHint].filter(Boolean).join(' ').trim();
      if (!query) return null;

      const candidates = await searchSongs(query, song.language || 'all').catch(() => []);
      const match = (Array.isArray(candidates) ? candidates : []).find((c) => isStrictCanonicalMatch(song, c));
      if (match) {
        const merged = mergeCanonicalMetadata(song, match);
        if (getVerifiedSongArtwork(merged)) {
          artworkCache.set(trackKey, { ...merged, artworkTrackId: song.id });
          return merged;
        }
      }
      return null;
    } finally {
      inFlightResolutions.delete(trackKey);
    }
  })();

  inFlightResolutions.set(trackKey, task);
  const resolvedCanonical = await task;
  if (resolvedCanonical) {
    return { song: mergeCanonicalMetadata(song, resolvedCanonical), resolved: true };
  }
  return { song: sanitizeSongForImmediateDisplay(song), resolved: false };
}
