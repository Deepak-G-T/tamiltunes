import assert from 'node:assert/strict';
import { once } from 'node:events';
import app from '../src/app.js';
import { musicService } from '../src/services/music/providerManager.js';
import {
  db,
  initDb,
  usingPostgres,
  closeDb,
  getPrismaClient,
} from '../src/prisma/client.js';
import {
  importConfigWarnings,
  resolveUrl,
  readPlaylist,
} from '../src/services/playlistImport/playlistUrlResolver.js';
import { exactMatch } from '../src/services/playlistImport/directImport.js';

const id = '01234567890123456789ab';
const url = 'https://open.spotify.com/playlist/' + id + '?si=test';
const spotify = resolveUrl(url);
assert.deepEqual(spotify, { provider: 'spotify', id });
const yt = resolveUrl('https://music.youtube.com/playlist?x=1&list=PL_123');
assert.equal(yt.id, 'PL_123');
for (const share of [
  'spotify:playlist:' + id,
  url.replace('/playlist/', '/intl-in/playlist/'),
  url.replace('/playlist/', '/user/owner/playlist/'),
  url.replace('/playlist/', '/embed/playlist/'),
])
  assert.deepEqual(resolveUrl(share), spotify);
assert.deepEqual(
  resolveUrl('https://www.youtube.com/playlist?list=PL_123&si=share'),
  yt
);
assert.equal(
  resolveUrl('https://music.youtube.com/watch?v=abcdefghijk').single,
  true
);
assert.deepEqual(
  resolveUrl('https://music.youtube.com/watch?v=abcdefghijk&list=PL_123'),
  yt
);
for (const bad of [
  'https://spotify.link/opaque',
  'https://www.youtube.com/playlist?list=PL_123&list=PL_456',
  'https://www.youtube.com.evil.test/playlist?list=PL_123',
  url.replace('com', 'com.evil.test'),
  url.replace(id, 'abc'),
  'file:///playlist',
  'https://music.youtube.com/playlist?list=../x',
  'https://music.youtube.com/watch?v=bad',
]) {
  assert.throws(() => resolveUrl(bad), { status: 400 });
}
const song = {
  id: 'catalog',
  title: 'One Song',
  artist: 'Artist',
  duration: 180,
  isPlayable: true,
};
assert.equal(exactMatch(song, [song]), song);
for (const variant of [
  { title: 'One Song Live' },
  { artist: 'Other' },
  { duration: 190 },
  { album: 'Other', artist: '' },
]) {
  assert.equal(exactMatch({ ...song, ...variant }, [song]), undefined);
}
assert.equal(exactMatch(song, [song, { ...song, id: 'two' }]), undefined);
const recording = { ...song, title: 'Beautiful Melody', album: 'Movie A' };
const typo = { ...recording, title: 'Beautiful Melodi' };
assert.equal(
  exactMatch({ ...recording, artist: '', duration: 0 }, [recording]),
  recording
);
assert.equal(exactMatch(typo, [recording], true), recording);
assert.equal(exactMatch(typo, [recording, typo], true), typo);
for (const conflict of [
  { artist: 'Another' },
  { album: 'Movie B' },
  { duration: 205 },
  { title: 'Beautiful Melody Live' },
]) {
  assert.equal(
    exactMatch({ ...typo, ...conflict }, [recording], true),
    undefined
  );
}
assert.equal(
  exactMatch(typo, [recording, { ...recording, id: 'another' }], true),
  undefined
);
// F-01: stripping a title suffix must not discard conflicting film evidence.
const filmTrack = { ...song, title: 'One Song (From "Movie A")' };
assert.equal(
  exactMatch(filmTrack, [{ ...song, title: 'One Song - From “Movie B”' }]),
  undefined
);
assert.equal(exactMatch(filmTrack, [{ ...song, movie: 'Movie B' }]), undefined);
assert.equal(exactMatch(filmTrack, [{ ...song, album: 'Movie B' }]), undefined);
assert.equal(
  exactMatch(filmTrack, [{ ...song, title: 'One Song - From “Movie A”' }])?.id,
  song.id
);
delete process.env.SPOTIFY_CLIENT_BASIC;
delete process.env.SPOTIFY_CLIENT_ID;
delete process.env.YOUTUBE_DATA_API_KEY;
await assert.rejects(readPlaylist(spotify, 'u'), { status: 503 });
await assert.rejects(readPlaylist(yt, 'u'), { status: 503 });
Object.assign(process.env, {
  SPOTIFY_CLIENT_ID: 'mock',
  SPOTIFY_CLIENT_SECRET: 'mock',
  YOUTUBE_DATA_API_KEY: 'mock',
  SPOTIFY_REDIRECT_URI:
    'https://example.org/api/playlists/import/spotify/callback',
});
assert.deepEqual(importConfigWarnings(process.env), []);
assert.equal(importConfigWarnings({}).length, 3);
assert.equal(
  importConfigWarnings({
    ...process.env,
    SPOTIFY_REDIRECT_URI: 'http://example.org/callback',
  }).length,
  1
);
if (process.env.TT_IMPORT_PG_SOCKET) {
  const socket = process.env.TT_IMPORT_PG_SOCKET;
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(socket, /^\/[a-zA-Z0-9._/-]+$/);
  assert.equal(
    process.env.DATABASE_URL,
    'postgresql://postgres@localhost/import_regression?host=' + socket
  );
  await initDb();
  assert.equal(
    usingPostgres(),
    true,
    'PostgreSQL required, in-memory fallback forbidden'
  );
  const [localDb] = await getPrismaClient()
    .$queryRaw`SELECT current_database()::text AS name, inet_server_addr() IS NULL AS socket`;
  assert.deepEqual(localDb, { name: 'import_regression', socket: true });
  assert.equal(
    await db.user.count(),
    0,
    'This test requires an empty scratch database'
  );
  assert.equal(await db.song.count(), 0);
}
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api/';
const local = global.fetch;
const json = (body, status = 200) => Response.json(body, { status });
let privateList = false,
  fail = false;
const track = {
  type: 'track',
  name: song.title,
  artists: [{ name: song.artist }],
  duration_ms: 180000,
  id: 'track1',
};
const pages = [];
global.fetch = async (raw, options) => {
  const u = new URL(raw);
  if (u.hostname === 'accounts.spotify.com') {
    const expected =
      process.env.SPOTIFY_CLIENT_BASIC ||
      Buffer.from('mock:mock').toString('base64');
    assert.ok(options.headers.Authorization === 'Basic ' + expected);
    return json({
      access_token: 'test',
      expires_in: 3600,
      scope: 'playlist-read-private',
    });
  }
  if (u.hostname === 'api.spotify.com') {
    if (!u.pathname.endsWith('/items'))
      return json({ name: 'Imported', public: !privateList });
    pages.push(u.searchParams.get('offset'));
    if (u.searchParams.get('offset') === '0')
      return json({
        items: [{ item: track }, { item: track }],
        next: 'https://invalid.test',
      });
    if (fail) return json({}, 500);
    return json({
      items: [
        { item: null },
        { item: { ...track, id: 'track2', name: 'Unknown' } },
      ],
      next: null,
    });
  }
  assert.equal(u.hostname, 'www.googleapis.com');
  if (u.pathname.endsWith('/playlists'))
    return json({
      items: privateList ? [] : [{ snippet: { title: 'YouTube' } }],
    });
  if (fail)
    return json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403);
  if (u.searchParams.get('pageToken') === 'second')
    return json({ items: [{ snippet: { title: 'Deleted video' } }] });
  return json({
    items: [
      {
        snippet: {
          title: 'One Song',
          videoOwnerChannelTitle: 'Artist - Topic',
          resourceId: { videoId: 'abcdefghijk' },
        },
      },
    ],
    nextPageToken: 'second',
  });
};
async function call(path, token, body, status = 200) {
  const r = await local(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, status, data.message || path);
  return data;
}
try {
  await db.song.upsert({ where: { id: song.id }, create: song, update: {} });
  const register = async (name) =>
    (
      await call(
        'auth/register',
        null,
        { name, email: name + '@example.com', password: 'testPassword123' },
        201
      )
    ).token;
  const owner = await register('Owner'),
    other = await register('Other');
  const prefix = 'playlists/import/';
  for (const path of [
    'url',
    'preview',
    'destination',
    'confirm',
    'spotify',
    'spotify/pair',
  ])
    await call(prefix + path, null, {}, 401);
  process.env.SPOTIFY_CLIENT_BASIC = 'test-placeholder';
  delete process.env.SPOTIFY_CLIENT_ID;
  delete process.env.SPOTIFY_CLIENT_SECRET;
  const review = await call(prefix + 'url', owner, { url });
  delete process.env.SPOTIFY_CLIENT_BASIC;
  process.env.SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_SECRET = 'mock';
  assert.deepEqual(review.stats, {
    total: 4,
    matched: 1,
    unmatched: 1,
    duplicates: 1,
    unavailable: 1,
    skipped: 2,
  });
  assert.equal(review.suggestedName, 'Imported');
  assert.equal(review.songs.length, 3);
  assert.deepEqual(pages, ['0', '2']);
  assert.deepEqual(
    review.tracks.map((t) => t.status),
    ['Matched', 'Duplicate', 'Unavailable', 'Unmatched']
  );
  assert.equal(await db.playlist.count({}), 0);
  const body = { previewId: review.previewId };
  await call(prefix + 'confirm', other, body, 404);
  // F-01: test the actual catalog lookup in addition to the pure matcher.
  track.name = filmTrack.title;
  await db.song.update({ where: { id: song.id }, data: { movie: 'Movie B' } });
  const conflict = await call(prefix + 'preview', owner, { url });
  assert.equal(conflict.tracks[0].status, 'Unmatched');
  await db.song.update({ where: { id: song.id }, data: { movie: 'Movie A' } });
  const sameFilm = await call(prefix + 'url', owner, { url });
  assert.equal(sameFilm.tracks[0].songId, song.id);
  await db.song.update({ where: { id: song.id }, data: { movie: null } });
  track.name = song.title;
  // F-02: a stale preview must fail before making any writes.
  for (const change of [
    { isHidden: true },
    { isPlayable: false },
    { deletedAt: new Date() },
  ]) {
    await db.song.update({ where: { id: song.id }, data: change });
    await call(prefix + 'confirm', owner, body, 409);
    assert.equal(await db.playlist.count({}), 0);
    await db.song.update({
      where: { id: song.id },
      data: { isHidden: false, isPlayable: true, deletedAt: null },
    });
  }
  const { playlist, added, duplicates, unavailable, skipped } = await call(
    prefix + 'confirm',
    owner,
    body
  );
  assert.equal(skipped, 2);
  assert.deepEqual([added, duplicates, unavailable], [2, 1, 1]);
  assert.equal((await call(prefix + 'confirm', owner, body)).added, 0);
  const detail = (await call('playlists/' + playlist.id, owner)).playlist;
  assert.equal(detail.songs.length, 1);
  assert.equal(detail.sourceTracks[1].sourceId, 'track2');
  assert.equal(await db.song.count({}), 1);
  await call(prefix + 'url', other, { url, playlistId: playlist.id }, 404);
  assert.equal(
    (await call(prefix + 'url', owner, { url })).tracks[0].status,
    'Already added'
  );
  // F-03: a later match replaces the metadata-only row in place, once.
  const otherPreview = await call(prefix + 'url', other, { url });
  const otherImport = await call(prefix + 'confirm', other, {
    previewId: otherPreview.previewId,
  });
  const recovered = { ...song, id: 'recovered', title: 'Unknown' };
  await db.song.upsert({
    where: { id: recovered.id },
    create: recovered,
    update: {},
  });
  const retry = await call(prefix + 'url', owner, { url });
  assert.equal(retry.tracks[3].status, 'Matched');
  const retryBody = { previewId: retry.previewId };
  const upgraded = await call(prefix + 'confirm', owner, retryBody);
  assert.equal(upgraded.matched, 1);
  assert.equal((await call(prefix + 'confirm', owner, retryBody)).added, 0);
  const after = (await call('playlists/' + playlist.id, owner)).playlist;
  assert.deepEqual(
    after.songs.map((row) => row.song.id),
    [song.id, recovered.id]
  );
  assert.equal(after.sourceTracks.length, 2);
  assert.equal(after.sourceTracks[1].songId, recovered.id);
  assert.equal(after.sourceTracks[1].url, detail.sourceTracks[1].url);
  // If the user added the song manually, upgrade only the source metadata.
  const playlistId = otherImport.playlist.id;
  await db.playlistSong.create({
    data: { playlistId, songId: recovered.id, position: 7 },
  });
  const manual = await call(prefix + 'url', other, { url });
  await call(prefix + 'confirm', other, { previewId: manual.previewId });
  const linked = (await call('playlists/' + playlistId, other)).playlist;
  assert.equal(linked.sourceTracks[1].songId, recovered.id);
  assert.equal(linked.songs.length, 2);
  assert.equal(
    linked.songs.find((row) => row.songId === recovered.id).position,
    7
  );
  assert.equal(after.sourceTracks[0].playlistUrl, url.split('?')[0]);
  const beforePages = pages.length;
  const switchBody = { previewId: review.previewId, playlistId: playlist.id };
  await call(prefix + 'destination', other, switchBody, 404);
  await call(
    prefix + 'destination',
    owner,
    { ...switchBody, playlistId: otherImport.playlist.id },
    404
  );
  const switched = await call(prefix + 'destination', owner, switchBody);
  assert.equal(switched.tracks[0].status, 'Already added');
  assert.equal(pages.length, beforePages);
  const youtube = await readPlaylist(yt, 'u');
  assert.equal(youtube.tracks[0].sourceId, 'abcdefghijk');
  assert.equal(youtube.tracks[0].channel, 'Artist - Topic');
  assert.equal(youtube.tracks[1].unavailable, true);
  const selected = await call(prefix + 'url', owner, {
    url: 'https://music.youtube.com/playlist?list=PL_123',
    playlistId: playlist.id,
  });
  assert.equal(selected.tracks[0].status, 'Already added');
  const fresh = await call(prefix + 'url', owner, {
    url: 'https://music.youtube.com/watch?v=abcdefghijk',
  });
  const first = await call(prefix + 'confirm', owner, {
    previewId: fresh.previewId,
  });
  const saved = (await call('playlists/' + first.playlist.id, owner)).playlist;
  assert.equal(saved.sourceTracks[0].sourceId, 'abcdefghijk');
  assert.equal(saved.songs[0].song.id, song.id);
  assert.equal(saved.songs[0].song.videoId, usingPostgres() ? null : undefined);
  await db.playlist.update({
    where: { id: playlist.id },
    data: { isPublic: true },
  });
  await call(prefix + 'confirm', owner, body, 409);
  assert.equal(
    (await call('playlists/' + playlist.id, other)).playlist.sourceTracks,
    undefined
  );
  const youtubeUrl = 'https://www.youtube.com/playlist?list=PL_test';
  await call(prefix + 'url', other, { url: 'https://127.0.0.1/playlist' }, 400);
  await call(prefix + 'url', other, { url: 42 }, 400);
  delete process.env.YOUTUBE_DATA_API_KEY;
  await call(prefix + 'url', other, { url: youtubeUrl }, 503);
  process.env.YOUTUBE_DATA_API_KEY = 'mock';
  const providerFetch = global.fetch;
  let requests = 0;
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.pathname.endsWith('/playlists'))
      return json({ items: [{ snippet: { title: 'Large' } }] });
    assert.equal(u.pathname, '/youtube/v3/playlistItems');
    assert.equal(Number(u.searchParams.get('pageToken')), requests++);
    return json({
      items: Array.from({ length: 50 }, (_, i) => ({
        snippet: {
          title: 'Sample',
          resourceId: { videoId: String(requests * 50 + i).padStart(11, '0') },
        },
      })),
      nextPageToken: String(requests),
    });
  };
  const large = await call(prefix + 'url', other, { url: youtubeUrl });
  assert.equal(large.stats.total, 500);
  assert.equal(large.truncated, true);
  assert.equal(requests, 10);
  global.fetch = async (raw) =>
    new URL(raw).pathname.endsWith('/playlists')
      ? json({ items: [{ snippet: { title: 'Empty' } }] })
      : json({ items: [] });
  const empty = await call(prefix + 'url', other, { url: youtubeUrl }, 422);
  assert.match(empty.message, /empty/);
  global.fetch = providerFetch;
  privateList = true;
  await assert.rejects(readPlaylist(yt, 'u'), { status: 404 });
  await call(prefix + 'url', owner, { url }, 403);
  const auth = await call(prefix + 'spotify', owner, {});
  const state = new URL(auth.url).searchParams.get('state');
  const callback = base + prefix + 'spotify/callback?code=test&state=' + state;
  const pin = (await (await local(callback)).text()).match(
    /: ([a-f0-9]{12})/
  )[1];
  assert.equal((await local(callback)).status, 400);
  await call(prefix + 'spotify/pair', other, { pin }, 403);
  await call(prefix + 'spotify/pair', owner, { pin });
  await call(prefix + 'url', owner, { url, connected: true });
  privateList = false;
  fail = true;
  const failed = await call(prefix + 'url', owner, { url }, 502);
  assert.deepEqual(failed.playlist, { provider: 'spotify', title: 'Imported' });
  assert.equal(failed.previewId, undefined);
  assert.equal(failed.success, false);
  assert.equal(await db.playlist.count({}), 3);
  await call(prefix + 'url', other, { url: youtubeUrl }, 429);
  // apk/v1.0.72 reads name/songs/unavailableCount, then posts selected IDs.
  const android = await register('Android');
  assert.equal(review.name, 'Imported');
  assert.equal(review.unavailableCount, 1);
  assert.equal(selected.unavailableCount, 1);
  const search = musicService.search;
  musicService.search = async () => [song, recovered];
  let matches;
  try {
    matches = await call(prefix + 'match', android, { items: review.songs });
  } finally {
    musicService.search = search;
  }
  assert.equal(matches.results[0].selected.id, song.id);
  const commit = {
    name: review.name,
    source: review.provider,
    isPublic: false,
    destinationPlaylistId: null,
    allowDuplicateName: false,
    songIds: [matches.results[0].selected.id],
    counts: { total: 3, matched: 1 },
  };
  const created = await call(prefix + 'commit', android, commit, 201);
  assert.equal(created.created, true);
  const conflictName = await call(prefix + 'commit', android, commit, 409);
  assert.equal(conflictName.code, 'DUPLICATE_PLAYLIST');
  assert.equal(conflictName.existingPlaylistId, created.playlist.id);
  const append = {
    ...commit,
    destinationPlaylistId: created.playlist.id,
    songIds: [song.id, recovered.id],
    isPublic: true,
  };
  await call(prefix + 'commit', other, append, 404);
  const addedToExisting = await call(prefix + 'commit', android, append);
  assert.equal(addedToExisting.created, false);
  assert.equal(addedToExisting.playlist.isPublic, false);
  assert.equal(addedToExisting.added, 1);
  assert.equal(addedToExisting.duplicateSkipped, 1);
  const again = await call(prefix + 'commit', android, append);
  assert.equal(again.added, 0);
  assert.equal(again.duplicateSkipped, 2);
  assert.equal(await db.playlist.count({}), 4);
  assert.equal(
    (await call('playlists/' + created.playlist.id, android)).playlist.songs
      .length,
    2
  );
  // Distinct recordings sharing a genuinely persisted canonicalId must remain separate (not merged as Duplicate)
  const canonA = { id: 'canon_a', title: 'Kanmani', artist: 'Artist', album: 'Movie Alpha', canonicalId: 'persisted_shared_canon', duration: 210, isPlayable: true };
  const canonB = { id: 'canon_b', title: 'Kanmani', artist: 'Artist', album: 'Movie Beta', canonicalId: 'persisted_shared_canon', duration: 210, isPlayable: true };
  await db.song.upsert({ where: { id: canonA.id }, create: canonA, update: { canonicalId: 'persisted_shared_canon' } });
  await db.song.upsert({ where: { id: canonB.id }, create: canonB, update: { canonicalId: 'persisted_shared_canon' } });
  assert.equal(
    exactMatch({ title: 'Kanmani', artist: 'Artist' }, [canonA, canonB]),
    undefined,
    'Ambiguous persisted shared canonicalId across different movies must not auto-select'
  );
  assert.equal(
    exactMatch({ title: 'Kanmani', artist: 'Artist' }, [canonB, canonA]),
    undefined,
    'Ambiguity must be independent of catalog ordering'
  );
  // Direct import preview & confirm with both distinct recordings (matching by album) keeps both separate
  const savedFetch = global.fetch;
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.pathname.endsWith('/items')) {
      return json({
        items: [
          { track: { id: 'sp_canon_a', type: 'track', name: 'Kanmani', artists: [{ name: 'Artist' }], album: { name: 'Movie Alpha', images: [] }, duration_ms: 210000 } },
          { track: { id: 'sp_canon_b', type: 'track', name: 'Kanmani', artists: [{ name: 'Artist' }], album: { name: 'Movie Beta', images: [] }, duration_ms: 210000 } },
        ],
      });
    }
    if (u.pathname.includes('/playlists/')) return json({ name: 'Shared Canon PL', public: true, images: [] });
    return json({ access_token: 'tok', expires_in: 3600 });
  };
  try {
    const canonPreview = await call(prefix + 'url', android, {
      url: 'https://open.spotify.com/playlist/01234567890123456789cd',
    });
    assert.equal(canonPreview.stats.matched, 2, 'Both distinct movies with persisted shared canonicalId must match separately');
    assert.equal(canonPreview.stats.duplicates, 0, 'Distinct movies sharing canonicalId must not be flagged as duplicates');
    const canonConfirmed = await call(prefix + 'confirm', android, { previewId: canonPreview.previewId });
    assert.equal(canonConfirmed.added, 2);
  } finally {
    global.fetch = savedFetch;
  }
  const canonCommit = await call(prefix + 'commit', android, {
    name: 'Shared Canon Distinct Movies',
    source: 'youtube',
    isPublic: false,
    destinationPlaylistId: null,
    allowDuplicateName: false,
    songIds: [canonA.id, canonB.id],
    counts: { total: 2, matched: 2 },
  }, 201);
  assert.equal(canonCommit.added, 2);
  assert.equal(canonCommit.duplicateSkipped, 0);

  // Manual override validation & F-11/F-12/F-13 isolated fixtures (separate playlist URL & sourceIds from track2)
  const overrideTarget = { id: 'override_target', title: 'Override Target', artist: 'Artist', album: 'Album O', duration: 215, isPlayable: true };
  const hiddenSong = { id: 'hidden_override', title: 'Hidden Track', artist: 'X', album: 'M', isHidden: true, isPlayable: true };
  const teluguConflict = { id: 'f11_telugu_conflict', title: 'Unique Test Melody', artist: 'Artist', album: 'Mersal', language: 'Telugu', duration: 230, isPlayable: true };
  await db.song.upsert({ where: { id: overrideTarget.id }, create: overrideTarget, update: {} });
  await db.song.upsert({ where: { id: hiddenSong.id }, create: hiddenSong, update: { isHidden: true } });
  await db.song.upsert({ where: { id: teluguConflict.id }, create: teluguConflict, update: { language: 'Telugu' } });

  // F-11: initial direct catalog matching must reject conflicting Telugu language on Tamil source
  assert.equal(
    exactMatch(
      { title: 'Unique Test Melody', album: 'Mersal', artist: 'Artist', language: 'tamil' },
      [teluguConflict]
    ),
    undefined,
    'F-11: Tamil source must not auto-match Telugu catalog song even with identical title, album, and artist'
  );

  const f11SavedFetch = global.fetch;
  global.fetch = async (raw) => {
    const u = new URL(raw);
    if (u.pathname.endsWith('/items')) {
      return json({
        items: [
          { track: { id: 'override_src_1', type: 'track', name: 'One Song', artists: [{ name: 'Artist' }], album: { name: 'Album', images: [] }, duration_ms: 180000 } },
          { track: { id: 'override_src_2', type: 'track', name: 'Unmatched Override Source', artists: [{ name: 'Artist' }], album: { name: 'Album', images: [] }, duration_ms: 215000 } },
          { track: { id: 'override_src_skip', type: 'track', name: 'Skipped Source Track', artists: [{ name: 'Artist' }], album: { name: 'Album', images: [] }, duration_ms: 200000 } },
        ],
      });
    }
    if (u.pathname.includes('/playlists/')) return json({ name: 'Isolated Override PL', public: true, images: [] });
    return json({ access_token: 'tok', expires_in: 3600 });
  };
  try {
    const ovPreview = await call(prefix + 'url', android, {
      url: 'https://open.spotify.com/playlist/fedcba9876543210987654',
    });
    await call(prefix + 'confirm', android, {
      previewId: ovPreview.previewId,
      name: 'Invalid Override Test',
      overrides: [{ index: 0, songId: hiddenSong.id }],
    }, 422);
    // F-12: 3 input tracks -> 2 matched (1 original + 1 override), 1 manually skipped -> total=3, matched=2, unmatched=0, manuallySkipped=1, skipped=1, added=2
    const ovOk = await call(prefix + 'confirm', android, {
      previewId: ovPreview.previewId,
      name: 'Valid Override Playlist',
      overrides: [
        { index: 1, songId: overrideTarget.id },
        { index: 2, songId: null },
      ],
    });
    assert.equal(ovOk.total, 3);
    assert.equal(ovOk.matched, 2);
    assert.equal(ovOk.unmatched, 0);
    assert.equal(ovOk.manuallySkipped, 1);
    assert.equal(ovOk.skipped, 1);
    assert.equal(ovOk.added, 2);
    const savedOv = (await call('playlists/' + ovOk.playlist.id, android)).playlist;
    assert.equal(savedOv.songs.length, 2);
    assert.equal(savedOv.sourceTracks.length, 2, 'Manually skipped row must not be saved in metadata');
    assert.equal(savedOv.songs[1].song.id, overrideTarget.id);
  } finally {
    global.fetch = f11SavedFetch;
  }

  const limited = await register('Limited');
  for (let i = 0; i < 30; i++)
    await call(prefix + 'url', limited, { url: 'invalid' }, 400);
  const throttled = await call(prefix + 'url', limited, { url }, 429);
  assert.match(throttled.message, /Too many import/);
  global.fetch = async () => json({ error: {} }, 403);
  await assert.rejects(readPlaylist(spotify, 'u'), {
    status: 403,
    message: /Spotify could not share/,
  });
  console.log(
    'Direct import URL, matching, provider pagination, OAuth, quota, authorization and idempotency checks passed'
  );
} finally {
  global.fetch = local;
  server.close();
  await closeDb();
}
