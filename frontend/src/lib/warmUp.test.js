import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  warmUpServer,
  startWarmUp,
  healthUrl,
  resetWarmUpForTests,
  waitForServerReady,
  isServerRecentlyWarm,
  markServerCold,
  WARM_EVERY_MS,
} from './warmUp';

describe('server warm-up', () => {
  beforeEach(() => resetWarmUpForTests());

  it('pings /health (no body, no cookies, never cached)', async () => {
    const fetchFn = vi.fn(async () => ({ ok: true }));
    expect(await warmUpServer({ fetchFn, now: 1_000_000, base: '/api' })).toBe(true);
    const [url, opts] = fetchFn.mock.calls[0];
    expect(url).toBe('/api/health');
    expect(opts).toMatchObject({ method: 'GET', cache: 'no-store', credentials: 'omit' });
    expect(opts.body).toBeUndefined();
  });
  it('builds the address for the website and for the app', () => {
    expect(healthUrl('/api')).toBe('/api/health');
    expect(healthUrl('https://tamiltunes-backend.onrender.com/api/')).toBe('https://tamiltunes-backend.onrender.com/api/health');
  });
  it('at most once every 4 minutes', async () => {
    const fetchFn = vi.fn(async () => ({ ok: true }));
    expect(await warmUpServer({ fetchFn, now: 10_000_000 })).toBe(true);
    expect(await warmUpServer({ fetchFn, now: 10_000_000 + WARM_EVERY_MS - 1 })).toBe(false);
    expect(await warmUpServer({ fetchFn, now: 10_000_000 + WARM_EVERY_MS })).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it('never throws: offline, a refused connection or a missing fetch just does nothing', async () => {
    expect(await warmUpServer({ fetchFn: async () => { throw new Error('offline'); }, now: 20_000_000 })).toBe(false);
    resetWarmUpForTests();
    expect(await warmUpServer({ fetchFn: async () => { throw new TypeError('Failed to fetch'); }, now: 25_000_000 })).toBe(false);
    resetWarmUpForTests();
    expect(await warmUpServer({ fetchFn: null, now: 30_000_000 })).toBe(false);
  });
  it('pings at start and again when the app comes back to the front, and can stop', async () => {
    const calls = [];
    const real = globalThis.fetch;
    globalThis.fetch = vi.fn(async (u) => { calls.push(u); return { ok: true }; });
    try {
      const listeners = {};
      const doc = { visibilityState: 'hidden', addEventListener: (n, fn) => { listeners[n] = fn; }, removeEventListener: (n) => { delete listeners[n]; } };
      const stop = startWarmUp(doc);
      await Promise.resolve();
      expect(calls).toHaveLength(1); // at start
      listeners.visibilitychange(); // hidden: nothing
      expect(calls).toHaveLength(1);
      doc.visibilityState = 'visible';
      listeners.visibilitychange(); // visible again, but less than 4 minutes since the last ping: skipped
      expect(calls).toHaveLength(1);
      stop();
      expect(listeners.visibilitychange).toBeUndefined();
    } finally { globalThis.fetch = real; }
  });

  it('deduplicates concurrent warmUpServer calls', async () => {
    let resolveFetch;
    const fetchFn = vi.fn(() => new Promise((r) => { resolveFetch = () => r({ ok: true, json: async () => ({ ready: true }) }); }));
    const p1 = warmUpServer({ fetchFn, now: 50_000_000 });
    const p2 = warmUpServer({ fetchFn, now: 50_000_000, force: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    resolveFetch();
    expect(await Promise.all([p1, p2])).toEqual([true, true]);
    expect(isServerRecentlyWarm(50_000_000 + 1000)).toBe(true);
  });

  it('waitForServerReady deduplicates concurrent callers and polls until ready is true', async () => {
    let calls = 0;
    const fetchFn = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 503 };
      if (calls === 2) return { ok: true, json: async () => ({ status: 'ok', ready: false, db: 'waking' }) };
      return { ok: true, json: async () => ({ status: 'ok', ready: true, db: 'ready' }) };
    });
    const sleepFn = vi.fn(async () => {});
    let t = 60_000_000;
    const nowFn = () => (t += 100);

    const [r1, r2] = await Promise.all([
      waitForServerReady({ fetchFn, nowFn, sleepFn, maxWaitMs: 10000, pollIntervalMs: 10 }),
      waitForServerReady({ fetchFn, nowFn, sleepFn, maxWaitMs: 10000, pollIntervalMs: 10 }),
    ]);
    expect(r1).toEqual({ ready: true, status: 'ready', db: 'ready' });
    expect(r2).toEqual({ ready: true, status: 'ready', db: 'ready' });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('handles Neon db:degraded without polling /health in a loop and supports markServerCold + abort', async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'ok', ready: true, db: 'degraded' }) }));
    const res = await waitForServerReady({ fetchFn });
    expect(res).toEqual({ ready: true, status: 'db_degraded', db: 'degraded' });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    expect(await warmUpServer({ fetchFn: vi.fn(async () => ({ ok: true, json: async () => ({ ready: true, db: 'ready' }) })), now: 70_000_000 })).toBe(true);
    expect(isServerRecentlyWarm(70_000_500)).toBe(true);
    markServerCold();
    expect(isServerRecentlyWarm(70_000_500)).toBe(false);

    const ac = new AbortController();
    ac.abort();
    expect(await waitForServerReady({ fetchFn, signal: ac.signal })).toEqual({ ready: false, status: 'cancelled' });
  });
});
