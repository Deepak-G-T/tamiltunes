/**
 * Resumable batch canonical-album resolver across the top 200 unique songs from the home feed + 10 queues.
 * - Resolves in batches of 10 with spacing.
 * - Persists/resumes progress from audit/resolve_batch_cache.json.
 * - Prints status counts, call counts, and runtime; saves audit/album_coverage_v4.txt.
 *
 * Usage: node backend/scripts/resolveBatch.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { musicService } from '../src/services/music/providerManager.js';
import { generateSmartQueue } from '../src/services/recommendation/queueService.js';
import { HOME_SHELF_PRIORITY } from '../src/services/dedupe/songGroups.js';
import {
  resolveCanonicalAlbum,
  verifyAlbumTracksLazy,
  extractFromFilmCue,
  filmNamesMatch,
  resetTrackListCacheForTests,
} from '../src/services/albums/canonicalAlbum.js';
import {
  resolveMissingAlbumIdLazy,
  resetResolvedAlbumCacheForTests,
} from '../src/services/albums/albumBackgroundResolver.js';
import {
  lookupItunesAlbum,
  resetItunesCacheForTests,
} from '../src/services/albums/itunesCrossCheck.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../../audit/album_coverage_v7.txt');
const CACHE_PATH = path.resolve(__dirname, '../../audit/resolve_batch_cache_v7.json');

const MAX_SONGS = 200;
const BATCH_SIZE = 10;
const SPACING_MS = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SEED_IDS = [
  'tt_trending_1',
  'tt_trending_2',
  'tt_trending_3',
  'tt_trending_4',
  'tt_trending_5',
  'saavn_ahQg3u9E',
  'saavn_IJ3C0q7f',
  'saavn__GIuQbB_',
  'saavn_x2z_VPDG',
  'saavn_9e4p_Byj',
];

function loadCache() {
  try {
    if (fs.existsSync(CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch { /* ignore bad cache */ }
  return {};
}

function saveCache(cache) {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8');
}

async function run() {
  const startedAt = Date.now();
  resetTrackListCacheForTests();
  resetResolvedAlbumCacheForTests();
  resetItunesCacheForTests();

  const lines = [];
  const log = (line = '') => {
    lines.push(line);
    console.log(line);
  };

  log('TamilTune Batch Canonical Album Coverage Report v7');
  log(`Generated: ${new Date().toISOString()}`);
  log('==================================================');
  log('');

  // 1. Collect up to 200 unique songs from home feed + 10 queues
  const songMap = new Map();
  let homeCount = 0;

  try {
    const feed = await musicService.getHomeFeed();
    for (const key of HOME_SHELF_PRIORITY) {
      for (const s of Array.isArray(feed?.[key]) ? feed[key] : []) {
        if (s?.id && !songMap.has(s.id) && songMap.size < MAX_SONGS) {
          songMap.set(s.id, s);
          homeCount += 1;
        }
      }
    }
  } catch (err) {
    log(`HOME FEED ERROR: ${err.message}`);
  }

  let queueAdded = 0;
  for (const seedId of SEED_IDS) {
    if (songMap.size >= MAX_SONGS) break;
    try {
      const res = await generateSmartQueue({
        seedId,
        limit: 30,
        algo: 'v2',
        provider: musicService,
        database: null,
        nodeEnv: 'production',
      });
      for (const s of res?.items || []) {
        if (s?.id && !songMap.has(s.id) && songMap.size < MAX_SONGS) {
          songMap.set(s.id, s);
          queueAdded += 1;
        }
      }
    } catch (err) {
      log(`QUEUE [${seedId}] ERROR: ${err.message}`);
    }
  }

  const songs = [...songMap.values()];
  log(`Collected ${songs.length} unique songs (cap=${MAX_SONGS}, home=${homeCount}, queues=${queueAdded})`);

  // 2. Resume from cache
  const cache = loadCache();
  let cacheResumed = 0;
  let providerGetSongCalls = 0;
  let providerGetAlbumCalls = 0;
  let itunesHttpCalls = 0;
  let itunesCacheHits = 0;

  const countingProvider = {
    async getSong(songId) {
      providerGetSongCalls += 1;
      return musicService.getSong(songId).catch(() => null);
    },
    async getAlbum(albumId) {
      providerGetAlbumCalls += 1;
      return musicService.getAlbum(albumId).catch(() => null);
    },
  };

  const countingFetch = async (url, init) => {
    itunesHttpCalls += 1;
    return globalThis.fetch(url, init);
  };

  const results = [];
  const counts = { verified: 0, verified_film: 0, unverified: 0, single: 0, conflict: 0 };

  for (let i = 0; i < songs.length; i += BATCH_SIZE) {
    const batch = songs.slice(i, i + BATCH_SIZE);
    let madeUpstream = false;

    for (const song of batch) {
      if (cache[song.id]) {
        cacheResumed += 1;
        const cachedRes = cache[song.id];
        counts[cachedRes.status] = (counts[cachedRes.status] || 0) + 1;
        results.push({ song, resolved: cachedRes });
        continue;
      }

      madeUpstream = true;
      let effectiveAlbumId = song.albumId ? String(song.albumId) : null;
      if (!effectiveAlbumId) {
        const lookup = await resolveMissingAlbumIdLazy(song, {
          provider: countingProvider,
          rateLimitMs: SPACING_MS,
          now: Date.now(),
        });
        effectiveAlbumId = lookup.albumId;
      }

      const effectiveSong = effectiveAlbumId ? { ...song, albumId: effectiveAlbumId } : song;
      const candidates = effectiveAlbumId
        ? [{
            albumId: effectiveAlbumId,
            albumName: effectiveSong.album || '',
            year: effectiveSong.year,
            label: effectiveSong.label,
            language: effectiveSong.language,
            image: effectiveSong.image,
          }]
        : [];

      let verifiedCands = candidates;
      if (candidates.length > 0) {
        const vRes = await verifyAlbumTracksLazy({
          albums: candidates,
          provider: countingProvider,
          maxPerBatch: 1,
          rateLimitMs: SPACING_MS,
          now: Date.now(),
        });
        verifiedCands = vRes.verified.length > 0 ? vRes.verified : candidates;
      }

      const itunesMatch = await lookupItunesAlbum(effectiveSong, {
        fetchFn: countingFetch,
        now: Date.now(),
        timeoutMs: 4000,
      }).catch(() => ({ matched: false, cached: false }));
      if (itunesMatch?.cached) itunesCacheHits += 1;

      const resolved = resolveCanonicalAlbum(effectiveSong, verifiedCands, {
        itunesMatch,
        logger: { info: () => {} },
      });

      const compact = {
        status: resolved.status || 'unverified',
        albumId: resolved.albumId || null,
        filmName: resolved.filmName || resolved.albumName || null,
        year: resolved.year || null,
        agreementSources: resolved.agreementSources || [],
        trackListPassed: Boolean(resolved.trackListPassed),
        fromCue: extractFromFilmCue(effectiveSong.title || '') || null,
        cueMismatch: Boolean(
          (resolved.status === 'verified' || resolved.status === 'verified_film') &&
          extractFromFilmCue(effectiveSong.title || '') &&
          resolved.filmName &&
          !filmNamesMatch(extractFromFilmCue(effectiveSong.title || ''), resolved.filmName)
        ),
      };
      cache[song.id] = compact;
      counts[compact.status] = (counts[compact.status] || 0) + 1;
      results.push({ song: effectiveSong, resolved: compact });
    }

    saveCache(cache);
    if (madeUpstream && i + BATCH_SIZE < songs.length) {
      await sleep(SPACING_MS);
    }
  }

  const runtimeMs = Date.now() - startedAt;
  const total = results.length || 1;
  const pct = (n) => `${n} (${((n / total) * 100).toFixed(1)}%)`;

  log(`Cache resumed: ${cacheResumed}/${songs.length}`);
  log(`Runtime: ${(runtimeMs / 1000).toFixed(2)}s (${runtimeMs} ms)`);
  log('');

  log('STATUS COUNTS');
  log('-------------');
  log(`total:         ${results.length}`);
  log(`verified:      ${pct(counts.verified)}`);
  log(`verified_film: ${pct(counts.verified_film)}`);
  log(`unverified:    ${pct(counts.unverified)}`);
  log(`single:        ${pct(counts.single)}`);
  log(`conflict:      ${pct(counts.conflict)}`);
  log('');

  log('UPSTREAM CALL COUNTS');
  log('--------------------');
  log(`Provider getSong calls:  ${providerGetSongCalls}`);
  log(`Provider getAlbum calls: ${providerGetAlbumCalls}`);
  log(`iTunes HTTP calls:       ${itunesHttpCalls} (cache hits: ${itunesCacheHits})`);
  log('');

  const verifiedList = results.filter((r) => r.resolved.status === 'verified' || r.resolved.status === 'verified_film');
  log(`VERIFIED SONGS (${verifiedList.length})`);
  log('-------------------------------------------');
  verifiedList.forEach((entry, idx) => {
    const { song, resolved } = entry;
    log(
      `${idx + 1}. [${song.id}] "${song.title}" -> status=${resolved.status} display="${resolved.filmName}" (${resolved.year || 'no-year'}) | agreed=[${resolved.agreementSources.join(', ')}] | trackListPassed=${resolved.trackListPassed}`
    );
  });

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nSaved report to ${OUT_PATH}`);
}

run().catch((err) => {
  console.error('resolveBatch failed:', err);
  process.exit(1);
});
