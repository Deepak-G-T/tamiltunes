/**
 * Duplicate-group & canonical-album status audit for Home feed and 5 seed queues.
 * Outputs a readable summary to stdout and audit/dup_report.txt.
 *
 * Usage: node backend/scripts/dupReport.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { musicService } from '../src/services/music/providerManager.js';
import { generateSmartQueue } from '../src/services/recommendation/queueService.js';
import {
  collapseSongGroups,
  HOME_SHELF_PRIORITY,
} from '../src/services/dedupe/songGroups.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../../audit/dup_report.txt');

const SEED_IDS = [
  'tt_trending_1',
  'saavn_ahQg3u9E',
  'saavn_IJ3C0q7f',
  'saavn__GIuQbB_',
  'saavn_x2z_VPDG',
];

function statusBreakdown(songs = []) {
  const counts = { verified: 0, unverified: 0, single: 0, conflict: 0, other: 0 };
  for (const s of songs) {
    const st = s?.albumStatus || 'unverified';
    if (st in counts) counts[st] += 1;
    else counts.other += 1;
  }
  const total = songs.length || 1;
  const pct = (n) => `${n} (${((n / total) * 100).toFixed(1)}%)`;
  return `total=${songs.length} verified=${pct(counts.verified)} unverified=${pct(counts.unverified)} single=${pct(counts.single)} conflict=${pct(counts.conflict)}`;
}

function dupStats(songs = []) {
  const groups = collapseSongGroups(songs);
  const dupGroups = groups.filter((g) => g.members.length > 1).length;
  return { total: songs.length, uniqueGroups: groups.length, dupGroups };
}

async function run() {
  const lines = [];
  const log = (line = '') => {
    lines.push(line);
    console.log(line);
  };

  log(`TamilTune Duplicate & Album Status Report`);
  log(`Generated: ${new Date().toISOString()}`);
  log(`==========================================`);
  log('');

  let feed = null;
  try {
    feed = await musicService.getHomeFeed();
  } catch (err) {
    log(`HOME FEED: UNTESTED (provider error: ${err.message})`);
  }

  if (feed) {
    const allShelfSongs = [];
    for (const key of HOME_SHELF_PRIORITY) {
      const list = Array.isArray(feed[key]) ? feed[key] : [];
      allShelfSongs.push(...list);
    }
    const liveCount = allShelfSongs.filter((s) => !String(s?.id || '').startsWith('tt_')).length;
    if (liveCount === 0) {
      log(`HOME FEED: curated-only (${allShelfSongs.length} songs; live provider returned 0 songs)`);
    } else {
      log(`HOME FEED: live + curated (${allShelfSongs.length} songs across ${HOME_SHELF_PRIORITY.length} shelves)`);
    }
    const after = dupStats(allShelfSongs);
    log(`  After dedupe: ${after.total} songs, ${after.uniqueGroups} unique groups, ${after.dupGroups} duplicate groups`);
    log(`  Album status: ${statusBreakdown(allShelfSongs)}`);
    log('');
  }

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
      if (!res.seedFound) {
        log(`QUEUE [${seedId}]: UNTESTED (seed not found from provider)`);
        continue;
      }
      const after = dupStats(res.items);
      log(`QUEUE [${seedId}]: seedFound=true algo=${res.algo} poolSize=${res.stats?.poolSize ?? 'n/a'}`);
      log(`  After dedupe: ${after.total} songs, ${after.uniqueGroups} unique groups, ${after.dupGroups} duplicate groups`);
      log(`  Album status: ${statusBreakdown(res.items)}`);
    } catch (err) {
      log(`QUEUE [${seedId}]: UNTESTED (error: ${err.message})`);
    }
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nSaved report to ${OUT_PATH}`);
}

run().catch((err) => {
  console.error('dupReport failed:', err);
  process.exit(1);
});
