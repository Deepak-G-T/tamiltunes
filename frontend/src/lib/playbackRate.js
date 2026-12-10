export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5];
export const PLAYBACK_RATE_KEY = 'tamiltunes_playback_rate';

export function normalizePlaybackRate(value) {
  const n = Number(value);
  return PLAYBACK_RATES.includes(n) ? n : 1;
}

export function nextPlaybackRate(current) {
  const cur = normalizePlaybackRate(current);
  const idx = PLAYBACK_RATES.indexOf(cur);
  return PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
}

export function loadPlaybackRate(storage) {
  try {
    if (!storage) return 1;
    return normalizePlaybackRate(storage.getItem(PLAYBACK_RATE_KEY));
  } catch {
    return 1;
  }
}

export function savePlaybackRate(storage, rate) {
  const normalized = normalizePlaybackRate(rate);
  try {
    if (storage) storage.setItem(PLAYBACK_RATE_KEY, String(normalized));
  } catch { /* ignore quota / private mode */ }
  return normalized;
}
