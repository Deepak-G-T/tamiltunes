/**
 * Official Google Gemini REST provider for TamilTune AI Discovery intent parsing.
 * - Uses official generativelanguage.googleapis.com v1beta generateContent endpoint
 * - Passes API key via x-goog-api-key header (never in URL query string)
 * - Requests structured JSON (responseMimeType: application/json)
 * - Never logs API keys or headers
 */
import {
  SYSTEM_PROMPT,
  buildIntentUserContext,
  parseAndValidateModelJson,
  parseRetryAfterMs,
  classifyHttpStatus,
} from './intentSchema.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export async function callGeminiIntent(
  message,
  {
    activeFilters = null,
    hasPreviousTracks = false,
    apiKey = '',
    model = 'gemini-2.5-flash',
    timeoutMs = 3500,
    fetchFn = globalThis.fetch,
  } = {}
) {
  const startedAt = Date.now();
  const cleanKey = String(apiKey || '').trim();
  const cleanModel = String(model || 'gemini-2.5-flash').trim();

  if (!cleanKey) {
    return { ok: false, provider: 'gemini', model: cleanModel, category: 'missing_config', recoverable: true, latencyMs: 0, plan: null };
  }
  if (typeof fetchFn !== 'function') {
    return { ok: false, provider: 'gemini', model: cleanModel, category: 'unavailable', recoverable: true, latencyMs: 0, plan: null };
  }

  const userContext = buildIntentUserContext(message, { activeFilters, hasPreviousTracks });
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(cleanModel)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userContext }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 256,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;

    if (!res?.ok) {
      const { category, recoverable } = classifyHttpStatus(res?.status || 0);
      const retryAfterMs = category === 'rate_limit' ? parseRetryAfterMs(res?.headers) : null;
      return { ok: false, provider: 'gemini', model: cleanModel, status: res?.status, category, recoverable, retryAfterMs, latencyMs, plan: null };
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const plan = parseAndValidateModelJson(text);
    if (!plan) {
      return { ok: false, provider: 'gemini', model: cleanModel, category: 'invalid_json', recoverable: true, latencyMs, plan: null };
    }

    return { ok: true, provider: 'gemini', model: cleanModel, category: 'ok', recoverable: false, latencyMs, plan };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      provider: 'gemini',
      model: cleanModel,
      category: isTimeout ? 'timeout' : 'network_error',
      recoverable: true,
      latencyMs,
      plan: null,
    };
  } finally {
    clearTimeout(timer);
  }
}
