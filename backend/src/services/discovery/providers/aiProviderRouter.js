/**
 * AI Provider Router for TamilTune AI Discovery:
 * Priority:
 *  1. Google Gemini API (primary)
 *  2. Groq API (automatic fallback on timeout, network error, HTTP 429, 5xx, invalid JSON, or missing Gemini key)
 *  3. Deterministic intent parser (returns null so runDiscoveryAssistant uses detParsed)
 *
 * Includes concurrency limiting, Retry-After cooldowns, bounded jittered retry,
 * and safe telemetry (provider, latency, failure category — never API keys or secrets).
 */
import { parseAiProviderConfig } from '../../../config/env.js';
import { callGeminiIntent } from './geminiProvider.js';
import { callGroqIntent } from './groqProvider.js';
import { parseIntentWithOllama } from '../ollamaClient.js';

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 30_000;

const providerHealth = {
  gemini: { failures: 0, lastFailureCategory: null, lastLatencyMs: null, cooldownUntil: 0, totalSuccess: 0 },
  groq: { failures: 0, lastFailureCategory: null, lastLatencyMs: null, cooldownUntil: 0, totalSuccess: 0 },
};

let activeRequests = 0;

export function resetAiProviderStateForTests() {
  for (const key of Object.keys(providerHealth)) {
    providerHealth[key] = { failures: 0, lastFailureCategory: null, lastLatencyMs: null, cooldownUntil: 0, totalSuccess: 0 };
  }
  activeRequests = 0;
}

export function getAiProviderHealth(env = process.env, now = Date.now()) {
  const cfg = parseAiProviderConfig(env);
  return {
    mode: cfg.aiProvider,
    timeoutMs: cfg.aiProviderTimeoutMs,
    maxConcurrency: cfg.aiProviderMaxConcurrency,
    activeRequests,
    gemini: {
      configured: Boolean(cfg.geminiApiKey),
      model: cfg.geminiModel,
      healthy: Boolean(cfg.geminiApiKey) && providerHealth.gemini.cooldownUntil <= now,
      inCooldown: providerHealth.gemini.cooldownUntil > now,
      failures: providerHealth.gemini.failures,
      totalSuccess: providerHealth.gemini.totalSuccess,
      lastFailureCategory: providerHealth.gemini.lastFailureCategory,
      lastLatencyMs: providerHealth.gemini.lastLatencyMs,
    },
    groq: {
      configured: Boolean(cfg.groqApiKey),
      model: cfg.groqModel,
      healthy: Boolean(cfg.groqApiKey) && providerHealth.groq.cooldownUntil <= now,
      inCooldown: providerHealth.groq.cooldownUntil > now,
      failures: providerHealth.groq.failures,
      totalSuccess: providerHealth.groq.totalSuccess,
      lastFailureCategory: providerHealth.groq.lastFailureCategory,
      lastLatencyMs: providerHealth.groq.lastLatencyMs,
    },
  };
}

function recordOutcome(name, res, now, logger) {
  const st = providerHealth[name];
  if (!st || !res) return;
  st.lastLatencyMs = res.latencyMs ?? null;
  if (res.ok) {
    st.failures = 0;
    st.lastFailureCategory = null;
    st.cooldownUntil = 0;
    st.totalSuccess += 1;
    return;
  }
  if (res.category !== 'missing_config') {
    st.failures += 1;
    st.lastFailureCategory = res.category;
    if (res.category === 'rate_limit') {
      st.cooldownUntil = now + (res.retryAfterMs || DEFAULT_RATE_LIMIT_COOLDOWN_MS);
    }
    logger?.warn?.(`[ai-router] provider=${name} category=${res.category} latencyMs=${res.latencyMs ?? 0}`);
  }
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callWithBoundedRetry(fn, { maxRetries = 1, sleepFn = defaultSleep } = {}) {
  let res = await fn();
  if (res.ok || !res.recoverable) return res;
  // Retry once with short jittered backoff only on transient 5xx/network_error (not 429 or timeout)
  if (maxRetries > 0 && (res.category === 'server_error' || res.category === 'network_error')) {
    const jitter = Math.floor(Math.random() * 80);
    await sleepFn(80 + jitter);
    res = await fn();
  }
  return res;
}

/**
 * Parse user music intent using Gemini (primary) -> Groq (fallback) -> null (deterministic parser).
 * Returns `{ plan, providerUsed, modelUsed }` or `null` when falling back to deterministic parser.
 */
export async function parseIntentWithAiProviders(
  message,
  {
    activeFilters = null,
    hasPreviousTracks = false,
    fetchFn = globalThis.fetch,
    env = process.env,
    timeoutMs = null,
    now = Date.now(),
    sleepFn = defaultSleep,
    logger = console,
  } = {}
) {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg || cleanMsg.length > 300) return null;

  const cfg = parseAiProviderConfig(env);
  if (cfg.aiProvider === 'deterministic' || cfg.aiProvider === 'off') return null;

  if (cfg.aiProvider === 'ollama') {
    const ollamaPlan = await parseIntentWithOllama(cleanMsg, { activeFilters, hasPreviousTracks, fetchFn, env });
    return ollamaPlan ? { plan: ollamaPlan, providerUsed: 'ollama-qwen', modelUsed: 'ollama-qwen' } : null;
  }

  if (activeRequests >= cfg.aiProviderMaxConcurrency) {
    logger?.warn?.(`[ai-router] concurrency_limit_reached active=${activeRequests}`);
    return null;
  }

  const effectiveTimeout = timeoutMs || cfg.aiProviderTimeoutMs;
  activeRequests += 1;
  try {
    // 1. Primary: Google Gemini
    if (cfg.aiProvider.includes('gemini') && cfg.geminiApiKey && providerHealth.gemini.cooldownUntil <= now) {
      const gemRes = await callWithBoundedRetry(
        () =>
          callGeminiIntent(cleanMsg, {
            activeFilters,
            hasPreviousTracks,
            apiKey: cfg.geminiApiKey,
            model: cfg.geminiModel,
            timeoutMs: effectiveTimeout,
            fetchFn,
          }),
        { maxRetries: 1, sleepFn }
      );
      recordOutcome('gemini', gemRes, now, logger);
      if (gemRes.ok && gemRes.plan) {
        return { plan: gemRes.plan, providerUsed: 'gemini', modelUsed: `gemini:${gemRes.model}` };
      }
      // Do NOT fallback on auth_error or invalid_request
      if (!gemRes.recoverable) {
        return null;
      }
    }

    // 2. Fallback: Groq
    if (cfg.aiProvider.includes('groq') && cfg.groqApiKey && providerHealth.groq.cooldownUntil <= now) {
      const groqRes = await callWithBoundedRetry(
        () =>
          callGroqIntent(cleanMsg, {
            activeFilters,
            hasPreviousTracks,
            apiKey: cfg.groqApiKey,
            model: cfg.groqModel,
            timeoutMs: effectiveTimeout,
            fetchFn,
          }),
        { maxRetries: 1, sleepFn }
      );
      recordOutcome('groq', groqRes, now, logger);
      if (groqRes.ok && groqRes.plan) {
        return { plan: groqRes.plan, providerUsed: 'groq', modelUsed: `groq:${groqRes.model}` };
      }
    }

    // 3. Final fallback: deterministic parser
    return null;
  } finally {
    activeRequests = Math.max(0, activeRequests - 1);
  }
}
