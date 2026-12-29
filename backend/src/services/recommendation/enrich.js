/**
 * Background metadata enrichment for the smart-queue retrieval pool.
 * - Fetches missing composer, singers, or year via provider.getSong in small rate-limited batches (max 10/request)
 * - Caches enriched fields for 7 days
 * - Never blocks the queue HTTP response
 */

export const ENRICH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ENRICH_BATCH = 10;
export const DEFAULT_RATE_LIMIT_MS = 80;

const enrichCache = new Map(); // songId -> { fields, expiresAt }
const inFlight = new Set();
let lastBackgroundPromise = null;

export function resetEnrichCacheForTests() {
  enrichCache.clear();
  inFlight.clear();
  lastBackgroundPromise = null;
}

export function getLastBackgroundEnrichForTests() {
  return lastBackgroundPromise;
}

function hasText(v) {
  return Boolean(v && String(v).trim() && String(v).trim().toLowerCase() !== 'unknown');
}

function parseYear(v) {
  if (v === null || v === undefined || v === '') return null;
  const m = String(v).match(/\b(19\d\d|20\d\d)\b/);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1900 && y <= 2100 ? y : null;
}

export function needsEnrichment(song) {
  if (!song || !song.id) return false;
  const missingComposer = !hasText(song.composer);
  const missingSingers = !hasText(song.singers || song.artist);
  const missingYear = parseYear(song.year) === null;
  return missingComposer || missingSingers || missingYear;
}

export function measureMetadataCoverage(pool = []) {
  const total = Array.isArray(pool) ? pool.length : 0;
  let withComposer = 0;
  let withSingers = 0;
  let withYear = 0;
  let completeCount = 0;

  for (const s of pool || []) {
    const c = hasText(s?.composer);
    const sg = hasText(s?.singers || s?.artist);
    const y = parseYear(s?.year) !== null;
    if (c) withComposer += 1;
    if (sg) withSingers += 1;
    if (y) withYear += 1;
    if (c && sg && y) completeCount += 1;
  }

  const pct = (n) => (total ? Number(((n / total) * 100).toFixed(1)) : 0);
  return {
    total,
    withComposer,
    withSingers,
    withYear,
    completeCount,
    composerPct: pct(withComposer),
    singersPct: pct(withSingers),
    yearPct: pct(withYear),
    completePct: pct(completeCount),
  };
}

export function formatCoverage(label, cov) {
  return `${label}: total=${cov.total}, composer=${cov.withComposer}/${cov.total} (${cov.composerPct}%), singers=${cov.withSingers}/${cov.total} (${cov.singersPct}%), year=${cov.withYear}/${cov.total} (${cov.yearPct}%), complete=${cov.completeCount}/${cov.total} (${cov.completePct}%)`;
}

function mergeFieldsIntoSong(song, fields) {
  if (!song || !fields) return false;
  let changed = false;
  if (!hasText(song.composer) && hasText(fields.composer)) {
    song.composer = fields.composer;
    changed = true;
  }
  if (!hasText(song.singers) && hasText(fields.singers)) {
    song.singers = fields.singers;
    changed = true;
  }
  if (!hasText(song.artist) && hasText(fields.artist || fields.singers)) {
    song.artist = fields.artist || fields.singers;
    changed = true;
  }
  if (parseYear(song.year) === null && parseYear(fields.year) !== null) {
    song.year = parseYear(fields.year);
    changed = true;
  }
  if (!hasText(song.album) && hasText(fields.album)) {
    song.album = fields.album;
    changed = true;
  }
  if (!hasText(song.language) && hasText(fields.language)) {
    song.language = fields.language;
    changed = true;
  }
  return changed;
}

/** Synchronously apply any valid 7-day cached metadata to pool songs. */
export function applyCachedEnrichment(pool = [], { now = Date.now() } = {}) {
  let cacheHits = 0;
  for (const song of pool || []) {
    if (!song?.id) continue;
    const entry = enrichCache.get(song.id);
    if (!entry) continue;
    if (entry.expiresAt <= now) {
      enrichCache.delete(song.id);
      continue;
    }
    cacheHits += 1;
    mergeFieldsIntoSong(song, entry.fields);
  }
  return cacheHits;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Enrich up to `maxPerRequest` (capped at 10) pool songs missing composer/singers/year
 * using `provider.getSong(id)` with rate limiting and 7-day caching.
 */
export async function enrichPoolMetadata({
  pool = [],
  provider = null,
  maxPerRequest = MAX_ENRICH_BATCH,
  rateLimitMs = DEFAULT_RATE_LIMIT_MS,
  cacheTtlMs = ENRICH_CACHE_TTL_MS,
  now = Date.now(),
  sleepFn = defaultSleep,
} = {}) {
  const before = measureMetadataCoverage(pool);
  const cacheHits = applyCachedEnrichment(pool, { now });

  if (!provider || typeof provider.getSong !== 'function' || !Array.isArray(pool) || pool.length === 0) {
    return {
      attempted: 0,
      enrichedCount: 0,
      cacheHits,
      before,
      after: measureMetadataCoverage(pool),
    };
  }

  const cap = Math.min(MAX_ENRICH_BATCH, Math.max(0, Number(maxPerRequest) || MAX_ENRICH_BATCH));
  const targets = [];
  for (const song of pool) {
    if (targets.length >= cap) break;
    if (!needsEnrichment(song)) continue;
    const cached = enrichCache.get(song.id);
    if (cached && cached.expiresAt > now) continue;
    if (inFlight.has(song.id)) continue;
    targets.push(song);
  }

  let attempted = 0;
  let enrichedCount = 0;

  for (let i = 0; i < targets.length; i += 1) {
    const song = targets[i];
    inFlight.add(song.id);
    attempted += 1;
    try {
      const detail = await provider.getSong(song.id);
      const fields = {
        composer: detail?.composer || '',
        singers: detail?.singers || '',
        artist: detail?.artist || detail?.singers || '',
        year: parseYear(detail?.year),
        album: detail?.album || '',
        language: detail?.language || '',
      };
      enrichCache.set(song.id, {
        fields,
        expiresAt: (typeof now === 'number' ? now : Date.now()) + cacheTtlMs,
      });
      if (mergeFieldsIntoSong(song, fields)) {
        enrichedCount += 1;
      }
    } catch {
      // Non-fatal: leave song as-is and continue batch
    } finally {
      inFlight.delete(song.id);
    }

    if (rateLimitMs > 0 && i < targets.length - 1) {
      await sleepFn(rateLimitMs);
    }
  }

  const after = measureMetadataCoverage(pool);
  return { attempted, enrichedCount, cacheHits, before, after };
}

/**
 * Fire-and-forget wrapper so queue responses never block on metadata enrichment.
 */
export function schedulePoolEnrichment(opts = {}) {
  const p = enrichPoolMetadata(opts).catch(() => null);
  lastBackgroundPromise = p;
  return p;
}
