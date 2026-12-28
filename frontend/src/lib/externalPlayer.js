/**
 * External YouTube / ReVanced playback preferences, video ID validation,
 * and Capacitor bridge to ExternalPlayerPlugin.java.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';
import { parseYouTubeId } from './youtubeLink';

const ExternalPlayer = registerPlugin('ExternalPlayer');

export const EXTERNAL_PREFS_KEY = 'tamiltunes_external_player_v1';
export const EXTERNAL_PREFS_EVENT = 'tamiltunes:external-player';
export const EMBEDDED_PLAYER_ID = 'embedded';

export const EXTERNAL_PLAYER_OPTIONS = [
  { id: 'revanced_youtube', label: 'ReVanced YouTube' },
  { id: 'revanced_yt_music', label: 'ReVanced YouTube Music' },
  { id: 'standard_youtube', label: 'Standard YouTube' },
  { id: 'standard_yt_music', label: 'Standard YouTube Music' },
];

export function getSelectedYouTubeProvider(prefs) {
  if (!prefs?.enabled) return EMBEDDED_PLAYER_ID;
  return VALID_PLAYER_IDS.has(prefs.preferredPlayer) ? prefs.preferredPlayer : 'revanced_youtube';
}

export function setSelectedYouTubeProvider(storage, providerId) {
  if (providerId === EMBEDDED_PLAYER_ID) {
    return writeExternalPlayerPrefs(storage, { enabled: false });
  }
  return writeExternalPlayerPrefs(storage, {
    enabled: true,
    preferredPlayer: VALID_PLAYER_IDS.has(providerId) ? providerId : 'revanced_youtube',
  });
}

export const DEFAULT_EXTERNAL_PREFS = Object.freeze({
  enabled: false,
  preferredPlayer: 'revanced_youtube',
  allowFallback: true,
});

const VALID_PLAYER_IDS = new Set(EXTERNAL_PLAYER_OPTIONS.map((o) => o.id));

export function readExternalPlayerPrefs(storage) {
  try {
    const raw = JSON.parse(storage?.getItem(EXTERNAL_PREFS_KEY) || '{}');
    return {
      enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_EXTERNAL_PREFS.enabled,
      preferredPlayer: VALID_PLAYER_IDS.has(raw?.preferredPlayer)
        ? raw.preferredPlayer
        : DEFAULT_EXTERNAL_PREFS.preferredPlayer,
      allowFallback: typeof raw?.allowFallback === 'boolean' ? raw.allowFallback : DEFAULT_EXTERNAL_PREFS.allowFallback,
    };
  } catch {
    return { ...DEFAULT_EXTERNAL_PREFS };
  }
}

export function writeExternalPlayerPrefs(storage, patch) {
  const next = { ...readExternalPlayerPrefs(storage), ...patch };
  if (!VALID_PLAYER_IDS.has(next.preferredPlayer)) {
    next.preferredPlayer = DEFAULT_EXTERNAL_PREFS.preferredPlayer;
  }
  try {
    storage?.setItem(EXTERNAL_PREFS_KEY, JSON.stringify(next));
  } catch { /* ignore storage errors */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXTERNAL_PREFS_EVENT, { detail: next }));
  }
  return next;
}

export function extractValidVideoId(songOrUrl) {
  if (!songOrUrl) return null;
  if (typeof songOrUrl === 'string') return parseYouTubeId(songOrUrl);
  const candidates = [
    songOrUrl.youtubeId,
    songOrUrl.videoId,
    songOrUrl.embedUrl,
    songOrUrl.streamUrl,
    typeof songOrUrl.id === 'string' && songOrUrl.id.startsWith('yt_') ? songOrUrl.id.slice(3) : null,
  ];
  for (const c of candidates) {
    const id = parseYouTubeId(c);
    if (id) return id;
  }
  return null;
}

export function buildExternalWatchUrl(videoId, playerId = 'revanced_youtube') {
  const id = parseYouTubeId(videoId);
  if (!id) return null;
  const isMusic = playerId === 'revanced_yt_music' || playerId === 'standard_yt_music';
  return isMusic
    ? `https://music.youtube.com/watch?v=${id}`
    : `https://www.youtube.com/watch?v=${id}`;
}

export async function detectInstalledExternalPlayers(plugin = ExternalPlayer) {
  if (!isNativeApp()) return [];
  try {
    const res = await plugin.getInstalledPlayers();
    const list = Array.isArray(res?.players) ? res.players : [];
    return list.filter((p) => Boolean(p?.installed));
  } catch {
    return [];
  }
}

export function explainExternalPlayerError(err) {
  const code = String(err?.code || err?.message || '').toUpperCase();
  if (code.includes('INVALID_VIDEO_ID')) return 'This song does not have a valid YouTube video ID.';
  if (code.includes('PLAYER_NOT_INSTALLED')) {
    return 'ReVanced YouTube or YouTube is not installed on this device. Install a supported player or disable External Playback in Settings.';
  }
  if (code.includes('ACTIVITY_NOT_FOUND')) {
    return 'Could not open the selected external YouTube app. Check that it is enabled in Android settings.';
  }
  if (code.includes('UNSUPPORTED_PLATFORM')) {
    return 'External ReVanced playback is only available in the TamilTune Android app.';
  }
  return err?.message || 'Could not open external YouTube player.';
}

export async function openInExternalPlayer(songOrUrl, prefs = DEFAULT_EXTERNAL_PREFS, plugin = ExternalPlayer) {
  if (!isNativeApp()) {
    const err = new Error('External ReVanced playback is only available in the Android app.');
    err.code = 'UNSUPPORTED_PLATFORM';
    throw err;
  }
  const videoId = extractValidVideoId(songOrUrl);
  if (!videoId) {
    const err = new Error('This song does not have a valid YouTube video ID.');
    err.code = 'INVALID_VIDEO_ID';
    throw err;
  }
  return plugin.openVideo({
    videoId,
    playerId: prefs?.preferredPlayer || DEFAULT_EXTERNAL_PREFS.preferredPlayer,
    allowFallback: prefs?.allowFallback !== false,
  });
}
