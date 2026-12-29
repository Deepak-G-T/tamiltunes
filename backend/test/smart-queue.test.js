import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { initDb, db } from '../src/prisma/client.js';
import { config } from '../src/config/env.js';
import {
  retrieveCandidates,
  buildRetrievalPool,
  isTamilTrack,
  normalizeTitle,
  MAX_POOL_SIZE,
  resetPoolCacheForTests,
} from '../src/services/recommendation/retrieval.js';
import { rankCandidates, timeDecay, RANKER_CONFIG } from '../src/services/recommendation/ranker.js';
import { rerankCandidates, primaryArtist } from '../src/services/recommendation/rerank.js';
import { generateSmartQueue, resetQueueCacheForTests } from '../src/services/recommendation/queueService.js';

await initDb();

const SEED = {
  id: 'seed_1',
  title: 'Naa Ready',
  artist: 'Anirudh Ravichander, Vijay',
  composer: 'Anirudh Ravichander',
  album: 'Leo',
  year: 2023,
  language: 'tamil',
  genreTags: 'kuthu,mass',
  moodTag: 'kuthu',
  playCount: 900,
};

const POOL = [
  { id: 'c1', title: 'Badass', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Leo', year: 2023, language: 'tamil', genreTags: 'mass', moodTag: 'kuthu', playCount: 800 },
  { id: 'c2', title: 'Anbenum', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Leo', year: 2023, language: 'tamil', genreTags: 'melody', moodTag: 'melody', playCount: 700 },
  { id: 'c3', title: 'Hukum', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Jailer', year: 2023, language: 'tamil', genreTags: 'mass', moodTag: 'kuthu', playCount: 850 },
  { id: 'c4', title: 'Kaavaalaa', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Jailer', year: 2023, language: 'tamil', genreTags: 'kuthu', moodTag: 'kuthu', playCount: 820 },
  { id: 'c5', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', composer: 'A.R. Rahman', album: 'Sillunu Oru Kaadhal', year: 2006, language: 'tamil', genreTags: 'melody', moodTag: 'melody', playCount: 900 },
  { id: 'c6', title: 'Vaseegara', artist: 'Bombay Jayashri', composer: 'Harris Jayaraj', album: 'Minnale', year: 2001, language: 'tamil', genreTags: 'melody', moodTag: 'melody', playCount: 850 },
  { id: 'c7', title: 'Rowdy Baby', artist: 'Dhanush', composer: 'Yuvan Shankar Raja', album: 'Maari 2', year: 2018, language: 'tamil', genreTags: 'kuthu', moodTag: 'kuthu', playCount: 920 },
  { id: 'c8', title: 'Naa Ready (Slowed Reverb)', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Leo', year: 2023, language: 'tamil', genreTags: 'lofi', moodTag: 'melody', playCount: 300 },
  { id: 'c9', title: 'Kesariya [Hindi]', artist: 'Arijit Singh', composer: 'Pritam', album: 'Brahmastra', year: 2022, language: 'hindi', genreTags: 'melody', moodTag: 'melody', playCount: 999 },
  { id: 'c10', title: 'Butta Bomma', artist: 'Armaan Malik', composer: 'Thaman S', album: 'Ala Vaikunthapurramuloo', year: 2020, language: 'telugu', genreTags: 'dance', moodTag: 'kuthu', playCount: 999 },
  { id: 'c11', title: 'Kandha Sashti', artist: 'Soolamangalam Sisters', composer: 'Traditional', album: 'Devotional', year: 1995, language: 'tamil', genreTags: 'devotional', moodTag: 'devotional', playCount: 400 },
  { id: 'c12', title: 'Mundhinam', artist: 'Naresh Iyer', composer: 'Harris Jayaraj', album: 'Vaaranam Aayiram', year: 2008, language: 'tamil', genreTags: 'melody', moodTag: null, playCount: 700 },
];

test('Tamil language filter and version dedupe table-driven checks', () => {
  const langCases = [
    [{ id: '1', title: 'Kadhal', language: 'tamil' }, true],
    [{ id: '2', title: 'Tum Hi Ho', language: 'hindi' }, false],
    [{ id: '3', title: 'Inkem Inkem', language: 'telugu' }, false],
    [{ id: '4', title: 'Arabic Kuthu [Hindi]', language: '' }, false],
    [{ id: '5', title: 'Unknown Tamil Single', language: '' }, true],
  ];
  for (const [song, expected] of langCases) {
    assert.equal(isTamilTrack(song), expected, `isTamilTrack failed for ${song.title}`);
  }

  assert.equal(normalizeTitle('Naa Ready (Slowed + Reverb)'), 'naa ready');
  assert.equal(normalizeTitle('Naa Ready [LoFi Remix]'), 'naa ready');
});

test('Retrieval respects 3-call upstream cap, caches pool, falls back on failure, and dedupes', async () => {
  resetPoolCacheForTests();
  let calls = 0;
  const mockProvider = {
    getHomeFeed: async () => { calls += 1; return { trending: POOL }; },
    search: async () => { calls += 1; return { songs: POOL }; },
  };

  const { candidates, stats } = await retrieveCandidates({ seed: SEED, provider: mockProvider });
  assert.ok(calls <= 3, `expected <= 3 upstream calls, got ${calls}`);
  assert.equal(stats.untaggedMoodCount, 1);
  assert.equal(candidates.some((c) => c.id === 'c8'), false, 'slowed/reverb version of seed must be deduped');
  assert.equal(candidates.some((c) => c.id === 'c9' || c.id === 'c10'), false, 'non-Tamil songs must be filtered');

  // Failing upstream falls back to cached pool
  const failingProvider = {
    getHomeFeed: async () => { throw new Error('upstream down'); },
    search: async () => { throw new Error('upstream down'); },
  };
  const fallbackRes = await retrieveCandidates({ seed: SEED, provider: failingProvider });
  assert.ok(fallbackRes.candidates.length > 0, 'cached pool fallback should still return candidates');
});

test('Ranker applies skip <30s penalty, neutral >=30s skip, and time decay', () => {
  const now = Date.now();
  assert.ok(timeDecay(1, 4) > timeDecay(24, 4), 'newer event must have higher decay weight');

  const events = [
    { songId: 'c5', type: 'skip', playedSeconds: 10, createdAt: new Date(now - 60000) },
    { songId: 'c6', type: 'skip', playedSeconds: 45, createdAt: new Date(now - 60000) },
  ];
  const ranked = rankCandidates([POOL[4], POOL[5]], { seed: SEED, events, now });
  const c5 = ranked.find((r) => r.id === 'c5');
  const c6 = ranked.find((r) => r.id === 'c6');

  assert.ok(c5._score < c6._score, 'early skip (<30s) must score lower than neutral skip (>=30s)');
  assert.ok(c5.reasons.some((r) => r.includes('skipped <30s')));
  assert.equal(RANKER_CONFIG.skipNegativeThresholdSec, 30);
});

test('Reranker enforces max 2 consecutive same-artist cap and ~15% exploration share', () => {
  const scored = POOL.slice(0, 7).map((s, idx) => ({
    ...s,
    _score: 1 - idx * 0.05,
    _isUnseen: idx >= 4,
    reasons: ['test'],
  }));
  // Add more unseen songs to reach 20 candidates
  for (let i = 0; i < 13; i += 1) {
    scored.push({
      id: `extra_${i}`,
      title: `Extra Tamil Song ${i}`,
      artist: `Artist ${i}`,
      composer: `Composer ${i}`,
      album: `Album ${i}`,
      year: 2020,
      language: 'tamil',
      moodTag: i % 2 === 0 ? 'melody' : null,
      _score: 0.4 - i * 0.01,
      _isUnseen: true,
      reasons: ['unseen'],
    });
  }

  const reranked = rerankCandidates(scored, { limit: 20, maxConsecutiveSameArtist: 2, explorationRatio: 0.15 });
  assert.equal(reranked.length, 20);

  // Max 2 consecutive by same primary artist
  for (let i = 2; i < reranked.length; i += 1) {
    const a0 = primaryArtist(reranked[i - 2]);
    const a1 = primaryArtist(reranked[i - 1]);
    const a2 = primaryArtist(reranked[i]);
    if (a0 && a1 && a2) {
      assert.equal(a0 === a1 && a1 === a2, false, `3 consecutive songs by ${a0} not allowed`);
    }
  }

  const expCount = reranked.filter((r) => r._isExploration).length;
  assert.equal(expCount, 3, '15% of 20 should be 3 exploration slots');
});

test('Cold-start guest caching (10 min), no user caching, explain=1 prod guard, and QUEUE_ALGO default v1', async () => {
  resetQueueCacheForTests();
  resetPoolCacheForTests();
  assert.equal(config.queueAlgo, 'v1', 'QUEUE_ALGO must default to v1');

  let providerCalls = 0;
  const mockProvider = {
    getHomeFeed: async () => { providerCalls += 1; return { trending: POOL }; },
    search: async () => { providerCalls += 1; return { songs: POOL }; },
    getSong: async (id) => (id === SEED.id ? SEED : null),
  };

  // Guest call 1 (v2, non-prod explain=1)
  const g1 = await generateSmartQueue({
    seedId: SEED.id,
    limit: 5,
    userId: null,
    explain: true,
    algo: 'v2',
    nodeEnv: 'development',
    provider: mockProvider,
  });
  assert.equal(g1.cached, false);
  assert.ok(Array.isArray(g1.items[0].reasons));

  // Guest call 2 hits 10-min cache
  const callsAfterFirst = providerCalls;
  const g2 = await generateSmartQueue({
    seedId: SEED.id,
    limit: 5,
    userId: null,
    explain: true,
    algo: 'v2',
    nodeEnv: 'development',
    provider: mockProvider,
  });
  assert.equal(g2.cached, true);
  assert.equal(providerCalls, callsAfterFirst);

  // Authenticated user is NEVER cached
  const u1 = await generateSmartQueue({
    seedId: SEED.id,
    limit: 5,
    userId: 'user_abc',
    explain: true,
    algo: 'v2',
    nodeEnv: 'development',
    provider: mockProvider,
  });
  assert.equal(u1.cached, false);

  // In production, explain=1 is ignored
  const prodRes = await generateSmartQueue({
    seedId: SEED.id,
    limit: 5,
    userId: 'user_abc',
    explain: true,
    algo: 'v2',
    nodeEnv: 'production',
    provider: mockProvider,
  });
  assert.equal(prodRes.items[0].reasons, undefined);
});

test('POST /api/events requires auth, dedupes play within 5s, and GET /api/music/queue responds', async () => {
  const user = await db.user.create({
    data: {
      email: `sq_${Date.now()}@example.com`,
      password: 'hashed_password_placeholder',
      name: 'Smart Queue Tester',
    },
  });
  const token = jwt.sign({ userId: user.id }, config.jwtSecret);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api`;

    // Unauthenticated POST /api/events -> 401
    const unauth = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songId: 'c1', type: 'play', playedSeconds: 0 }),
    });
    assert.equal(unauth.status, 401);

    // First play -> 201
    const p1 = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ songId: 'c1', type: 'play', playedSeconds: 0, source: 'radio' }),
    });
    assert.equal(p1.status, 201);
    const j1 = await p1.json();
    assert.equal(j1.deduplicated, false);

    // Duplicate play within 5s -> 200 deduplicated: true
    const p2 = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ songId: 'c1', type: 'play', playedSeconds: 0, source: 'radio' }),
    });
    assert.equal(p2.status, 200);
    const j2 = await p2.json();
    assert.equal(j2.deduplicated, true);

    // Early skip -> negative signal
    const sk = await fetch(`${base}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ songId: 'c2', type: 'skip', playedSeconds: 12 }),
    });
    assert.equal(sk.status, 201);
    const jSk = await sk.json();
    assert.equal(jSk.signal, 'negative');

    // Seed validation & 404 tests on GET /api/music/queue
    const missingSeed = await fetch(`${base}/music/queue`);
    assert.equal(missingSeed.status, 400);
    assert.match((await missingSeed.json()).message, /missing/i);

    const emptySeed = await fetch(`${base}/music/queue?seed=%20`);
    assert.equal(emptySeed.status, 400);
    assert.match((await emptySeed.json()).message, /missing/i);

    for (const bad of ['bad$id!', 'dot.id', 'colon:id', 'x'.repeat(65)]) {
      const badRes = await fetch(`${base}/music/queue?seed=${encodeURIComponent(bad)}`);
      assert.equal(badRes.status, 400, `expected 400 for ${bad}`);
      assert.match((await badRes.json()).message, /invalid characters/i);
    }

    const unknownRes = await fetch(`${base}/music/queue?seed=saavn_nonexistent_999`);
    assert.equal(unknownRes.status, 404);
    assert.equal((await unknownRes.json()).message, 'Seed song not found');

    // Valid saavn_, yt_, and tt_ IDs seeded in db return 200
    for (const id of ['saavn_Test-1', 'yt_Test_2', 'tt_trending_1']) {
      await db.song.upsert({
        where: { id },
        create: { id, title: `Song ${id}`, artist: 'Anirudh Ravichander', language: 'tamil', duration: 200 },
        update: {},
      });
      const okRes = await fetch(`${base}/music/queue?seed=${encodeURIComponent(id)}&limit=5`);
      assert.equal(okRes.status, 200, `expected 200 for ${id}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Retrieval pool is capped at 500 songs with oldest-first eviction', async () => {
  resetPoolCacheForTests();
  const largePool = Array.from({ length: 550 }, (_, i) => ({
    id: `pool_${i}`,
    title: `Tamil Track ${i}`,
    artist: `Artist ${i % 20}`,
    language: 'tamil',
  }));
  const { songs, stats } = await buildRetrievalPool({
    seed: SEED,
    extraPool: largePool,
  });
  assert.equal(MAX_POOL_SIZE, 500);
  assert.equal(songs.length, 500);
  assert.equal(stats.poolSize, 500);
  assert.equal(songs.some((s) => s.id === 'pool_0'), false, 'oldest entry pool_0 should be evicted');
  assert.equal(songs.some((s) => s.id === 'pool_49'), false, 'oldest entry pool_49 should be evicted');
  assert.equal(songs.some((s) => s.id === 'pool_50'), true, 'pool_50 should be retained');
  assert.equal(songs.some((s) => s.id === 'pool_549'), true, 'newest entry pool_549 should be retained');
});

test('Cross-ID-family dedupe collapses tt_ and saavn_ songs with same normalized title and artist', async () => {
  resetPoolCacheForTests();
  const crossPool = [
    { id: 'tt_100', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander, Jonita Gandhi', language: 'tamil', playCount: 900 },
    { id: 'saavn_xyz99', title: 'Arabic Kuthu!', artist: 'Anirudh Ravichander', language: 'tamil', playCount: 850 },
    { id: 'saavn_other', title: 'Hukum', artist: 'Anirudh Ravichander', language: 'tamil', playCount: 800 },
  ];
  const { candidates } = await retrieveCandidates({
    seed: SEED,
    extraPool: crossPool,
  });
  const arabicMatches = candidates.filter((c) => normalizeTitle(c.title) === 'arabic kuthu');
  assert.equal(arabicMatches.length, 1, 'tt_ and saavn_ with same normalized title+artist must collapse to 1');
});

test('Same title with different artists survives, while reordered artist set collapses across tt_ and saavn_', async () => {
  resetPoolCacheForTests();
  const pool = [
    { id: 'diff_1', title: 'Minnale', artist: 'Harris Jayaraj', language: 'tamil', playCount: 800 },
    { id: 'diff_2', title: 'Minnale', artist: 'Ilaiyaraaja', language: 'tamil', playCount: 780 },
    { id: 'tt_201', title: 'Naa Ready', artist: 'Vijay, Anirudh', language: 'tamil', playCount: 900 },
    { id: 'saavn_201', title: 'Naa Ready (Slowed)', artist: 'Anirudh, Vijay', language: 'tamil', playCount: 850 },
  ];
  const { candidates } = await retrieveCandidates({
    seed: { id: 'seed_other', title: 'Munbe Vaa', artist: 'A.R. Rahman', language: 'tamil' },
    extraPool: pool,
  });

  const minnale = candidates.filter((c) => normalizeTitle(c.title) === 'minnale');
  assert.equal(minnale.length, 2, 'two different songs with same title and different artists must both survive');

  const naaReady = candidates.filter((c) => normalizeTitle(c.title) === 'naa ready');
  assert.equal(naaReady.length, 1, 'Vijay, Anirudh vs Anirudh, Vijay across tt_ and saavn_ must collapse to 1');
});

test('Pool eviction never evicts protected seed songs', async () => {
  resetPoolCacheForTests();
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: `p_${i}`,
    title: `Track ${i}`,
    artist: 'Anirudh',
    language: 'tamil',
  }));
  const { songs, stats } = await buildRetrievalPool({
    seed: items[0],
    extraPool: items,
    maxPoolSize: 5,
    protectedIds: new Set(['p_0', 'p_1']),
  });
  assert.equal(songs.length, 5);
  assert.equal(songs.some((s) => s.id === 'p_0'), true, 'protected seed p_0 must never be evicted');
  assert.equal(songs.some((s) => s.id === 'p_1'), true, 'protected seed p_1 must never be evicted');
  assert.equal(stats.evictedCount, 7);
});
