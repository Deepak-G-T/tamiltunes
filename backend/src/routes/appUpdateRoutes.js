import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MANIFEST_PATH = path.resolve(__dirname, '../config/staging-apk-manifest.json');

export function isStagingUpdatesEnabled(env = process.env) {
  if (env.ENABLE_STAGING_APK_UPDATES === 'true') return true;
  if (env.ENABLE_STAGING_APK_UPDATES === 'false') return false;
  if (env.NODE_ENV === 'test') return true;
  const serviceName = String(env.RENDER_SERVICE_NAME || '').toLowerCase();
  const externalUrl = String(env.RENDER_EXTERNAL_URL || '').toLowerCase();
  return serviceName.includes('staging') || externalUrl.includes('tamiltune-ai-backend-staging');
}

export function readStagingApkManifest() {
  const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.channel !== 'staging' ||
    typeof parsed.branch !== 'string' ||
    !parsed.branch.trim() ||
    typeof parsed.versionName !== 'string' ||
    !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(parsed.versionName) ||
    !Number.isInteger(Number(parsed.versionCode)) ||
    Number(parsed.versionCode) <= 0 ||
    typeof parsed.artifactName !== 'string' ||
    !parsed.artifactName.trim() ||
    typeof parsed.downloadUrl !== 'string' ||
    !parsed.downloadUrl.startsWith('https://github.com/Deepak-G-T/tamiltunes/') ||
    !Array.isArray(parsed.changelog)
  ) {
    throw new Error('Invalid staging APK manifest');
  }
  return parsed;
}

const router = Router();

router.get('/staging-version', (req, res) => {
  if (!isStagingUpdatesEnabled()) {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  try {
    const manifest = readStagingApkManifest();
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, ...manifest });
  } catch {
    return res.status(503).json({ success: false, message: 'Staging update metadata unavailable' });
  }
});

export default router;
