export const API_TIMEOUT_MS = 60000;
export const COLD_START_RETRY_DELAYS_MS = [2500, 5000];
export const COLD_START_DEADLINE_MS = 75000;
export const SLOW_REQUEST_THRESHOLD_MS = 5000;

const WAKING_STATUS = new Set([502, 503, 504]);
const SAFE_READ_METHODS = new Set(['get', 'head']);

export function isCancelledError(error, config) {
  if (config?.signal?.aborted) return true;
  if (!error) return false;
  return (
    error.code === 'ERR_CANCELED' ||
    error.name === 'CanceledError' ||
    error.name === 'AbortError'
  );
}

export function looksLikeWaking(error) {
  if (!error || isCancelledError(error, error.config)) return false;
  if (error.response?.data?.code === 'PROVIDER_UNAVAILABLE') return false;
  if (!error.response) return true; // timeout or network error before a reply arrived
  return WAKING_STATUS.has(error.response.status);
}

export function classifyRequestFailure(error, { isOffline = false, serverWarm = false } = {}) {
  if (isCancelledError(error, error?.config)) return 'cancelled';
  if (isOffline) return 'offline';
  if (!error) return 'error';
  if (error.response?.data?.code === 'PROVIDER_UNAVAILABLE') return 'provider_unavailable';
  const status = error.response?.status;
  if (status && WAKING_STATUS.has(status)) return 'waking';
  if (status) return 'error';
  return serverWarm ? 'slow' : 'waking';
}

export function coldStartRetryDelay(config, error, now = Date.now()) {
  if (!config || isCancelledError(error, config)) return null;
  const method = String(config.method || 'get').toLowerCase();
  if (!SAFE_READ_METHODS.has(method)) return null;
  if (!looksLikeWaking(error)) return null;
  if (config._coldStartStartedAt && now - config._coldStartStartedAt >= COLD_START_DEADLINE_MS) {
    return null;
  }
  const attempt = config._coldStartRetries || 0;
  return attempt < COLD_START_RETRY_DELAYS_MS.length ? COLD_START_RETRY_DELAYS_MS[attempt] : null;
}
