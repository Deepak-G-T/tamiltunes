/** Talks to the Android AppUpdater plugin. Native app only. Errors carry a `code` (see updateErrorMessage in appUpdate.js). */
import { AppUpdater } from '@tamiltunes/app-updater';
import {
  apkUrl,
  compareVersionCode,
  isAllowedStagingDownloadUrl,
  isDirectApkDownloadUrl,
  parseStagingVersionInfo,
  parseVersionInfo,
  shouldNotifyUpdate,
  versionJsonUrl,
} from './appUpdate';
import { RELEASE_CHANNEL } from '../config/app';
import api from '../services/api';
import { getUpdateState, recordUpdateEvent, saveUpdateState } from './updateState';

const err = (code) => Object.assign(new Error(code), { code });
const codeOf = (e) => e?.code || (typeof e?.message === 'string' && /^[a-z_]+$/.test(e.message) ? e.message : 'failed');

let inFlightUpdateCheck = null;
let inFlightChannel = null;

export const getInstalled = async () => {
  const r = await AppUpdater.getInstalled();
  return { versionName: String(r?.versionName || ''), versionCode: Number(r?.versionCode) || 0 };
};

/**
 * Looks for a newer release strictly on the build's release channel ('staging' or 'production').
 * Concurrent taps reuse the active in-flight check so duplicate API requests are never sent.
 */
export async function checkForUpdate({
  channel = RELEASE_CHANNEL,
  staging,
  apiClient = api,
  plugin = AppUpdater,
} = {}) {
  const targetChannel = typeof staging === 'boolean' ? (staging ? 'staging' : 'production') : channel;
  if (inFlightUpdateCheck && inFlightChannel === targetChannel) {
    return inFlightUpdateCheck;
  }

  const run = (async () => {
    if (targetChannel === 'staging') {
      let data;
      try {
        const res = await apiClient.get('/app/staging-version');
        data = res?.data;
      } catch (e) {
        if (e?.response?.status === 404) throw err('no_release');
        if (e?.response?.status === 429) throw err('rate_limited');
        if (e?.code === 'ECONNABORTED' || String(e?.message || '').toLowerCase().includes('timeout')) throw err('timeout');
        if (typeof navigator !== 'undefined' && navigator.onLine === false) throw err('offline');
        throw err('network_error');
      }
      const parsed = parseStagingVersionInfo(data);
      if (!parsed.ok) throw err(parsed.reason);
      const installed = await (plugin === AppUpdater ? getInstalled() : plugin.getInstalled().then((r) => ({ versionName: String(r?.versionName || ''), versionCode: Number(r?.versionCode) || 0 })));
      return {
        channel: 'staging',
        state: compareVersionCode(installed.versionCode, parsed.info.versionCode) === 1 ? 'available' : 'latest',
        installed,
        latest: parsed.info,
      };
    }

    // Production: query backend GET /api/app/version FIRST; validate strictly.
    // Only fall back to GitHub version.json when the backend is genuinely unavailable (network/timeout/5xx/404).
    // Never fall back when the backend returned a 2xx response with an invalid manifest.
    let rawManifest = null;
    let backendUnavailable = false;
    try {
      const res = await apiClient.get('/app/version');
      rawManifest = res?.data;
    } catch (e) {
      const status = e?.response?.status;
      if (status === 404 || (status >= 500 && status < 600) || !e?.response) {
        backendUnavailable = true;
      } else if (status === 429) {
        throw err('rate_limited');
      } else {
        throw err('network_error');
      }
    }

    if (backendUnavailable) {
      let text;
      try { text = (await plugin.fetchText({ url: versionJsonUrl() })).text; } catch (e) { throw err(codeOf(e)); }
      rawManifest = text;
    }

    const parsed = parseVersionInfo(rawManifest);
    if (!parsed.ok) throw err(parsed.reason);
    const installed = await (plugin === AppUpdater ? getInstalled() : plugin.getInstalled().then((r) => ({ versionName: String(r?.versionName || ''), versionCode: Number(r?.versionCode) || 0 })));
    return {
      channel: 'production',
      state: compareVersionCode(installed.versionCode, parsed.info.versionCode) === 1 ? 'available' : 'latest',
      installed,
      latest: parsed.info,
    };
  })();

  inFlightChannel = targetChannel;
  inFlightUpdateCheck = run;
  try {
    return await run;
  } finally {
    if (inFlightUpdateCheck === run) {
      inFlightUpdateCheck = null;
      inFlightChannel = null;
    }
  }
}

/** Opens the validated staging APK download page in the system browser without altering production APK installs. */
export function openStagingDownload(info, openFn = typeof window !== 'undefined' ? window.open : null) {
  const url = info?.downloadUrl;
  if (!isAllowedStagingDownloadUrl(url)) throw err('not_allowed');
  if (typeof openFn !== 'function') throw err('failed');
  openFn(url, '_blank', 'noopener,noreferrer');
}

/** True when the update has a direct signed .apk URL and SHA-256 hash for in-app download + verification. */
export function canDownloadDirectly(info) {
  if (!info || !/^[0-9a-f]{64}$/i.test(String(info.sha256 || ''))) return false;
  const targetUrl = info.downloadUrl && isDirectApkDownloadUrl(info.downloadUrl)
    ? info.downloadUrl
    : (info.channel === 'staging' ? info.downloadUrl : apkUrl());
  return isDirectApkDownloadUrl(targetUrl);
}

/** Downloads and verifies the APK (progress: { received, total, phase }). Throws an Error with a code. */
export async function downloadUpdate(info, onProgress, plugin = AppUpdater) {
  const targetUrl = info?.downloadUrl && isDirectApkDownloadUrl(info.downloadUrl)
    ? info.downloadUrl
    : (info?.channel === 'staging' ? info.downloadUrl : apkUrl());
  if (!isDirectApkDownloadUrl(targetUrl)) throw err('not_allowed');
  let handle = null;
  try {
    handle = await plugin.addListener('progress', (p) => onProgress?.({
      received: Number(p?.received) || 0,
      total: Number(p?.total) || info.size || 0,
      phase: p?.phase || 'downloading',
    }));
    await plugin.download({ url: targetUrl, sha256: info.sha256, size: info.size });
  } catch (e) {
    throw err(codeOf(e));
  } finally {
    handle?.remove?.();
  }
}

export const cancelDownload = () => AppUpdater.cancel().catch(() => {});
export const cleanupDownloads = () => AppUpdater.cleanup().catch(() => {});

/** Opens Android's installer. If the person has not allowed installs from TamilTunes yet, opens that settings page and throws need_permission. */
export async function installUpdate() {
  const { allowed } = await AppUpdater.canInstall();
  if (!allowed) { await AppUpdater.openInstallSettings().catch(() => {}); throw err('need_permission'); }
  try { await AppUpdater.install(); } catch (e) { throw err(codeOf(e)); }
}

/** Quiet, deduplicated Android notification when a newer version is available (never interrupts active playback). */
export async function notifyUpdateAvailable(info, { native = true, isPlaying = false, plugin = AppUpdater } = {}) {
  const state = getUpdateState();
  if (!shouldNotifyUpdate({ native, versionCode: info?.versionCode, lastNotifiedCode: state.lastNotifiedCode, isPlaying })) {
    return { shown: false, reason: 'skipped' };
  }
  if (typeof plugin?.notifyUpdate !== 'function') return { shown: false, reason: 'unsupported' };
  try {
    const res = await plugin.notifyUpdate({
      versionName: String(info.versionName || ''),
      versionCode: Number(info.versionCode) || 0,
      mandatory: Boolean(info.mandatory),
    });
    if (res?.shown || res?.reason === 'already_notified') {
      saveUpdateState({ lastNotifiedCode: Number(info.versionCode) || 0 });
    }
    return res || { shown: false, reason: 'failed' };
  } catch {
    return { shown: false, reason: 'failed' };
  }
}

export async function consumePendingUpdateOpen(plugin = AppUpdater) {
  if (typeof plugin?.consumePendingUpdateOpen !== 'function') return false;
  try {
    const res = await plugin.consumePendingUpdateOpen();
    return Boolean(res?.open);
  } catch {
    return false;
  }
}

export function subscribeOpenUpdateSheet(cb, plugin = AppUpdater) {
  if (typeof plugin?.addListener !== 'function') return () => {};
  let handle = null;
  let active = true;
  Promise.resolve(plugin.addListener('openUpdateSheet', () => { if (active) cb?.(); }))
    .then((h) => { if (active) handle = h; else h?.remove?.(); })
    .catch(() => {});
  return () => {
    active = false;
    handle?.remove?.();
  };
}

/** A check that also remembers the result (time, channel, newest version, history) for the Profile card and the dot. */
export async function runUpdateCheck(opts) {
  const r = await checkForUpdate(opts);
  const now = Date.now();
  saveUpdateState({
    lastChecked: now,
    channel: r.channel,
    installedCode: r.installed.versionCode,
    installedName: r.installed.versionName,
    latest: r.state === 'available' ? r.latest : null,
  });
  recordUpdateEvent({
    versionName: r.state === 'available' ? r.latest.versionName : r.installed.versionName,
    versionCode: r.state === 'available' ? r.latest.versionCode : r.installed.versionCode,
    status: r.state === 'available' ? 'available' : 'checked_latest',
    mandatory: r.state === 'available' && Boolean(r.latest.mandatory),
    channel: r.channel,
    timestamp: now,
  });
  return r;
}
