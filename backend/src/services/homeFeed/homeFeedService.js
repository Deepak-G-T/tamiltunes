/**
 * Assembles the automatic Home page: candidate pools from the music provider and PostgreSQL,
 * real trending & new-release scoring, personalized ranking, IST daily/weekly rotation,
 * bounded concurrency, retry with backoff, stale-while-revalidate, and last-known-good fallback.
 */
import { NO_REPEAT } from '../noRepeat/config.js';
import { getBlocksStore } from '../noRepeat/blocksStore.js';
import { musicService, isIncompleteForRecommendation, isSpamTrack } from '../music/providerManager.js';
import { CURATED_ARTISTS } from '../music/localAudioProvider.js';
import { musicCache } from '../cacheService.js';
import { getSignalsStore } from '../related/signalsStore.js';
import { getTasteStore } from '../taste/store.js';
import { DEFAULT_LANGUAGES, languageIds } from '../taste/options.js';
import { getHomeSignals } from './signals.js';
import { assembleHome, MIN_ITEMS, ROTATION_PLAYS } from './assemble.js';
import { dayKey, istDayKey, istWeekKey, intervalBucketKey } from './seed.js';
import { videoLookup } from '../music/videoLookup.js';
import { REFRESH_INTERVALS, PROVIDER_RESILIENCE } from './config.js';
import {
  scoreTrending,
  rankNewReleases,
  buildUserProfile,
  rankPersonalized,
  pickRediscoverFavourites,
  pickHiddenGems,
  pickBecauseYouListenedTo,
} from './recommender.js';

export const VIDEO_SHELF_MIN = 4;
const withVideos = (list) => videoLookup.attach(list || []).filter((s) => s?.videoId);

export const FEED_TTL_MS = REFRESH_INTERVALS.feedResponseTtlMs;
const TAB_MAX = 30;
const cache = new Map(); // cacheKey -> { at, value, userId }
const lastKnownGood = new Map(); // userScope -> { at, value }
const inflightHome = new Map();
const inflightPoolSearch = new Map();

export const TAB_TITLES = {
  trending: 'Trending Now',
  new: 'New Tamil Releases',
  melodies: 'Heartfelt Melodies & Love Songs',
  gana: 'Tamil Gana Hits',
  nineties: '90s and 2000s Classics',
  twoThousands: '2000s Hits',
  folk: 'Folk & Kuthu Beats',
  love: 'Tamil Love Songs',
  instrumental: 'Instrumental',
  videos: 'Video Songs',
};

const QUERIES = {
  trending: ['tamil trending songs', 'anirudh latest hits tamil'],
  new: ['new tamil songs', 'latest tamil movie songs'],
  nineties: ['90s tamil melody hits', 'ilaiyaraaja 90s songs', 'ar rahman 90s tamil'],
  twoThousands: ['2000s tamil hits', 'harris jayaraj 2000s', 'yuvan shankar raja 2000s'],
  melodies: ['tamil melody songs', 'sid sriram tamil'],
  gana: ['tamil gaana songs', 'tamil mass songs'],
  folk: ['tamil folk songs', 'tamil kuthu songs'],
  love: ['tamil love songs'],
  instrumental: ['tamil instrumental'],
};

const yearOf = (s) => Number.parseInt(s?.year, 10);
const inYears = (from, to) => (s) => { const y = yearOf(s); return Number.isFinite(y) && y >= from && y <= to; };

/** Simple bounded-concurrency runner (zero external deps). */
async function mapBounded(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetryAndTimeout(fn) {
  let lastErr;
  for (let attempt = 0; attempt <= PROVIDER_RESILIENCE.maxRetries; attempt++) {
    try {
      const timer = new Promise((_, rej) => setTimeout(() => rej(new Error('Provider timeout')), PROVIDER_RESILIENCE.requestTimeoutMs));
      return await Promise.race([fn(), timer]);
    } catch (err) {
      lastErr = err;
      const status = err?.status || err?.response?.status;
      if (attempt < PROVIDER_RESILIENCE.maxRetries && (status === 429 || !status || status >= 500)) {
        await sleep(PROVIDER_RESILIENCE.backoffBaseMs * Math.pow(2, attempt));
        continue;
      }
      break;
    }
  }
  throw lastErr;
}

async function search(query, ttlSec = 600) {
  const key = `homepool:${musicService.providerName}:${query}`;
  const hit = musicCache.get(key);
  if (hit) return hit;
  if (inflightPoolSearch.has(key)) return inflightPoolSearch.get(key);
  const p = (async () => {
    try {
      const provider = musicService.activeProvider;
      const songs = await withRetryAndTimeout(() => provider.searchSongs?.(query, 15)).catch(() => []);
      const safe = Array.isArray(songs) ? songs.filter((s) => !isSpamTrack(s)) : [];
      if (safe.length) musicCache.set(key, safe, ttlSec);
      return safe;
    } finally {
      inflightPoolSearch.delete(key);
    }
  })();
  inflightPoolSearch.set(key, p);
  return p;
}

const playable = (list) => (list || []).filter((s) => s?.id && s.title && s.streamUrl && !isIncompleteForRecommendation(s));

async function poolFor(name, feed, extra = true, ttlSec = 600) {
  const base = playable(feed?.[name === 'new' ? 'latest' : name]);
  const needsExtra = extra && base.length < 12;
  const more = needsExtra
    ? (await mapBounded(QUERIES[name] || [], PROVIDER_RESILIENCE.maxConcurrency, (q) => search(q, ttlSec))).flat()
    : [];
  return playable([...base, ...more]);
}

async function resolveExclude(ids, pools) {
  if (!ids.length) return [];
  const byId = new Map();
  for (const list of Object.values(pools)) for (const s of list || []) if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
  const found = ids.map((id) => byId.get(id)).filter(Boolean);
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) {
    const rows = await getSignalsStore().songsByIds(missing).catch(() => []);
    for (const r of rows) found.push({ id: r.id, title: r.title, artist: r.artist, singers: (r.singers || []).join(', ') || r.artist, album: r.album ?? r.movie ?? null });
    const known = new Set(found.map((s) => s.id));
    for (const id of missing) if (!known.has(id)) found.push({ id, title: '', artist: '' });
  }
  return found;
}

export const MAX_MIXES = 3;
const SEEDS_WANTED = MAX_MIXES * 2;

export function mixSeeds({ played = [], taste = null, hints = [] } = {}) {
  const out = [...new Set((played || []).filter(Boolean))].slice(0, SEEDS_WANTED);
  const add = (name) => { if (name && out.length < SEEDS_WANTED && !out.some((n) => n.toLowerCase() === String(name).toLowerCase())) out.push(name); };
  const a = taste?.artists || []; const c = taste?.composers || [];
  for (let i = 0; i < Math.max(a.length, c.length); i++) { add(a[i]); add(c[i]); }
  for (const h of hints || []) add(h);
  return out;
}

const ERA_SHELF = { '90s': ['nineties', 'classics-90s-2000s'], '2000s': ['aughts', 'classics-90s-2000s'], '2020s': ['new'] };

export function eraPlan(plan, eras = []) {
  const wanted = (eras || []).flatMap((e) => ERA_SHELF[e] || []);
  if (!wanted.length) return plan;
  const moved = plan.filter((spec) => wanted.includes(spec.id));
  const rest = plan.filter((spec) => !wanted.includes(spec.id));
  const at = rest.findIndex((spec) => spec.id === 'trending');
  if (at < 0 || !moved.length) return plan;
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

export const MAX_AVOID = 80;

export function planMixes(artists) {
  const names = [...new Set((artists || []).filter(Boolean))];
  const mixes = [];
  for (let i = 0; i < names.length && mixes.length < MAX_MIXES; i += 2) {
    const pair = names.slice(i, i + 2);
    mixes.push({
      id: `daily-mix-${mixes.length + 1}`,
      title: `Daily Mix ${mixes.length + 1}`,
      subtitle: `${pair.join(', ')} and more`,
      artists: pair,
    });
  }
  return mixes;
}

/** Editorial playlist descriptors for Recommended Playlists when DB has few public playlists. */
function buildEditorialPlaylists(publicLists = []) {
  const editorial = [
    { id: 'editorial-trending-tamil', name: 'Trending Tamil Today', description: 'Top Tamil tracks gaining plays right now', searchQuery: 'tamil trending songs', kind: 'editorial' },
    { id: 'editorial-melody-nights', name: 'Late Night Tamil Melodies', description: 'Soulful acoustic & romantic Tamil favourites', searchQuery: 'tamil melody songs', kind: 'editorial' },
    { id: 'editorial-90s-gold', name: '90s & 2000s Kollywood Gold', description: 'Ilaiyaraaja, A.R. Rahman, Harris Jayaraj & Yuvan classics', searchQuery: '90s tamil hits', kind: 'editorial' },
    { id: 'editorial-gaana-party', name: 'Tamil Gaana & Mass Beats', description: 'High-energy theatre & kuthu bangers', searchQuery: 'tamil gaana songs', kind: 'editorial' },
  ];
  return [...publicLists, ...editorial].slice(0, 8);
}

/** Invalidates cached Home responses for a specific user after meaningful listening/favorite/playlist activity. */
export function invalidateUserHomeCache(userId) {
  if (!userId) return 0;
  let removed = 0;
  for (const [k, entry] of cache.entries()) {
    if (entry.userId === userId) {
      cache.delete(k);
      removed++;
    }
  }
  return removed;
}

async function computeHome({ userId = null, exclude = [], tab = null, now = Date.now(), visit = null, avoid = [], hintArtists = [], hintLanguages = [] } = {}) {
  const ex = [...new Set(exclude)].slice(0, 60).sort();
  const av = [...new Set(avoid)].slice(0, MAX_AVOID);
  const hints = [...new Set(hintArtists)].slice(0, 6);
  const validLangSet = new Set(languageIds());
  const cleanHintLangs = [...new Set((hintLanguages || []).map((l) => String(l).toLowerCase().trim()).filter((l) => validLangSet.has(l)))];
  const taste = userId ? await getTasteStore().get(userId).catch(() => null) : null;
  const allowedLanguages = (taste?.languages?.length ? taste.languages : cleanHintLangs.length ? cleanHintLangs : DEFAULT_LANGUAGES).slice().sort();

  const istDay = istDayKey(now);
  const istWeek = istWeekKey(now);
  const trendBucket = intervalBucketKey(now, REFRESH_INTERVALS.trendingMs);
  const newBucket = intervalBucketKey(now, REFRESH_INTERVALS.newReleasesMs);
  const persBucket = intervalBucketKey(now, REFRESH_INTERVALS.personalizedMs);

  const signals = getHomeSignals();
  const sinceMs = new Date(now - NO_REPEAT.homeSkipPlayedHours * 3600e3);

  const [feed, weekPlays, recentHistory, blocked, trendSnap, profileSignals, publicLists] = await Promise.all([
    withRetryAndTimeout(() => musicService.getHomeFeed(allowedLanguages)),
    userId ? signals.weekPlays(userId, now).catch(() => new Map()) : Promise.resolve(new Map()),
    userId ? getSignalsStore().playHistory(userId, { since: sinceMs, limit: 300 }).catch(() => []) : Promise.resolve([]),
    userId ? getBlocksStore().list(userId).catch(() => []) : Promise.resolve([]),
    signals.trendingSnapshot ? signals.trendingSnapshot(now).catch(() => ({ events: [], favoritesCount: new Map(), playlistAddsCount: new Map() })) : Promise.resolve({ events: [], favoritesCount: new Map(), playlistAddsCount: new Map() }),
    userId && signals.userProfileSignals ? signals.userProfileSignals(userId, now).catch(() => ({ history: [], favorites: [], playEvents: [], playlists: [] })) : Promise.resolve({ history: [], favorites: [], playEvents: [], playlists: [] }),
    signals.publicPlaylists ? signals.publicPlaylists(6).catch(() => []) : Promise.resolve([]),
  ]);

  const recentPlayed = recentHistory.map((p) => p.song).filter(Boolean);
  const seed = `${userId || 'guest'}:${istDay}${visit ? `:${visit}` : ''}`;
  let plan;
  let pools;

  if (tab === 'videos') {
    const all = (await mapBounded(['trending', 'new', 'melodies', 'nineties', 'twoThousands', 'gana', 'love', 'folk'], PROVIDER_RESILIENCE.maxConcurrency, (n) => poolFor(n, feed).catch(() => []))).flat();
    const pool = withVideos(all);
    pools = { videos: pool };
    plan = [{ id: 'videos', title: TAB_TITLES.videos, display: 'video', pool, min: 1, max: TAB_MAX, caps: false }];
  } else if (tab && TAB_TITLES[tab]) {
    const pool = await poolFor(tab, feed).catch(() => []);
    pools = { [tab]: pool };
    plan = [{ id: tab, title: TAB_TITLES[tab], pool, min: 1, max: TAB_MAX, caps: false }];
  } else {
    const [trendingRaw, newRaw, ninetiesPool, aughtsPool, lovePool, ganaPool, recent, topArtists, trendingNow] = await Promise.all([
      poolFor('trending', feed, true, Math.round(REFRESH_INTERVALS.trendingMs / 1000)).catch(() => []),
      poolFor('new', feed, true, Math.round(REFRESH_INTERVALS.newReleasesMs / 1000)).catch(() => []),
      poolFor('nineties', feed).catch(() => []),
      poolFor('twoThousands', feed).catch(() => []),
      poolFor('love', feed).catch(() => []),
      poolFor('gana', feed).catch(() => []),
      userId ? signals.recentSongs(userId, 30).catch(() => []) : Promise.resolve([]),
      userId ? signals.topArtists(userId, MAX_MIXES * 2, now).catch(() => []) : Promise.resolve([]),
      signals.globalTrending(30, now).catch(() => []),
    ]);

    const trendingPool = scoreTrending(
      playable([...trendingNow.map((t) => t.song), ...trendingRaw]),
      trendSnap.events,
      { favoritesCount: trendSnap.favoritesCount, playlistAddsCount: trendSnap.playlistAddsCount, now }
    );
    const newPool = rankNewReleases(newRaw, now);
    const userProfile = buildUserProfile({ ...profileSignals, taste, now });

    const favourites = mixSeeds({ played: topArtists, taste, hints });
    const mixes = planMixes(favourites);
    const mixQuerySuffix = allowedLanguages.length === 1 && allowedLanguages[0] === 'tamil' ? 'tamil songs' : 'songs';
    const mixPools = await mapBounded(mixes, PROVIDER_RESILIENCE.maxConcurrency, async (m) => {
      const raw = (await Promise.all(m.artists.flatMap((a) => [search(`${a} ${mixQuerySuffix}`), search(`${a} hits`)]))).flat();
      return playable(raw).filter((s) => !weekPlays.has(s.id));
    });

    const candidateUniverse = playable([...trendingPool, ...newPool, ...lovePool, ...ganaPool, ...ninetiesPool, ...aughtsPool, ...mixPools.flat()]);
    const trendingSet = new Set(trendingPool.slice(0, 20).map((s) => s.id));
    const newSet = new Set(newPool.slice(0, 20).map((s) => s.id));

    const personalizedPool = rankPersonalized(candidateUniverse, userProfile, { trendingSet, newReleaseSet: newSet, now });
    const discoverWeeklyPool = rankPersonalized(
      candidateUniverse.filter((s) => !weekPlays.has(s.id)),
      userProfile,
      { trendingSet, newReleaseSet: newSet, now }
    );
    const hiddenGemsPool = pickHiddenGems(candidateUniverse, userProfile, trendingSet);
    const rediscoverPool = pickRediscoverFavourites(profileSignals.favorites, userProfile, now);
    const becauseSection = pickBecauseYouListenedTo(recent.length ? recent : recentPlayed, candidateUniverse);
    const classicsPool = playable([...ninetiesPool.filter(inYears(1990, 1999)), ...aughtsPool.filter(inYears(2000, 2009))]);
    const recPlaylists = buildEditorialPlaylists(publicLists);

    pools = {
      continue: recent,
      'recently-played': recent,
      'made-for-you': personalizedPool,
      'based-on-listening': personalizedPool,
      'discover-weekly': discoverWeeklyPool,
      'because-you-listened': becauseSection.pool,
      ...Object.fromEntries(mixes.map((m, i) => [m.id, mixPools[i]])),
      trending: trendingPool,
      new: newPool,
      love: lovePool,
      gana: ganaPool,
      'classics-90s-2000s': classicsPool,
      'hidden-gems': hiddenGemsPool,
      'rediscover-favourites': rediscoverPool,
    };

    plan = [
      { id: 'continue', title: 'Continue Listening', pool: recent, min: 4, refreshIntervalMs: 0 },
      { id: 'recently-played', title: 'Recently Played', pool: recent, min: 4, refreshIntervalMs: 0 },
      ...(mixes.length
        ? mixes.map((m, i) => ({ id: m.id, title: m.title, subtitle: m.subtitle, pool: mixPools[i], seedSuffix: istDay, refreshIntervalMs: REFRESH_INTERVALS.dailyMixMs }))
        : [{ id: 'made-for-you', title: 'Made for You', pool: personalizedPool, min: 4, seedSuffix: `${persBucket}`, refreshIntervalMs: REFRESH_INTERVALS.personalizedMs }]),
      { id: 'discover-weekly', title: 'Discover Weekly', subtitle: 'Fresh picks rotated weekly in IST', pool: discoverWeeklyPool, min: 6, seedSuffix: istWeek, refreshIntervalMs: REFRESH_INTERVALS.discoverWeeklyMs },
      ...(becauseSection.pool.length >= 4
        ? [{ id: 'because-you-listened', title: becauseSection.title, pool: becauseSection.pool, min: 4, refreshIntervalMs: REFRESH_INTERVALS.personalizedMs }]
        : []),
      ...(userProfile.hasSignals
        ? [{ id: 'based-on-listening', title: 'Based on Your Listening', pool: personalizedPool, min: 4, seedSuffix: `${persBucket}`, refreshIntervalMs: REFRESH_INTERVALS.personalizedMs }]
        : []),
      { id: 'videos', title: 'Video Songs', display: 'video', pool: withVideos(candidateUniverse), min: VIDEO_SHELF_MIN, max: 12 },
      { id: 'trending', title: 'Trending Now', pool: trendingPool, heroFrom: true, seeAllQuery: 'tamil trending songs', seedSuffix: `${trendBucket}`, refreshIntervalMs: REFRESH_INTERVALS.trendingMs },
      { id: 'new', title: 'New Tamil Releases', pool: newPool, seeAllQuery: 'new tamil songs', seedSuffix: `${newBucket}`, refreshIntervalMs: REFRESH_INTERVALS.newReleasesMs },
      { id: 'artists', title: 'Popular Artists', kind: 'artists', pool: CURATED_ARTISTS, refreshIntervalMs: REFRESH_INTERVALS.popularArtistsMs },
      { id: 'albums', title: 'Trending Albums', kind: 'albums', pool: feed.popularAlbums || feed.albums || [], refreshIntervalMs: REFRESH_INTERVALS.trendingAlbumsMs },
      { id: 'love', title: 'Tamil Love Songs', pool: lovePool, seeAllQuery: 'tamil love songs' },
      { id: 'gana', title: 'Tamil Gana Hits', pool: ganaPool, seeAllQuery: 'tamil gaana songs' },
      { id: 'classics-90s-2000s', title: '90s and 2000s Classics', pool: classicsPool, seeAllQuery: '90s tamil hits' },
      { id: 'hidden-gems', title: 'Hidden Gems', pool: hiddenGemsPool, min: 4 },
      { id: 'recommended-playlists', title: 'Recommended Playlists', kind: 'playlists', pool: recPlaylists },
      ...(rediscoverPool.length >= 4
        ? [{ id: 'rediscover-favourites', title: 'Rediscover Old Favourites', pool: rediscoverPool, min: 4 }]
        : []),
    ];
  }

  if (!tab) plan = eraPlan(plan, taste?.eras);
  const excluded = await resolveExclude(ex, pools);
  const penalty = new Map(weekPlays);
  for (const id of av) penalty.set(id, Math.max(penalty.get(id) || 0, ROTATION_PLAYS));
  const result = assembleHome(plan, { exclude: excluded, seed, weekPlays: penalty, hero: !tab, recent: recentPlayed, blocked, exempt: NO_REPEAT.homeShelvesExempt.concat(['continue', 'recently-played']) });
  const metaById = new Map(plan.map((p) => [p.id, p]));
  const sections = result.sections.map((s) => {
    const spec = metaById.get(s.id);
    return {
      ...s,
      updatedAt: new Date(now).toISOString(),
      ...(spec?.refreshIntervalMs !== undefined ? { refreshIntervalMs: spec.refreshIntervalMs } : {}),
      ...(spec?.seeAllQuery ? { seeAllQuery: spec.seeAllQuery } : {}),
    };
  });
  return {
    seed,
    hero: result.hero,
    sections,
    hidden: result.hidden,
    generatedAt: new Date(now).toISOString(),
    refreshSchedule: {
      trendingMs: REFRESH_INTERVALS.trendingMs,
      newReleasesMs: REFRESH_INTERVALS.newReleasesMs,
      popularArtistsMs: REFRESH_INTERVALS.popularArtistsMs,
      trendingAlbumsMs: REFRESH_INTERVALS.trendingAlbumsMs,
      personalizedMs: REFRESH_INTERVALS.personalizedMs,
      dailyMixIstDay: istDay,
      discoverWeeklyIstWeek: istWeek,
    },
  };
}

export async function buildHome(args = {}) {
  const { userId = null, exclude = [], tab = null, now = Date.now(), visit = null, avoid = [], hintArtists = [], hintLanguages = [] } = args;
  const ex = [...new Set(exclude)].slice(0, 60).sort();
  const av = [...new Set(avoid)].slice(0, MAX_AVOID);
  const hints = [...new Set(hintArtists)].slice(0, 6);
  const day = dayKey(now);
  const userScope = `${userId || 'guest'}|${tab || 'all'}`;
  const cacheKey = `${userScope}|${day}|${visit || ''}|${musicService.providerName}|${ex.join(',')}|${av.join(',')}|${hints.join(',')}|${(hintLanguages || []).join(',')}`;

  const hit = cache.get(cacheKey);
  if (hit) {
    const age = now - hit.at;
    if (age < FEED_TTL_MS) return hit.value;
    // Stale-while-revalidate: return stale immediately within grace window and refresh in background
    if (age < REFRESH_INTERVALS.staleGraceMs) {
      if (!inflightHome.has(cacheKey)) {
        const bg = computeHome(args).then((val) => {
          cache.set(cacheKey, { at: Date.now(), value: val, userId });
          lastKnownGood.set(userScope, { at: Date.now(), value: val });
          return val;
        }).catch(() => {}).finally(() => inflightHome.delete(cacheKey));
        inflightHome.set(cacheKey, bg);
      }
      return { ...hit.value, stale: true };
    }
  }

  if (inflightHome.has(cacheKey)) return inflightHome.get(cacheKey);

  const buildPromise = (async () => {
    try {
      const value = await computeHome(args);
      if (cache.size >= PROVIDER_RESILIENCE.maxCacheEntries) cache.delete(cache.keys().next().value);
      cache.set(cacheKey, { at: now, value, userId });
      if (value.sections?.length) lastKnownGood.set(userScope, { at: now, value });
      return value;
    } catch (err) {
      const fallback = lastKnownGood.get(userScope);
      if (fallback) return { ...fallback.value, stale: true, fallback: true };
      throw err;
    } finally {
      inflightHome.delete(cacheKey);
    }
  })();

  inflightHome.set(cacheKey, buildPromise);
  return buildPromise;
}

export const clearHomeCache = () => { cache.clear(); lastKnownGood.clear(); };
export { MIN_ITEMS };
