import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALBUM_RULE_VERSION,
  TRACKLIST_CACHE_TTL_MS,
  normalizeFilmName,
  filmNamesMatch,
  extractFromFilmCue,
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
      tracks: [{ title: 'Pudhu Vellai Mazhai'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }],
    },
  ]);
  assert.equal(res.status, 'unverified');
  assert.ok(res.reasons.includes('single_source_only'));
  assert.equal(res.albumId, 'alb_roja');
  assert.equal(res.albumRuleVersion, ALBUM_RULE_VERSION);

  // Two independent sources (provider + iTunes) -> verified
  const verified = resolveCanonicalAlbum(
    song,
    [{ albumId: 'alb_roja', albumName: 'Roja (Tamil)', year: 1992, label: 'Lahari Music', language: 'tamil', tracks: [{ title: 'Pudhu Vellai Mazhai'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }],
    { itunesMatch: { matched: true, albumName: 'Roja (Original Motion Picture Soundtrack)', filmName: 'Roja', year: 1992 } }
  );
  assert.equal(verified.status, 'verified');
  assert.deepEqual(verified.agreementSources, ['provider', 'itunes']);
});

test('Rejects compilation, jukebox, remix, dubbed-language, and English-soundtrack candidates', () => {
  const song = { id: 's2', title: 'Vaseegara (From "Minnale")', artist: 'Bombay Jayashri', language: 'tamil' };
  const res = resolveCanonicalAlbum(song, [
    { albumId: 'c1', albumName: '2 - In - 1 Hits Of Maddy', year: 2001, tracks: [{ title: 'Vaseegara'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    { albumId: 'c2', albumName: 'Best of Harris Jayaraj Jukebox', year: 2010, tracks: [{ title: 'Vaseegara'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    { albumId: 'c3', albumName: 'Minnale (Hindi)', year: 2001, language: 'hindi', tracks: [{ title: 'Vaseegara'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    { albumId: 'c4', albumName: 'Minnale Remix', year: 2015, tracks: [{ title: 'Vaseegara'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    { albumId: 'c5', albumName: 'Minnale', year: 2001, label: 'English Soundtrack', tracks: [{ title: 'Vaseegara'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    { albumId: 'ost1', albumName: 'Minnale', year: 2001, label: 'Saregama', language: 'tamil', tracks: [{ title: 'Vaseegara'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
  ]);
  assert.equal(res.status, 'unverified');
  assert.equal(res.albumId, 'ost1');
  assert.ok(res.rejectedReasons.some((r) => r.startsWith('rejected_compilation:')));
  assert.ok(res.rejectedReasons.some((r) => r.startsWith('rejected_dubbed_language:')));
  assert.ok(res.rejectedReasons.some((r) => r.startsWith('rejected_english_soundtrack:')));
});

test('Requires song in album provider track list and picks earliest year then official label', () => {
  const song = { id: 's3', title: 'Ninnukori Varanam', artist: 'Chitra', language: 'tamil' };
  const res = resolveCanonicalAlbum(song, [
    {
      albumId: 'wrong_tracks',
      albumName: 'Agni Natchathiram',
      year: 1988,
      label: 'Echo',
      tracks: [{ title: 'Raja Rajadhi'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }],
    },
    {
      albumId: 'reissue_2022',
      albumName: 'Agni Natchathiram',
      year: 2022,
      label: 'Some Label',
      tracks: [{ title: 'Ninnukori Varanam'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }],
    },
    {
      albumId: 'orig_1988_unofficial',
      albumName: 'Agni Natchathiram',
      year: 1988,
      label: '',
      tracks: [{ title: 'Ninnukori Varanam'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }],
    },
    {
      albumId: 'orig_1988_official',
      albumName: 'Agni Natchathiram',
      year: 1988,
      label: 'Echo',
      tracks: [{ title: 'Ninnukori Varanam'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }],
    },
  ]);

  assert.equal(res.status, 'unverified');
  assert.equal(res.albumId, 'orig_1988_official');
  assert.equal(res.year, 1988);
  assert.ok(res.rejectedReasons.some((r) => r.startsWith('rejected_not_in_track_list:')));
});

test('Indie / single songs receive status "single" with filmName null and are never forced into a film', () => {
  const enjoy = { id: 'ind1', title: 'Enjoy Enjaami', artist: 'Dhee, Arivu', album: 'Enjoy Enjaami', language: 'tamil', year: 2021 };
  const r1 = resolveCanonicalAlbum(enjoy, [{ albumId: 'a_ind1', albumName: 'Enjoy Enjaami', year: 2021, tracks: [{ title: 'Enjoy Enjaami'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }]);
  assert.equal(r1.status, 'single');
  assert.equal(r1.filmName, null);

  const katchi = { id: 'ind2', title: 'Katchi Sera (From "Think Indie")', artist: 'Sai Abhyankkar', album: 'Katchi Sera (From "Think Indie")', language: 'tamil', year: 2024 };
  const r2 = resolveCanonicalAlbum(katchi, [{ albumId: 'a_ind2', albumName: 'Katchi Sera (From "Think Indie")', year: 2024, tracks: [{ title: 'Katchi Sera'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }]);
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
  const ost = [{ albumId: 'ost_master', albumName: 'Master', year: 2020, label: 'Sony Music', tracks: [{ title: 'Vaathi Coming'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }];

  // No match is neutral (provider alone remains unverified)
  const neutral = resolveCanonicalAlbum(song, ost, { itunesMatch: { matched: false } });
  assert.equal(neutral.status, 'unverified');
  assert.ok(neutral.reasons.includes('itunes_no_match'));

  // Disagreement on film soundtrack -> conflict
  const filmConflict = resolveCanonicalAlbum(song, ost, {
    itunesMatch: { matched: true, albumName: 'Varisu (Original Motion Picture Soundtrack)', filmName: 'Varisu', year: 2020 },
  });
  assert.equal(filmConflict.status, 'conflict');
  assert.ok(filmConflict.reasons.includes('itunes_conflict'));
  assert.equal(filmConflict.conflictCandidate.filmName, 'Varisu');

  // Re-release rule: same film name with different years takes earlier year and stays verified
  const rerelease = resolveCanonicalAlbum(
    { id: 'av_1', title: 'Thendral Vanthu Theendum Pothu', artist: 'Ilaiyaraaja, S. Janaki', language: 'tamil' },
    [{ albumId: 'alb_av', albumName: 'Avatharam', year: 2017, tracks: [{ title: 'Thendral Vanthu Theendum Pothu'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }],
    { itunesMatch: { matched: true, albumName: 'Avathaaram (Original Motion Picture Soundtrack)', filmName: 'avathaaram', year: 1991 } }
  );
  assert.equal(rerelease.status, 'verified');
  assert.equal(rerelease.year, 1991);
  assert.ok(rerelease.reasons.includes('itunes_earlier_year'));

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
  const resolved = resolveCanonicalAlbum(
    song,
    [{ albumId: 'alb_vikram', albumName: 'Vikram', year: 2022, label: 'Sony Music', tracks: [{ title: 'Pathala Pathala'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }],
    { itunesMatch: { matched: true, albumName: 'Vikram (Original Motion Picture Soundtrack)', filmName: 'Vikram', year: 2022 } }
  );
  const saved = await persistCanonicalAlbum(db, song, resolved, { now: new Date('2026-12-29T00:00:00Z') });
  assert.equal(saved.canonicalAlbumId, 'alb_vikram');
  assert.equal(saved.filmName, 'Vikram');
  assert.equal(saved.albumStatus, 'verified');
  assert.equal(saved.albumRuleVersion, ALBUM_RULE_VERSION);
  assert.ok(saved.albumCheckedAt instanceof Date);

  const verifiedRows = await db.song.findMany({ where: { albumStatus: 'verified', filmName: 'Vikram' } });
  assert.ok(verifiedRows.some((r) => r.id === 'persist_song_1'));
});

test('Real album_report.txt cases: Single/EP/From extraction, iTunes compilation neutrality, primary anthology & re-release rejection', () => {
  assert.equal(normalizeFilmName('Badass (From "Leo") - Single'), 'leo');
  assert.equal(filmNamesMatch('Badass (From "Leo") - Single', 'Leo'), true);
  assert.equal(normalizeFilmName('Hukum - Thalaivar Alappara (From "Jailer") - Single'), 'jailer');
  assert.equal(filmNamesMatch('Hukum - Thalaivar Alappara (From "Jailer") - Single', 'Jailer'), true);
  assert.equal(normalizeFilmName('Paiya (Original Motion Picture Soundtrack)'), 'paiya');
  assert.equal(filmNamesMatch('Paiya (Original Motion Picture Soundtrack)', 'Paiya'), true);

  // iTunes compilation/anthology results must be treated as itunes_no_match (neutral)
  const itunesCompilations = [
    'Anirudh Certified Bangers',
    'Best Of Dhanush',
    'Hits of A.R.Rahman - Isai Saral',
    'Celebrating Thalapathy Vijay',
    'Evergreen Sad',
    'Sujatha - Tamil Hits',
    'A. R. Rahman Vibration',
    'All About Love: Suriya',
    'The Ultimate Feel Good Mixtape',
  ];
  for (const albumName of itunesCompilations) {
    const r = resolveCanonicalAlbum(
      { id: 't_1', title: 'Rowdy Baby', artist: 'Dhanush', language: 'tamil' },
      [{ albumId: 'ost_m2', albumName: 'Maari 2', year: 2018, tracks: [{ title: 'Rowdy Baby'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }],
      { itunesMatch: { matched: true, albumName, filmName: normalizeFilmName(albumName), year: 2018 } }
    );
    assert.equal(r.status, 'unverified', `iTunes "${albumName}" must be neutral, not conflict`);
    assert.ok(r.reasons.includes('itunes_no_match'), `expected itunes_no_match for "${albumName}"`);
  }

  // Primary anthology/mood/theme/creator albums and >=2024 re-releases are rejected
  const badPrimaryAlbums = [
    'Mazhai & Kaadhal',
    'This is Kaadhal',
    'The Love Diaries of Rahman & Harris',
    'Thalapathy Vijay Kondattam',
    'Romantic Weekend Songs',
    'In the Words of Na. Muthukumar',
    'Anirudh Certified Bangers',
    'Ultimate Mass Songs - Anirudh Ravichander',
  ];
  for (const albumName of badPrimaryAlbums) {
    const r = resolveCanonicalAlbum(
      { id: 't_bad', title: 'Vaathi Coming (From "Master")', artist: 'Anirudh Ravichander', language: 'tamil' },
      [
        { albumId: 'bad_1', albumName, year: 2026, tracks: [{ title: 'Vaathi Coming'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
        { albumId: 'ost_master', albumName: 'Master', year: 2020, tracks: [{ title: 'Vaathi Coming'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
      ]
    );
    assert.equal(r.albumId, 'ost_master', `should reject "${albumName}" and pick Master`);
    assert.equal(r.reasons.some((x) => x.startsWith('rejected_')), false, 'reasons must show only chosen album reasons');
  }

  // Multi-film track list rejected
  const multiFilm = resolveCanonicalAlbum(
    { id: 't_mf', title: 'Munbe Vaa', artist: 'A.R. Rahman', language: 'tamil' },
    [
      {
        albumId: 'mf_1',
        albumName: 'Tamil Breeze',
        year: 2015,
        tracks: [
          { title: 'Munbe Vaa (From "Sillunu Oru Kadhal")' },
          { title: 'Vaseegara (From "Minnale")' },
        ],
      },
      { albumId: 'ost_sok', albumName: 'Sillunu Oru Kadhal', year: 2006, tracks: [{ title: 'Munbe Vaa'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    ]
  );
  assert.equal(multiFilm.albumId, 'ost_sok');

  // >= 2024 re-release rejected when earlier candidate exists
  const rereleasePrimary = resolveCanonicalAlbum(
    { id: 't_rr', title: 'Ninnukori Varanam', artist: 'Ilaiyaraaja', language: 'tamil' },
    [
      { albumId: 'rr_2025', albumName: 'Agni Natchathiram', year: 2025, tracks: [{ title: 'Ninnukori Varanam'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
      { albumId: 'orig_1988', albumName: 'Agni Natchathiram', year: 1988, tracks: [{ title: 'Ninnukori Varanam'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    ]
  );
  assert.equal(rereleasePrimary.albumId, 'orig_1988');
  assert.equal(rereleasePrimary.year, 1988);
});

test('Pathala Pathala (From "Vikram") rejects Gym Blast & unverified candidates over track-list verified OST', () => {
  const song = { id: 'saavn_-enkV8dF', title: 'Pathala Pathala (From "Vikram")', artist: 'Anirudh Ravichander, Kamal Haasan', language: 'tamil' };
  const itunesMatch = { matched: true, albumName: 'Pathala Pathala (From "Vikram") - Single', filmName: 'vikram', year: 2022 };

  // Gym Blast (Tamil) 2025 without track-list verification must be rejected, never win over Vikram or iTunes
  const resOnlyGym = resolveCanonicalAlbum(
    song,
    [{ albumId: 'gym_1', albumName: 'Gym Blast (Tamil)', year: 2025, language: 'tamil' }],
    { itunesMatch }
  );
  assert.notEqual(resOnlyGym.albumId, 'gym_1');
  assert.equal(resOnlyGym.status, 'unverified');

  // Track-list verified Vikram beats any unverified candidate
  const resWithVikram = resolveCanonicalAlbum(
    song,
    [
      { albumId: 'gym_1', albumName: 'Gym Blast (Tamil)', year: 2025, language: 'tamil' },
      { albumId: 'unver_1', albumName: 'Random Album', year: 2022, language: 'tamil' },
      { albumId: 'ost_vikram', albumName: 'Vikram', year: 2022, label: 'Sony Music', language: 'tamil', tracks: [{ title: 'Pathala Pathala'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    ],
    { itunesMatch }
  );
  assert.equal(resWithVikram.status, 'verified');
  assert.equal(resWithVikram.albumId, 'ost_vikram');
  assert.equal(resWithVikram.filmName, 'Vikram');
});

test('Thuli Thuli: verified primary film album treats differently named non-OST iTunes album as neutral, OST disagreement as conflict', () => {
  const song = { id: 'saavn_6okFZZRr', title: 'Thuli Thuli', artist: 'Yuvan Shankar Raja, Haricharan', language: 'tamil' };
  const primary = [{ albumId: 'ost_paiya', albumName: 'Paiya', year: 2010, label: 'Sony Music', tracks: [{ title: 'Thuli Thuli'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }];

  const neutral = resolveCanonicalAlbum(song, primary, {
    itunesMatch: { matched: true, albumName: 'Mazhaiyum Naanum: Saaral', filmName: 'mazhaiyum naanum saaral', year: 2009 },
  });
  assert.equal(neutral.status, 'unverified');
  assert.ok(neutral.reasons.includes('itunes_no_match'));

  const realOstConflict = resolveCanonicalAlbum(song, primary, {
    itunesMatch: { matched: true, albumName: 'Sarvam (Original Motion Picture Soundtrack)', filmName: 'sarvam', year: 2009 },
  });
  assert.equal(realOstConflict.status, 'conflict');
  assert.ok(realOstConflict.reasons.includes('itunes_conflict'));
});

test('Real fail-closed report cases & soft anthology token without second signal stays accepted', () => {
  // 1. Pachai Nirame -> "Trend Setter Mani Ratnam Hits" must NOT be verified
  const r1 = resolveCanonicalAlbum(
    { id: 'fc_1', title: 'Pachai Nirame', artist: 'Hariharan, Clinton', composer: 'A.R. Rahman', language: 'tamil' },
    [{ albumId: 'bad_mr', albumName: 'Trend Setter Mani Ratnam Hits', year: 2020, tracks: [{ title: 'Pachai Nirame'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }]
  );
  assert.notEqual(r1.status, 'verified');
  assert.notEqual(r1.albumId, 'bad_mr');

  // 2. Kannum Kannum -> "Harris Jayaraj Love Beats" must NOT win
  const r2 = resolveCanonicalAlbum(
    { id: 'fc_2', title: 'Kannum Kannum', artist: 'Harris Jayaraj', composer: 'Harris Jayaraj', language: 'tamil' },
    [
      { albumId: 'bad_hj', albumName: 'Harris Jayaraj Love Beats', year: 2021, tracks: [{ title: 'Kannum Kannum'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
      { albumId: 'ost_anniyan', albumName: 'Anniyan', year: 2005, tracks: [{ title: 'Kannum Kannum'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    ]
  );
  assert.notEqual(r2.albumId, 'bad_hj');
  assert.equal(r2.albumId, 'ost_anniyan');

  // 3. Naa Ready -> "Thalapathy Vijay Kondattam" must NOT win
  const r3 = resolveCanonicalAlbum(
    { id: 'fc_3', title: 'Naa Ready (From "Leo")', artist: 'Anirudh Ravichander, Thalapathy Vijay', language: 'tamil' },
    [
      { albumId: 'bad_vj', albumName: 'Thalapathy Vijay Kondattam', year: 2024, tracks: [{ title: 'Naa Ready'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
      { albumId: 'ost_leo', albumName: 'Leo', year: 2023, tracks: [{ title: 'Naa Ready'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    ]
  );
  assert.notEqual(r3.albumId, 'bad_vj');
  assert.equal(r3.albumId, 'ost_leo');

  // 4. Kadalenum -> "Elangaathu Visuthe" must conflict with iTunes "Kadhalar Dhinam"
  const r4 = resolveCanonicalAlbum(
    { id: 'fc_4', title: 'Kadalenum', artist: 'S.P. Balasubrahmanyam, Swarnalatha', language: 'tamil' },
    [{ albumId: 'wrong_ev', albumName: 'Elangaathu Visuthe', year: 2000, tracks: [{ title: 'Kadalenum'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }],
    { itunesMatch: { matched: true, albumName: 'Kadhalar Dhinam (Original Motion Picture Soundtrack)', filmName: 'Kadhalar Dhinam', year: 1999 } }
  );
  assert.equal(r4.status, 'conflict');

  // 5. Real film album with a soft anthology word ("Special" / "Evergreen") and NO second structural signal is still accepted
  const r5 = resolveCanonicalAlbum(
    { id: 'fc_5', title: 'Lead Theme', artist: 'Indie Composer', language: 'tamil', year: 2022 },
    [{ albumId: 'real_special', albumName: 'Special', year: 2022, tracks: [{ title: 'Lead Theme'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] }],
    { itunesMatch: { matched: true, albumName: 'Special (Original Motion Picture Soundtrack)', filmName: 'Special', year: 2022 } }
  );
  assert.equal(r5.albumId, 'real_special');
  assert.equal(r5.status, 'verified');
});

test('doubled single quotes From cue, iTunes anthology rejection, Iconic Mass Themes, and earliest year on matching film', () => {
  // 1. Doubled single quotes From cue
  assert.equal(extractFromFilmCue("Clean Shot (From ''Vettaiyan'')"), 'Vettaiyan');

  // 2. Iconic Mass Themes (Vol. 02) must NEVER win over real Vettaiyan candidate
  const cleanShot = { id: 'saavn_np4Oijsw', title: "Clean Shot (From ''Vettaiyan'')", artist: 'Anirudh Ravichander', album: 'Iconic Mass Themes (Vol. 02)', year: 2026 };
  const cleanShotRes = resolveCanonicalAlbum(cleanShot, [
    { albumId: 'vol2', albumName: 'Iconic Mass Themes (Vol. 02)', year: 2026, tracks: [{ title: 'Clean Shot'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
    { albumId: 'vettaiyan', albumName: 'Vettaiyan', year: 2024, tracks: [{ title: 'Clean Shot'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
  ], {
    itunesMatch: { matched: true, albumName: 'Vettaiyan (Original Motion Picture Soundtrack)', filmName: 'Vettaiyan', year: 2024 },
  });
  assert.equal(cleanShotRes.status, 'verified');
  assert.equal(cleanShotRes.filmName, 'Vettaiyan');
  assert.equal(cleanShotRes.year, 2024);
  assert.equal(cleanShotRes.rejectedReasons.some((r) => r.includes('Iconic Mass Themes')), true);

  // 3. "Celebrating Thalapathy Vijay" for Badass must be treated as itunes_no_match
  const badass = { id: 'saavn_lkaNaSDX', title: 'Badass', artist: 'Anirudh Ravichander, Vishnu Edavan', album: 'Leo', year: 2023 };
  const badassRes = resolveCanonicalAlbum(badass, [
    { albumId: 'leo', albumName: 'Leo', year: 2023, tracks: [{ title: 'Badass'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
  ], {
    itunesMatch: { matched: true, albumName: 'Celebrating Thalapathy Vijay', filmName: 'Celebrating Thalapathy Vijay', year: 2023 },
  });
  assert.equal(badassRes.status, 'unverified');
  assert.equal(badassRes.reasons.includes('itunes_no_match'), true);

  // 4. Year difference with matching film keeps verified with earliest year
  const vaathi = { id: 'tt_trending_4', title: 'Vaathi Coming', artist: 'Anirudh Ravichander', album: 'Master', year: 2021 };
  const vaathiRes = resolveCanonicalAlbum(vaathi, [
    { albumId: 'master', albumName: 'Master', year: 2021, tracks: [{ title: 'Vaathi Coming'  }, { title: 'OST Track 2' }, { title: 'OST Track 3' }] },
  ], {
    itunesMatch: { matched: true, albumName: 'Vaathi Coming (From "Master") - Single', filmName: 'Master', year: 2020 },
  });
  assert.equal(vaathiRes.status, 'verified');
  assert.equal(vaathiRes.year, 2020);

  // 5. Raw song.album text alone (no track list verified, no From cue match) NEVER earns provider source
  const rawOnly = { id: 'raw_1', title: 'Random Song', artist: 'Some Artist', album: 'Leo', year: 2023 };
  const rawOnlyRes = resolveCanonicalAlbum(rawOnly, [
    { albumId: 'alb_leo', albumName: 'Leo', year: 2023 },
  ], {
    itunesMatch: { matched: true, albumName: 'Leo (Original Motion Picture Soundtrack)', filmName: 'Leo', year: 2023 },
  });
  assert.equal(rawOnlyRes.status, 'unverified', 'raw album text without track list or From cue must not become verified');
  assert.deepEqual(rawOnlyRes.agreementSources, ['itunes']);
});

test('album_coverage_v2.txt single-release, verified_film, conflict, and dubbed-language cases', () => {
  // 1. Single-release album + iTunes returning the SAME single counts as ONE source (unverified, never displayed as album)
  const singleSameCases = [
    { id: 'saavn_s65Ha75w', title: 'Leo Das Entry (From "Leo")', artist: 'Anirudh Ravichander', album: 'Leo Das Entry (From "Leo")', year: 2024, itunes: 'Leo Das Entry (From "Leo") - Single', film: 'Leo' },
    { id: 'saavn_KsDPoiuL', title: 'Ordinary Person (From "Leo")', artist: 'Anirudh Ravichander', album: 'Ordinary Person (From "Leo")', year: 2023, itunes: 'Ordinary Person (From "Leo") - Single', film: 'Leo' },
    { id: 'saavn_Rodgb1gO', title: 'Verappa (From "Karuppu")', artist: 'Sai Abhyankkar', album: 'Verappa (From "Karuppu")', year: 2025, itunes: 'Verappa (From "Karuppu") - Single', film: 'Karuppu' },
    { id: 'saavn_WmUw9F_d', title: 'Verappa - Extended (From "Karuppu")', artist: 'Sai Abhyankkar', album: 'Verappa - Extended (From "Karuppu")', year: 2026, itunes: 'Verappa - Extended (From "Karuppu") - Single', film: 'Karuppu' },
    { id: 'saavn_Omwz5JtQ', title: 'Thalapathy Kacheri (From "Jana Nayagan")', artist: 'Anirudh Ravichander', album: 'Thalapathy Kacheri (From "Jana Nayagan")', year: 2025, itunes: 'Thalapathy Kacheri (From "Jana Nayagan") - Single', film: 'Jana Nayagan' },
  ];
  for (const c of singleSameCases) {
    const res = resolveCanonicalAlbum(
      { id: c.id, title: c.title, artist: c.artist, album: c.album, year: c.year },
      [{ albumId: `single_${c.id}`, albumName: c.album, year: c.year, tracks: [{ title: c.title }] }],
      { itunesMatch: { matched: true, albumName: c.itunes, filmName: c.film, year: c.year } }
    );
    assert.equal(res.status, 'unverified', `${c.title}: same single on both sides must count as ONE source`);
    assert.equal(res.albumName, null, `${c.title}: single-release album must never become displayed album`);
    assert.equal(res.albumId, null, `${c.title}: single-release albumId stays empty`);
  }

  // 2. Monica (Coolie) (Tamil): dubbed language original != tamil must be rejected
  const monicaDubbed = resolveCanonicalAlbum(
    { id: 'saavn_UqBtaUhw', title: 'Monica (From "Coolie") (Tamil)', artist: 'Anirudh Ravichander', album: 'Monica (From "Coolie") (Tamil)', year: 2025 },
    [{ albumId: 'monica_hi', albumName: 'Monica (From "Coolie") (Tamil)', year: 2025, language: 'tamil', originalLanguage: 'hindi', tracks: [{ title: 'Monica' }] }],
    { itunesMatch: { matched: true, albumName: 'Coolie (Original Motion Picture Soundtrack)', filmName: 'Coolie', year: 2025 } }
  );
  assert.equal(monicaDubbed.rejectedReasons.some((r) => r.includes('rejected_dubbed_language')), true);

  // 3. Veezha Veera: mismatched film names across sources -> conflict, NOT verified
  const veezha = resolveCanonicalAlbum(
    { id: 'saavn_jlBMldVu', title: 'Veezha Veera (From "O.M: Operation Mole")', artist: 'Anirudh Ravichander', album: 'Veezha Veera (From "O.M: Operation Mole")', year: 2026 },
    [{ albumId: 'om_single', albumName: 'Veezha Veera (From "O.M: Operation Mole")', year: 2026, tracks: [{ title: 'Veezha Veera' }] }],
    { itunesMatch: { matched: true, albumName: 'OM Chapter 1: Udhiram - The Blood Wood (Original Motion Picture Soundtrack)', filmName: 'OM Chapter 1: Udhiram - The Blood Wood', year: 2026 } }
  );
  assert.equal(veezha.status, 'conflict', 'mismatched film names must be conflict');
  assert.equal(veezha.conflictCause, 'film_name_mismatch');

  // 4. Bindaas (Jailer 2): multi-track OST verified by both provider and iTunes -> verified
  const bindaas = resolveCanonicalAlbum(
    { id: 'saavn_JPJ6pL-U', title: 'Bindaas', artist: 'Anirudh Ravichander', album: 'Jailer 2', year: 2026 },
    [{ albumId: '81308476', albumName: 'Jailer 2', year: 2026, tracks: [{ title: 'Bindaas' }, { title: 'Track 2' }, { title: 'Track 3' }] }],
    { itunesMatch: { matched: true, albumName: 'Jailer 2 (Original Motion Picture Soundtrack)', filmName: 'Jailer 2', year: 2026 } }
  );
  assert.equal(bindaas.status, 'verified');
  assert.equal(bindaas.filmName, 'Jailer 2');
  assert.equal(bindaas.trackListPassed, true);
  assert.deepEqual(bindaas.agreementSources, ['provider', 'itunes']);
});

test('soundtrack/re-release album far later than original film year is rejected in favor of original album', () => {
  const song = { id: 'saavn_sWuL4ksm', title: 'The Return Of Maari', artist: 'Yuvan Shankar Raja', album: 'Maari 2 (Original Sound Track)', year: 2026 };
  const res = resolveCanonicalAlbum(
    song,
    [
      { albumId: '84073143', albumName: 'Maari 2 (Original Sound Track)', year: 2026, tracks: [{ title: 'The Return Of Maari' }, { title: 'Rowdy Baby' }, { title: 'Maari Gethu' }] },
      { albumId: '14479394', albumName: 'Maari 2', year: 2018, label: 'Divo', tracks: [{ title: 'The Return Of Maari' }, { title: 'Rowdy Baby' }, { title: 'Maari Gethu' }] },
    ],
    {
      itunesMatch: { matched: true, albumName: 'Maari 2 (Original Motion Picture Soundtrack)', filmName: 'Maari 2', year: 2018 },
    }
  );
  assert.equal(res.status, 'verified');
  assert.equal(res.albumId, '14479394');
  assert.equal(res.year, 2018);
  assert.equal(res.rejectedReasons.some((r) => r.includes('rejected_rerelease_year') && r.includes('2026')), true);
});

test('sole later soundtrack re-release (2026) is rejected when iTunes confirms earlier original film year (2018)', () => {
  const song = { id: 'saavn_sWuL4ksm', title: 'The Return Of Maari', artist: 'Yuvan Shankar Raja', album: 'Maari 2 (Original Sound Track)', year: 2026 };
  const res = resolveCanonicalAlbum(
    song,
    [
      { albumId: '84073143', albumName: 'Maari 2 (Original Sound Track)', year: 2026, tracks: [{ title: 'The Return Of Maari' }, { title: 'Rowdy Baby' }, { title: 'Maari Gethu' }] },
    ],
    {
      itunesMatch: { matched: true, albumName: 'Maari 2 (Original Motion Picture Soundtrack)', filmName: 'Maari 2', year: 2018 },
    }
  );
  assert.notEqual(res.albumId, '84073143');
  assert.equal(res.rejectedReasons.some((r) => r.includes('rejected_rerelease_year') && r.includes('2026')), true);
  assert.equal(res.year, 2018);
});

test('verified_film granted for From "Film" cue + matching iTunes film (display = film name, no albumId); mismatch stays conflict', () => {
  const cases = [
    { id: 'c1', title: 'Leo Das Entry (From "Leo")', artist: 'Anirudh Ravichander', album: 'Leo Das Entry (From "Leo")', film: 'Leo', year: 2023 },
    { id: 'c2', title: 'Ordinary Person (From "Leo")', artist: 'Anirudh Ravichander', album: 'Ordinary Person (From "Leo")', film: 'Leo', year: 2023 },
    { id: 'c3', title: 'Verappa (From "Jana Nayagan")', artist: 'Anirudh Ravichander', album: 'Verappa (From "Jana Nayagan")', film: 'Jana Nayagan', year: 2026 },
    { id: 'c4', title: 'Thalapathy Kacheri (From "Jana Nayagan")', artist: 'Anirudh Ravichander', album: 'Thalapathy Kacheri (From "Jana Nayagan")', film: 'Jana Nayagan', year: 2026 },
  ];
  for (const c of cases) {
    const res = resolveCanonicalAlbum(
      { id: c.id, title: c.title, artist: c.artist, album: c.album, year: c.year },
      [{ albumId: `single_${c.id}`, albumName: c.album, year: c.year, tracks: [{ title: c.title }] }],
      { itunesMatch: { matched: true, albumName: `${c.film} (Original Motion Picture Soundtrack)`, filmName: c.film, year: c.year } }
    );
    assert.equal(res.status, 'verified_film', `${c.title} should be verified_film`);
    assert.equal(res.albumId, null, `${c.title} must not expose single albumId`);
    assert.equal(res.filmName.toLowerCase(), c.film.toLowerCase());
    assert.ok(res.agreementSources.includes('from_cue') && res.agreementSources.includes('itunes'));
  }

  // Mismatched film name MUST stay conflict
  const conflictRes = resolveCanonicalAlbum(
    { id: 'c_conf', title: 'Leo Das Entry (From "Leo")', artist: 'Anirudh Ravichander', album: 'Leo Das Entry (From "Leo")', year: 2023 },
    [{ albumId: 'single_conf', albumName: 'Leo Das Entry (From "Leo")', year: 2023, tracks: [{ title: 'Leo Das Entry' }] }],
    { itunesMatch: { matched: true, albumName: 'Jailer (Original Motion Picture Soundtrack)', filmName: 'Jailer', year: 2023 } }
  );
  assert.equal(conflictRes.status, 'conflict');
  assert.equal(conflictRes.conflictCause, 'film_name_mismatch');
});

test('live candidate list: "The Return Of Maari" rejects 2026 OST re-release without depending on iTunes', () => {
  const songWithEarlierYear = { id: 'saavn_sWuL4ksm', title: 'The Return Of Maari', artist: 'Yuvan Shankar Raja', album: 'Maari 2 (Original Sound Track)', year: 2018 };
  const liveCandidates = [
    { albumId: '84073143', albumName: 'Maari 2 (Original Sound Track)', year: 2026, tracks: Array.from({ length: 21 }, (_, i) => ({ title: i === 0 ? 'The Return Of Maari' : `Track ${i}` })) },
    { albumId: '14479394', albumName: 'Maari 2', year: 2018, tracks: [{ title: 'Rowdy Baby' }, { title: "Maari's Aanandhi" }, { title: 'Maari Gethu' }] },
  ];
  // No iTunes match supplied — rule must work independently of iTunes
  const resBoth = resolveCanonicalAlbum(songWithEarlierYear, liveCandidates);
  assert.equal(resBoth.rejectedReasons.some((r) => r.includes('rejected_rerelease_year') && r.includes('2026')), true);
  assert.notEqual(resBoth.albumId, '84073143');

  // Sole 2026 OST candidate much later than song's own year (2018) => unverified, never verified
  const resSole = resolveCanonicalAlbum(songWithEarlierYear, [liveCandidates[0]]);
  assert.equal(resSole.status, 'unverified');
  assert.equal(resSole.albumId, null);
  assert.equal(resSole.rejectedReasons.some((r) => r.includes('rejected_rerelease_year') && r.includes('2026')), true);

  // Live case: song.year ALSO comes from the 2026 album itself, and no earlier independent year exists => unverified (never verified)
  const songWithAlbumYear = { id: 'saavn_sWuL4ksm', title: 'The Return Of Maari', artist: 'Yuvan Shankar Raja', album: 'Maari 2 (Original Sound Track)', year: 2026 };
  const resLone2026 = resolveCanonicalAlbum(songWithAlbumYear, [liveCandidates[0]], {
    itunesMatch: { matched: true, albumName: 'Maari 2 (Original Sound Track)', filmName: 'Maari 2', year: 2026 },
  });
  assert.equal(resLone2026.status, 'unverified', 'Lone 2024+ Original Sound Track with no earlier independent year must stay unverified');
  assert.ok(resLone2026.reasons.includes('lone_modern_ost_rerelease'));
});
