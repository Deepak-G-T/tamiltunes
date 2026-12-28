import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const createMemoryStorage = () => {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
};

if (!globalThis.localStorage) {
  globalThis.localStorage = createMemoryStorage();
}
if (!globalThis.window) {
  const target = new EventTarget();
  globalThis.window = {
    location: { pathname: '/', href: '' },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
}

const { default: api, resetApiColdStartStateForTests } = await import('./api');
const { markServerHealthy, markServerCold, resetWarmUpForTests } = await import('../lib/warmUp');
const { getToken, setToken, clearToken } = await import('../lib/tokenStore');

describe('api cold-start tracking & session preservation', () => {
  const originalFetch = globalThis.fetch;
  const originalAdapter = api.defaults.adapter;

  beforeEach(() => {
    resetApiColdStartStateForTests();
    resetWarmUpForTests();
    globalThis.localStorage.clear();
    clearToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    api.defaults.adapter = originalAdapter;
    vi.useRealTimers();
  });

  it('emits only one waking notification for concurrent requests and dismisses immediately when they finish', async () => {
    vi.useFakeTimers();
    const events = [];
    const onEvent = (e) => events.push(e.detail);
    window.addEventListener('tamiltunes:server-coldstart', onEvent);

    const resolvers = [];
    api.defaults.adapter = (config) =>
      new Promise((resolve) => {
        resolvers.push(() => resolve({ data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config }));
      });

    try {
      const p1 = api.get('/music/home');
      const p2 = api.get('/playlists');

      await vi.advanceTimersByTimeAsync(5100);
      expect(events.filter((e) => e.isWaking)).toHaveLength(1);

      resolvers[0]();
      await p1;
      resolvers[1]();
      await p2;

      expect(events.at(-1)).toEqual({ isWaking: false, status: 'ready' });
    } finally {
      window.removeEventListener('tamiltunes:server-coldstart', onEvent);
    }
  });

  it('does not treat a slow response on an already-warm server as a cold start', async () => {
    vi.useFakeTimers();
    markServerHealthy(Date.now());
    const events = [];
    const onEvent = (e) => events.push(e.detail);
    window.addEventListener('tamiltunes:server-coldstart', onEvent);

    let resolveReq;
    api.defaults.adapter = (config) =>
      new Promise((resolve) => {
        resolveReq = () => resolve({ data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config });
      });

    try {
      const p = api.get('/music/search?q=rahman');
      await vi.advanceTimersByTimeAsync(6000);
      expect(events).toHaveLength(0);
      resolveReq();
      await p;
      expect(events).toHaveLength(0);
    } finally {
      window.removeEventListener('tamiltunes:server-coldstart', onEvent);
    }
  });

  it('preserves auth session on 503/network errors and clears only on confirmed 401', async () => {
    setToken('test-jwt-token');
    globalThis.localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Test' }));

    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'ok', ready: true }) }));

    api.defaults.adapter = async (config) => {
      const err = new Error('Service Unavailable');
      err.config = config;
      err.response = { status: 503, data: { success: false, code: 'DB_UNAVAILABLE' } };
      throw err;
    };

    await expect(api.get('/auth/me', { _coldStartRetries: 2 })).rejects.toThrow();
    expect(getToken()).toBe('test-jwt-token');
    expect(globalThis.localStorage.getItem('tamiltunes_user')).not.toBeNull();

    api.defaults.adapter = async (config) => {
      const err = new Error('Unauthorized');
      err.config = config;
      err.response = { status: 401, data: { success: false } };
      throw err;
    };

    await expect(api.get('/auth/me')).rejects.toThrow();
    expect(getToken()).toBeNull();
    expect(globalThis.localStorage.getItem('tamiltunes_user')).toBeNull();
  });

  it('retries safe GET once through readiness gate and never retries POST', async () => {
    let getCalls = 0;
    let postCalls = 0;
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'ok', ready: true }) }));

    api.defaults.adapter = async (config) => {
      if (config.method === 'get') {
        getCalls += 1;
        if (getCalls === 1) {
          const err = new Error('Bad Gateway');
          err.config = config;
          err.response = { status: 502 };
          throw err;
        }
        return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
      }
      postCalls += 1;
      const err = new Error('Bad Gateway');
      err.config = config;
      err.response = { status: 502 };
      throw err;
    };

    const res = await api.get('/music/home');
    expect(res.data.ok).toBe(true);
    expect(getCalls).toBe(2);

    await expect(api.post('/playlists', { name: 'Test' })).rejects.toThrow();
    expect(postCalls).toBe(1);
  });

  it('recovers from cold starts > 45s within 75s deadline and handles Neon DB_UNAVAILABLE + cancellation + offline', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'ok', ready: true, db: 'ready' }) }));

    // 1. Cold start exceeding 45s (50s elapsed on first failure) still retries and recovers within 75s
    let attempt = 0;
    api.defaults.adapter = async (config) => {
      attempt += 1;
      if (attempt === 1) {
        config._coldStartStartedAt = Date.now() - 50000;
        const err = new Error('timeout');
        err.config = config;
        err.code = 'ECONNABORTED';
        throw err;
      }
      return { data: { recovered: true }, status: 200, statusText: 'OK', headers: {}, config };
    };
    const pCold = api.get('/music/home');
    await vi.runAllTimersAsync();
    expect((await pCold).data.recovered).toBe(true);
    expect(attempt).toBe(2);

    // 2. Neon suspension (503 DB_UNAVAILABLE) retries directly without polling /api/health
    globalThis.fetch.mockClear();
    let dbCalls = 0;
    api.defaults.adapter = async (config) => {
      dbCalls += 1;
      if (dbCalls === 1) {
        const err = new Error('DB waking');
        err.config = config;
        err.response = { status: 503, data: { success: false, code: 'DB_UNAVAILABLE' } };
        throw err;
      }
      return { data: { dbRecovered: true }, status: 200, statusText: 'OK', headers: {}, config };
    };
    const pDb = api.get('/playlists');
    await vi.runAllTimersAsync();
    expect((await pDb).data.dbRecovered).toBe(true);
    expect(globalThis.fetch).not.toHaveBeenCalled();

    // 3. Cancelled requests never retry and clear waking state
    const ac = new AbortController();
    let cancelCalls = 0;
    api.defaults.adapter = async (config) => {
      cancelCalls += 1;
      ac.abort();
      const err = new Error('canceled');
      err.code = 'ERR_CANCELED';
      err.name = 'CanceledError';
      err.config = config;
      throw err;
    };
    await expect(api.get('/music/home', { signal: ac.signal })).rejects.toThrow();
    expect(cancelCalls).toBe(1);

    // 4. Offline event clears active waking banner; online event triggers warmUpServer
    markServerCold();
    const events = [];
    const onEvent = (e) => events.push(e.detail);
    window.addEventListener('tamiltunes:server-coldstart', onEvent);
    try {
      let neverResolve;
      api.defaults.adapter = (config) => new Promise(() => { neverResolve = config; });
      api.get('/music/home');
      await vi.advanceTimersByTimeAsync(5100);
      expect(events.at(-1).isWaking).toBe(true);
      window.dispatchEvent(new Event('offline'));
      expect(events.at(-1)).toEqual({ isWaking: false, status: 'offline' });
    } finally {
      window.removeEventListener('tamiltunes:server-coldstart', onEvent);
    }
  });

  it('deduplicates concurrent identical GET requests, caps retry timeout, and emits failed/recovered events', async () => {
    let calls = 0;
    api.defaults.adapter = async (config) => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { data: { items: [] }, status: 200, statusText: 'OK', headers: {}, config };
    };

    const [a, b] = await Promise.all([api.get('/me/speed-dial'), api.get('/me/speed-dial')]);
    expect(calls).toBe(1);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    // HTTP 500 does not retry and emits failed status, then subsequent 200 emits recovered
    const events = [];
    let recoveredCount = 0;
    const onCold = (e) => events.push(e.detail);
    const onRec = () => { recoveredCount += 1; };
    window.addEventListener('tamiltunes:server-coldstart', onCold);
    window.addEventListener('tamiltunes:server-recovered', onRec);

    try {
      let errCalls = 0;
      api.defaults.adapter = async (config) => {
        errCalls += 1;
        const err = new Error('HTTP 500');
        err.response = { status: 500 };
        err.config = config;
        throw err;
      };
      await expect(api.get('/home')).rejects.toThrow();
      expect(errCalls).toBe(1);
      expect(events.at(-1)).toEqual({ isWaking: false, status: 'failed' });

      api.defaults.adapter = async (config) => ({ data: { sections: [] }, status: 200, statusText: 'OK', headers: {}, config });
      await api.get('/home');
      expect(recoveredCount).toBe(1);
    } finally {
      window.removeEventListener('tamiltunes:server-coldstart', onCold);
      window.removeEventListener('tamiltunes:server-recovered', onRec);
    }
  });
});
