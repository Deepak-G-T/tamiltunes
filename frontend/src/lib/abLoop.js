/**
 * Pure A–B Loop & Per-Track Playback Mode Preference helpers.
 * Kept free of React/DOM for deterministic unit testing across Web, PWA, and Capacitor.
 */

export const MIN_AB_LOOP_GAP_SEC = 1.0;
export const TRACK_MODES_STORAGE_KEY = 'tamiltunes_track_modes_v1';
const MAX_STORED_TRACK_MODES = 100;

export function createEmptyAbLoop() {
  return { a: null, b: null, active: false };
}

export function setLoopPointA(loop, timeSec, duration = Infinity) {
  if (!Number.isFinite(timeSec) || timeSec < 0) {
    return { ok: false, reason: 'invalid-time', loop: loop || createEmptyAbLoop() };
  }
  const maxDur = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const clampedA = Number(Math.min(timeSec, maxDur).toFixed(3));
  const prevB = typeof loop?.b === 'number' ? loop.b : null;
  if (prevB !== null && prevB - clampedA >= MIN_AB_LOOP_GAP_SEC) {
    return { ok: true, loop: { a: clampedA, b: prevB, active: true } };
  }
  return { ok: true, loop: { a: clampedA, b: null, active: false } };
}

export function setLoopPointB(loop, timeSec, duration = Infinity) {
  if (!loop || typeof loop.a !== 'number') {
    return { ok: false, reason: 'missing-a', loop: loop || createEmptyAbLoop() };
  }
  if (!Number.isFinite(timeSec) || timeSec < 0) {
    return { ok: false, reason: 'invalid-time', loop };
  }
  const maxDur = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const clampedB = Number(Math.min(timeSec, maxDur).toFixed(3));
  if (clampedB <= loop.a) {
    return { ok: false, reason: 'b-before-a', loop };
  }
  if (clampedB - loop.a < MIN_AB_LOOP_GAP_SEC) {
    return { ok: false, reason: 'too-short', loop };
  }
  return { ok: true, loop: { a: loop.a, b: clampedB, active: true } };
}

export function clearAbLoop() {
  return createEmptyAbLoop();
}

export function shouldLoopAb({ loop, currentTime, isYouTube = false }) {
  if (isYouTube) return false;
  if (!loop?.active) return false;
  if (typeof loop.a !== 'number' || typeof loop.b !== 'number') return false;
  if (loop.b <= loop.a) return false;
  if (!Number.isFinite(currentTime)) return false;
  return currentTime >= loop.b;
}

export function loadTrackPlaybackMode(storage, songId) {
  if (!storage || !songId) return null;
  try {
    const raw = storage.getItem(TRACK_MODES_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw);
    const val = map?.[String(songId)];
    return val === 'audio' || val === 'video' ? val : null;
  } catch {
    return null;
  }
}

export function saveTrackPlaybackMode(storage, songId, mode) {
  if (!storage || !songId || (mode !== 'audio' && mode !== 'video')) return null;
  try {
    const raw = storage.getItem(TRACK_MODES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const map = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { ...parsed } : {};
    const id = String(songId);
    delete map[id];
    map[id] = mode;
    const keys = Object.keys(map);
    if (keys.length > MAX_STORED_TRACK_MODES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_STORED_TRACK_MODES)) {
        delete map[oldKey];
      }
    }
    storage.setItem(TRACK_MODES_STORAGE_KEY, JSON.stringify(map));
    return mode;
  } catch {
    return null;
  }
}
