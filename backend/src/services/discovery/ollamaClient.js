/**
 * Ollama Qwen Intent Client & Hallucination Guard for TamilTune AI.
 *
 * Responsibilities:
 * - Sends user music requests (Tamil, English, Tanglish) + active session filters to local Ollama Qwen.
 * - Strictly constrains output to validated search/playback tool operations.
 * - Never treats LLM output as a music database; rejects fabricated IDs, URLs, or arbitrary commands.
 * - Falls back cleanly (returns null) when Ollama is unavailable or times out.
 */

export const SYSTEM_PROMPT =
  'You are TamilTune AI. You are a music assistant, not a music database. ' +
  'Never invent songs, movie names, singers, composers, actors, albums, lyrics or links. ' +
  'All music results must come from validated backend tool responses. ' +
  'If no verified result exists, explain that no matching song was found. ' +
  'Never claim to have played a song unless the existing playback system confirms it.';

export const ALLOWED_OPERATIONS = new Set([
  'search_songs',
  'search_by_actor',
  'search_by_singer',
  'search_by_composer',
  'search_by_movie',
  'search_by_mood',
  'search_by_year',
  'get_similar_songs',
  'play_track',
  'queue_tracks',
  'inspect_state',
]);

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_OLLAMA_MODEL = 'qwen3.5:4b';
const DEFAULT_TIMEOUT_MS = 4500;
const UNSAFE_INPUT_RE = /(?:;\s*(?:drop|delete|insert|update|alter)\s+|<\s*script|javascript:|file:\/\/|\$\(|`)/i;

function cleanText(val, maxLen = 80) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLen);
  if (!trimmed || UNSAFE_INPUT_RE.test(trimmed)) return null;
  return trimmed;
}

function cleanYear(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1940 || n > 2035) return null;
  return n;
}

/**
 * Validate and sanitize raw JSON returned by Ollama Qwen.
 * Drops any LLM-invented track IDs, stream URLs, or unsafe payloads.
 */
export function validateAssistantToolPlan(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const operation = ALLOWED_OPERATIONS.has(raw.operation)
    ? raw.operation
    : ALLOWED_OPERATIONS.has(raw.intent)
      ? raw.intent
      : 'search_songs';

  const actorsRaw = Array.isArray(raw.actors)
    ? raw.actors
    : raw.actor
      ? [raw.actor]
      : [];
  const actors = actorsRaw
    .map((a) => cleanText(a, 50)?.toLowerCase())
    .filter(Boolean)
    .slice(0, 3);

  const countNum = Number(raw.count);
  const count = Number.isInteger(countNum) && countNum >= 1 && countNum <= 20 ? countNum : null;

  const idxNum = Number(raw.targetIndex);
  const targetIndex = Number.isInteger(idxNum) && idxNum >= 0 && idxNum < 20 ? idxNum : null;

  const langRaw = cleanText(raw.language, 20)?.toLowerCase();
  const language = langRaw === 'all' ? 'all' : 'tamil';

  return {
    operation,
    actors,
    singer: cleanText(raw.singer, 60)?.toLowerCase() || null,
    composer: cleanText(raw.composer, 60)?.toLowerCase() || null,
    movie: cleanText(raw.movie, 80)?.toLowerCase() || null,
    mood: cleanText(raw.mood, 40)?.toLowerCase() || null,
    genre: cleanText(raw.genre, 40)?.toLowerCase() || null,
    yearFrom: cleanYear(raw.yearFrom),
    yearTo: cleanYear(raw.yearTo),
    decade: cleanText(raw.decade, 12)?.toLowerCase() || null,
    language,
    count,
    targetIndex,
    followUp: Boolean(raw.followUp),
    reset: Boolean(raw.reset),
    clarification: cleanText(raw.clarification, 180) || null,
    query: cleanText(raw.query, 120) || null,
  };
}

export function isOllamaEnabled(env = process.env) {
  if (String(env.OLLAMA_DISABLED || '').toLowerCase() === 'true') return false;
  if (env.OLLAMA_BASE_URL && String(env.OLLAMA_BASE_URL).trim()) return true;
  const nodeEnv = env.NODE_ENV || 'development';
  return nodeEnv !== 'production' && nodeEnv !== 'test';
}

export async function parseIntentWithOllama(
  message,
  {
    activeFilters = null,
    hasPreviousTracks = false,
    fetchFn = globalThis.fetch,
    env = process.env,
    timeoutMs = Number(env.OLLAMA_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  } = {}
) {
  if (typeof fetchFn !== 'function' || !isOllamaEnabled(env)) return null;

  const baseUrl = String(env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
  const model = String(env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL).trim();

  const userContext = JSON.stringify({
    message: String(message || '').slice(0, 300),
    activeFilters: activeFilters || null,
    hasPreviousTracks: Boolean(hasPreviousTracks),
    allowedOperations: [...ALLOWED_OPERATIONS],
    instructions:
      'Return ONLY a JSON object with fields: operation, actors (array of Tamil actor names), ' +
      'singer, composer, movie, mood (one of heartbreak, love, romantic, rainy-night, peaceful-morning, motivation, travel, celebration, relaxation, loneliness, nostalgia, late-night), ' +
      'yearFrom, yearTo, decade, language ("tamil" unless user asks all), count, targetIndex, followUp (boolean), reset (boolean), clarification. ' +
      'Only include actors, singer, composer, or movie if actually mentioned in the message or activeFilters. ' +
      'Never include song titles, track IDs, or URLs you invented.',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: 'json',
        options: { temperature: 0.1 },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userContext },
        ],
      }),
      signal: controller.signal,
    });
    if (!res?.ok) return null;
    const data = await res.json();
    const content = data?.message?.content || data?.response || '';
    if (typeof content !== 'string' || !content.trim()) return null;
    const parsed = JSON.parse(content);
    return validateAssistantToolPlan(parsed);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
