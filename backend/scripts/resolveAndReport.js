/**
 * Synchronous canonical-album coverage audit (v2) across the real home feed + top 20 of 5 queue seeds.
 * - Uses preserved albumId from jiosaavnProvider (and cached, rate-limited getSong fallback if missing).
 * - Never builds a verified candidate from raw song.album text alone.
 * - Counts provider getSong, provider getAlbum, and iTunes HTTP calls.
 * - Prints status counts, 20 verified songs with agreed sources, any From-cue mismatches, and saves audit/album_coverage_v2.txt.
 *
 * Usage: node backend/scripts/resolveAndReport.js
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
const OUT_PATH = path.resolve(__dirname, '../../audit/album_coverage_v3.txt');

const SEED_IDS = [
  'tt_trending_1',
  'saavn_ahQg3u9E',
  'saavn_IJ3C0q7f',
  'saavn__GIuQbB_',
  'saavn_x2z_VPDG',
];

const BATCH_SIZE = 5;
const RATE_LIMIT_MS = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  resetTrackListCacheForTests();
  resetResolvedAlbumCacheForTests();
  resetItunesCacheForTests();

  const lines = [];
  const log = (line = '') => {
    lines.push(line);
    console.log(line);
  };

  log('TamilTune Canonical Album Coverage Report v3');
  log(`Generated: ${new Date().toISOString()}`);
  log('============================================');
  log('');

  // 1. Collect unique songs from home feed + top 20 of each of the 5 queue seeds
  const songMap = new Map();
  let homeCount = 0;

  try {
    const feed = await musicService.getHomeFeed();
    for (const key of HOME_SHELF_PRIORITY) {
      const list = Array.isArray(feed?.[key]) ? feed[key] : [];
      for (const s of list) {
        if (s?.id && !songMap.has(s.id)) {
          songMap.set(s.id, { song: s, source: `home:${key}` });
          homeCount += 1;
        }
      }
    }
  } catch (err) {
    log(`HOME FEED ERROR: ${err.message}`);
  }

  let queueAdded = 0;
  for (const seedId of SEED_IDS) {
    try {
      const res = await generateSmartQueue({
        seedId,
        limit: 20,
        algo: 'v2',
        provider: musicService,
        database: null,
        nodeEnv: 'production',
      });
      for (const s of res?.items || []) {
        if (s?.id && !songMap.has(s.id)) {
          songMap.set(s.id, { song: s, source: `queue:${seedId}` });
          queueAdded += 1;
        }
      }
    } catch (err) {
      log(`QUEUE [${seedId}] ERROR: ${err.message}`);
    }
  }

  const uniqueEntries = [...songMap.values()];
  const withAlbumIdDirect = uniqueEntries.filter((e) => Boolean(e.song.albumId)).length;
  log(`Collected ${uniqueEntries.length} unique songs (home=${homeCount}, extra_from_5_queues=${queueAdded}, albumId_present_directly=${withAlbumIdDirect})`);
  log('');

  // 2. Wrap provider calls & iTunes fetch to count exact upstream calls
  let providerGetSongCalls = 0;
  let providerGetSongErrors = 0;
  let providerGetAlbumCalls = 0;
  let providerGetAlbumErrors = 0;
  let itunesHttpCalls = 0;
  let itunesCacheHits = 0;
  let itunesHttpErrors = 0;

  const countingProvider = {
    async getSong(songId) {
      providerGetSongCalls += 1;
      try {
        return await musicService.getSong(songId);
      } catch {
        providerGetSongErrors += 1;
        return null;
      }
    },
    async getAlbum(albumId) {
      providerGetAlbumCalls += 1;
      try {
        return await musicService.getAlbum(albumId);
      } catch {
        providerGetAlbumErrors += 1;
        return null;
      }
    },
  };

  const countingFetch = async (url, init) => {
    itunesHttpCalls += 1;
    try {
      return await globalThis.fetch(url, init);
    } catch (err) {
      itunesHttpErrors += 1;
      throw err;
    }
  };

  // 3. Resolve synchronously in small rate-limited batches
  const results = [];
  const counts = { verified: 0, verified_film: 0, unverified: 0, single: 0, conflict: 0 };

  for (let i = 0; i < uniqueEntries.length; i += BATCH_SIZE) {
    const batch = uniqueEntries.slice(i, i + BATCH_SIZE);
    for (const { song, source } of batch) {
      let effectiveAlbumId = song.albumId ? String(song.albumId) : null;
      if (!effectiveAlbumId) {
        const lookup = await resolveMissingAlbumIdLazy(song, {
          provider: countingProvider,
          rateLimitMs: RATE_LIMIT_MS,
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
          rateLimitMs: RATE_LIMIT_MS,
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

      const status = resolved.status || 'unverified';
      counts[status] = (counts[status] || 0) + 1;

      const fromCue = extractFromFilmCue(effectiveSong.title || '');
      const cueMismatch = Boolean(
        status === 'verified' &&
        fromCue &&
        resolved.filmName &&
        !filmNamesMatch(fromCue, resolved.filmName)
      );

      results.push({
        song: effectiveSong,
        source,
        resolved,
        itunesMatch,
        fromCue,
        cueMismatch,
      });
    }
    if (i + BATCH_SIZE < uniqueEntries.length) {
      await sleep(RATE_LIMIT_MS);
    }
  }

  const total = results.length || 1;
  const pct = (n) => `${n} (${((n / total) * 100).toFixed(1)}%)`;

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
  log(`Provider getSong calls:  ${providerGetSongCalls} (errors: ${providerGetSongErrors})`);
  log(`Provider getAlbum calls: ${providerGetAlbumCalls} (errors: ${providerGetAlbumErrors})`);
  log(`iTunes HTTP calls:       ${itunesHttpCalls} (cache hits: ${itunesCacheHits}, errors: ${itunesHttpErrors})`);
  log('');

  const verifiedList = results.filter((r) => r.resolved.status === 'verified' || r.resolved.status === 'verified_film');
  log(`ALL VERIFIED SONGS (${verifiedList.length})`);
  log('-------------------------------------------');
  verifiedList.forEach((entry, idx) => {
    const { song, resolved } = entry;
    log(
      `${idx + 1}. [${song.id}] "${song.title}" -> status=${resolved.status} display="${resolved.filmName || resolved.albumName}" (${resolved.year || 'no-year'}) | albumId=${resolved.albumId || 'none'} | agreed=[${(resolved.agreementSources || []).join(', ')}] | trackListPassed=${Boolean(resolved.trackListPassed)}`
    );
  });
  log('');

  const mismatches = results.filter((r) => r.cueMismatch);
  log(`VERIFIED SONGS DIFFERING FROM "FROM" CUE (${mismatches.length})`);
  log('----------------------------------------------');
  if (mismatches.length === 0) {
    log('None (0 mismatches).');
  } else {
    mismatches.forEach((entry, idx) => {
      log(
        `${idx + 1}. [${entry.song.id}] "${entry.song.title}" | fromCue="${entry.fromCue}" vs verified="${entry.resolved.filmName}" (${entry.resolved.year || 'no-year'})`
      );
    });
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nSaved report to ${OUT_PATH}`);
}

run().catch((err) => {
  console.error('resolveAndReport v2 failed:', err);
  process.exit(1);
});
