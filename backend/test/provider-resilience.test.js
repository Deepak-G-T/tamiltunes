import assert from 'node:assert/strict';
import { ProviderCircuitBreaker, ProviderError, withExponentialBackoff } from '../src/services/music/providerResilience.js';
import { JioSaavnProvider } from '../src/services/music/jiosaavnProvider.js';
import { LruCacheService } from '../src/services/cacheService.js';

// 1. Circuit breaker transitions: CLOSED -> OPEN -> HALF_OPEN -> CLOSED
{
  let now = 1_000_000;
  const cb = new ProviderCircuitBreaker({ name: 'jiosaavn', failureThreshold: 3, cooldownMs: 10000, nowFn: () => now });
  assert.equal(cb.canRequest(), true);
  cb.recordFailure(new ProviderError('fail 1', { kind: 'http' }));
  cb.recordFailure(new ProviderError('fail 2', { kind: 'http' }));
  assert.equal(cb.getStatus().state, 'CLOSED');
  cb.recordFailure(new ProviderError('fail 3', { kind: 'http' }));
  assert.equal(cb.getStatus().state, 'OPEN');
  assert.equal(cb.canRequest(), false, 'OPEN circuit rejects requests during cooldown');

  now += 10000;
  assert.equal(cb.canRequest(), true, 'transitions to HALF_OPEN after cooldown');
  assert.equal(cb.getStatus().state, 'HALF_OPEN');
  cb.recordSuccess(42);
  assert.equal(cb.getStatus().state, 'CLOSED');
  assert.equal(cb.getStatus().failures, 0);
  console.log('✓ provider-resilience: circuit breaker CLOSED -> OPEN -> HALF_OPEN -> CLOSED verified');
}

// 2. Exponential backoff retries retryable errors and skips auth (401/403) immediately
{
  let retryableCalls = 0;
  const res = await withExponentialBackoff(
    async () => {
      retryableCalls += 1;
      if (retryableCalls === 1) throw new ProviderError('503', { kind: 'http', retryable: true });
      return 'ok';
    },
    { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5, sleepFn: async () => {} }
  );
  assert.equal(res, 'ok');
  assert.equal(retryableCalls, 2);

  let authCalls = 0;
  await assert.rejects(
    () => withExponentialBackoff(
      async () => {
        authCalls += 1;
        throw new ProviderError('401', { kind: 'auth', statusCode: 401, retryable: false });
      },
      { maxRetries: 2, baseDelayMs: 1, sleepFn: async () => {} }
    ),
    /401/
  );
  assert.equal(authCalls, 1, 'auth errors never retry');
  console.log('✓ provider-resilience: exponential backoff retries transient errors and skips auth errors');
}

// 3. JioSaavnProvider: API URL fallback when primary URL fails
{
  const urlsHit = [];
  const provider = new JioSaavnProvider({
    baseUrl: 'https://primary.invalid/api.php',
    fallbackUrls: ['https://backup.example/api.php'],
    timeoutMs: 2000,
    fetchFn: async (url) => {
      urlsHit.push(url);
      if (url.startsWith('https://primary.invalid')) {
        return { ok: false, status: 503, text: async () => 'Service Unavailable' };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ results: [{ id: 's1', title: 'Leo Song', primary_artists: 'Anirudh' }] }),
      };
    },
  });

  const data = await provider._fetchDirect('search.getResults', { q: 'Leo' });
  assert.equal(data.results[0].id, 's1');
  assert.ok(urlsHit.some((u) => u.startsWith('https://primary.invalid')));
  assert.ok(urlsHit.some((u) => u.startsWith('https://backup.example')));
  console.log('✓ provider-resilience: JioSaavnProvider falls back to secondary API URL on primary failure');
}

// 4. JioSaavnProvider: expired credentials (401) and response format change (HTML) fail cleanly and open circuit
{
  let authHits = 0;
  const authProvider = new JioSaavnProvider({
    baseUrl: 'https://auth.example/api.php',
    circuitBreaker: new ProviderCircuitBreaker({ name: 'jiosaavn', failureThreshold: 2, cooldownMs: 60000 }),
    fetchFn: async () => {
      authHits += 1;
      return { ok: false, status: 401, text: async () => 'Unauthorized' };
    },
  });
  const r1 = await authProvider._fetchDirect('search.getResults', { q: 'test1' });
  assert.equal(r1, null);
  assert.equal(authHits, 1, '401 does not retry');
  assert.equal(authProvider._lastError?.kind, 'auth');

  const formatProvider = new JioSaavnProvider({
    baseUrl: 'https://format.example/api.php',
    circuitBreaker: new ProviderCircuitBreaker({ name: 'jiosaavn', failureThreshold: 1, cooldownMs: 60000 }),
    fetchFn: async () => ({ ok: true, status: 200, text: async () => '<html><body>Blocked</body></html>' }),
  });
  const r2 = await formatProvider._fetchDirect('search.getResults', { q: 'test2' });
  assert.equal(r2, null);
  assert.equal(formatProvider._lastError?.kind, 'format');
  assert.equal(formatProvider.isCircuitOpen(), true, 'circuit opens after format failure threshold');
  console.log('✓ provider-resilience: handles expired credentials (401) and HTML/format changes cleanly');
}

// 5. LruCacheService stale-if-error preserves cached metadata after normal TTL expires
{
  const cache = new LruCacheService(10, 1);
  cache.set('song_jiosaavn_123', { id: '123', title: 'Cached Track' }, 0.001);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(cache.get('song_jiosaavn_123'), null, 'normal get respects short TTL');
  assert.deepEqual(cache.getStale('song_jiosaavn_123'), { id: '123', title: 'Cached Track' }, 'stale cache preserves metadata during outage');
  console.log('✓ provider-resilience: stale cache serves expired metadata during temporary provider outages');
}

process.exit(0);
