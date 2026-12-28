import { levenshteinRatio, compareVersions, isDerivativeRelease } from '../related/identity.js';
import { randomUUID, createHash } from 'node:crypto';
import { db } from '../../prisma/client.js';
import { CURATED_TAMIL_SONGS } from '../music/localAudioProvider.js';
import { musicService } from '../music/providerManager.js';
import { isCompilationAlbumName, isValidSongArtworkUrl } from '../music/songMetadata.js';
import { detectLanguage } from '../music/searchHelpers.js';
import { resolveSongs } from '../queueState/resolve.js';
import { getSignalsStore } from '../related/signalsStore.js';
import {
  areMoviesCompatible,
  hasExplicitLanguageConflict,
  isSameImportRecording,
} from './youtubeMatching.js';
import {
  cache,
  ImportError,
  readPlaylist,
  resolveUrl,
} from './playlistUrlResolver.js';
import {
  getDailyImportCount,
  MAX_DAILY_IMPORTS,
  recordImport,
  serializeImport,
} from './store.js';

const previews = cache(100, 600000);
const normalize = (value) =>
  String(value || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const filmSuffix = /\s*[-(] *from ["“]([^"”]+)["”]\)?$/;
const titleOf = (t) => normalize(t.title).replace(filmSuffix, '');
function filmOf(track) {
  const embedded = normalize(track.title).match(filmSuffix)?.[1];
  return normalize(embedded || track.movie || track.album);
}
function compatibleFilms(a, b) {
  const left = filmOf(a);
  const right = filmOf(b);
  if (!left || !right) return true;
  if (left === right) return true;
  return areMoviesCompatible(left, right);
}
const artistOf = (t) => normalize(t.artist).replace(/ - topic$/, '');
const canonical = (s) => s.canonicalId || s.canonicalGroupId || s.id;

function score(track, song, fuzzy) {
  if (
    song.isPlayable === false ||
    song.isHidden ||
    song.deletedAt ||
    !compatibleFilms(track, song) ||
    hasExplicitLanguageConflict(track, song) ||
    isDerivativeRelease(track) !== isDerivativeRelease(song)
  )
    return 0;
  const a = artistOf(track),
    b = artistOf(song);
  const album = normalize(track.album),
    other = normalize(song.album);
  const delta =
    track.duration && song.duration
      ? Math.abs(track.duration - song.duration)
      : null;
  if ((a && b && a !== b) || (album && other && album !== other) || delta > 4)
    return 0;
  const sameArtist = a && a === b;
  const sameAlbum = filmOf(track) && filmOf(track) === filmOf(song);
  const title = titleOf(track),
    candidate = titleOf(song);
  if (!title || !candidate) return 0;
  if (title === candidate) {
    if (sameArtist) return sameAlbum ? 5 : 4;
    if (sameAlbum) return 3;
    // A title without credits needs an independent duration check.
    return !a && !album && delta !== null && delta <= 2 ? 2 : 0;
  }
  if (!fuzzy || !sameArtist || !(sameAlbum || (delta !== null && delta <= 2)))
    return 0;
  // One spelling edit on a longer title only. Never merge numbered versions.
  if (
    title.length < 10 ||
    title.length > 120 ||
    Math.abs(title.length - candidate.length) > 1 ||
    title.slice(0, 3) !== candidate.slice(0, 3) ||
    title.replace(/\D/g, '') !== candidate.replace(/\D/g, '')
  )
    return 0;
  return levenshteinRatio(title, candidate) >=
    1 - 1 / Math.max(title.length, candidate.length)
    ? 1
    : 0;
}

export function exactMatch(track, candidates, fuzzy = false) {
  let tied = [];
  let highest = 0;
  for (const song of candidates) {
    const rank = score(track, song, fuzzy);
    if (rank > highest) {
      highest = rank;
      tied = [song];
    } else if (rank && rank === highest) {
      tied.push(song);
    }
  }
  if (tied.length === 0) return undefined;
  if (tied.length === 1) return tied[0];

  for (let i = 0; i < tied.length; i++) {
    for (let j = i + 1; j < tied.length; j++) {
      if (canonical(tied[i]) !== canonical(tied[j]) || !isSameImportRecording(tied[i], tied[j])) {
        return undefined;
      }
    }
  }
  return [...tied].sort(compareVersions)[0];
}
async function catalog(client, tracks) {
  const titles = [
    ...new Set(
      tracks
        .filter((t) => !t.unavailable)
        .flatMap((t) => [titleOf(t), normalize(t.title), t.alternateTitle ? normalize(t.alternateTitle) : null].filter(Boolean))
    ),
  ];
  const byTitle = new Map(),
    byArtist = new Map();
  function add(s) {
    for (const [index, key] of [
      [byTitle, titleOf(s)],
      [byArtist, artistOf(s)],
    ]) {
      if (!key) continue;
      if (!index.has(key)) index.set(key, new Map());
      index.get(key).set(s.id, s);
    }
  }
  // A persisted moderation decision overrides the curated fallback even
  // when an editor has also changed the title or artist.
  const curated = new Map(CURATED_TAMIL_SONGS.map((song) => [song.id, song]));
  const stored = await client.song.findMany({
    where: { id: { in: [...curated.keys()] } },
  });
  for (const song of stored) {
    if (curated.has(song.id)) curated.set(song.id, song);
  }
  curated.forEach(add);
  for (let i = 0; i < titles.length; i += 200) {
    const songs = await client.song.findMany({
      where: { title: { in: titles.slice(i, i + 200), mode: 'insensitive' } },
    });
    songs.forEach(add);
  }
  const needsFuzzy = (t) =>
    !t.unavailable &&
    !byTitle.has(titleOf(t)) &&
    titleOf(t).length >= 10 &&
    artistOf(t) &&
    (filmOf(t) || t.duration);
  const artists = [...new Set(tracks.filter(needsFuzzy).map(artistOf))];
  for (let i = 0; i < artists.length; i += 200) {
    const songs = await client.song.findMany({
      where: { artist: { in: artists.slice(i, i + 200), mode: 'insensitive' } },
    });
    songs.forEach(add);
  }
  return tracks.map((t) => {
    if (t.unavailable) return null;
    const exact = byTitle.get(titleOf(t));
    if (exact) return exactMatch(t, exact.values());
    if (needsFuzzy(t))
      return exactMatch(t, byArtist.get(artistOf(t))?.values() || [], true);
    return null;
  });
}
async function destination(client, id, userId, required) {
  const p = await client.playlist.findUnique({
    where: { id },
    include: { songs: { include: { song: true } } },
  });
  if ((required && !p) || (p && p.userId !== userId))
    throw new ImportError(404, 'Destination playlist not found.');
  const metadata =
    p &&
    (await client.playlistMetadata.findUnique({ where: { playlistId: id } }));
  const songs = p?.songs.map((row) => row.song) || [];
  return {
    playlist: p,
    songs,
    tracks: (metadata?.tracks || []).filter(
      (t) => !t.songId || songs.some((s) => s.id === t.songId)
    ),
  };
}
const sourceKey = (track) => track.provider + ':' + track.sourceId;

function classify(data, dest, skippedIndices = new Set()) {
  const existing = new Map(dest.tracks.map((t) => [sourceKey(t), t]));
  const songsByCanon = new Map();
  for (const song of dest.songs) {
    const key = canonical(song);
    if (!songsByCanon.has(key)) songsByCanon.set(key, []);
    songsByCanon.get(key).push(song);
  }
  const seen = new Set();
  const plannedByCanon = new Map();
  return data.tracks.map((t, i) => {
    const match = data.matches[i];
    const key = sourceKey({ provider: data.provider, sourceId: t.sourceId });
    const previous = existing.get(key);
    const linkedMatch =
      match &&
      (songsByCanon.get(canonical(match)) || []).find(
        (s) => s.id === match.id || isSameImportRecording(s, match)
      );
    const plannedMatch =
      match &&
      (plannedByCanon.get(canonical(match)) || []).find(
        (s) => s.id === match.id || isSameImportRecording(s, match)
      );
    const linkedId = linkedMatch?.id;
    const plannedId = plannedMatch?.id;
    const upgrade = previous && !previous.songId && match;
    let status;
    if (t.unavailable) status = 'Unavailable';
    else if (!upgrade && (previous || linkedId)) status = 'Already added';
    else if (seen.has(key) || (!upgrade && plannedId)) status = 'Duplicate';
    else if (skippedIndices.has(i)) status = 'Skipped';
    else {
      status = match ? 'Matched' : 'Unmatched';
      seen.add(key);
      if (match && !linkedId && !plannedId) {
        const cKey = canonical(match);
        if (!plannedByCanon.has(cKey)) plannedByCanon.set(cKey, []);
        plannedByCanon.get(cKey).push(match);
      }
    }
    return {
      ...t,
      provider: data.provider,
      playlistUrl: data.playlistUrl,
      matchReason:
        status === 'Matched' && match
          ? titleOf(t) === titleOf(match)
            ? 'Exact title'
            : 'Close spelling'
          : undefined,
      songId: status === 'Skipped' ? undefined : (linkedId || plannedId || match?.id),
      image: match && isValidSongArtworkUrl(match.image) && !isCompilationAlbumName(match.album)
        ? match.image
        : (isValidSongArtworkUrl(t.image) && t.image !== data.image ? t.image : null),
      ...(match?.album ? { album: match.album } : {}),
      ...(match?.singers ? { singers: match.singers } : {}),
      ...(match?.composer ? { composer: match.composer } : {}),
      ...(match?.language ? { language: match.language } : {}),
      status,
    };
  });
}
export async function preview(userId, { url, playlistId, connected }) {
  const source = resolveUrl(url);
  const defaultId = createHash('sha256')
    .update(JSON.stringify([userId, source]))
    .digest('hex')
    .slice(0, 32);
  const dest = await destination(
    db,
    playlistId || defaultId,
    userId,
    !!playlistId
  );
  const data = await readPlaylist(source, userId, connected);
  data.matches = await catalog(db, data.tracks);
  return makePreview(userId, defaultId, playlistId, data, dest);
}
function ownedPreview(userId, previewId) {
  const entry = previews.get(previewId);
  if (!entry || entry.userId !== userId)
    throw new ImportError(404, 'Preview expired. Preview the link again.');
  return entry;
}
// Reuse provider metadata without spending quota when the destination changes.
export async function changeDestination(userId, { previewId, playlistId }) {
  const { data, defaultId } = ownedPreview(userId, previewId);
  const dest = await destination(
    db,
    playlistId || defaultId,
    userId,
    !!playlistId
  );
  return makePreview(userId, defaultId, playlistId, data, dest);
}
function statistics(rows) {
  const count = (status) => rows.filter((row) => row.status === status).length;
  const duplicates = count('Already added') + count('Duplicate');
  const unavailable = count('Unavailable');
  const manuallySkipped = count('Skipped');
  return {
    total: rows.length,
    matched: count('Matched'),
    unmatched: count('Unmatched'),
    duplicates,
    unavailable,
    ...(manuallySkipped > 0 ? { manuallySkipped } : {}),
    skipped: duplicates + unavailable + manuallySkipped,
  };
}
function makePreview(userId, defaultId, playlistId, data, dest) {
  const id = playlistId || defaultId;
  const previewId = randomUUID();
  previews.set(previewId, {
    userId,
    id,
    data,
    defaultId,
    publicAtPreview: !!dest.playlist?.isPublic,
    required: !!playlistId || !!dest.playlist,
  });
  const tracks = classify(data, dest);
  return {
    previewId,
    stats: statistics(tracks),
    name: data.title.slice(0, 100),
    unavailableCount: tracks.filter((t) => t.unavailable).length,
    truncated: !!data.truncated,
    suggestedName: data.title,
    // Parsed-song format for clients that batch through /import/match.
    songs: tracks
      .filter((t) => !t.unavailable)
      .map(({ title, rawTitle, artist, album, channel, language, duration, url }) => ({
        title: rawTitle || title,
        artist,
        album: album || '',
        channel: channel || '',
        language: language || '',
        duration,
        sourceUrl: url,
      })),
    playlistUrl: data.playlistUrl,
    title: data.title,
    image: data.image,
    provider: data.provider,
    destination: dest.playlist?.name,
    isPublic: !!dest.playlist?.isPublic,
    tracks,
  };
}

const overrideResolveIo = {
  byIds: (ids) => getSignalsStore().songsByIds(ids),
  fetchOne: (id) => musicService.getSong(id),
  save: async (s) => {
    const existing = await db.song.findUnique({ where: { id: s.id } }).catch(() => null);
    if (!existing) {
      await db.song.create({
        data: {
          id: s.id,
          title: s.title,
          artist: s.artist || s.singers || 'Tamil Artist',
          album: s.album ?? null,
          image: s.image ?? null,
          duration: s.duration || 210,
          streamUrl: s.streamUrl ?? null,
          isPlayable: true,
        },
      });
    }
  },
};

async function save(
  client,
  userId,
  { id, data, required, publicAtPreview },
  name,
  overrides,
  { description = '', tamilOnly = false } = {}
) {
  const dest = await destination(client, id, userId, required);
  if (!publicAtPreview && dest.playlist?.isPublic)
    throw new ImportError(409, 'The destination is now public. Preview again.');
  // Recheck within the same transaction as the writes. Never substitute a
  // different recording or promote a track the user previewed as unmatched.
  const current = await catalog(client, data.tracks);
  const matches = data.matches.map((previous, i) => {
    if (!previous) return null;
    if (current[i]?.id !== previous.id)
      throw new ImportError(
        409,
        'A catalog match changed. Preview the playlist again.'
      );
    return current[i];
  });
  const skippedIndices = new Set();
  if (Array.isArray(overrides) && overrides.length > 0) {
    const overrideIds = [...new Set(overrides.map((o) => o.songId).filter(Boolean))];
    const resolvedMap = overrideIds.length
      ? await resolveSongs(overrideIds, { ...overrideResolveIo, maxLookups: overrideIds.length })
      : {};
    const stored = overrideIds.length
      ? await client.song.findMany({ where: { id: { in: overrideIds } } })
      : [];
    const storedMap = new Map(stored.map((s) => [s.id, s]));
    for (const o of overrides) {
      if (o.index < 0 || o.index >= data.tracks.length) continue;
      if (data.tracks[o.index]?.unavailable) continue;
      if (o.songId === null) {
        skippedIndices.add(o.index);
        matches[o.index] = null;
        continue;
      }
      const candidate = storedMap.get(o.songId) || resolvedMap[o.songId];
      if (!candidate || candidate.isHidden || candidate.deletedAt || candidate.isPlayable === false) {
        throw new ImportError(422, 'One or more selected recordings are unavailable.');
      }
      matches[o.index] = candidate;
    }
  }
  const rows = classify({ ...data, matches }, dest, skippedIndices);
  let rejectedLanguage = 0;
  const filteredRows = rows.map((t, i) => {
    if (!tamilOnly || !['Matched', 'Unmatched'].includes(t.status)) return t;
    const m = matches[i];
    const lang = String(m?.language || t.language || detectLanguage(m || t) || '').trim().toLowerCase();
    if (lang && lang !== 'tamil' && lang !== 'other' && lang !== 'unknown') {
      rejectedLanguage += 1;
      return { ...t, status: 'Skipped', songId: undefined };
    }
    return t;
  });
  const additions = filteredRows.filter((t) =>
    ['Matched', 'Unmatched'].includes(t.status)
  );
  const playable = additions.filter((t) => t.songId);
  const result = {
    ...statistics(filteredRows),
    rejectedLanguage,
    added: additions.length,
    truncated: !!data.truncated,
  };
  if (!additions.length) {
    if (!dest.playlist)
      throw new ImportError(422, rejectedLanguage > 0 ? 'No verified Tamil songs to import.' : 'No available tracks to import.');
    return { ...result, playlist: { id, name: dest.playlist.name } };
  }
  if ((await getDailyImportCount(userId, client)) >= MAX_DAILY_IMPORTS)
    throw new ImportError(429, 'Daily import limit reached.');
  const playlist =
    dest.playlist ||
    (await client.playlist.create({
      data: {
        id,
        name: name || data.title.slice(0, 100),
        ...(description ? { description } : data.description ? { description: String(data.description).slice(0, 500) } : {}),
        userId,
        isPublic: false,
      },
    }));
  let position = (dest.playlist?.songs || []).reduce(
    (n, r) => Math.max(n, r.position + 1),
    0
  );
  const linked = new Set(dest.songs.map((song) => song.id));
  const links = [];
  for (const { songId } of playable) {
    if (linked.has(songId)) continue;
    linked.add(songId);
    const curated = CURATED_TAMIL_SONGS.find((s) => s.id === songId);
    if (curated) {
      const { title, artist, album, image, duration } = curated;
      await client.song.upsert({
        where: { id: songId },
        create: { id: songId, title, artist, album, image, duration },
        update: {},
      });
    }
    links.push({ playlistId: id, songId, position: position++ });
  }
  if (links.length && client.playlistSong.createMany)
    await client.playlistSong.createMany({ data: links });
  else for (const row of links) await client.playlistSong.create({ data: row });
  // Replacing an existing source key preserves its position and removes the
  // metadata-only placeholder, even if the song was already added manually.
  const bySource = new Map(dest.tracks.map((t) => [sourceKey(t), t]));
  for (const track of additions) bySource.set(sourceKey(track), track);
  const tracks = JSON.parse(JSON.stringify([...bySource.values()]));
  await client.playlistMetadata.upsert({
    where: { playlistId: id },
    create: { playlistId: id, tracks },
    update: { tracks },
  });
  await recordImport(
    {
      userId,
      totalSongs: rows.length,
      matched: playable.length,
      notFound: result.unmatched + result.unavailable,
      source: data.provider,
      playlistId: id,
    },
    client
  );
  return { ...result, playlist: { id, name: playlist.name } };
}
export async function confirm(userId, { previewId, name, description, tamilOnly, overrides }) {
  const entry = ownedPreview(userId, previewId);
  return serializeImport(userId, (tx) => save(tx, userId, entry, name, overrides, { description, tamilOnly }));
}
