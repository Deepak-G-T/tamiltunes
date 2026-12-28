#!/usr/bin/env node
/**
 * Safe batch runner to audit and populate TrackFeature records for existing Song rows.
 * Usage:
 *   node scripts/enrich-catalogue.mjs --dry-run --limit=200
 *   node scripts/enrich-catalogue.mjs --limit=200 --provider-lookup
 */
import { db } from '../src/prisma/client.js';
import { musicService } from '../src/services/music/providerManager.js';
import { enrichCatalogueBatch } from '../src/services/discovery/catalogueEnrichment.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const useProviderLookup = args.includes('--provider-lookup');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = Math.max(1, Math.min(2000, Number(limitArg?.split('=')[1]) || 200));

async function lookupFromFreeProvider(song) {
  if (!song?.id) return null;
  if (String(song.id).startsWith('saavn_') || String(song.id).startsWith('itunes_')) {
    const direct = await musicService.getSong(song.id).catch(() => null);
    if (direct) return direct;
  }
  const query = [song.title, song.artist].filter(Boolean).join(' ').trim();
  if (!query) return null;
  const res = await musicService.searchTracks(query, { limit: 3, lang: song.language || 'all' }).catch(() => null);
  const first = (res?.results || res?.songs || [])[0] || null;
  return first;
}

async function main() {
  const songs = await db.song.findMany({ where: { isHidden: false }, take: limit });
  const summary = await enrichCatalogueBatch({
    songs,
    dbClient: db,
    providerLookup: useProviderLookup ? lookupFromFreeProvider : null,
    batchSize: 25,
    onlyMissing: true,
    dryRun,
  });
  console.log(JSON.stringify({
    dryRun,
    useProviderLookup,
    totalTracks: summary.totalTracks,
    beforePopulated: summary.beforePopulated,
    afterPopulated: summary.afterPopulated,
    beforeCoverage: summary.beforeCoverage,
    afterCoverage: summary.afterCoverage,
    enrichedCount: summary.enrichedCount,
    skippedCount: summary.skippedCount,
    errorCount: summary.errorCount,
    missingSummary: summary.missingSummary,
  }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
