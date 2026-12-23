/**
 * Configurable refresh schedule, recommendation weights, and resilience settings
 * for the automatic Home feed and personalized recommendation engine.
 * Designed for Render free-tier / sleeping instances (lazy refresh on request + SWR, no mandatory Redis).
 */
const min = (m) => m * 60 * 1000;
const hr = (h) => h * 60 * 60 * 1000;

const numEnv = (key, fallback, { minVal = 0, maxVal = Number.MAX_SAFE_INTEGER } = {}) => {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(maxVal, Math.max(minVal, n)) : fallback;
};

export const REFRESH_INTERVALS = {
  trendingMs: numEnv('HOME_REFRESH_TRENDING_MS', min(30), { minVal: min(1) }),
  newReleasesMs: numEnv('HOME_REFRESH_NEW_MS', hr(2), { minVal: min(5) }),
  popularArtistsMs: numEnv('HOME_REFRESH_ARTISTS_MS', hr(6), { minVal: min(5) }),
  trendingAlbumsMs: numEnv('HOME_REFRESH_ALBUMS_MS', hr(6), { minVal: min(5) }),
  personalizedMs: numEnv('HOME_REFRESH_PERSONALIZED_MS', hr(4), { minVal: min(5) }),
  dailyMixMs: numEnv('HOME_REFRESH_DAILY_MIX_MS', hr(24), { minVal: min(5) }),
  discoverWeeklyMs: numEnv('HOME_REFRESH_DISCOVER_WEEKLY_MS', hr(24 * 7), { minVal: min(5) }),
  recentlyPlayedMs: 0, // immediate after listening
  feedResponseTtlMs: numEnv('HOME_FEED_TTL_MS', min(3), { minVal: 5000 }),
  staleGraceMs: numEnv('HOME_FEED_STALE_GRACE_MS', hr(12), { minVal: min(1) }),
};

export const RECOMMENDATION_WEIGHTS = {
  listeningPreferences: numEnv('REC_WEIGHT_PREFS', 0.40, { minVal: 0, maxVal: 1 }),
  relatedArtistsComposers: numEnv('REC_WEIGHT_RELATED', 0.20, { minVal: 0, maxVal: 1 }),
  trendingMusic: numEnv('REC_WEIGHT_TRENDING', 0.15, { minVal: 0, maxVal: 1 }),
  newReleases: numEnv('REC_WEIGHT_NEW', 0.15, { minVal: 0, maxVal: 1 }),
  discoveryHiddenGems: numEnv('REC_WEIGHT_DISCOVERY', 0.10, { minVal: 0, maxVal: 1 }),
};

export const PROVIDER_RESILIENCE = {
  maxConcurrency: Math.max(1, Math.floor(numEnv('HOME_PROVIDER_CONCURRENCY', 4, { minVal: 1, maxVal: 10 }))),
  requestTimeoutMs: numEnv('HOME_PROVIDER_TIMEOUT_MS', 6500, { minVal: 1000, maxVal: 20000 }),
  maxRetries: Math.floor(numEnv('HOME_PROVIDER_RETRIES', 2, { minVal: 0, maxVal: 4 })),
  backoffBaseMs: numEnv('HOME_PROVIDER_BACKOFF_MS', 350, { minVal: 50, maxVal: 5000 }),
  maxCacheEntries: 300,
};

export const TRENDING_ANTI_SPAM = {
  maxPlaysPerUser: 3, // prevents repeated artificial plays from dominating rankings
  halfLifeHours: 72,
  recentGrowthWindowHours: 48,
};

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
