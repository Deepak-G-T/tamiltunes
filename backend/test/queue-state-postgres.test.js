import assert from 'node:assert/strict';
import { initDb, closeDb, getPrismaClient, usingPostgres } from '../src/prisma/client.js';
import { createPrismaStore } from '../src/services/queueState/store.js';

const targetUrl = process.env.STAGING_TEST_DATABASE_URL || '';
if (!targetUrl) {
  console.log('↷ queue-state-postgres: skipped (STAGING_TEST_DATABASE_URL not set)');
  process.exit(0);
}

const VERIFIED_STAGING_HOST = 'ep-divine-lake-a16l46aq.ap-southeast-1.aws.neon.tech';
const PROD_HOST_PREFIX = 'ep-misty-rain';

// Hard safety guard: never connect to production endpoints or unverified live/prod databases.
let parsedUrl;
let dbName = '';
try {
  parsedUrl = new URL(targetUrl);
  dbName = parsedUrl.pathname.replace(/^\//, '');
} catch {
  console.error('Refusing to run queue-state-postgres: invalid STAGING_TEST_DATABASE_URL');
  process.exit(1);
}
const host = parsedUrl.hostname.toLowerCase();
if (host.startsWith(PROD_HOST_PREFIX)) {
  console.error(`Refusing to run queue-state-postgres against production host "${host}".`);
  process.exit(1);
}
const isVerifiedStagingHost = host === VERIFIED_STAGING_HOST;
if (!isVerifiedStagingHost && (/live|prod/i.test(dbName) || /live|prod/i.test(targetUrl))) {
  console.error(`Refusing to run queue-state-postgres against unverified host "${host}" / db "${dbName}".`);
  process.exit(1);
}
parsedUrl.searchParams.set('connect_timeout', '30');
parsedUrl.searchParams.set('pool_timeout', '30');
process.env.DATABASE_URL = parsedUrl.toString();
await initDb();
assert.equal(usingPostgres(), true, 'Expected isolated PostgreSQL staging connection');

const prisma = getPrismaClient();
const store = createPrismaStore(prisma);
const runTag = `qs_pg_${Date.now()}`;
const email = `${runTag}@example.com`;
let userId = null;

try {
  const user = await prisma.user.create({
    data: { name: 'Queue Context Test', email, password: 'test-only-password' },
  });
  userId = user.id;

  // 1. Persist album context with canonical albumId, shuffle and repeat
  await store.put(userId, {
    items: [{ id: 'tt_trending_2', o: 'r' }, { id: 'tt_folk_2', o: 'c' }],
    currentIndex: 1,
    positionSec: 42,
    shuffle: true,
    repeat: 'all',
    autoplay: true,
    mode: 'context',
    contextType: 'album',
    contextId: 'album_jailer',
    sourceLabel: 'Jailer',
    deviceId: 'staging-dev-1',
  });
  const albumRow = await store.get(userId);
  assert.equal(albumRow?.mode, 'context');
  assert.equal(albumRow?.contextType, 'album');
  assert.equal(albumRow?.contextId, 'album_jailer');
  assert.equal(albumRow?.sourceLabel, 'Jailer');
  assert.equal(albumRow?.shuffle, true);
  assert.equal(albumRow?.repeat, 'all');
  assert.equal(albumRow?.positionSec, 42);
  assert.equal(albumRow?.currentIndex, 1);

  // 2. Older / legacy saved queue record with NULL context_type and context_id
  await store.put(userId, {
    items: [{ id: 'tt_trending_2', o: 'c' }],
    currentIndex: 0,
    positionSec: 0,
    shuffle: false,
    repeat: 'off',
    autoplay: true,
    mode: 'context',
    contextType: null,
    contextId: null,
    sourceLabel: 'Legacy Mix',
    deviceId: 'staging-dev-1',
  });
  const legacyRow = await store.get(userId);
  assert.equal(legacyRow?.contextType, null);
  assert.equal(legacyRow?.contextId, null);
  assert.equal(legacyRow?.sourceLabel, 'Legacy Mix');

  // 3. Invalid contextType is normalized to null
  await store.put(userId, {
    items: [{ id: 'tt_trending_2', o: 'c' }],
    currentIndex: 0,
    positionSec: 0,
    shuffle: false,
    repeat: 'off',
    autoplay: true,
    mode: 'context',
    contextType: 'invalid_type',
    contextId: '   ',
    sourceLabel: 'Sanitized',
    deviceId: 'staging-dev-1',
  });
  const sanitized = await store.get(userId);
  assert.equal(sanitized?.contextType, null);
  assert.equal(sanitized?.contextId, null);

  console.log('✓ queue-state-postgres: album context, legacy null fields, and sanitization verified');
} finally {
  if (userId) {
    await store.remove(userId).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
  }
  await closeDb();
}
