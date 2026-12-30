import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MANIFEST_PATH = path.resolve(__dirname, '../config/staging-apk-manifest.json');
const PROD_MANIFEST_PATH = path.resolve(__dirname, '../config/production-apk-manifest.json');
const EXPECTED_PACKAGE_NAME = 'com.tamiltunes.app';

export function validateProductionManifest(parsed) {
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid production APK manifest');
  const packageName = parsed.packageName || EXPECTED_PACKAGE_NAME;
  if (packageName !== EXPECTED_PACKAGE_NAME) throw new Error('Invalid packageName');
  if (parsed.channel && parsed.channel !== 'production') throw new Error('Invalid channel');
  const versionCode = Number(parsed.versionCode);
  if (!Number.isInteger(versionCode) || versionCode <= 0 || versionCode > 2100000000) {
    throw new Error('Invalid versionCode');
  }
  if (typeof parsed.versionName !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(parsed.versionName)) {
    throw new Error('Invalid versionName');
  }
  const minSupportedVersionCode = parsed.minSupportedVersionCode === undefined ? 0 : Number(parsed.minSupportedVersionCode);
  if (!Number.isInteger(minSupportedVersionCode) || minSupportedVersionCode < 0 || minSupportedVersionCode > versionCode) {
    throw new Error('Invalid minSupportedVersionCode');
  }
  const sha256 = String(parsed.sha256 || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Invalid sha256');
  const size = parsed.size === undefined ? 0 : Number(parsed.size);
  if (!Number.isFinite(size) || size < 0 || size > 200 * 1024 * 1024) throw new Error('Invalid size');
  const downloadUrl = String(parsed.downloadUrl || '');
  let parsedUrl;
  try { parsedUrl = new URL(downloadUrl); } catch { throw new Error('Invalid downloadUrl'); }
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.hostname !== 'github.com' ||
    parsedUrl.port ||
    parsedUrl.username ||
    parsedUrl.password ||
    !parsedUrl.pathname.startsWith('/Deepak-G-T/tamiltunes/releases/') ||
    !parsedUrl.pathname.toLowerCase().endsWith('.apk')
  ) {
    throw new Error('Disallowed downloadUrl');
  }
  const notesSource = Array.isArray(parsed.releaseNotes)
    ? parsed.releaseNotes
    : Array.isArray(parsed.changelog)
      ? parsed.changelog
      : String(parsed.releaseNotes || parsed.changelog || '').split('\n');
  const releaseNotes = notesSource.map((l) => String(l).trim()).filter(Boolean).slice(0, 12).map((l) => l.slice(0, 200));
  const mandatory = Boolean(parsed.mandatory);
  return {
    packageName: EXPECTED_PACKAGE_NAME,
    channel: 'production',
    versionName: parsed.versionName,
    versionCode,
    minSupportedVersionCode,
    mandatory,
    downloadUrl,
    sha256,
    size,
    releaseNotes,
    changelog: releaseNotes,
  };
}

export function readProductionApkManifest(manifestPath = PROD_MANIFEST_PATH) {
  if (!fs.existsSync(manifestPath)) return null;
  const raw = fs.readFileSync(manifestPath, 'utf8');
  return validateProductionManifest(JSON.parse(raw));
}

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

router.get('/version', (req, res) => {
  try {
    const manifest = readProductionApkManifest();
    if (!manifest) {
      return res.status(404).json({ success: false, message: 'No production update manifest published' });
    }
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, ...manifest });
  } catch {
    return res.status(503).json({ success: false, message: 'Production update metadata unavailable' });
  }
});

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
