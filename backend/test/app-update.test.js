import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProductionManifest, readProductionApkManifest } from '../src/routes/appUpdateRoutes.js';

const VALID_MANIFEST = {
  packageName: 'com.tamiltunes.app',
  channel: 'production',
  versionName: '1.0.82',
  versionCode: 10082,
  minSupportedVersionCode: 10080,
  mandatory: false,
  downloadUrl: 'https://github.com/Deepak-G-T/tamiltunes/releases/download/v1.0.82/app-release.apk',
  sha256: 'a'.repeat(64),
  size: 6529513,
  releaseNotes: ['Mobile V4 responsiveness', 'Queue Undo stability fix'],
};

test('validateProductionManifest accepts valid production APK manifest and strips unknown fields', () => {
  const result = validateProductionManifest({
    ...VALID_MANIFEST,
    secretLeakAttempt: 'must-never-appear',
    keystorePassword: 'must-never-appear',
  });
  assert.equal(result.packageName, 'com.tamiltunes.app');
  assert.equal(result.channel, 'production');
  assert.equal(result.versionName, '1.0.82');
  assert.equal(result.versionCode, 10082);
  assert.equal(result.minSupportedVersionCode, 10080);
  assert.equal(result.mandatory, false);
  assert.equal(result.sha256, 'a'.repeat(64));
  assert.deepEqual(result.releaseNotes, ['Mobile V4 responsiveness', 'Queue Undo stability fix']);
  assert.equal('secretLeakAttempt' in result, false);
  assert.equal('keystorePassword' in result, false);
});

test('validateProductionManifest rejects wrong package, HTTP, foreign host, non-APK, bad hash, and invalid minSupportedVersionCode', () => {
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, packageName: 'com.tamiltunes.app.debug' }), /packageName/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, channel: 'staging' }), /channel/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, downloadUrl: 'http://github.com/Deepak-G-T/tamiltunes/releases/download/v1.0.82/app-release.apk' }), /downloadUrl/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, downloadUrl: 'https://evil.example/app-release.apk' }), /downloadUrl/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, downloadUrl: 'https://github.com/Deepak-G-T/tamiltunes/releases/download/v1.0.82/app.zip' }), /downloadUrl/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, sha256: 'short' }), /sha256/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, minSupportedVersionCode: 10099 }), /minSupportedVersionCode/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, versionCode: -1 }), /versionCode/);
  assert.throws(() => validateProductionManifest({ ...VALID_MANIFEST, versionName: '1.0' }), /versionName/);
});

test('readProductionApkManifest returns null when no manifest file is published yet', () => {
  assert.equal(readProductionApkManifest('nonexistent-production-manifest.json'), null);
});
