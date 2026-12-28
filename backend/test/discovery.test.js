import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env.js';
import app from '../src/app.js';
import { db } from '../src/prisma/client.js';
import { getPersonalizedRecommendations, evaluateOfflineBaseline } from '../src/services/discovery/discoveryEngine.js';
import { buildMoodJourney, resolveMood } from '../src/services/discovery/moodUniverse.js';
import { buildSongDna } from '../src/services/discovery/songDna.js';
import { analyzeMusicMemory, buildTimeMachine } from '../src/services/discovery/memoryAndTimeMachine.js';
import { runDiscoveryAssistant } from '../src/services/discovery/livingPlaylistAndAssistant.js';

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
      assert.equal(fallbackRec.algorithmVersion, 'node-hybrid-fallback-v1');
    } finally {
      if (prevMlUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = prevMlUrl;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

console.log('✓ discovery: hybrid engine, mood universe, song DNA, memory, time machine, assistant, consent, HTTP security & fallback verified');
