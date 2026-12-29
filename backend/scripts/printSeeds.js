/**
 * Prints top-20 v1 vs v2 queue recommendations (with score & reasons) for a list of seed songs
 * searched against the real provider (no silent fallback to mock data), and saves to audit/seed_report.txt.
 *
 * Usage:
 *   MUSIC_PROVIDER=jiosaavn node backend/scripts/printSeeds.js "Naa Ready - Anirudh" "Munbe Vaa - A.R. Rahman" ...
 *   or pass SEEDS_JSON='[{"title":"...","artist":"..."}]'
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, db } from '../src/prisma/client.js';
import { musicService } from '../src/services/music/providerManager.js';
import { isTamilTrack, buildRetrievalPool, resetPoolCacheForTests } from '../src/services/recommendation/retrieval.js';
import { enrichPoolMetadata, formatCoverage } from '../src/services/recommendation/enrich.js';
import { generateSmartQueue, resetQueueCacheForTests } from '../src/services/recommendation/queueService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPORT_PATH = path.resolve(__dirname, '../../audit/seed_report.txt');

function parseSeedsFromArgs() {
  if (process.env.SEEDS_JSON) {
    const parsed = JSON.parse(process.env.SEEDS_JSON);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  }
  const args = process.argv.slice(2).filter(Boolean);
  return args.map((raw) => {
    const [title, artist = ''] = raw.split(/\s*-\s*|\s*\|\s*/);
    return { title: title.trim(), artist: artist.trim(), query: raw.trim() };
  });
}

function pct(count, total) {
  if (!total) return '0.0%';
  return `${((count / total) * 100).toFixed(1)}%`;
}

function formatTable(items) {
  return items.map((item, idx) => {
    const pos = String(idx + 1).padStart(2, ' ');
    const year = item.year || '-';
    const mood = item.moodTag || 'untagged';
    const score = item.score !== undefined ? item.score : '-';
    const reasons = Array.isArray(item.reasons) ? item.reasons.join('; ') : '';
    return `  ${pos}. ${item.title} | ${item.artist || item.singers || '-'} | ${item.album || '-'} | ${year} | mood=${mood} | score=${score} | reasons=[${reasons}]`;
  }).join('\n');
}

async function main() {
  const seeds = parseSeedsFromArgs();
  if (!seeds.length) {
    console.error('No seeds provided. Pass seed "Title - Artist" arguments or SEEDS_JSON.');
    process.exit(1);
  }

  // Enforce real provider unless explicitly overridden for offline check
  if (!process.env.MUSIC_PROVIDER) {
    musicService.setProvider('jiosaavn');
  }
  if (musicService.activeProviderName === 'mock') {
    console.error('Refusing to run printSeeds.js on mock provider. Set MUSIC_PROVIDER=jiosaavn.');
    process.exit(1);
  }

  await initDb();
  const lines = [];
  let totalUpstreamCalls = 0;

  // 1. Resolve all seed songs from the real provider
  const resolvedSeeds = [];
  for (const s of seeds) {
    const query = s.query || `${s.title} ${s.artist}`.trim();
    let searchRes;
    try {
      searchRes = await musicService.search(query, 'songs');
      totalUpstreamCalls += 1;
    } catch (err) {
      console.error(`Provider unreachable searching "${query}": ${err.message}`);
      process.exit(2);
    }
    const seedSong = (searchRes?.songs || []).filter(isTamilTrack)[0] || null;
    resolvedSeeds.push({ query, seedSong });
  }

  // 2. Build the retrieval pool ONCE with cap 2000 (never evicting seed songs) and snapshot it
  resetPoolCacheForTests();
  const seedSongs = resolvedSeeds.map((r) => r.seedSong).filter(Boolean);
  const protectedSeedIds = new Set(seedSongs.map((s) => s.id));
  const { songs: builtPool, stats: poolBuildStats } = await buildRetrievalPool({
    seed: seedSongs[0] || null,
    db,
    provider: musicService,
    extraPool: seedSongs,
    maxPoolSize: 2000,
    protectedIds: protectedSeedIds,
  });
  totalUpstreamCalls += poolBuildStats.upstreamCalls || 0;
  const enrichResult = await enrichPoolMetadata({
    pool: builtPool,
    provider: musicService,
    maxPerRequest: 10,
  });
  totalUpstreamCalls += enrichResult.attempted || 0;
  const poolSnapshot = builtPool.map((s) => ({ ...s }));

  // 3. Run v1 and v2 against the same frozen snapshot for every seed
  for (const { query, seedSong } of resolvedSeeds) {
    if (!seedSong) {
      lines.push(`\n=== SEED: "${query}" -> NO TAMIL RESULT FOUND ===`);
      continue;
    }

    resetQueueCacheForTests();
    resetPoolCacheForTests();
    const v1 = await generateSmartQueue({
      seedId: seedSong.id,
      seedSong,
      limit: 20,
      explain: true,
      algo: 'v1',
      nodeEnv: 'development',
      provider: null,
      database: db,
      extraPool: poolSnapshot,
    });

    resetQueueCacheForTests();
    resetPoolCacheForTests();
    const v2 = await generateSmartQueue({
      seedId: seedSong.id,
      seedSong,
      limit: 20,
      explain: true,
      algo: 'v2',
      nodeEnv: 'development',
      provider: null,
      database: db,
      extraPool: poolSnapshot,
    });

    lines.push(`\n================================================================================`);
    lines.push(`SEED: ${seedSong.title} | ${seedSong.artist} | id=${seedSong.id} | album=${seedSong.album || '-'} | year=${seedSong.year || '-'}`);
    lines.push(`--- v1 (top ${v1.items.length}) ---`);
    lines.push(formatTable(v1.items));
    lines.push(`--- v2 (top ${v2.items.length}) ---`);
    lines.push(formatTable(v2.items));
  }

  const pool = poolSnapshot;
  const n = pool.length;
  const withComposer = pool.filter((x) => Boolean(x.composer && String(x.composer).trim())).length;
  const withSingers = pool.filter((x) => Boolean((x.singers || x.artist) && String(x.singers || x.artist).trim())).length;
  const withYear = pool.filter((x) => Boolean(x.year)).length;
  const withMood = pool.filter((x) => Boolean(x.moodTag)).length;

  const header = [
    `TamilTune Smart Queue Seed Report`,
    `Provider: ${musicService.activeProviderName}`,
    `Pool size: ${n}`,
    `Evicted from pool: ${poolBuildStats.evictedCount || 0}`,
    formatCoverage('Coverage before enrichment', enrichResult.before),
    formatCoverage('Coverage after enrichment', enrichResult.after),
    `With composer: ${withComposer} (${pct(withComposer, n)})`,
    `With singers: ${withSingers} (${pct(withSingers, n)})`,
    `With year: ${withYear} (${pct(withYear, n)})`,
    `With moodTag: ${withMood} (${pct(withMood, n)})`,
    `Total upstream calls: ${totalUpstreamCalls}`,
  ].join('\n');

  const fullReport = `${header}\n${lines.join('\n')}\n`;
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, fullReport, 'utf8');
  console.log(fullReport);
  console.log(`Saved report to ${REPORT_PATH}`);
}

main().catch((err) => {
  console.error('printSeeds failed:', err.message);
  process.exit(1);
});
