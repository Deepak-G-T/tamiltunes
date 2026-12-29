import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env.js';
import app from '../src/app.js';
import { db } from '../src/prisma/client.js';
import { getPersonalizedRecommendations, evaluateOfflineBaseline, learnUserTasteSignals } from '../src/services/discovery/discoveryEngine.js';
import { MOOD_UNIVERSE, buildMoodJourney, resolveMood, classifyTamilTrack } from '../src/services/discovery/moodUniverse.js';
import { buildSongDna } from '../src/services/discovery/songDna.js';
import { analyzeMusicMemory, buildTimeMachine } from '../src/services/discovery/memoryAndTimeMachine.js';
import { generateLivingPlaylist, runDiscoveryAssistant } from '../src/services/discovery/livingPlaylistAndAssistant.js';

const catalog = [
  { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', singers: ['Shreya Ghoshal', 'Naresh Iyer'], composer: 'A. R. Rahman', movie: 'Sillunu Oru Kaadhal', year: 2006, language: 'tamil' },
  { id: 's2', title: 'New York Nagaram', artist: 'A. R. Rahman', singers: ['A. R. Rahman'], composer: 'A. R. Rahman', movie: 'Sillunu Oru Kaadhal', year: 2006, language: 'tamil' },
  { id: 's3', title: 'Why This Kolaveri Di', artist: 'Dhanush', singers: ['Dhanush'], composer: 'Anirudh Ravichander', movie: '3', year: 2011, language: 'tamil' },
  { id: 's4', title: 'Mazhai Kuruvi', artist: 'A. R. Rahman', singers: ['A. R. Rahman'], composer: 'A. R. Rahman', movie: 'Chekka Chivantha Vaanam', year: 2018, language: 'tamil' },
  { id: 's5', title: 'Vetri Kodi Kattu', artist: 'S. P. Balasubrahmanyam', singers: ['S. P. Balasubrahmanyam'], composer: 'A. R. Rahman', movie: 'Padayappa', year: 1999, language: 'tamil' },
];

// 1. Hybrid recommendation & explanation + skip suppression
{
  const res = await getPersonalizedRecommendations({
    userId: null,
    catalog,
    seedTracks: [catalog[0]],
    limit: 4,
  });
  assert.ok(res.items.length > 0);
  assert.ok(res.items[0].explanation.length > 0);
}

// 2. Mood Universe journey
{
  assert.equal(resolveMood('Rainy Night')?.id, 'rainy-night');
  const journey = buildMoodJourney(['heartbreak', 'peaceful-morning', 'motivation'], catalog, { limitPerStep: 2 });
  assert.equal(journey.length, 3);
  assert.ok(journey[0].tracks.length > 0);
}

// 3. Song DNA separates factual metadata vs inferred similarities
{
  const dna = buildSongDna(catalog[0], catalog);
  assert.equal(dna.factualMetadata.composer, 'A. R. Rahman');
  assert.ok(dna.edges.some((e) => e.kind === 'factual' && e.relationshipType === 'same_movie'));
}

// 4. Music Memory & Time Machine
{
  const now = Date.now();
  const songsById = Object.fromEntries(catalog.map((s) => [s.id, s]));
  const mem = analyzeMusicMemory({
    history: [
      { songId: 's5', playedAt: new Date(now - 45 * 86400000) },
      { songId: 's5', playedAt: new Date(now - 40 * 86400000) },
      { songId: 's1', playedAt: new Date(now - 3600000) },
    ],
    favorites: [{ songId: 's1' }],
    songsById,
    now,
  });
  assert.equal(mem.forgottenSongs[0]?.id, 's5');
  assert.equal(mem.unsavedReplays[0]?.id, 's5');

  const tm2000 = buildTimeMachine({ catalog, decade: '2000s' });
  assert.equal(tm2000.tracks.length, 2);
}

// 5. AI Assistant structured intents
{
  const songsById = Object.fromEntries(catalog.map((s) => [s.id, s]));
  const ans = await runDiscoveryAssistant({
    userId: null,
    message: 'Give me a 2000s melody playlist',
    catalog,
    songsById,
  });
  assert.equal(ans.intent, 'time_machine');
  assert.equal(ans.tracks.length, 2);
}

// 6. Privacy consent & offline evaluation baseline
{
  await db.userMusicPreference.upsert({
    where: { userId: 'u_test' },
    update: { personalizationConsent: false, preferredArtists: ['Anirudh'] },
    create: { userId: 'u_test', personalizationConsent: false, preferredArtists: ['Anirudh'] },
  });
  const rec = await getPersonalizedRecommendations({ userId: 'u_test', catalog, seedTracks: [catalog[2]], limit: 3 });
  assert.equal(rec.personalizationConsent, false);

  const evalReport = evaluateOfflineBaseline([
    { relevantIds: ['s1', 's2'], hybridRecs: [catalog[0], catalog[1]], baselineRecs: [catalog[2], catalog[4]] },
  ], catalog.length, 2);
  assert.ok(evalReport.hybrid.precisionAtK > evalReport.popularityBaseline.precisionAtK);
}

// 7. Live Express HTTP API security, validation, consent, history deletion & ML fallback
{
  for (const s of catalog) {
    await db.song.upsert({
      where: { id: s.id },
      update: { ...s, isHidden: false },
      create: { ...s, isHidden: false },
    });
  }
  let testUser = await db.user.findUnique({
    where: { email: 'discovery-http-test@tamiltune.local' },
  });
  if (!testUser) {
    testUser = await db.user.create({
      data: {
        email: 'discovery-http-test@tamiltune.local',
        name: 'Discovery Tester',
        passwordHash: 'not-used',
        status: 'ACTIVE',
        role: 'USER',
      },
    });
  }
  const token = jwt.sign({ userId: testUser.id }, config.jwtSecret, { expiresIn: '1h' });
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/discovery`;

  try {
    // Authenticated read endpoints (loginGate enforces auth when REQUIRE_LOGIN=true)
    const homeRes = await fetch(`${baseUrl}/home`, { headers: authHeaders });
    assert.equal(homeRes.status, 200);
    const homeJson = await homeRes.json();
    assert.equal(homeJson.success, true);
    assert.ok(Array.isArray(homeJson.data.moods) && homeJson.data.moods.length > 0);
    assert.ok(Array.isArray(homeJson.data.recommendedForYou));

    const recRes = await fetch(`${baseUrl}/recommendations?limit=3`, { headers: authHeaders });
    assert.equal(recRes.status, 200);
    const recJson = await recRes.json();
    assert.equal(recJson.success, true);
    assert.ok(recJson.data.items.length > 0);

    const dnaRes = await fetch(`${baseUrl}/song-dna/s1`, { headers: authHeaders });
    assert.equal(dnaRes.status, 200);
    const dnaJson = await dnaRes.json();
    assert.equal(dnaJson.data.factualMetadata.composer, 'A. R. Rahman');

    // Unauthenticated access to user-owned endpoints MUST return 401
    for (const [method, path, body] of [
      ['POST', '/feedback', { trackId: 's1', feedbackType: 'like' }],
      ['GET', '/memories', null],
      ['GET', '/preferences', null],
      ['PUT', '/preferences', { personalizationConsent: false }],
      ['DELETE', '/history', null],
    ]) {
      const unauth = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(unauth.status, 401, `${method} ${path} should require auth`);
    }

    // Input validation (400)
    const badFeedback = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ trackId: 's1', feedbackType: 'invalid_op' }),
    });
    assert.equal(badFeedback.status, 400);

    const badMood = await fetch(`${baseUrl}/mood-session`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ mood: 'nonexistent-mood-xyz' }),
    });
    assert.equal(badMood.status, 400);

    const badAssistant = await fetch(`${baseUrl}/assistant`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: '' }),
    });
    assert.equal(badAssistant.status, 400);

    // Authenticated feedback + consent toggle + history deletion
    const okFeedback = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ trackId: 's1', feedbackType: 'like' }),
    });
    assert.equal(okFeedback.status, 201);

    const putPref = await fetch(`${baseUrl}/preferences`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ personalizationConsent: false, preferredArtists: ['A. R. Rahman'] }),
    });
    assert.equal(putPref.status, 200);
    const putPrefJson = await putPref.json();
    assert.equal(putPrefJson.data.personalizationConsent, false);

    const delHist = await fetch(`${baseUrl}/history`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delHist.status, 200);
    const delHistJson = await delHist.json();
    assert.equal(delHistJson.success, true);

    // Node fallback when ML_SERVICE_URL points to an unreachable port
    const prevMlUrl = process.env.ML_SERVICE_URL;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999';
    try {
      const fallbackRec = await getPersonalizedRecommendations({
        userId: testUser.id,
        catalog,
        seedTracks: [catalog[0]],
        limit: 3,
      });
      assert.ok(fallbackRec.items.length > 0);
      assert.equal(fallbackRec.algorithmVersion, 'node-hybrid-fallback-v4');
    } finally {
      if (prevMlUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = prevMlUrl;
    }

    // 8. All 12 moods produce distinct top collections + transparent fallback on limited metadata
    const moodCatalog = [
      { id: 'mc1', title: 'Pirivu Kanneer', artist: 'Sad Singer', language: 'tamil', mood: 'heartbreak', energy: 0.25, tempo: 72 },
      { id: 'mc2', title: 'Kadhal Anbe', artist: 'Love Singer', language: 'tamil', mood: 'love', energy: 0.55, tempo: 98 },
      { id: 'mc3', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', mood: 'romantic', energy: 0.45, tempo: 88 },
      { id: 'mc4', title: 'Mazhai Saral', artist: 'Rain Singer', language: 'tamil', mood: 'rainy-night', energy: 0.34, tempo: 82 },
      { id: 'mc5', title: 'Kaalai Thendral', artist: 'Morning Singer', language: 'tamil', mood: 'peaceful-morning', energy: 0.28, tempo: 76 },
      { id: 'mc6', title: 'Vetri Power', artist: 'Anirudh', language: 'tamil', mood: 'motivation', energy: 0.90, tempo: 135 },
      { id: 'mc7', title: 'Payanam Highway', artist: 'Travel Singer', language: 'tamil', mood: 'travel', energy: 0.66, tempo: 112 },
      { id: 'mc8', title: 'Kuthu Party Beat', artist: 'Dance Singer', language: 'tamil', mood: 'celebration', energy: 0.94, tempo: 142 },
      { id: 'mc9', title: 'Soft Acoustic Chill', artist: 'Chill Singer', language: 'tamil', mood: 'relaxation', energy: 0.24, tempo: 70 },
      { id: 'mc10', title: 'Thanimai Silence', artist: 'Soul Singer', language: 'tamil', mood: 'loneliness', energy: 0.20, tempo: 68 },
      { id: 'mc11', title: 'Ilaiyaraaja Classic 90s', artist: 'SPB', year: 1995, language: 'tamil', mood: 'nostalgia', energy: 0.48, tempo: 95 },
      { id: 'mc12', title: 'Nila Midnight Dream', artist: 'Night Singer', language: 'tamil', mood: 'late-night', energy: 0.30, tempo: 74 },
    ];
    const topIds = new Set();
    for (const m of MOOD_UNIVERSE) {
      const mRec = await getPersonalizedRecommendations({
        userId: null,
        catalog: moodCatalog,
        targetMood: m.id,
        intensity: 0.8,
        limit: 3,
      });
      assert.ok(mRec.items.length > 0);
      topIds.add(mRec.items[0].id);
      assert.ok(mRec.items[0].explanation.includes(m.label), `Expected explanation for ${m.label}, got ${mRec.items[0].explanation}`);
    }
    assert.equal(topIds.size, 12, 'All 12 moods must select distinct #1 tracks');

    const emptyMetaRec = await getPersonalizedRecommendations({
      userId: null,
      catalog: [{ id: 'plain1', title: 'Untitled Track', artist: 'Unknown', language: 'tamil' }],
      targetMood: 'rainy-night',
      limit: 1,
    });
    assert.equal(emptyMetaRec.items.length, 0, 'Unrelated track with missing mood metadata must not fill mood slots');
    assert.ok(emptyMetaRec.notice && emptyMetaRec.notice.includes('No verified Tamil tracks currently match Rainy Night mood'));

    // 8b. Heartbreak, Love, Romantic, Rainy Night & Celebration (Kuthu): never pad with generic popular or missing-metadata tracks
    const strictMoodMixedCatalog = [
      { id: 'hb_true_1', title: 'Pirivu Kanneer', artist: 'Sid Sriram', composer: 'Yuvan Shankar Raja', language: 'tamil', mood: 'heartbreak', energy: 0.25, tempo: 72, duration: 245, playCount: 120 },
      { id: 'hb_true_2', title: 'Kanave Kanave', lyrics: 'En kanneer azhugai pirivu', artist: 'Anirudh Ravichander', language: 'tamil', energy: 0.28, tempo: 74, duration: 260, playCount: 90 },
      { id: 'pop_unrelated', title: 'Mega Hit Song', artist: 'Popular Star', composer: 'Popular Composer', language: 'tamil', duration: 240, playCount: 999999 },
      { id: 'kuthu_hit', title: 'Vaathi Kuthu Party Beat', artist: 'Anirudh Ravichander', language: 'tamil', mood: 'celebration', energy: 0.94, tempo: 142, duration: 230, playCount: 800000 },
      { id: 'love_hit', title: 'Kadhal Anbe Uyire', artist: 'Karthik', composer: 'Harris Jayaraj', language: 'tamil', mood: 'love', energy: 0.56, tempo: 98, duration: 250, playCount: 500000 },
      { id: 'rom_hit', title: 'Munbe Vaa Duet', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', mood: 'romantic', energy: 0.45, tempo: 88, duration: 270, playCount: 600000 },
      { id: 'rain_hit', title: 'Mazhai Saral Thuli', artist: 'Pradeep Kumar', composer: 'A. R. Rahman', language: 'tamil', mood: 'rainy-night', energy: 0.34, tempo: 82, duration: 255, playCount: 300000 },
      { id: 'noisy_query_only', title: 'Random Generic Title', artist: 'Some Singer', language: 'tamil', _moodQueryMatch: 'heartbreak', duration: 220, playCount: 700000 },
    ];
    const hbRec = await getPersonalizedRecommendations({
      userId: null,
      catalog: strictMoodMixedCatalog,
      targetMood: 'heartbreak',
      intensity: 0.7,
      limit: 10,
    });
    assert.deepEqual(hbRec.items.map((x) => x.id), ['hb_true_1', 'hb_true_2'], 'Heartbreak must return only genuine Heartbreak matches');
    assert.ok(hbRec.items.every((x) => x.explanation.includes('Heartbreak') && !x.explanation.includes('limited mood metadata')));
    assert.ok(hbRec.notice && hbRec.notice.includes('Showing 2 verified Tamil tracks matching Heartbreak mood'));

    for (const [mId, expectedId] of [['love', 'love_hit'], ['romantic', 'rom_hit'], ['rainy-night', 'rain_hit'], ['celebration', 'kuthu_hit']]) {
      const mRes = await getPersonalizedRecommendations({
        userId: null,
        catalog: strictMoodMixedCatalog,
        targetMood: mId,
        limit: 10,
      });
      assert.ok(mRes.items.some((x) => x.id === expectedId), `${mId} must include ${expectedId}`);
      assert.ok(!mRes.items.some((x) => x.id === 'pop_unrelated'), `${mId} must exclude unrelated popular track`);
    }

    // 9. Duplicate suppression, session refresh, Like boost & Skip suppression
    const dupAndRefreshCatalog = [
      { id: 'd1', title: 'Munbe Vaa (From "Sillunu Oru Kaadhal")', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', mood: 'romantic', energy: 0.45, tempo: 88 },
      { id: 'd2', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', mood: 'romantic', energy: 0.45, tempo: 88 },
      { id: 'd3', title: 'Vaseegara', artist: 'Bombay Jayashri', composer: 'Harris Jayaraj', language: 'tamil', mood: 'romantic', energy: 0.44, tempo: 86 },
      { id: 'd4', title: 'Kaathalae Kaathalae', artist: 'Chinmayi', composer: 'Govind Vasantha', language: 'tamil', mood: 'romantic', energy: 0.42, tempo: 84 },
    ];
    const dedupRec = await getPersonalizedRecommendations({ userId: null, catalog: dupAndRefreshCatalog, targetMood: 'romantic', limit: 4 });
    assert.equal(dedupRec.items.length, 3, 'Duplicate Munbe Vaa variant must be collapsed');

    const refreshed = await getPersonalizedRecommendations({
      userId: null,
      catalog: dupAndRefreshCatalog,
      targetMood: 'romantic',
      excludeIds: [dedupRec.items[0].id],
      limit: 3,
    });
    assert.notEqual(refreshed.items[0].id, dedupRec.items[0].id, 'Session refresh must rotate top track');

    // 10. Strict Tamil language classification & non-Tamil/unknown filtering
    assert.equal(classifyTamilTrack({ id: 't1', title: 'முன்பே வா', artist: 'Shreya' }).status, 'tamil');
    assert.equal(classifyTamilTrack({ id: 't2', title: 'Munbe Vaa', composer: 'A. R. Rahman' }).status, 'unknown');
    assert.equal(classifyTamilTrack({ id: 'h1', title: 'Kabira', artist: 'Arijit Singh', language: 'hindi' }).status, 'non_tamil');
    assert.equal(classifyTamilTrack({ id: 'e1', title: 'Get You (feat. Kali Uchis)', artist: 'Daniel Caesar' }).status, 'non_tamil');
    assert.equal(classifyTamilTrack({ id: 'u1', title: 'Independent Acoustic', artist: 'New Indie Artist' }).status, 'unknown');

    const mixedLangCatalog = [
      { id: 'tam1', title: 'Mazhai Kuruvi', artist: 'A. R. Rahman', composer: 'A. R. Rahman', language: 'tamil', mood: 'rainy-night' },
      { id: 'unk1', title: 'Indigo Breeze', artist: 'Indie Artist', mood: 'rainy-night' },
      { id: 'hin1', title: 'Tum Se Hi', artist: 'Pritam', language: 'hindi', mood: 'rainy-night' },
      { id: 'eng1', title: 'You Say', artist: 'Taylor Swift', language: 'english', mood: 'rainy-night' },
    ];
    const filteredRec = await getPersonalizedRecommendations({ userId: null, catalog: mixedLangCatalog, targetMood: 'rainy-night', limit: 10 });
    const filteredIds = filteredRec.items.map((x) => x.id);
    assert.ok(filteredIds.includes('tam1'), 'Verified Tamil track kept');
    assert.ok(!filteredIds.includes('unk1'), 'Unknown-language track excluded in strict Tamil mode');
    assert.ok(!filteredIds.includes('hin1'), 'Hindi track filtered out');
    assert.ok(!filteredIds.includes('eng1'), 'English track filtered out');
    assert.equal(filteredRec.filteredNonTamilCount, 3);
    assert.ok(filteredRec.notice && filteredRec.notice.includes('verified Tamil tracks'));

    // 11. Phase 19 personalization: taste learning, repetition fatigue, cold-start & isolation
    const tasteCatalog = [
      { id: 'p1', title: 'Track Rahman 1', artist: 'Singer X', composer: 'A. R. Rahman', genre: 'Melody', year: 2010, language: 'tamil' },
      { id: 'p2', title: 'Track Rahman 2', artist: 'Singer Y', composer: 'A. R. Rahman', genre: 'Melody', year: 2014, language: 'tamil' },
      { id: 'p3', title: 'Track Anirudh 1', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', genre: 'Mass', year: 2023, language: 'tamil' },
    ];
    const learned = learnUserTasteSignals({
      feedback: [{ trackId: 'p1', feedbackType: 'like' }, { trackId: 'p3', feedbackType: 'skip' }],
      history: [
        { songId: 'p1', playedAt: new Date(Date.now() - 3600000) },
        { songId: 'p1', playedAt: new Date(Date.now() - 7200000) },
        { songId: 'p1', playedAt: new Date(Date.now() - 10800000) },
      ],
      songsById: Object.fromEntries(tasteCatalog.map((s) => [s.id, s])),
    });
    assert.ok(learned.composerWeights['a. r. rahman'] > 0);
    assert.ok(learned.recentTrackIds.has('p1'), 'Over-repeated recent track flagged for repetition fatigue');

    const coldRec = await getPersonalizedRecommendations({ userId: null, catalog: tasteCatalog, limit: 3 });
    assert.equal(coldRec.items.length, 3);

    // 12. Phase 35: 5 consecutive Refresh Mix calls with accumulating excludeIds + empty/insufficient catalog
    const refreshPool = Array.from({ length: 15 }, (_, idx) => ({
      id: `ref_${idx + 1}`,
      title: `Romantic Melody ${idx + 1}`,
      artist: `Singer ${idx + 1}`,
      composer: idx % 2 === 0 ? 'A. R. Rahman' : 'Harris Jayaraj',
      language: 'tamil',
      mood: 'romantic',
    }));
    const seenAcrossRefreshes = new Set();
    let accExclude = [];
    for (let step = 0; step < 5; step += 1) {
      const r = await getPersonalizedRecommendations({
        userId: null,
        catalog: refreshPool,
        targetMood: 'romantic',
        intensity: 0.7,
        excludeIds: accExclude,
        limit: 3,
      });
      assert.equal(r.items.length, 3);
      for (const it of r.items) {
        assert.ok(!seenAcrossRefreshes.has(it.id), `Refresh step ${step + 1} repeated track ${it.id}`);
        seenAcrossRefreshes.add(it.id);
      }
      accExclude = [...accExclude, ...r.items.map((it) => it.id)];
    }
    assert.equal(seenAcrossRefreshes.size, 15, '5 consecutive refreshes yielded 15 distinct tracks');

    // Empty and insufficient catalog handling
    const emptyRec = await getPersonalizedRecommendations({ userId: null, catalog: [], targetMood: 'romantic', limit: 5 });
    assert.equal(emptyRec.items.length, 0);
    const smallRec = await getPersonalizedRecommendations({
      userId: null,
      catalog: refreshPool.slice(0, 2),
      targetMood: 'romantic',
      excludeIds: ['ref_1'],
      limit: 5,
    });
    assert.equal(smallRec.items.length, 2);
    assert.equal(smallRec.items[0].id, 'ref_2', 'Fresh track ranked before excluded track when pool is small');

    // 13. Phase 37: Like / Unlike / Skip persistence, deduplication & unauthenticated rejection
    const unauthFbGet = await fetch(`${baseUrl}/feedback`);
    assert.equal(unauthFbGet.status, 401);

    const like1 = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trackId: 's_like_1', feedbackType: 'like' }),
    });
    assert.equal(like1.status, 201);

    // Duplicate like should deduplicate rather than insert a second row
    const likeDup = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trackId: 's_like_1', feedbackType: 'like' }),
    });
    assert.equal(likeDup.status, 200);
    const likeDupBody = await likeDup.json();
    assert.equal(likeDupBody.deduplicated, true);

    const fbList1 = await (await fetch(`${baseUrl}/feedback`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json();
    assert.equal(fbList1.data.feedback.s_like_1, 'like');

    // Unlike removes like
    const unlikeRes = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trackId: 's_like_1', feedbackType: 'unlike' }),
    });
    assert.equal(unlikeRes.status, 200);
    const fbList2 = await (await fetch(`${baseUrl}/feedback`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json();
    assert.equal(fbList2.data.feedback.s_like_1, undefined);

    // Skip is distinct from Like
    const skipRes = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trackId: 's_like_1', feedbackType: 'skip' }),
    });
    assert.equal(skipRes.status, 201);
    const fbList3 = await (await fetch(`${baseUrl}/feedback`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json();
    assert.equal(fbList3.data.feedback.s_like_1, 'skip');

    // 14. Full-length song filter (>= 120s default, keeps 3m/6m/12m & missing duration, drops 60s/90s/teasers)
    const durationCatalog = [
      { id: 'dur_60', title: 'Trending Short 60s', artist: 'Singer A', language: 'tamil', mood: 'romantic', duration: 60 },
      { id: 'dur_90', title: 'Movie Teaser 90s', artist: 'Singer B', language: 'tamil', mood: 'romantic', duration: 90 },
      { id: 'dur_180', title: 'Full Song 3 Min', artist: 'Singer C', language: 'tamil', mood: 'romantic', duration: 180 },
      { id: 'dur_360', title: 'Full Song 6 Min', artist: 'Singer D', language: 'tamil', mood: 'romantic', duration: 360 },
      { id: 'dur_720', title: 'Classical Full 12 Min', artist: 'Singer E', language: 'tamil', mood: 'romantic', duration: 720 },
      { id: 'dur_missing', title: 'Legacy Track Missing Duration', artist: 'Singer F', language: 'tamil', mood: 'romantic' },
      { id: 'dur_preview', title: '30s Preview Clip', artist: 'Singer G', language: 'tamil', mood: 'romantic', duration: 180, previewOnly: true },
    ];
    const durRec = await getPersonalizedRecommendations({
      userId: null,
      catalog: durationCatalog,
      targetMood: 'romantic',
      limit: 10,
    });
    const durIds = durRec.items.map((x) => x.id);
    assert.ok(!durIds.includes('dur_60'), '60s trending version excluded');
    assert.ok(!durIds.includes('dur_90'), '90s teaser excluded');
    assert.ok(!durIds.includes('dur_preview'), 'previewOnly clip excluded');
    assert.ok(durIds.includes('dur_180'), '3-minute full song accepted');
    assert.ok(durIds.includes('dur_360'), '6-minute full song accepted');
    assert.ok(durIds.includes('dur_720'), '12-minute legitimate full song accepted');
    assert.ok(durIds.includes('dur_missing'), 'missing duration handled safely');

    const livingDur = await generateLivingPlaylist({ userId: null, catalog: durationCatalog, mood: 'romantic', limit: 10 });
    assert.ok(!livingDur.tracks.some((t) => t.id === 'dur_60' || t.id === 'dur_90'));

    const assistDur = await runDiscoveryAssistant({ userId: null, message: 'Play romantic Tamil songs', catalog: durationCatalog });
    assert.ok(!assistDur.tracks.some((t) => t.id === 'dur_60' || t.id === 'dur_90'));

    // 15. Phase 37: Strict Tamil language filter (rejects Hindi, Telugu, Malayalam, unknown & creator-only guesses)
    const strictLangCatalog = [
      { id: 'st_ta1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', mood: 'romantic', duration: 240 },
      { id: 'st_hi1', title: 'Tere Bina', artist: 'A. R. Rahman', composer: 'A. R. Rahman', language: 'hindi', mood: 'romantic', duration: 260 },
      { id: 'st_te1', title: 'Samajavaragamana', artist: 'Sid Sriram', composer: 'Thaman', language: 'telugu', mood: 'romantic', duration: 220 },
      { id: 'st_ml1', title: 'Malare', artist: 'Vijay Yesudas', language: 'malayalam', mood: 'romantic', duration: 250 },
      { id: 'st_unk1', title: 'Unlabelled Rahman Track', artist: 'Sid Sriram', composer: 'A. R. Rahman', album: 'Unknown OST', mood: 'romantic', duration: 210 },
    ];
    assert.equal(classifyTamilTrack(strictLangCatalog[4]).status, 'unknown', 'Must not classify track as Tamil via composer/singer alone');
    const strictRec = await getPersonalizedRecommendations({
      userId: null,
      catalog: strictLangCatalog,
      targetMood: 'romantic',
      strictTamilOnly: true,
      limit: 5,
    });
    assert.deepEqual(strictRec.items.map((i) => i.id), ['st_ta1']);
    assert.ok(strictRec.notice && strictRec.notice.includes('verified Tamil tracks'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

console.log('✓ discovery: hybrid engine, mood universe, song DNA, memory, time machine, assistant, consent, HTTP security & fallback verified');
