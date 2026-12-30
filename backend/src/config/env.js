import dotenv from 'dotenv';
dotenv.config();

const isProduction = (process.env.NODE_ENV || 'development') === 'production';

// In production, require JWT_SECRET and VERCEL_TEAM_SLUG to be explicitly set
const getJwtSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (isProduction) {
    throw new Error('FATAL SECURITY ERROR: JWT_SECRET environment variable must be set in production!');
  }
  return 'tamiltunes_dev_super_secret_jwt_key_2026';
};

const getVercelTeamSlug = () => {
  if (process.env.VERCEL_TEAM_SLUG && process.env.VERCEL_TEAM_SLUG.trim()) {
    return process.env.VERCEL_TEAM_SLUG.trim();
  }
  if (isProduction) {
    throw new Error('FATAL SECURITY ERROR: VERCEL_TEAM_SLUG environment variable must be set in production!');
  }
  return null;
};

// --- Optional video lookup + proxy settings (all safe/off by default) ---
export const parseTrustProxy = (env = process.env) => {
  const raw = env.TRUST_PROXY;
  if (raw !== undefined && raw !== '' && Number.isInteger(Number(raw))) return Number(raw);
  return (env.NODE_ENV || 'development') === 'production' ? 1 : false;
};

export const parseVideoConfig = (env = process.env) => ({
  youtubeApiKey: env.YOUTUBE_API_KEY || '',
  // Fail-closed: empty allow-list means every API result is rejected
  videoChannelAllowlist: (env.VIDEO_CHANNEL_ALLOWLIST || '').split(',').map((s) => s.trim()).filter(Boolean),
  // Daily quota units we allow ourselves (a lookup costs 101: search 100 + videos.list 1)
  youtubeDailyBudget:
    env.YOUTUBE_DAILY_BUDGET !== undefined && env.YOUTUBE_DAILY_BUDGET !== '' && Number.isFinite(Number(env.YOUTUBE_DAILY_BUDGET))
      ? Math.max(0, Number(env.YOUTUBE_DAILY_BUDGET))
      : 5000,
  // Pages of 50 uploads to index per allow-listed channel (about 1 quota unit per page). 0 turns the index off.
  videoIndexMaxPages:
    env.VIDEO_INDEX_MAX_PAGES !== undefined && env.VIDEO_INDEX_MAX_PAGES !== '' && Number.isFinite(Number(env.VIDEO_INDEX_MAX_PAGES))
      ? Math.min(40, Math.max(0, Math.floor(Number(env.VIDEO_INDEX_MAX_PAGES))))
      : 10,
  // After an index miss, spend ~101 quota units on a per-song search (within the daily budget). false = index only.
  videoSearchFallback: (env.VIDEO_SEARCH_FALLBACK || 'true').toLowerCase() !== 'false'
});

/** Google sign-in client ids (public values, comma separated: the Web client and the Android client) and the admin emails. */
const parseList = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
export const parseAuthConfig = (env = process.env) => {
  const prod = (env.NODE_ENV || 'development') === 'production';
  const adminEmails = new Set(parseList(env.ADMIN_EMAILS).map((e) => e.toLowerCase()));
  const allowedEmails = new Set(parseList(env.ALLOWED_EMAILS).map((e) => e.toLowerCase()));
  const blockedEmails = new Set(parseList(env.BLOCKED_EMAILS).map((e) => e.toLowerCase()));
  return {
    googleClientIds: parseList(env.GOOGLE_CLIENT_IDS),
    adminEmails,
    allowedEmails,
    blockedEmails,
    // In production an admin must be on the ADMIN_EMAILS list (an empty list means nobody is admin). Elsewhere (development, tests) the list is
    // only enforced when it is set.
    adminEmailsEnforced: prod || adminEmails.size > 0,
    // Email + password sign-in is off in production (Google only). Development and the test suite keep it unless PASSWORD_AUTH says otherwise.
    passwordAuth: env.PASSWORD_AUTH !== undefined && env.PASSWORD_AUTH !== '' ? env.PASSWORD_AUTH.toLowerCase() === 'true' : !prod
  };
};

const ALLOWED_AI_PROVIDERS = new Set(['gemini_groq', 'gemini', 'groq', 'ollama', 'deterministic', 'off']);

export const parseAiProviderConfig = (env = process.env) => {
  const rawMode = String(env.AI_PROVIDER || 'gemini_groq').trim().toLowerCase();
  const aiProvider = ALLOWED_AI_PROVIDERS.has(rawMode) ? rawMode : 'gemini_groq';
  return {
    aiProvider,
    geminiApiKey: String(env.GEMINI_API_KEY || '').trim(),
    geminiModel: String(env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    groqApiKey: String(env.GROQ_API_KEY || '').trim(),
    groqModel: String(env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
    aiProviderTimeoutMs:
      env.AI_PROVIDER_TIMEOUT_MS !== undefined && env.AI_PROVIDER_TIMEOUT_MS !== '' && Number.isFinite(Number(env.AI_PROVIDER_TIMEOUT_MS))
        ? Math.min(15000, Math.max(1000, Math.floor(Number(env.AI_PROVIDER_TIMEOUT_MS))))
        : 3500,
    aiProviderMaxConcurrency:
      env.AI_PROVIDER_MAX_CONCURRENCY !== undefined && env.AI_PROVIDER_MAX_CONCURRENCY !== '' && Number.isFinite(Number(env.AI_PROVIDER_MAX_CONCURRENCY))
        ? Math.min(20, Math.max(1, Math.floor(Number(env.AI_PROVIDER_MAX_CONCURRENCY))))
        : 6,
  };
};
export const isAdminEmail = (email, c = config) => c.adminEmails.has(String(email || '').trim().toLowerCase());
export const isEmailAllowed = (email, c = config) => {
  const norm = String(email || '').trim().toLowerCase();
  if (c.blockedEmails?.has(norm)) return false;
  if (!c.allowedEmails || c.allowedEmails.size === 0) return true;
  return c.allowedEmails.has(norm) || c.adminEmails.has(norm);
};

const parsePort = (raw = process.env.PORT) => {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 5000;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 5000;
};

export const parseRequireLogin = (env = process.env) => {
  const nodeEnv = env.NODE_ENV || 'development';
  if (nodeEnv === 'development' && (env.REQUIRE_LOGIN === undefined || env.REQUIRE_LOGIN === '')) {
    return false;
  }
  return String(env.REQUIRE_LOGIN || 'true').toLowerCase() !== 'false';
};

export const config = {
  port: parsePort(),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: getJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/tamiltunes',
  jiosaavnApiUrl: process.env.JIOSAAVN_API_URL || 'https://www.jiosaavn.com/api.php',
  jiosaavnFallbackUrls: parseList(process.env.JIOSAAVN_FALLBACK_URLS),
  jiosaavnPythonUrl: (process.env.JIOSAAVN_PYTHON_URL || '').trim(),
  lyricsServiceUrl: (process.env.LYRICS_SERVICE_URL || '').trim(),
  lyricsTimeoutMs:
    process.env.LYRICS_TIMEOUT_MS !== undefined && process.env.LYRICS_TIMEOUT_MS !== '' && Number.isFinite(Number(process.env.LYRICS_TIMEOUT_MS))
      ? Math.min(12000, Math.max(1500, Number(process.env.LYRICS_TIMEOUT_MS)))
      : 4500,
  jiosaavnTimeoutMs:
    process.env.JIOSAAVN_TIMEOUT_MS !== undefined && process.env.JIOSAAVN_TIMEOUT_MS !== '' && Number.isFinite(Number(process.env.JIOSAAVN_TIMEOUT_MS))
      ? Math.min(25000, Math.max(2000, Number(process.env.JIOSAAVN_TIMEOUT_MS)))
      : 8000,
  providerCbFailureThreshold:
    process.env.PROVIDER_CB_FAILURE_THRESHOLD !== undefined && process.env.PROVIDER_CB_FAILURE_THRESHOLD !== '' && Number.isFinite(Number(process.env.PROVIDER_CB_FAILURE_THRESHOLD))
      ? Math.max(1, Math.floor(Number(process.env.PROVIDER_CB_FAILURE_THRESHOLD)))
      : 3,
  providerCbCooldownMs:
    process.env.PROVIDER_CB_COOLDOWN_MS !== undefined && process.env.PROVIDER_CB_COOLDOWN_MS !== '' && Number.isFinite(Number(process.env.PROVIDER_CB_COOLDOWN_MS))
      ? Math.max(5000, Number(process.env.PROVIDER_CB_COOLDOWN_MS))
      : 60000,
  musicProvider: (process.env.MUSIC_PROVIDER || 'jiosaavn').toLowerCase(),
  // FRONTEND_URL is an alias: both are comma-separated explicit origins
  corsOrigin: [process.env.CORS_ORIGIN, process.env.FRONTEND_URL].filter(Boolean).join(','),
  vercelTeamSlug: getVercelTeamSlug(),
  enableExternalStreams: process.env.ENABLE_EXTERNAL_STREAMS === 'true',
  requireLogin: parseRequireLogin(),
  trustProxy: parseTrustProxy(),
  ...parseVideoConfig(),
  ...parseAuthConfig(),
  ...parseAiProviderConfig()
};
