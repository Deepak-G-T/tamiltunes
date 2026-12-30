import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { JioSaavnProvider } from '../src/services/music/jiosaavnProvider.js';

function requestRaw(server, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runTests() {
  // 1. JioSaavnProvider skips 127.0.0.1:5100 unless explicitly configured
  const calledUrls = [];
  const provider = new JioSaavnProvider({
    baseUrl: 'https://primary.example/api.php',
    fallbackUrls: ['https://fallback.example/api.php'],
    timeoutMs: 1000,
    recoveryBudgetMs: 1200,
    fetchFn: async (url) => {
      calledUrls.push(url);
      return { ok: false, status: 500, text: async () => 'err' };
    },
  });
  assert.equal(provider.pythonServiceUrl, '', 'pythonServiceUrl should be empty unless explicitly configured');
  await provider.searchSongs('munbe vaa').catch(() => null);
  assert.equal(
    calledUrls.some((u) => u.includes('127.0.0.1:5100')),
    false,
    'JioSaavnProvider must not probe 127.0.0.1:5100 when unconfigured'
  );
  // Also verify empty-result fallback skips 127.0.0.1:5100
  const emptyProvider = new JioSaavnProvider({
    baseUrl: 'https://empty.example/api.php',
    fetchFn: async (url) => {
      calledUrls.push(url);
      return { ok: true, status: 200, text: async () => JSON.stringify({ results: [] }) };
    },
  });
  await emptyProvider.searchSongs('munbe vaa');
  assert.equal(
    calledUrls.some((u) => u.includes('127.0.0.1:5100')),
    false,
    'Empty search fallback must not probe 127.0.0.1:5100 when unconfigured'
  );
  await provider.getSongById('saavn_abc123');
  assert.equal(
    calledUrls.some((u) => u.includes('127.0.0.1:5100')),
    false,
    'getSongById must not probe 127.0.0.1:5100 when unconfigured'
  );

  // 2. Bounded recovery budget prevents excessive sequential retries across many fallbacks
  let slowCalls = 0;
  const slowProvider = new JioSaavnProvider({
    baseUrl: 'https://slow1.example/api.php',
    fallbackUrls: ['https://slow2.example/api.php', 'https://slow3.example/api.php', 'https://slow4.example/api.php'],
    timeoutMs: 400,
    recoveryBudgetMs: 1000,
    fetchFn: async () => {
      slowCalls += 1;
      await new Promise((r) => setTimeout(r, 450));
      return { ok: false, status: 503, text: async () => 'busy' };
    },
  });
  const t0 = Date.now();
  await slowProvider._fetchDirect('search.getResults', { q: 'test' });
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 2200, `Expected bounded recovery under 2200ms, got ${elapsed}ms`);
  assert.ok(slowCalls < 6, `Expected bounded retries, got ${slowCalls} calls`);

  // 3. Express compression: compresses large JSON when Accept-Encoding: gzip, skips Range/stream
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const health = await requestRaw(server, '/api/health', { 'Accept-Encoding': 'gzip' });
    assert.equal(health.status, 200);
    // Health JSON is small (< 1024 bytes), so threshold skips it; verify no crash and valid JSON
    const parsedHealth = JSON.parse(health.body.toString('utf8'));
    assert.equal(parsedHealth.status, 'ok');

    // Range request on /api/music/stream must not be gzip-compressed
    const streamRes = await requestRaw(server, '/api/music/stream?url=https://aac.saavncdn.com/test.mp4', {
      'Accept-Encoding': 'gzip',
      Range: 'bytes=0-100',
    });
    assert.notEqual(streamRes.headers['content-encoding'], 'gzip');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('perf-optimizations.test.js: all assertions passed');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
