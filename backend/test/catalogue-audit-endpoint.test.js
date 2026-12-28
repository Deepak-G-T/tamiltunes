import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { db } from '../src/prisma/client.js';
import { config } from '../src/config/env.js';
import { isStagingDiagnosticsEnabled } from '../src/services/discovery/catalogueAudit.js';

// 1. Environment gating unit tests
assert.equal(isStagingDiagnosticsEnabled({}), false);
assert.equal(isStagingDiagnosticsEnabled({ NODE_ENV: 'production' }), false);
assert.equal(isStagingDiagnosticsEnabled({ APP_ENV: 'production', ENABLE_STAGING_CATALOGUE_AUDIT: 'true' }), false);
assert.equal(isStagingDiagnosticsEnabled({ RENDER_SERVICE_NAME: 'tamiltunes-backend', ENABLE_STAGING_CATALOGUE_AUDIT: 'true' }), false);
assert.equal(isStagingDiagnosticsEnabled({ APP_ENV: 'staging' }), true);
assert.equal(isStagingDiagnosticsEnabled({ RENDER_SERVICE_NAME: 'tamiltune-ai-backend-staging' }), true);
assert.equal(isStagingDiagnosticsEnabled({ ENABLE_STAGING_CATALOGUE_AUDIT: 'true' }), true);

// Seed test users, songs, and TrackFeatures in in-memory DB
const regularUser = await db.user.create({
  data: {
    email: 'regular.audit@example.com',
    name: 'Regular User',
    username: 'regular_audit_u',
    role: 'user',
    isActive: true,
  },
});

const adminEmail = [...config.adminEmails][0] || 'admin.audit@example.com';
const adminUser = await db.user.create({
  data: {
    email: adminEmail,
    name: 'Staging Admin',
    username: 'staging_admin_u',
    role: 'admin',
    isActive: true,
  },
});

const seedSongs = [
  {
    id: 'audit_s1',
    title: 'Munbe Vaa',
    artist: 'Shreya Ghoshal',
    composer: 'A. R. Rahman',
    album: 'Sillunu Oru Kaadhal',
    year: 2006,
    language: 'tamil',
    isHidden: false,
  },
  {
    id: 'audit_s2',
    title: 'Munbe Vaa',
    artist: 'Shreya Ghoshal',
    album: 'Sillunu Oru Kaadhal',
    language: 'tamil',
    isHidden: false,
  },
  {
    id: 'audit_s3',
    title: 'Tum Hi Ho',
    artist: 'Arijit Singh',
    language: 'hindi',
    isHidden: false,
  },
  {
    id: 'audit_s4',
    title: 'Mystery Instrumental',
    artist: 'Unknown Artist',
    isHidden: false,
  },
];
for (const s of seedSongs) {
  await db.song.upsert({ where: { id: s.id }, update: s, create: s });
}

await db.trackFeature.upsert({
  where: { trackId: 'audit_s1' },
  update: { mood: 'romantic', featureVector: { genre: 'Melody', language: 'tamil' } },
  create: { trackId: 'audit_s1', mood: 'romantic', featureVector: { genre: 'Melody', language: 'tamil' } },
});

const userToken = jwt.sign({ userId: regularUser.id }, config.jwtSecret, { expiresIn: '1h' });
const adminToken = jwt.sign({ userId: adminUser.id }, config.jwtSecret, { expiresIn: '1h' });

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const savedFlag = process.env.ENABLE_STAGING_CATALOGUE_AUDIT;
const savedAppEnv = process.env.APP_ENV;

try {
  // 2. Unauthenticated -> 401
  const unauthRes = await fetch(`${baseUrl}/api/admin/discovery/catalogue-audit`);
  assert.equal(unauthRes.status, 401);

  // 3. Authenticated non-admin -> 403
  const nonAdminRes = await fetch(`${baseUrl}/api/admin/discovery/catalogue-audit`, {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(nonAdminRes.status, 403);

  // 4. Authenticated admin when NOT on staging -> 404
  delete process.env.ENABLE_STAGING_CATALOGUE_AUDIT;
  process.env.APP_ENV = 'production';
  const prodRes = await fetch(`${baseUrl}/api/admin/discovery/catalogue-audit`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(prodRes.status, 404);

  // 5. Authenticated admin on staging -> 200 with aggregate stats only
  process.env.APP_ENV = 'staging';
  process.env.ENABLE_STAGING_CATALOGUE_AUDIT = 'true';
  const beforeSongs = await db.song.count();
  const beforeFeatures = await db.trackFeature.count();

  const okRes = await fetch(`${baseUrl}/api/admin/discovery/catalogue-audit`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(okRes.status, 200);
  const body = await okRes.json();
  assert.equal(body.success, true);
  assert.equal(body.data.environment, 'staging');
  assert(body.data.counts.totalSongs >= 4);
  assert(body.data.counts.totalTrackFeatures >= 1);
  assert(body.data.languageCounts.tamil >= 2);
  assert(body.data.languageCounts.non_tamil >= 1);
  assert(body.data.languageCounts.unknown >= 1);
  assert(body.data.duplicates.duplicateCanonicalGroups >= 1);
  for (const field of ['language', 'singers', 'composer', 'genre', 'year', 'album', 'mood', 'tempo', 'energy']) {
    assert(body.data.metadataCoverageByField[field], `missing coverage field ${field}`);
  }

  // Ensure zero user info / credentials leaked
  const serialized = JSON.stringify(body);
  assert(!serialized.includes(regularUser.email));
  assert(!serialized.includes(adminUser.email));
  assert(!serialized.includes(regularUser.id));
  assert(!serialized.includes(adminUser.id));
  assert(!serialized.includes('DATABASE_URL'));

  // Ensure zero DB writes occurred
  assert.equal(await db.song.count(), beforeSongs);
  assert.equal(await db.trackFeature.count(), beforeFeatures);

  console.log('✓ catalogue-audit-endpoint: admin auth (401/403), staging-only gate (404), aggregate stats & privacy verified');
} finally {
  if (savedFlag === undefined) delete process.env.ENABLE_STAGING_CATALOGUE_AUDIT;
  else process.env.ENABLE_STAGING_CATALOGUE_AUDIT = savedFlag;
  if (savedAppEnv === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = savedAppEnv;
  await new Promise((resolve) => server.close(resolve));
}
