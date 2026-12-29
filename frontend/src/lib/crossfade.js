export const CROSSFADE_OPTIONS = [0, 2, 4];
export const CROSSFADE_STORAGE_KEY = 'tamiltunes_crossfade_sec';

export function normalizeCrossfadeSec(value) {
  const n = Number(value);
  return CROSSFADE_OPTIONS.includes(n) ? n : 0;
}

export function loadCrossfadeSec(storage) {
  try {
    if (!storage) return 0;
    return normalizeCrossfadeSec(storage.getItem(CROSSFADE_STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function saveCrossfadeSec(storage, sec) {
  const normalized = normalizeCrossfadeSec(sec);
  try {
    if (storage) storage.setItem(CROSSFADE_STORAGE_KEY, String(normalized));
  } catch { /* ignore quota / private mode */ }
  return normalized;
}

export function isIosBrowser(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1;
}

export function shouldCrossfade({ crossfadeSec, isYouTube, isIos, repeatOne, abLoopActive = false, duration, currentTime }) {
  if (!crossfadeSec || crossfadeSec <= 0) return false;
  if (isYouTube || isIos || repeatOne || abLoopActive) return false;
  if (!Number.isFinite(duration) || !Number.isFinite(currentTime)) return false;
  if (duration <= crossfadeSec + 2) return false;
  return currentTime >= duration - crossfadeSec;
}

export function computeCrossfadeVolumes({ elapsedMs, durationMs, masterVolume = 1, isMuted = false }) {
  const vol = isMuted ? 0 : Math.max(0, Math.min(1, Number(masterVolume) || 0));
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { outVolume: 0, inVolume: vol, done: true };
  }
  const progress = Math.max(0, Math.min(1, elapsedMs / durationMs));
  return {
    outVolume: Math.max(0, Math.min(1, vol * (1 - progress))),
    inVolume: Math.max(0, Math.min(1, vol * progress)),
    done: progress >= 1,
  };
}
