import axios from 'axios';
import { API_BASE_URL } from '../config/app';
import {
  API_TIMEOUT_MS,
  COLD_START_DEADLINE_MS,
  SLOW_REQUEST_THRESHOLD_MS,
  coldStartRetryDelay,
  isCancelledError,
  looksLikeWaking,
} from '../lib/coldStart';
import { getToken, clearToken } from '../lib/tokenStore';
import {
  isServerRecentlyWarm,
  markServerCold,
  markServerHealthy,
  waitForServerReady,
  warmUpServer,
} from '../lib/warmUp';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
  },
});

let nextRequestId = 1;
const activeRequestIds = new Set();
const wakingRequestIds = new Set();
const inFlightGets = new Map();
let coldStartActive = false;
let wasServerDisconnected = false;

const notifySlowStatus = (isWaking, status = isWaking ? 'waking' : 'ready') => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('tamiltunes:server-coldstart', {
        detail: { isWaking, status },
      })
    );
  }
};

const notifyRecovered = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tamiltunes:server-recovered'));
  }
};

const startWakingCycle = (requestId, status = 'waking') => {
  if (requestId != null) {
    wakingRequestIds.add(requestId);
  }
  if (!coldStartActive) {
    coldStartActive = true;
    notifySlowStatus(true, status);
  }
};

const finishRequestTracking = (config, endStatus = 'ready') => {
  if (!config) return;
  if (config._slowTimer) {
    clearTimeout(config._slowTimer);
    config._slowTimer = null;
  }
  const reqId = config._requestId;
  if (reqId != null) {
    activeRequestIds.delete(reqId);
    wakingRequestIds.delete(reqId);
  }
  if (endStatus === 'failed') {
    wasServerDisconnected = true;
  }
  if (coldStartActive && (wakingRequestIds.size === 0 || activeRequestIds.size === 0)) {
    coldStartActive = false;
    wakingRequestIds.clear();
    notifySlowStatus(false, endStatus);
  }
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('offline', () => {
    if (coldStartActive) {
      coldStartActive = false;
      wakingRequestIds.clear();
      notifySlowStatus(false, 'offline');
    }
  });
  window.addEventListener('online', () => {
    warmUpServer({ force: true });
  });
}

export const resetApiColdStartStateForTests = () => {
  activeRequestIds.clear();
  wakingRequestIds.clear();
  inFlightGets.clear();
  coldStartActive = false;
  wasServerDisconnected = false;
  nextRequestId = 1;
};

// Request interceptor to attach JWT token & track cold-start wake-up state
api.interceptors.request.use(
  (config) => {
    const token = getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    if (config._requestId == null) {
      config._requestId = nextRequestId++;
    }
    activeRequestIds.add(config._requestId);

    if (config._slowTimer) {
      clearTimeout(config._slowTimer);
    }

    // Only treat a slow request as a server wake-up if the server isn't already known warm
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!isOffline && !isServerRecentlyWarm()) {
      config._slowTimer = setTimeout(() => {
        if (!isServerRecentlyWarm() && activeRequestIds.has(config._requestId)) {
          startWakingCycle(config._requestId, 'waking');
        }
      }, SLOW_REQUEST_THRESHOLD_MS);
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle completion, bounded retries, and auth errors
api.interceptors.response.use(
  (response) => {
    const recovering = wasServerDisconnected;
    wasServerDisconnected = false;
    markServerHealthy();
    finishRequestTracking(response.config, 'ready');
    if (recovering) notifyRecovered();
    return response;
  },
  async (error) => {
    const config = error.config;
    if (config?._slowTimer) {
      clearTimeout(config._slowTimer);
      config._slowTimer = null;
    }

    if (isCancelledError(error, config)) {
      finishRequestTracking(config, 'cancelled');
      return Promise.reject(error);
    }

    const status = error.response?.status;
    // Any non-gateway HTTP response means the server + DB are reachable
    if (status && status < 500) {
      markServerHealthy();
    } else if (!status || status >= 502) {
      markServerCold();
    }

    if (config && !config._coldStartStartedAt) {
      config._coldStartStartedAt = Date.now();
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const retryDelay = isOffline ? null : coldStartRetryDelay(config, error);

    if (retryDelay !== null) {
      config._coldStartRetries = (config._coldStartRetries || 0) + 1;
      config._hasColdStartRetried = true;

      const isDbWaking = error.response?.data?.code === 'DB_UNAVAILABLE';
      const wakingStatus = isDbWaking ? 'db_waking' : 'waking';
      startWakingCycle(config._requestId, wakingStatus);

      const elapsed = Date.now() - (config._coldStartStartedAt || Date.now());
      const remainingBudget = Math.max(0, COLD_START_DEADLINE_MS - elapsed);

      if (remainingBudget > 0) {
        if (!isDbWaking) {
          // Coordinate through the shared /api/health readiness gate so concurrent requests don't storm
          const readiness = await waitForServerReady({
            maxWaitMs: Math.min(remainingBudget, 35000),
            signal: config.signal,
          });

          if (readiness.status === 'offline' || readiness.status === 'cancelled') {
            finishRequestTracking(config);
            return Promise.reject(error);
          }

          if (!readiness.ready || readiness.status === 'db_degraded') {
            const waitMs = Math.min(
              retryDelay,
              Math.max(0, COLD_START_DEADLINE_MS - (Date.now() - config._coldStartStartedAt))
            );
            if (waitMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, waitMs));
            }
          }
        } else {
          // Neon is waking: wait briefly and retry the DB-backed GET directly
          const waitMs = Math.min(retryDelay, remainingBudget);
          if (waitMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, waitMs));
          }
        }

        if (config.signal?.aborted) {
          finishRequestTracking(config);
          return Promise.reject(error);
        }

        const afterWaitRemaining = Math.max(0, COLD_START_DEADLINE_MS - (Date.now() - config._coldStartStartedAt));
        if (afterWaitRemaining > 0) {
          config.timeout = Math.max(1000, Math.min(config.timeout || API_TIMEOUT_MS, afterWaitRemaining));
          return api(config);
        }
      }
    }

    const endStatus = isOffline ? 'offline' : (looksLikeWaking(error) || status >= 500 ? 'failed' : 'ready');
    finishRequestTracking(config, endStatus);
    if (!isOffline && (endStatus === 'failed' || status >= 500)) {
      wasServerDisconnected = true;
      notifySlowStatus(false, 'failed');
    }

    if (status === 401) {
      clearToken();
      localStorage.removeItem('tamiltunes_user');
      if (
        typeof window !== 'undefined' &&
        !window.location.pathname.startsWith('/login') &&
        !window.location.pathname.startsWith('/signup')
      ) {
        window.location.href = '/login';
      }
    } else if (looksLikeWaking(error)) {
      // Transient failure; preserve auth session
    }

    return Promise.reject(error);
  }
);

export function buildGetDedupeKey(url, params) {
  if (!params || typeof params !== 'object') return `${url}::{}`;
  const sorted = Object.keys(params)
    .sort()
    .reduce((acc, k) => {
      if (params[k] !== undefined) acc[k] = params[k];
      return acc;
    }, {});
  return `${url}::${JSON.stringify(sorted)}`;
}

// Deduplicate concurrent identical GET requests (when no caller signal is attached)
const rawGet = api.get.bind(api);
api.get = (url, config = {}) => {
  if (config?.signal || config?.skipDedupe) {
    return rawGet(url, config);
  }
  const key = buildGetDedupeKey(url, config?.params);
  if (inFlightGets.has(key)) {
    return inFlightGets.get(key);
  }
  const promise = rawGet(url, config).finally(() => {
    if (inFlightGets.get(key) === promise) {
      inFlightGets.delete(key);
    }
  });
  inFlightGets.set(key, promise);
  return promise;
};

export default api;
