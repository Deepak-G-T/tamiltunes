import assert from 'node:assert/strict';
import { initDb, closeDb, getPrismaClient, usingPostgres } from '../src/prisma/client.js';
import { createPrismaReportStore } from '../src/services/songReports/store.js';

if (!process.env.DATABASE_URL) {
  console.log('↷ song-reports-postgres: skipped (DATABASE_URL not set)');
  process.exit(0);
}

await initDb();
assert.equal(usingPostgres(), true, 'Expected PostgreSQL connection');

const prisma = getPrismaClient();
const store = createPrismaReportStore(prisma);
const runTag = `pg_ci_${Date.now()}`;
const songId = `saavn_${runTag}`;
let createdId = null;

try {
  const created = await store.create({
    songId,
    providerId: songId,
    songTitle: 'CI Test Song',
    songArtist: 'Anirudh Ravichander',
    userId: null,
    reporterKey: `anon:${runTag}`,
    reason: 'WRONG_SONG',
    diagnostics: { eventCount: 1, events: [{ type: 'playback_started', offsetMs: 0 }] },
  });
  assert.equal(created.duplicate, false);
  assert.ok(created.report?.id);
  createdId = created.report.id;

  const dup = await store.create({
    songId,
    providerId: songId,
    songTitle: 'CI Test Song',
    songArtist: 'Anirudh Ravichander',
    userId: null,
    reporterKey: `anon:${runTag}`,
    reason: 'WRONG_SONG',
    diagnostics: null,
  });
  assert.equal(dup.duplicate, true);

  const fetched = await store.getById(createdId);
  assert.equal(fetched?.songId, songId);

  const listed = await store.list({ search: runTag });
  assert.equal(listed.items.some((r) => r.id === createdId), true);

  const resolved = await store.updateStatus(createdId, { status: 'RESOLVED', adminNote: 'Verified in CI' });
  assert.equal(resolved?.status, 'resolved');
  assert.ok(resolved?.resolvedAt);

  console.log('✓ song-reports-postgres: create, duplicate guard, list, getById, updateStatus, and resolvedAt verified');
} finally {
  if (createdId) {
    await prisma.songReport.deleteMany({ where: { id: createdId } });
  }
  await closeDb();
}
