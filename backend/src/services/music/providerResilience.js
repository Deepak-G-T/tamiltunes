/**
 * Provider resilience utilities: typed ProviderError, exponential backoff, and circuit breaker.
 * Keeps external music provider outages isolated from Render cold starts and Neon DB readiness.
 */

export class ProviderError extends Error {
  constructor(message, { provider = 'unknown', kind = 'unknown', statusCode = null, retryable = true } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.kind = kind; // 'timeout' | 'http' | 'format' | 'auth' | 'circuit_open' | 'network'
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export class ProviderCircuitBreaker {
  constructor({
    name = 'provider',
    failureThreshold = 3,
    cooldownMs = 60000,
    nowFn = Date.now,
  } = {}) {
    this.name = name;
    this.failureThreshold = Math.max(1, failureThreshold);
    this.cooldownMs = Math.max(1000, cooldownMs);
    this.nowFn = nowFn;
    this.state = 'CLOSED'; // 'CLOSED' | 'OPEN' | 'HALF_OPEN'
    this.failures = 0;
    this.openedAt = 0;
    this.lastErrorKind = null;
    this.lastErrorMessage = null;
    this.lastSuccessAt = 0;
    this.lastLatencyMs = null;
  }

  canRequest() {
    if (this.state === 'CLOSED' || this.state === 'HALF_OPEN') return true;
    if (this.nowFn() - this.openedAt >= this.cooldownMs) {
      this.state = 'HALF_OPEN';
      return true;
    }
    return false;
  }

  recordSuccess(latencyMs = null) {
    this.state = 'CLOSED';
    this.failures = 0;
    this.openedAt = 0;
    this.lastErrorKind = null;
    this.lastErrorMessage = null;
    this.lastSuccessAt = this.nowFn();
    if (Number.isFinite(latencyMs)) {
      this.lastLatencyMs = latencyMs;
    }
  }

  recordFailure(err) {
    const kind = err?.kind || 'unknown';
    this.lastErrorKind = kind;
    this.lastErrorMessage = err?.message || 'Provider failure';
    this.failures += 1;

    // Open immediately on half-open probe failure, or once threshold is reached
    if (this.state === 'HALF_OPEN' || this.failures >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = this.nowFn();
    }
  }

  getStatus() {
    // Refresh HALF_OPEN transition view without mutating if still in cooldown
    const isOpen = this.state === 'OPEN' && this.nowFn() - this.openedAt < this.cooldownMs;
    return {
      provider: this.name,
      state: isOpen ? 'OPEN' : this.state === 'OPEN' ? 'HALF_OPEN' : this.state,
      failures: this.failures,
      failureThreshold: this.failureThreshold,
      cooldownMs: this.cooldownMs,
      lastErrorKind: this.lastErrorKind,
      lastErrorMessage: this.lastErrorMessage,
      lastSuccessAt: this.lastSuccessAt || null,
      lastLatencyMs: this.lastLatencyMs,
    };
  }

  reset() {
    this.state = 'CLOSED';
    this.failures = 0;
    this.openedAt = 0;
    this.lastErrorKind = null;
    this.lastErrorMessage = null;
  }
}

export async function withExponentialBackoff(
  fn,
  {
    maxRetries = 1,
    baseDelayMs = 300,
    maxDelayMs = 2000,
    sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
    shouldRetry = (err) => err?.retryable !== false,
  } = {}
) {
  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= maxRetries || !shouldRetry(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 120);
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt + jitter);
      attempt += 1;
      await sleepFn(delay);
    }
  }
}
