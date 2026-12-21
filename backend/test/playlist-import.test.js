import assert from 'node:assert/strict';
import {
  parseText,
  parseCsv,
  parseSpotifyJson,
  parseImportPayload,
  isSpotifyLink,
  isYouTubeMusicLink,
  isAppleMusicLink,
  parseYouTubeMusicUrl,
  SPOTIFY_LINK_MESSAGE,
  YOUTUBE_MUSIC_LINK_MESSAGE,
  APPLE_MUSIC_LINK_MESSAGE,
} from '../src/services/playlistImport/parser.js';
import {
  scoreCandidate,
  matchOneSong,
  matchBatch,
  cleanImportTitle,
  mapConcurrent,
  checkAndIncrementLookups,
  _resetLookups,
  DAILY_LOOKUP_LIMIT_PER_USER,
} from '../src/services/playlistImport/matcher.js';
import { getDailyImportCount, recordImport } from '../src/services/playlistImport/store.js';

console.log('--- Playlist Import Parser Tests ---');

// 1. Text Parsing
const sampleText = `
1. Naa Ready - Anirudh Ravichander
02 - Kaavaalaa, Anirudh
[3] Hukum - Thalaivar
4) Pudhu Vellai Mazhai - A.R. Rahman
Vaseegara
`;
const textSongs = parseText(sampleText);
assert.equal(textSongs.length, 5);
assert.equal(textSongs[0].title, 'Naa Ready');
assert.equal(textSongs[0].artist, 'Anirudh Ravichander');
assert.equal(textSongs[1].title, 'Kaavaalaa');
assert.equal(textSongs[1].artist, 'Anirudh');
assert.equal(textSongs[2].title, 'Hukum');
assert.equal(textSongs[2].artist, 'Thalaivar');
assert.equal(textSongs[3].title, 'Pudhu Vellai Mazhai');
assert.equal(textSongs[3].artist, 'A.R. Rahman');
assert.equal(textSongs[4].title, 'Vaseegara');
assert.equal(textSongs[4].artist, '');
console.log('✓ parseText: correctly extracts titles, artists, and strips track numbering');

// 2. CSV Parsing
const sampleCsv = `Track Name,Artist Name(s),Album Name
"Naa Ready","Anirudh Ravichander, Vijay","Leo"
"Kaavaalaa","Anirudh, Shilpa Rao","Jailer"
"Pudhu Vellai Mazhai, Vol 1","A.R. Rahman","Roja"
`;
const csvSongs = parseCsv(sampleCsv);
assert.equal(csvSongs.length, 3);
assert.equal(csvSongs[0].title, 'Naa Ready');
assert.equal(csvSongs[0].artist, 'Anirudh Ravichander, Vijay');
assert.equal(csvSongs[0].album, 'Leo');
assert.equal(csvSongs[2].title, 'Pudhu Vellai Mazhai, Vol 1');
console.log('✓ parseCsv: correctly handles quotes, embedded commas, and column aliases');

// 3. Spotify JSON Parsing
const sampleSpotifyJson = JSON.stringify({
  playlists: [
    {
      name: 'Tamil Chill',
      items: [
        {
          track: {
            trackName: 'Vaseegara',
            artistName: 'Bombay Jayashri',
            albumName: 'Minnale',
          },
        },
        {
          track: {
            trackName: 'Venmathi',
            artistName: 'Roop Kumar Rathod, Tippu',
            albumName: 'Minnale',
          },
        },
      ],
    },
  ],
});
const spotifyData = parseSpotifyJson(sampleSpotifyJson);
assert.equal(spotifyData.name, 'Tamil Chill');
assert.equal(spotifyData.songs.length, 2);
assert.equal(spotifyData.songs[0].title, 'Vaseegara');
assert.equal(spotifyData.songs[0].artist, 'Bombay Jayashri');
assert.equal(spotifyData.songs[0].album, 'Minnale');
console.log('✓ parseSpotifyJson: parses Playlist1.json export format');

// 4. Spotify Link Detection & Neutral Message
const spotifyUrl = 'https://open.spotify.com/playlist/37i9dQZF1DX4g8Gs5vgqyY?si=abc';
assert.equal(isSpotifyLink(spotifyUrl), true);
assert.equal(isSpotifyLink('spotify:playlist:37i9dQZF1DX4g8Gs5vgqyY'), true);
assert.equal(isSpotifyLink('Naa Ready - Anirudh'), false);

const linkResult = parseImportPayload({ type: 'text', content: spotifyUrl });
assert.equal(linkResult.isSpotifyLink, true);
assert.equal(linkResult.message, SPOTIFY_LINK_MESSAGE);

// 4b. YouTube Music & Apple Music Link Detection
const ytmPl = 'https://music.youtube.com/playlist?list=PL_TEST_123';
const ytmWatch = 'https://music.youtube.com/watch?v=dNaW_BJgclk&list=PL_TEST_123';
const applePl = 'https://music.apple.com/in/playlist/tamil-top-50/pl.u-123';
assert.equal(isYouTubeMusicLink(ytmPl), true);
assert.equal(isYouTubeMusicLink(ytmWatch), true);
assert.equal(isAppleMusicLink(applePl), true);
assert.deepEqual(parseYouTubeMusicUrl(ytmPl), { matched: true, isMusicHost: true, videoId: null, playlistId: 'PL_TEST_123' });
assert.deepEqual(parseYouTubeMusicUrl(ytmWatch), { matched: true, isMusicHost: true, videoId: 'dNaW_BJgclk', playlistId: 'PL_TEST_123' });
const ytmRes = parseImportPayload({ type: 'text', content: ytmPl });
assert.equal(ytmRes.isExternalLink, true);
assert.equal(ytmRes.service, 'youtube-music');
assert.equal(ytmRes.message, YOUTUBE_MUSIC_LINK_MESSAGE);
const appleRes = parseImportPayload({ type: 'text', content: applePl });
assert.equal(appleRes.isExternalLink, true);
assert.equal(appleRes.service, 'apple-music');
assert.equal(appleRes.message, APPLE_MUSIC_LINK_MESSAGE);
assert.equal(parseText(`${ytmPl}\n${applePl}\nNaa Ready - Anirudh`).length, 1);
assert.match(linkResult.message, /Spotify playlist link cannot be read directly/i);
assert.doesNotMatch(linkResult.message, /Exportify|TuneMyMusic|Soundiiz/i, 'Must not name third-party tools');
assert.doesNotMatch(linkResult.message, /future|coming soon|roadmap/i, 'Must not promise future features');
console.log('✓ isSpotifyLink: neutral explanation returned with no third-party mentions or promises');

// 5. Size and Count Caps
const oversizedContent = 'a'.repeat(2 * 1024 * 1024 + 10);
assert.throws(() => parseImportPayload({ type: 'text', content: oversizedContent }), /too large/i);

const manyLines = Array.from({ length: 600 }, (_, i) => `Song ${i} - Artist ${i}`).join('\n');
const parsedMany = parseText(manyLines);
assert.equal(parsedMany.length, 500, 'Must cap parsed songs at 500');
console.log('✓ safety limits: 2 MB payload size limit and 500 songs cap enforced');

console.log('--- Playlist Import Matcher & Scoring Tests ---');

// 6. Tanglish & Phonetic Scoring
const itemLeo = { title: 'Naa Ready', artist: 'Anirudh' };
const candLeoOriginal = { id: 's1', title: 'Naa Ready', artist: 'Anirudh Ravichander, Thalapathy Vijay', album: 'Leo' };
const candLeoCompilation = { id: 's2', title: 'Naa Ready', artist: 'Anirudh Ravichander', album: 'Best of Anirudh Romantic Hits' };

const scoreOriginal = scoreCandidate(itemLeo, candLeoOriginal);
const scoreComp = scoreCandidate(itemLeo, candLeoCompilation);
assert.ok(scoreOriginal >= 0.85, `Expected high confidence for exact match, got ${scoreOriginal}`);
assert.ok(scoreOriginal > scoreComp, 'Original movie soundtrack must score higher than compilation');

// Multi-artist + exact album + original vs remix/lofi/wrong-album
const itemMultiArtistAlbum = { title: 'Arabic Kuthu', artist: 'Anirudh Ravichander, Jonita Gandhi', album: 'Beast' };
const candBeastOriginal = { id: 'b1', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', album: 'Beast (Original Motion Picture Soundtrack)' };
const candBeastLofi = { id: 'b2', title: 'Arabic Kuthu - Lofi Flip', artist: 'Anirudh Ravichander', album: 'Beast' };
const candWrongAlbum = { id: 'b3', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', album: '2022 Tamil Party Hits' };
const matchedBeast = await matchOneSong(itemMultiArtistAlbum, async () => [candWrongAlbum, candBeastLofi, candBeastOriginal]);
assert.equal(matchedBeast.selected?.id, 'b1', 'Must pick original requested album over compilation and lofi');
console.log('✓ scoreCandidate: Tanglish title + multi-artist + album match; original beats compilation and remix/lofi');

// 7. Title-Only Constraint
const itemTitleOnly = { title: 'Naa Ready', artist: '' };
const scoreTitleOnly = scoreCandidate(itemTitleOnly, candLeoOriginal);
assert.ok(scoreTitleOnly <= 0.70, `Title-only score must be capped at 0.70, got ${scoreTitleOnly}`);
const kodanaLow = { id: 'k1', title: 'Kodana Kodi', artist: 'Dr.Y.David Dayanandan', album: 'Nanriyaal Paaduven', playCount: 500, streamUrl: 'https://s/1.mp4' };
const kodanaHigh = { id: 'k2', title: 'Kodana Kodi', artist: 'Ranina Reddy, Suvi Suresh', album: 'Saroja - Tamil', playCount: 12000000, streamUrl: 'https://s/2.mp4' };
const kodanaMatched = await matchOneSong({ title: 'Kodana Kodi', artist: '' }, async () => [kodanaLow, kodanaHigh]);
assert.equal(kodanaMatched.selected?.id, 'k2', 'Equal 0.70 scores must tie-break by playCount (Saroja beats Nanriyaal Paaduven)');
assert.equal(cleanImportTitle('Nattu Sarakku - Language: Tamil; Film: Pudukkottaielerunthusaravanan'), 'Nattu Sarakku');
assert.equal(cleanImportTitle('Idhazhin Oram - The Innocence of Love'), 'Idhazhin Oram');
const nattuMatched = await matchOneSong(
  { title: 'Nattu Sarakku - Language: Tamil; Film: Pudukkottaielerunthusaravanan', artist: 'Dhanush', album: 'Pudhukottaiyilirundhu Saravanan' },
  async (q) => (q.includes('Language:') ? [] : [{ id: 'n1', title: 'Nattu Sarakku', artist: 'Dhanush, Yuvan Shankar Raja', album: 'Pudhukottaiyilirundhu Saravanan', streamUrl: 'https://s/n1.mp4' }]),
);
assert.equal(nattuMatched.status, 'matched');
const wrongTitleSameArtist = scoreCandidate(
  { title: 'Sarakku Vechirukken', artist: 'Shankar Mahadevan', album: 'Shajahaan' },
  { id: 'w1', title: 'Saroja Saman Nikolo', artist: 'Shankar Mahadevan', album: 'Chennai-600028' },
);
assert.ok(wrongTitleSameArtist < 0.40, `Different song with same artist must be rejected (<0.40), got ${wrongTitleSameArtist}`);
console.log('✓ scoreCandidate: title-only match capped at 0.70 (never accepted silently) and tie-breaks by playCount');

// 8. Matcher with Upstream Error Handling
const failingSearch = async () => {
  throw new Error('Upstream provider timed out');
};
const errorItem = { title: 'Broken Song', artist: 'Unknown' };
const matchErrResult = await matchOneSong(errorItem, failingSearch);
assert.equal(matchErrResult.status, 'error');
assert.equal(matchErrResult.error, "couldn't check - retry");
console.log('✓ matchOneSong: upstream failure marks row "couldn\'t check - retry"');

// 9. Concurrency & Lookup Caching
let callCount = 0;
const mockCatalog = [
  { id: 'c1', title: 'Kaavaalaa', artist: 'Anirudh Ravichander', album: 'Jailer' },
  { id: 'c2', title: 'Hukum', artist: 'Anirudh Ravichander', album: 'Jailer' },
];
const countingSearch = async (q) => {
  callCount++;
  return mockCatalog.filter((c) => (c.title + ' ' + c.artist).toLowerCase().includes(q.toLowerCase()));
};

const duplicateQueryItems = [
  { title: 'Kaavaalaa', artist: 'Anirudh' },
  { title: 'Kaavaalaa', artist: 'Anirudh' }, // repeated query: should hit cache
  { title: 'Hukum', artist: 'Anirudh' },
];
const batchCache = new Map();
const batchResults = await matchBatch(duplicateQueryItems, {
  userId: 'test-user-1',
  concurrency: 4,
  searchFn: countingSearch,
  cache: batchCache,
});
assert.equal(batchResults.length, 3);
assert.equal(callCount, 2, 'Repeated query within import must be served from cache');
assert.equal(batchResults[0].status, 'matched');
assert.equal(batchResults[1].status, 'matched');
assert.equal(batchResults[2].status, 'matched');
console.log('✓ matchBatch: bounded concurrency and in-import lookup caching verified');

// 10. Daily Lookup Cap (2,000 per user)
_resetLookups();
checkAndIncrementLookups('heavy-user', 1900);
assert.throws(() => checkAndIncrementLookups('heavy-user', 150), /Daily search lookup limit reached/i);
console.log('✓ checkAndIncrementLookups: 2,000 daily lookups cap enforced');

// 11. Store & Daily Import History Cap (10 per user)
const fakeDb = {
  counts: 0,
  entries: [],
  playlistImport: {
    count: async () => fakeDb.counts,
    create: async ({ data }) => {
      fakeDb.entries.push(data);
      fakeDb.counts++;
      return { id: 'imp-1', ...data };
    },
  },
};

const initialCount = await getDailyImportCount('u-test', fakeDb);
assert.equal(initialCount, 0);

await recordImport({
  userId: 'u-test',
  totalSongs: 45,
  matched: 40,
  uncertain: 3,
  notFound: 2,
  source: 'csv',
  playlistId: 'pl-123',
}, fakeDb);

assert.equal(fakeDb.counts, 1);
assert.equal(fakeDb.entries[0].userId, 'u-test');
assert.equal(fakeDb.entries[0].totalSongs, 45);
assert.equal(fakeDb.entries[0].matched, 40);
assert.equal(fakeDb.entries[0].source, 'csv');
// Ensure NO titles or song arrays were stored
assert.equal(fakeDb.entries[0].songs, undefined);
assert.equal(fakeDb.entries[0].titles, undefined);
console.log('✓ recordImport: stores numeric counts only, never song titles or private metadata');

console.log('--- Playlist Import API Integration Tests ---');
import app from '../src/app.js';
import { initDb, db } from '../src/prisma/client.js';
import { config } from '../src/config/env.js';

function assertSafeTestDatabase(databaseUrl) {
  if (!databaseUrl || process.env.ALLOW_PROD_TEST === '1') return;
  let dbName = '';
  try {
    dbName = new URL(databaseUrl).pathname.replace(/^\//, '').toLowerCase();
  } catch {
    dbName = String(databaseUrl).split('?')[0].split('/').pop()?.toLowerCase() || '';
  }
  if (dbName.includes('live') || dbName.includes('prod')) {
    console.error(`Refusing to run playlist-import test against "${dbName}" (contains "live" or "prod"). Set ALLOW_PROD_TEST=1 to override.`);
    process.exit(1);
  }
}

assertSafeTestDatabase(process.env.DATABASE_URL);
await initDb();
const port = 5025;
const server = app.listen(port);
const BASE = `http://localhost:${port}/api`;
const origRequireLogin = config.requireLogin;
config.requireLogin = false;

const call = async (method, path, { token, body } = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, json: ct.includes('json') ? await res.json() : null };
};

const tag = Math.random().toString(36).slice(2, 7);
const rUser = await call('POST', '/auth/register', {
  body: { name: `TEST Import Tester`, email: `test_import_${tag}@tamiltunes.test`, password: 'password123' },
});
assert.equal(rUser.status, 201);
const userToken = rUser.json.token;
const createdUserId = rUser.json.user.id;
let createdPlaylistId = null;
const testSong1 = { id: `test_import_s1_${tag}`, title: 'Song One', artist: 'Artist One', album: 'Album One', duration: 180, isPlayable: true };
const testSong2 = { id: `test_import_s2_${tag}`, title: 'Song Two', artist: 'Artist Two', album: 'Album Two', duration: 200, isPlayable: true };

try {
  // 1. Unauthenticated calls must return 401
  assert.equal((await call('POST', '/playlists/import/parse', { body: { content: 'test' } })).status, 401, 'Parse requires auth');
  assert.equal((await call('POST', '/playlists/import/match', { body: { items: [{ title: 'test' }] } })).status, 401, 'Match requires auth');
  assert.equal((await call('POST', '/playlists/import/commit', { body: { name: 'pl', songIds: ['s1'] } })).status, 401, 'Commit requires auth');
  console.log('✓ API auth: requireAuth enforced on /parse, /match, and /commit');

  // 2. /import/parse with token
  const parseRes = await call('POST', '/playlists/import/parse', {
    token: userToken,
    body: { type: 'text', content: 'Naa Ready - Anirudh\nKaavaalaa - Anirudh' },
  });
  assert.equal(parseRes.status, 200);
  assert.equal(parseRes.json.songs.length, 2);
  assert.equal(parseRes.json.isSpotifyLink, false);

  const spotifyRes = await call('POST', '/playlists/import/parse', {
    token: userToken,
    body: { type: 'text', content: 'https://open.spotify.com/playlist/37i9dQZF1DX4g8Gs5vgqyY' },
  });
  assert.equal(spotifyRes.status, 200);
  assert.equal(spotifyRes.json.isSpotifyLink, true);
  assert.match(spotifyRes.json.message, /Spotify playlist link cannot be read directly/);
  console.log('✓ POST /playlists/import/parse: parses songs and flags Spotify link cleanly');

  // 3. /import/match with token
  const matchRes = await call('POST', '/playlists/import/match', {
    token: userToken,
    body: {
      items: [
        { title: 'Naa Ready', artist: 'Anirudh' },
        { title: 'Some Nonexistent Fake Song 99999', artist: 'Nobody' },
      ],
    },
  });
  assert.equal(matchRes.status, 200);
  assert.equal(matchRes.json.results.length, 2);
  assert.ok(['matched', 'uncertain'].includes(matchRes.json.results[0].status));
  assert.equal(matchRes.json.results[1].status, 'not_found');
  console.log('✓ POST /playlists/import/match: returns matches, uncertain, and not_found correctly');

  // 4. /import/commit with token
  // Seed a couple of valid songs in db for commit verification
  await db.song.upsert({ where: { id: testSong1.id }, create: testSong1, update: {} });
  await db.song.upsert({ where: { id: testSong2.id }, create: testSong2, update: {} });

  const commitRes = await call('POST', '/playlists/import/commit', {
    token: userToken,
    body: {
      name: `  TEST Playlist Import ${tag}   `,
      isPublic: true,
      source: 'text',
      songIds: [testSong1.id, testSong2.id, testSong1.id], // duplicate included
      counts: { total: 3, matched: 2, uncertain: 0, notFound: 1 },
    },
  });
  assert.equal(commitRes.status, 201);
  createdPlaylistId = commitRes.json.playlist.id;
  assert.equal(commitRes.json.playlist.name, `TEST Playlist Import ${tag}`, 'Trims playlist name');
  assert.equal(commitRes.json.added, 2, 'Canonical duplicate dropped, exactly 2 songs added');

  // Verify playlist exists in user playlists
  const myPlaylists = await call('GET', '/playlists', { token: userToken });
  assert.ok(myPlaylists.json.playlists.some((p) => p.id === commitRes.json.playlist.id));

  // Verify import history was recorded in database
  const countAfter = await getDailyImportCount(createdUserId, db);
  assert.equal(countAfter, 1, 'Daily import history recorded in database');
  console.log('✓ POST /playlists/import/commit: validates catalog, deduplicates canonicals, creates playlist, records counts');

} finally {
  // Clean up only the test rows created by this run
  if (createdPlaylistId) {
    await db.playlist.delete({ where: { id: createdPlaylistId } }).catch(() => {});
  }
  if (typeof db.playlistImport?.deleteMany === 'function') {
    await db.playlistImport.deleteMany({ where: { userId: createdUserId } }).catch(() => {});
  }
  await db.user.delete({ where: { id: createdUserId } }).catch(() => {});
  if (typeof db.song?.deleteMany === 'function') {
    await db.song.deleteMany({ where: { id: { in: [testSong1.id, testSong2.id] } } }).catch(() => {});
  } else {
    db.songs?.delete(testSong1.id);
    db.songs?.delete(testSong2.id);
  }
  config.requireLogin = origRequireLogin;
  server.close();
  await db.$disconnect?.();
}

// 12. Intelligent matching: ISRC exact match, different-movie rejection, derivative rejection, and duration mismatch
{
  const isrcScore = scoreCandidate(
    { title: 'Vaseegara', artist: 'Bombay Jayashri', isrc: 'INS170100123' },
    { id: 's1', title: 'Vaseegara', artist: 'Bombay Jayashri', isrc: 'ins170100123' }
  );
  assert.equal(isrcScore, 1.0, 'ISRC exact match returns 1.0');

  const diffMovieScore = scoreCandidate(
    { title: 'Uyire', artist: 'A.R. Rahman', album: 'Bombay' },
    { id: 's2', title: 'Uyire', artist: 'A.R. Rahman', album: 'Minnale' }
  );
  assert.ok(diffMovieScore < 0.85, `Same title with different movie must not auto-match (<0.85), got ${diffMovieScore}`);

  const coverScore = scoreCandidate(
    { title: 'Munbe Vaa', artist: 'Shreya Ghoshal', album: 'Sillunu Oru Kaadhal' },
    { id: 's3', title: 'Munbe Vaa (Lo-Fi Cover)', artist: 'Shreya Ghoshal', album: 'Sillunu Oru Kaadhal' }
  );
  assert.ok(coverScore < 0.85, `Cover/lo-fi version must not auto-match (<0.85), got ${coverScore}`);

  const durMismatch = scoreCandidate(
    { title: 'Naa Ready', artist: 'Anirudh', duration: 248 },
    { id: 's4', title: 'Naa Ready', artist: 'Anirudh', duration: 90 }
  );
  assert.ok(durMismatch < 0.85, `Large duration mismatch must not auto-match (<0.85), got ${durMismatch}`);

  const spJson = parseSpotifyJson(JSON.stringify({
    playlists: [{
      name: 'My Mix',
      items: [{
        track: {
          trackName: 'Hukum',
          artistName: 'Anirudh',
          albumName: 'Jailer',
          duration_ms: 206000,
          external_ids: { isrc: 'INS999' },
          trackUri: 'spotify:track:4iV5W9uYEdYUVa79Axb7Rh',
        },
      }],
    }],
  }));
  assert.equal(spJson.songs[0].duration, 206);
  assert.equal(spJson.songs[0].isrc, 'INS999');
  assert.equal(spJson.songs[0].sourceUrl, 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh');
  console.log('✓ intelligent-matching: ISRC, different-movie, cover/remix, duration, and Spotify metadata verified');
}

console.log('--- ALL PLAYLIST IMPORT TESTS PASSED ---');
process.exit(0);

