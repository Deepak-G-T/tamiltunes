/**
 * Official Groq OpenAI-compatible REST provider for TamilTune AI Discovery intent parsing.
 * - Uses https://api.groq.com/openai/v1/chat/completions
 * - Requests JSON object mode (response_format: { type: "json_object" })
 * - Normalizes output to the exact same validated intent schema as Gemini
 * - Never logs API keys or Authorization headers
 */
import {
  SYSTEM_PROMPT,
  buildIntentUserContext,
  parseAndValidateModelJson,
  parseRetryAfterMs,
  classifyHttpStatus,
} from './intentSchema.js';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

export async function callGroqIntent(
  message,
  {
    activeFilters = null,
    hasPreviousTracks = false,
    apiKey = '',
    model = 'llama-3.3-70b-versatile',
    timeoutMs = 3500,
    fetchFn = globalThis.fetch,
  } = {}
) {
  const startedAt = Date.now();
  const cleanKey = String(apiKey || '').trim();
  const cleanModel = String(model || 'llama-3.3-70b-versatile').trim();

  if (!cleanKey) {
    return { ok: false, provider: 'groq', model: cleanModel, category: 'missing_config', recoverable: true, latencyMs: 0, plan: null };
  }
  if (typeof fetchFn !== 'function') {
    return { ok: false, provider: 'groq', model: cleanModel, category: 'unavailable', recoverable: true, latencyMs: 0, plan: null };
  }

  const userContext = buildIntentUserContext(message, { activeFilters, hasPreviousTracks });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify({
        model: cleanModel,
        temperature: 0.1,
        max_tokens: 256,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userContext },
        ],
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;

    if (!res?.ok) {
      const { category, recoverable } = classifyHttpStatus(res?.status || 0);
      const retryAfterMs = category === 'rate_limit' ? parseRetryAfterMs(res?.headers) : null;
      return { ok: false, provider: 'groq', model: cleanModel, status: res?.status, category, recoverable, retryAfterMs, latencyMs, plan: null };
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const plan = parseAndValidateModelJson(content);
    if (!plan) {
      return { ok: false, provider: 'groq', model: cleanModel, category: 'invalid_json', recoverable: true, latencyMs, plan: null };
    }

    return { ok: true, provider: 'groq', model: cleanModel, category: 'ok', recoverable: false, latencyMs, plan };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      provider: 'groq',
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
