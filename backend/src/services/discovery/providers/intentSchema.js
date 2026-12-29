/**
 * Shared structured intent schema, prompt builder, and error classification
 * for TamilTune AI Discovery providers (Gemini, Groq, Ollama).
 */
import { z } from 'zod';
import { SYSTEM_PROMPT, ALLOWED_OPERATIONS, validateAssistantToolPlan } from '../ollamaClient.js';

export { SYSTEM_PROMPT, ALLOWED_OPERATIONS, validateAssistantToolPlan };

export const assistantToolPlanZodSchema = z.object({
  operation: z.enum([...ALLOWED_OPERATIONS]).default('search_songs'),
  actors: z.array(z.string().max(50)).max(3).optional().default([]),
  singer: z.string().max(60).nullable().optional().default(null),
  composer: z.string().max(60).nullable().optional().default(null),
  movie: z.string().max(80).nullable().optional().default(null),
  mood: z.string().max(40).nullable().optional().default(null),
  genre: z.string().max(40).nullable().optional().default(null),
  yearFrom: z.number().int().min(1940).max(2035).nullable().optional().default(null),
  yearTo: z.number().int().min(1940).max(2035).nullable().optional().default(null),
  decade: z.string().max(12).nullable().optional().default(null),
  language: z.enum(['tamil', 'all']).optional().default('tamil'),
  count: z.number().int().min(1).max(50).nullable().optional().default(null),
  targetIndex: z.number().int().min(0).max(19).nullable().optional().default(null),
  followUp: z.boolean().optional().default(false),
  reset: z.boolean().optional().default(false),
  clarification: z.string().max(180).nullable().optional().default(null),
  query: z.string().max(120).nullable().optional().default(null),
}).passthrough();

export function parseAndValidateModelJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  let cleaned = rawText.trim();
  // Strip accidental markdown code fences if a provider wraps JSON
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  // Reject explicit unknown operations rather than silently coercing arbitrary tool names
  if (parsed.operation !== undefined && !ALLOWED_OPERATIONS.has(parsed.operation)) {
    return null;
  }
  const zodCheck = assistantToolPlanZodSchema.safeParse(parsed);
  if (!zodCheck.success) {
    // Fall back to strict sanitizer if minor nullable/coercion mismatch, still rejecting unknown operations
    return validateAssistantToolPlan(parsed);
  }
  return validateAssistantToolPlan(zodCheck.data);
}

/**
 * Concise prompt builder with strict token/privacy protection:
 * sends ONLY message (<=300 chars) and minimal active filter state.
 * Never sends full catalogs, user IDs, emails, or tokens.
 */
export function buildIntentUserContext(message, { activeFilters = null, hasPreviousTracks = false } = {}) {
  const safeFilters = activeFilters
    ? {
        actors: Array.isArray(activeFilters.actors) ? activeFilters.actors.slice(0, 3) : [],
        singer: activeFilters.singer || null,
        composer: activeFilters.composer || null,
        movie: activeFilters.movie || null,
        mood: activeFilters.mood || null,
        yearFrom: activeFilters.yearFrom ?? null,
        yearTo: activeFilters.yearTo ?? null,
        decade: activeFilters.decade || null,
        language: activeFilters.language || 'tamil',
      }
    : null;

  return JSON.stringify({
    message: String(message || '').slice(0, 300),
    activeFilters: safeFilters,
    hasPreviousTracks: Boolean(hasPreviousTracks),
    allowedOperations: [...ALLOWED_OPERATIONS],
    rules:
      'Return ONLY JSON matching {operation,actors,singer,composer,movie,mood,yearFrom,yearTo,decade,language,count,targetIndex,followUp,reset,clarification}. ' +
      'Mood must be one of heartbreak,love,romantic,rainy-night,peaceful-morning,motivation,travel,celebration,relaxation,loneliness,nostalgia,late-night or null. ' +
      'Default language="tamil" unless user explicitly asks all. "Vijay songs" means actor "vijay", not singer, unless user says Vijay Prakash or Vijay Yesudas. ' +
      'Never invent song IDs, titles, or URLs.',
  });
}

export function parseRetryAfterMs(headers) {
  const raw = headers?.get?.('retry-after') || headers?.['retry-after'];
  if (!raw) return null;
  const sec = Number(raw);
  if (Number.isFinite(sec) && sec >= 0) return Math.min(120_000, Math.round(sec * 1000));
  const dateMs = Date.parse(String(raw));
  if (Number.isFinite(dateMs)) return Math.min(120_000, Math.max(0, dateMs - Date.now()));
  return null;
}

export function classifyHttpStatus(status) {
  if (status === 401 || status === 403) return { category: 'auth_error', recoverable: false };
  if (status === 400 || status === 422) return { category: 'invalid_request', recoverable: false };
  if (status === 429) return { category: 'rate_limit', recoverable: true };
  if (status >= 500) return { category: 'server_error', recoverable: true };
  return { category: 'http_error', recoverable: false };
}
