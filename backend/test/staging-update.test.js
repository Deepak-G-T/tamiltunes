import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isStagingUpdatesEnabled, readStagingApkManifest } from '../src/routes/appUpdateRoutes.js';
import app from '../src/app.js';

test('isStagingUpdatesEnabled isolates staging from production', () => {
  assert.equal(isStagingUpdatesEnabled({ NODE_ENV: 'production', RENDER_SERVICE_NAME: 'tamiltunes-backend' }), false);
  assert.equal(isStagingUpdatesEnabled({ NODE_ENV: 'production', RENDER_SERVICE_NAME: 'tamiltune-ai-backend-staging' }), true);
  assert.equal(isStagingUpdatesEnabled({ NODE_ENV: 'production', ENABLE_STAGING_APK_UPDATES: 'true' }), true);
  assert.equal(isStagingUpdatesEnabled({ NODE_ENV: 'test', ENABLE_STAGING_APK_UPDATES: 'false' }), false);
});

test('readStagingApkManifest returns valid 1.0.78 staging metadata', () => {
  const manifest = readStagingApkManifest();
  assert.equal(manifest.channel, 'staging');
  assert.equal(manifest.versionName, '1.0.78');
  assert.equal(manifest.versionCode, 10078);
  assert.match(manifest.downloadUrl, /^https:\/\/github\.com\/Deepak-G-T\/tamiltunes\/actions\/runs\//);
});

test('GET /api/app/staging-version returns 200 on staging and 404 when disabled', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const prev = process.env.ENABLE_STAGING_APK_UPDATES;
    process.env.ENABLE_STAGING_APK_UPDATES = 'true';
    try {
      const res = await fetch(`${baseUrl}/api/app/staging-version`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.success, true);
      assert.equal(body.channel, 'staging');
      assert.equal(body.versionName, '1.0.78');
      assert.equal(body.versionCode, 10078);

      process.env.ENABLE_STAGING_APK_UPDATES = 'false';
      const prodRes = await fetch(`${baseUrl}/api/app/staging-version`);
      assert.equal(prodRes.status, 404);
    } finally {
      if (prev === undefined) delete process.env.ENABLE_STAGING_APK_UPDATES;
      else process.env.ENABLE_STAGING_APK_UPDATES = prev;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
