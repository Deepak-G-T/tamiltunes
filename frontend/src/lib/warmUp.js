import { API_BASE_URL } from '../config/app';

export const WARM_EVERY_MS = 4 * 60 * 1000;
export const WARM_TIMEOUT_MS = 25 * 1000;
export const READY_MAX_WAIT_MS = 45 * 1000;
export const READY_POLL_INTERVAL_MS = 1500;

let lastPing = 0;
let lastHealthyAt = 0;
let lastHealthPayload = null;
let inFlightWarm = null;
let inFlightReady = null;

export const healthUrl = (base = API_BASE_URL) => `${String(base).replace(/\/$/, '')}/health`;

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

export const markServerHealthy = (now = Date.now(), payload = { ready: true, db: 'ready' }) => {
  lastHealthyAt = now;
  lastPing = Math.max(lastPing, now);
  lastHealthPayload = payload;
};

export const markServerCold = () => {
  lastHealthyAt = 0;
};

export const isServerRecentlyWarm = (now = Date.now()) =>
  lastHealthyAt > 0 && now - lastHealthyAt < WARM_EVERY_MS;

export const getLastHealthState = () => lastHealthPayload;

/** Wake Render in the background when the app opens or comes back to the front. */
export async function warmUpServer({ fetchFn = globalThis.fetch, now = Date.now(), base = API_BASE_URL, force = false } = {}) {
  if (!fetchFn || isOffline()) return false;
  if (!force && now - lastPing < WARM_EVERY_MS) return false;
  if (inFlightWarm) return inFlightWarm;

  const pingAt = now;
  lastPing = pingAt;

  inFlightWarm = (async () => {
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(WARM_TIMEOUT_MS)
        : undefined;
      const res = await fetchFn(healthUrl(base), {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        signal,
      });
      if (!res?.ok) return false;

      let payload = null;
      if (typeof res.json === 'function') {
        payload = await res.json().catch(() => null);
      }
      lastHealthPayload = payload;
      if (payload?.ready !== false && payload?.db !== 'degraded') {
        lastHealthyAt = pingAt;
      }
      return true;
    } catch {
      return false;
    } finally {
      inFlightWarm = null;
    }
  })();

  return inFlightWarm;
}

/**
 * Shared readiness gate used when requests hit a waking server.
 * Deduplicates concurrent callers so only one /health poll loop runs at a time.
 * Never queries PostgreSQL directly (respects Neon free-tier quota).
 */
export async function waitForServerReady({
  fetchFn = globalThis.fetch,
  nowFn = Date.now,
  sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
  base = API_BASE_URL,
  maxWaitMs = READY_MAX_WAIT_MS,
  pollIntervalMs = READY_POLL_INTERVAL_MS,
  signal = undefined,
} = {}) {
  if (signal?.aborted) {
    return { ready: false, status: 'cancelled' };
  }
  if (isOffline()) {
    return { ready: false, status: 'offline' };
  }
  if (!fetchFn) {
    return { ready: false, status: 'unavailable' };
  }
  if (inFlightReady) {
    const res = await inFlightReady;
    return signal?.aborted ? { ready: false, status: 'cancelled' } : res;
  }

  const startedAt = nowFn();
  inFlightReady = (async () => {
    try {
      while (true) {
        if (isOffline()) {
          return { ready: false, status: 'offline' };
        }
        try {
          const remaining = Math.max(2000, maxWaitMs - (nowFn() - startedAt));
          const reqSignal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
            ? AbortSignal.timeout(Math.min(12000, remaining))
            : undefined;
          const res = await fetchFn(healthUrl(base), {
            method: 'GET',
            cache: 'no-store',
            credentials: 'omit',
            signal: reqSignal,
          });
          if (res?.ok) {
            const payload = typeof res.json === 'function'
              ? await res.json().catch(() => null)
              : null;
            lastHealthPayload = payload;
            if (payload?.db === 'degraded') {
              // Server is up, Neon is waking: caller should retry its DB-backed GET after a brief backoff
              return { ready: true, status: 'db_degraded', db: 'degraded' };
            }
            if (payload?.ready !== false) {
              markServerHealthy(nowFn(), payload || { ready: true, db: 'ready' });
              return { ready: true, status: 'ready', db: payload?.db || 'ready' };
            }
          }
        } catch {
          // Still waking or transient network error; continue until deadline
        }

        const elapsed = nowFn() - startedAt;
        if (elapsed >= maxWaitMs) {
          return { ready: false, status: 'timeout' };
        }
        const waitMs = Math.min(pollIntervalMs, Math.max(0, maxWaitMs - elapsed));
        if (waitMs > 0) {
          await sleepFn(waitMs);
        }
      }
    } finally {
      inFlightReady = null;
    }
  })();

  const result = await inFlightReady;
  return signal?.aborted ? { ready: false, status: 'cancelled' } : result;
}

export function startWarmUp(doc = typeof document !== 'undefined' ? document : null) {
  warmUpServer();
  if (!doc?.addEventListener) return () => {};
  const onVisible = () => {
    if (doc.visibilityState === 'visible') warmUpServer();
  };
  doc.addEventListener('visibilitychange', onVisible);
  return () => doc.removeEventListener('visibilitychange', onVisible);
}

export const resetWarmUpForTests = () => {
  lastPing = 0;
  lastHealthyAt = 0;
  lastHealthPayload = null;
  inFlightWarm = null;
  inFlightReady = null;
};
