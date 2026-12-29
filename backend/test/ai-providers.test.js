import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { config } from '../src/config/env.js';
import {
  parseIntentWithAiProviders,
  getAiProviderHealth,
  resetAiProviderStateForTests,
} from '../src/services/discovery/providers/aiProviderRouter.js';
import { runDiscoveryAssistant, resetAllAssistantSessionsForTests } from '../src/services/discovery/livingPlaylistAndAssistant.js';

const baseEnv = {
  AI_PROVIDER: 'gemini_groq',
  GEMINI_API_KEY: 'test-gemini-secret-key-xyz',
  GEMINI_MODEL: 'gemini-2.5-flash',
  GROQ_API_KEY: 'test-groq-secret-key-abc',
  GROQ_MODEL: 'llama-3.3-70b-versatile',
  AI_PROVIDER_TIMEOUT_MS: '1500',
  AI_PROVIDER_MAX_CONCURRENCY: '2',
};

const silentLogger = { warn: () => {}, info: () => {}, error: () => {} };

const geminiOkResponse = (obj) => ({
  ok: true,
  status: 200,
  json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }],
  }),
});

const groqOkResponse = (obj) => ({
  ok: true,
  status: 200,
  json: async () => ({
    choices: [{ message: { content: JSON.stringify(obj) } }],
  }),
});

// 1. Gemini success (and verify key is in header, never in URL)
{
  resetAiProviderStateForTests();
  let seenUrl = '';
  let seenHeader = '';
  const fetchFn = async (url, init) => {
    seenUrl = url;
    seenHeader = init.headers['x-goog-api-key'];
    return geminiOkResponse({ operation: 'search_by_actor', actors: ['vijay'], mood: 'romantic', language: 'tamil' });
  };
  const res = await parseIntentWithAiProviders('Play romantic Vijay songs', { fetchFn, env: baseEnv, logger: silentLogger });
  assert.equal(res.providerUsed, 'gemini');
  assert.equal(res.modelUsed, 'gemini:gemini-2.5-flash');
  assert.deepEqual(res.plan.actors, ['vijay']);
  assert.equal(res.plan.mood, 'romantic');
  assert.equal(seenUrl.includes(baseEnv.GEMINI_API_KEY), false, 'API key must never be in URL');
  assert.equal(seenHeader, baseEnv.GEMINI_API_KEY);
}

// 2. Gemini timeout followed by Groq success
{
  resetAiProviderStateForTests();
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('generativelanguage.googleapis.com')) {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }
    return groqOkResponse({ operation: 'search_by_composer', composer: 'a. r. rahman', language: 'tamil' });
  };
  const res = await parseIntentWithAiProviders('Play AR Rahman songs', { fetchFn, env: baseEnv, logger: silentLogger });
  assert.equal(res.providerUsed, 'groq');
  assert.equal(res.modelUsed, 'groq:llama-3.3-70b-versatile');
  assert.equal(res.plan.composer, 'a. r. rahman');
  assert.equal(calls.length, 2);
}

// 3. Gemini HTTP 429 (with Retry-After) followed by Groq success & cooldown
{
  resetAiProviderStateForTests();
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('generativelanguage.googleapis.com')) {
      return {
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '30' }),
        json: async () => ({}),
      };
    }
    return groqOkResponse({ operation: 'search_by_mood', mood: 'heartbreak', language: 'tamil' });
  };
  const t0 = 1_700_000_000_000;
  const r1 = await parseIntentWithAiProviders('Play sad songs', { fetchFn, env: baseEnv, now: t0, logger: silentLogger });
  assert.equal(r1.providerUsed, 'groq');
  assert.equal(r1.plan.mood, 'heartbreak');

  const health = getAiProviderHealth(baseEnv, t0 + 1000);
  assert.equal(health.gemini.inCooldown, true);
  assert.equal(health.gemini.lastFailureCategory, 'rate_limit');

  // Next call within Retry-After window skips Gemini and goes straight to Groq
  const r2 = await parseIntentWithAiProviders('Play love songs', { fetchFn, env: baseEnv, now: t0 + 2000, logger: silentLogger });
  assert.equal(r2.providerUsed, 'groq');
  assert.equal(calls.filter((u) => u.includes('generativelanguage.googleapis.com')).length, 1);
}

// 4. Gemini 5xx followed by Groq success (bounded retry)
{
  resetAiProviderStateForTests();
  let gemCalls = 0;
  const fetchFn = async (url) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      gemCalls += 1;
      return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
    }
    return groqOkResponse({ operation: 'search_by_movie', movie: 'ghilli', language: 'tamil' });
  };
  const res = await parseIntentWithAiProviders('Play songs from Ghilli', {
    fetchFn,
    env: baseEnv,
    sleepFn: async () => {},
    logger: silentLogger,
  });
  assert.equal(gemCalls, 2, 'bounded 1 retry on 5xx');
  assert.equal(res.providerUsed, 'groq');
  assert.equal(res.plan.movie, 'ghilli');
}

// 5. Groq timeout followed by deterministic parser (null from router)
{
  resetAiProviderStateForTests();
  const fetchFn = async () => {
    const err = new Error('aborted');
    err.name = 'AbortError';
    throw err;
  };
  const res = await parseIntentWithAiProviders('Play Vijay songs', { fetchFn, env: baseEnv, logger: silentLogger });
  assert.equal(res, null);
}

// 6. Both providers unavailable -> graceful deterministic parser response in runDiscoveryAssistant
{
  resetAiProviderStateForTests();
  resetAllAssistantSessionsForTests();
  const res = await runDiscoveryAssistant({
    userId: 'u_fallback',
    message: 'Play Vijay songs',
    catalog: [
      { id: 'v1', title: 'Appadi Podu', movie: 'Ghilli', album: 'Ghilli', artist: 'KK', language: 'tamil', duration: 240 },
    ],
    aiParseFn: () => parseIntentWithAiProviders('Play Vijay songs', {
      fetchFn: async () => { throw new Error('ECONNREFUSED'); },
      env: baseEnv,
      sleepFn: async () => {},
      logger: silentLogger,
    }),
  });
  assert.equal(res.modelUsed, 'deterministic');
  assert.deepEqual(res.activeFilters.actors, ['vijay']);
  assert.equal(res.tracks.length, 1);
}

// 7. Invalid Gemini JSON -> Groq success; 8. Invalid Groq JSON -> deterministic fallback
{
  resetAiProviderStateForTests();
  const fetchInvalidGem = async (url) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'not valid json {' }] } }] }) };
    }
    return groqOkResponse({ operation: 'search_by_actor', actors: ['dhanush'], language: 'tamil' });
  };
  const rGemInvalid = await parseIntentWithAiProviders('Play Dhanush songs', { fetchFn: fetchInvalidGem, env: baseEnv, logger: silentLogger });
  assert.equal(rGemInvalid.providerUsed, 'groq');
  assert.deepEqual(rGemInvalid.plan.actors, ['dhanush']);

  resetAiProviderStateForTests();
  const fetchBothInvalid = async (url) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"operation":"drop_database"}' }] } }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'bad json' } }] }) };
  };
  const rBothInvalid = await parseIntentWithAiProviders('Play Dhanush songs', { fetchFn: fetchBothInvalid, env: baseEnv, logger: silentLogger });
  assert.equal(rBothInvalid, null);
}

// 9. Authentication failure (401/403) does NOT fallback or retry
{
  resetAiProviderStateForTests();
  const calls = [];
  const fetchAuthFail = async (url) => {
    calls.push(url);
    return { ok: false, status: 401, headers: new Headers(), json: async () => ({}) };
  };
  const res = await parseIntentWithAiProviders('Play Vijay songs', { fetchFn: fetchAuthFail, env: baseEnv, logger: silentLogger });
  assert.equal(res, null);
  assert.equal(calls.length, 1, 'must not fallback or retry on auth failure');
}

// 10. Missing API keys -> 0 network calls, returns null cleanly
{
  resetAiProviderStateForTests();
  let calls = 0;
  const res = await parseIntentWithAiProviders('Play Vijay songs', {
    fetchFn: async () => { calls += 1; return geminiOkResponse({}); },
    env: { AI_PROVIDER: 'gemini_groq', GEMINI_API_KEY: '', GROQ_API_KEY: '' },
    logger: silentLogger,
  });
  assert.equal(res, null);
  assert.equal(calls, 0);
}

// 11. Concurrent requests respect AI_PROVIDER_MAX_CONCURRENCY (2)
{
  resetAiProviderStateForTests();
  let release;
  const gate = new Promise((r) => { release = r; });
  const slowFetch = async () => {
    await gate;
    return geminiOkResponse({ operation: 'search_songs', language: 'tamil' });
  };
  const p1 = parseIntentWithAiProviders('song 1', { fetchFn: slowFetch, env: baseEnv, logger: silentLogger });
  const p2 = parseIntentWithAiProviders('song 2', { fetchFn: slowFetch, env: baseEnv, logger: silentLogger });
  const p3 = parseIntentWithAiProviders('song 3', { fetchFn: slowFetch, env: baseEnv, logger: silentLogger });
  assert.equal(await p3, null, '3rd concurrent request fails fast at max concurrency 2');
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.providerUsed, 'gemini');
  assert.equal(r2.providerUsed, 'gemini');
}

// 12. No provider key leakage in logs or getAiProviderHealth()
{
  resetAiProviderStateForTests();
  const logLines = [];
  const captureLogger = { warn: (m) => logLines.push(m), info: (m) => logLines.push(m), error: (m) => logLines.push(m) };
  await parseIntentWithAiProviders('Play Vijay songs', {
    fetchFn: async () => ({ ok: false, status: 500, headers: new Headers(), json: async () => ({}) }),
    env: baseEnv,
    sleepFn: async () => {},
    logger: captureLogger,
  });
  const healthStr = JSON.stringify(getAiProviderHealth(baseEnv));
  const combined = logLines.join('\n') + '\n' + healthStr;
  assert.equal(combined.includes(baseEnv.GEMINI_API_KEY), false);
  assert.equal(combined.includes(baseEnv.GROQ_API_KEY), false);
}

// 13. HTTP /api/discovery/ai-health is public even when requireLogin=true, exposes zero secrets,
//     makes zero AI calls, and keeps all other /api/discovery/* endpoints protected (401).
{
  const origRequireLogin = config.requireLogin;
  const origGem = process.env.GEMINI_API_KEY;
  const origGroq = process.env.GROQ_API_KEY;
  config.requireLogin = true;
  process.env.GEMINI_API_KEY = 'super-secret-gemini-key-999';
  process.env.GROQ_API_KEY = 'super-secret-groq-key-888';

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api/discovery`;

    const healthRes = await fetch(`${base}/ai-health`);
    assert.equal(healthRes.status, 200);
    const bodyText = await healthRes.text();
    const healthJson = JSON.parse(bodyText);

    assert.deepEqual(Object.keys(healthJson).sort(), ['activeProviderMode', 'gemini', 'groq', 'success']);
    assert.deepEqual(Object.keys(healthJson.gemini).sort(), ['configured', 'status']);
    assert.deepEqual(Object.keys(healthJson.groq).sort(), ['configured', 'status']);
    assert.equal(healthJson.gemini.configured, true);
    assert.equal(healthJson.groq.configured, true);
    assert.equal(bodyText.includes('super-secret-gemini-key-999'), false);
    assert.equal(bodyText.includes('super-secret-groq-key-888'), false);
    assert.equal(bodyText.includes('googleapis.com'), false);
    assert.equal(bodyText.includes('api.groq.com'), false);

    // Even if AI_PROVIDER is accidentally set to an API key, /ai-health must sanitize it to gemini_groq
    const origAiProvider = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'gsk_accidental_secret_leak_test_12345';
    try {
      const sanitizedRes = await fetch(`${base}/ai-health`);
      const sanitizedText = await sanitizedRes.text();
      assert.equal(sanitizedRes.status, 200);
      assert.equal(sanitizedText.includes('gsk_accidental_secret_leak_test_12345'), false);
      assert.equal(JSON.parse(sanitizedText).activeProviderMode, 'gemini_groq');
    } finally {
      if (origAiProvider === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = origAiProvider;
    }

    // Protected discovery endpoints remain 401 without auth token
    for (const [method, path] of [
      ['GET', '/home'],
      ['POST', '/assistant'],
      ['GET', '/memories'],
      ['GET', '/preferences'],
      ['GET', '/feedback'],
    ]) {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({ message: 'Play Vijay songs' }) } : {}),
      });
      assert.equal(r.status, 401, `${method} ${path} must remain 401 when unauthenticated`);
    }
  } finally {
    config.requireLogin = origRequireLogin;
    if (origGem === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = origGem;
    if (origGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = origGroq;
    await new Promise((r) => server.close(r));
  }
}

console.log('✓ ai-providers: Gemini primary, Groq fallback, 429/5xx/timeout/auth/JSON/concurrency/no-leakage verified');
