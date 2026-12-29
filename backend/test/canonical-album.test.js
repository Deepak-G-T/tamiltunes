import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALBUM_RULE_VERSION,
  TRACKLIST_CACHE_TTL_MS,
  normalizeFilmName,
  filmNamesMatch,
  resolveCanonicalAlbum,
  verifyAlbumTracksLazy,
  resetTrackListCacheForTests,
  persistCanonicalAlbum,
} from '../src/services/albums/canonicalAlbum.js';
import { initDb, db } from '../src/prisma/client.js';
import {
  lookupItunesAlbum,
  crossCheckSongsWithItunes,
  resetItunesCacheForTests,
  ITUNES_CACHE_TTL_MS,
} from '../src/services/albums/itunesCrossCheck.js';

test('normalizeFilmName strips Tamil, OST, From, Vol, punctuation and matches transliteration variants', () => {
  assert.equal(normalizeFilmName('Roja (Tamil)'), 'roja');
  assert.equal(normalizeFilmName('Roja (Original Motion Picture Soundtrack)'), 'roja');
  assert.equal(normalizeFilmName('From "Nayakan"'), 'nayakan');
  assert.equal(normalizeFilmName('Vol. 2 - Gunaa!'), 'gunaa');
  assert.equal(filmNamesMatch('Roja (Tamil)', 'Roja'), true);
  assert.equal(filmNamesMatch('Vaaranam Aayiram', 'Varanam Ayiram'), true);

  // Tamil-language album with "(Tamil)" must NOT be rejected as dubbed
  const song = { id: 's1', title: 'Pudhu Vellai Mazhai', artist: 'Sujatha', language: 'tamil' };
  const res = resolveCanonicalAlbum(song, [
    {
      albumId: 'alb_roja',
      albumName: 'Roja (Tamil)',
      year: 1992,
      label: 'Lahari Music',
      language: 'tamil',
      tracks: [{ title: 'Pudhu Vellai Mazhai' }],
    },
  ]);
  assert.equal(res.status, 'verified');
  assert.equal(res.albumId, 'alb_roja');
  assert.equal(res.albumRuleVersion, ALBUM_RULE_VERSION);
});

test('Rejects compilation, jukebox, remix, dubbed-language, and English-soundtrack candidates', () => {
  const song = { id: 's2', title: 'Vaseegara (From "Minnale")', artist: 'Bombay Jayashri', language: 'tamil' };
  const res = resolveCanonicalAlbum(song, [
    { albumId: 'c1', albumName: '2 - In - 1 Hits Of Maddy', year: 2001, tracks: [{ title: 'Vaseegara' }] },
    { albumId: 'c2', albumName: 'Best of Harris Jayaraj Jukebox', year: 2010, tracks: [{ title: 'Vaseegara' }] },
    { albumId: 'c3', albumName: 'Minnale (Hindi)', year: 2001, language: 'hindi', tracks: [{ title: 'Vaseegara' }] },
    { albumId: 'c4', albumName: 'Minnale Remix', year: 2015, tracks: [{ title: 'Vaseegara' }] },
    { albumId: 'c5', albumName: 'Minnale', year: 2001, label: 'English Soundtrack', tracks: [{ title: 'Vaseegara' }] },
    { albumId: 'ost1', albumName: 'Minnale', year: 2001, label: 'Saregama', language: 'tamil', tracks: [{ title: 'Vaseegara' }] },
  ]);
  assert.equal(res.status, 'verified');
  assert.equal(res.albumId, 'ost1');
  assert.ok(res.reasons.some((r) => r.startsWith('rejected_compilation:')));
  assert.ok(res.reasons.some((r) => r.startsWith('rejected_dubbed_language:')));
  assert.ok(res.reasons.some((r) => r.startsWith('rejected_english_soundtrack:')));
});

test('Requires song in album provider track list and picks earliest year then official label', () => {
  const song = { id: 's3', title: 'Ninnukori Varanam', artist: 'Chitra', language: 'tamil' };
  const res = resolveCanonicalAlbum(song, [
    {
      albumId: 'wrong_tracks',
      albumName: 'Agni Natchathiram',
      year: 1988,
      label: 'Echo',
      tracks: [{ title: 'Raja Rajadhi' }],
    },
    {
      albumId: 'reissue_2022',
      albumName: 'Agni Natchathiram',
      year: 2022,
      label: 'Some Label',
      tracks: [{ title: 'Ninnukori Varanam' }],
    },
    {
      albumId: 'orig_1988_unofficial',
      albumName: 'Agni Natchathiram',
      year: 1988,
      label: '',
      tracks: [{ title: 'Ninnukori Varanam' }],
    },
    {
      albumId: 'orig_1988_official',
      albumName: 'Agni Natchathiram',
      year: 1988,
      label: 'Echo',
      tracks: [{ title: 'Ninnukori Varanam' }],
    },
  ]);

  assert.equal(res.status, 'verified');
  assert.equal(res.albumId, 'orig_1988_official');
  assert.equal(res.year, 1988);
  assert.ok(res.reasons.some((r) => r.startsWith('rejected_not_in_track_list:')));
});

test('Indie / single songs receive status "single" with filmName null and are never forced into a film', () => {
  const enjoy = { id: 'ind1', title: 'Enjoy Enjaami', artist: 'Dhee, Arivu', album: 'Enjoy Enjaami', language: 'tamil', year: 2021 };
  const r1 = resolveCanonicalAlbum(enjoy, [{ albumId: 'a_ind1', albumName: 'Enjoy Enjaami', year: 2021, tracks: [{ title: 'Enjoy Enjaami' }] }]);
  assert.equal(r1.status, 'single');
  assert.equal(r1.filmName, null);

  const katchi = { id: 'ind2', title: 'Katchi Sera (From "Think Indie")', artist: 'Sai Abhyankkar', album: 'Katchi Sera (From "Think Indie")', language: 'tamil', year: 2024 };
  const r2 = resolveCanonicalAlbum(katchi, [{ albumId: 'a_ind2', albumName: 'Katchi Sera (From "Think Indie")', year: 2024, tracks: [{ title: 'Katchi Sera' }] }]);
  assert.equal(r2.status, 'single');
  assert.equal(r2.filmName, null);
});

test('verifyAlbumTracksLazy caps at 10 provider calls per batch and caches 30 days', async () => {
  resetTrackListCacheForTests();
  let calls = 0;
  let sleeps = 0;
  const mockProvider = {
    getAlbum: async (id) => {
      calls += 1;
      return { id, year: 2023, label: 'Sony Music', songs: [{ title: `Song ${id}` }] };
    },
  };
  const albums = Array.from({ length: 14 }, (_, i) => ({ albumId: `alb_${i}`, albumName: `Film ${i}` }));
  const t0 = 1_700_000_000_000;

  const b1 = await verifyAlbumTracksLazy({
    albums,
    provider: mockProvider,
    maxPerBatch: 10,
    rateLimitMs: 5,
    now: t0,
    sleepFn: async () => { sleeps += 1; },
  });
  assert.equal(b1.providerCalls, 10);
  assert.equal(calls, 10);
  assert.equal(sleeps, 9);

  // Within 30 days, cached albums hit cache (0 calls for those 10)
  const b2 = await verifyAlbumTracksLazy({
    albums: albums.slice(0, 10),
    provider: mockProvider,
    now: t0 + 1000,
    rateLimitMs: 0,
  });
  assert.equal(b2.providerCalls, 0);
  assert.equal(b2.cacheHits, 10);

  // After 30 days, cache expires
  const b3 = await verifyAlbumTracksLazy({
    albums: albums.slice(0, 2),
    provider: mockProvider,
    now: t0 + TRACKLIST_CACHE_TTL_MS + 1,
    rateLimitMs: 0,
  });
  assert.equal(b3.providerCalls, 2);
});

test('Overrides win over heuristics/rejections and log reason when applied', () => {
  const logs = [];
  const logger = { info: (msg) => logs.push(msg) };
  const song = { id: 'saavn_override_1', title: 'Raja Raja Chozhan', artist: 'K.J. Yesudas', album: 'Tamil Golden Classic', language: 'tamil' };
  const overrides = [
    {
      songId: 'saavn_override_1',
      albumId: 'alb_mouna_raagam',
      filmName: 'Mouna Raagam',
      year: 1986,
      reason: 'Provider returned compilation; original OST is Mouna Raagam (1986)',
    },
  ];
  const res = resolveCanonicalAlbum(
    song,
    [{ albumId: 'comp_1', albumName: 'Tamil Golden Classic', year: 2026 }],
    { overrides, logger }
  );
  assert.equal(res.status, 'verified');
  assert.equal(res.albumId, 'alb_mouna_raagam');
  assert.equal(res.filmName, 'Mouna Raagam');
  assert.equal(res.year, 1986);
  assert.equal(res.reasons[0], 'override_applied');
  assert.equal(logs.length, 1);
  assert.match(logs[0], /override applied/i);
  assert.match(logs[0], /Mouna Raagam/i);

  // Title + artist override match
  const resByTitle = resolveCanonicalAlbum(
    { id: 'other_id', title: 'Thenpandi Cheemayile (From "Nayakan")', artist: 'Ilaiyaraaja, Kamal Haasan' },
    [],
    {
      overrides: [{ title: 'Thenpandi Cheemayile', artist: 'Ilaiyaraaja', filmName: 'Nayakan', year: 1987, reason: 'Verified OST' }],
      logger,
    }
  );
  assert.equal(resByTitle.status, 'verified');
  assert.equal(resByTitle.filmName, 'Nayakan');
  assert.equal(resByTitle.year, 1987);
});

test('iTunes cross-check: no match is neutral, disagreement on film or year (>1) gives conflict, max 3 calls & 7-day cache', async () => {
  resetItunesCacheForTests();
  const song = { id: 'it_1', title: 'Vaathi Coming', artist: 'Anirudh Ravichander', language: 'tamil' };
  const ost = [{ albumId: 'ost_master', albumName: 'Master', year: 2020, label: 'Sony Music', tracks: [{ title: 'Vaathi Coming' }] }];

  // No match is neutral
  const neutral = resolveCanonicalAlbum(song, ost, { itunesMatch: { matched: false } });
  assert.equal(neutral.status, 'verified');
  assert.ok(neutral.reasons.includes('itunes_no_match'));

  // Disagreement on film name -> conflict
  const filmConflict = resolveCanonicalAlbum(song, ost, {
    itunesMatch: { matched: true, albumName: 'Thalapathy Hits', filmName: 'Thalapathy Hits', year: 2020 },
  });
  assert.equal(filmConflict.status, 'conflict');
  assert.ok(filmConflict.reasons.includes('itunes_conflict'));
  assert.equal(filmConflict.conflictCandidate.filmName, 'Thalapathy Hits');

  // Disagreement on year (>1) -> conflict
  const yearConflict = resolveCanonicalAlbum(song, ost, {
    itunesMatch: { matched: true, albumName: 'Master', filmName: 'Master', year: 2023 },
  });
  assert.equal(yearConflict.status, 'conflict');
  assert.ok(yearConflict.reasons.includes('itunes_conflict'));

  // Mock fetch: max 3 calls per request and 7-day cache
  let fetchCalls = 0;
  const mockFetch = async (url) => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        results: [{ trackName: 'Track 0', collectionName: 'Film 0', releaseDate: '2020-01-01T00:00:00Z' }],
      }),
    };
  };
  const songs = Array.from({ length: 5 }, (_, i) => ({ id: `s_${i}`, title: `Track ${i}`, artist: 'Anirudh' }));
  const t0 = 1_700_000_000_000;
  const batch1 = await crossCheckSongsWithItunes({ songs, fetchFn: mockFetch, now: t0 });
  assert.equal(batch1.calls, 3, 'max 3 iTunes calls per request');
  assert.equal(fetchCalls, 3);

  // Within 7 days, cached songs use cache (0 fetch calls)
  const hit = await lookupItunesAlbum(songs[0], { fetchFn: mockFetch, now: t0 + 1000 });
  assert.equal(hit.cached, true);
  assert.equal(fetchCalls, 3);

  // After 7 days, cache expires
  await lookupItunesAlbum(songs[0], { fetchFn: mockFetch, now: t0 + ITUNES_CACHE_TTL_MS + 1 });
  assert.equal(fetchCalls, 4);
});

test('persistCanonicalAlbum saves canonicalAlbumId, filmName, albumStatus, albumCheckedAt, and albumRuleVersion in fallback store', async () => {
  await initDb();
  const song = { id: 'persist_song_1', title: 'Pathala Pathala', artist: 'Kamal Haasan', album: 'Vikram', language: 'tamil', duration: 210 };
  const resolved = resolveCanonicalAlbum(song, [
    { albumId: 'alb_vikram', albumName: 'Vikram', year: 2022, label: 'Sony Music', tracks: [{ title: 'Pathala Pathala' }] },
  ]);
  const saved = await persistCanonicalAlbum(db, song, resolved, { now: new Date('2026-12-29T00:00:00Z') });
  assert.equal(saved.canonicalAlbumId, 'alb_vikram');
  assert.equal(saved.filmName, 'Vikram');
  assert.equal(saved.albumStatus, 'verified');
  assert.equal(saved.albumRuleVersion, ALBUM_RULE_VERSION);
  assert.ok(saved.albumCheckedAt instanceof Date);

  const verifiedRows = await db.song.findMany({ where: { albumStatus: 'verified', filmName: 'Vikram' } });
  assert.ok(verifiedRows.some((r) => r.id === 'persist_song_1'));
});
