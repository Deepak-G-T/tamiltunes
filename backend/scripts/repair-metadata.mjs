/**
 * Safe incremental metadata repair CLI for persisted Song rows.
 * Defaults to --dry-run. Pass --apply to persist high-confidence corrections.
 * Fails explicitly if PostgreSQL is unavailable (never falls back to in-memory store).
 *
 * Usage:
 *   node scripts/repair-metadata.mjs --dry-run --limit=200
 *   node scripts/repair-metadata.mjs --apply --limit=200
 */
import { initDb, db, closeDb, usingPostgres } from '../src/prisma/client.js';
import { musicService } from '../src/services/music/providerManager.js';
import { musicCache } from '../src/services/cacheService.js';
import {
  repairSongMetadataBatch,
  resolveOriginalMetadataForRepair,
} from '../src/services/music/metadataRepair.js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Math.max(1, parseInt(limitArg.split('=')[1], 10) || 200) : 200;

await initDb();
if (!usingPostgres()) {
  console.error('ERROR: PostgreSQL is unavailable. Refusing to run metadata repair against in-memory fallback.');
  await closeDb();
  process.exit(1);
}

try {
  const rows = await db.song.findMany({ take: limit });
  const summary = await repairSongMetadataBatch({
    songs: rows,
    dryRun: !apply,
    db,
    cache: musicCache,
    providerName: musicService.providerName,
    resolveFn: (song) =>
      resolveOriginalMetadataForRepair(song, {
        getSongFn: (id) => musicService.getSong(id, { fresh: true }),
        searchFn: (q) => musicService.searchTracks(q, { type: 'songs', fast: true }),
      }),
  });
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await closeDb();
}
