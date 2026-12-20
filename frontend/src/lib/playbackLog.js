/**
 * Privacy-safe playback event ring buffer (last 300 events).
 * Never stores emails, auth tokens, or full URLs (host and track ID only).
 */

const STORAGE_KEY = 'tamiltunes_playback_log_v1';
export const MAX_PLAYBACK_LOG_ENTRIES = 300;

let memoryBuffer = null;

function readStorage() {
  if (memoryBuffer) return memoryBuffer;
  try {
    const raw = typeof window !== 'undefined' && window.localStorage?.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    memoryBuffer = Array.isArray(parsed) ? parsed.slice(-MAX_PLAYBACK_LOG_ENTRIES) : [];
  } catch {
    memoryBuffer = [];
  }
  return memoryBuffer;
}

function writeStorage(list) {
  memoryBuffer = list;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    }
  } catch { /* ignore quota / private mode */ }
}

/** Extracts only the hostname from a URL, never query strings, paths, or tokens. */
export function safeHostOf(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const u = new URL(url, 'https://localhost');
    return u.hostname || '';
  } catch {
    return '';
  }
}

export function currentNetworkLabel() {
  if (typeof navigator === 'undefined') return 'unknown';
  if (navigator.onLine === false) return 'offline';
  const eff = navigator.connection?.effectiveType;
  return eff ? `online:${eff}` : 'online';
}

export function currentVisibilityLabel() {
  if (typeof document === 'undefined') return 'unknown';
  return document.visibilityState === 'hidden' ? 'background' : 'foreground';
}

const sanitizeShort = (v) => {
  if (v == null) return undefined;
  return String(v)
    .replace(/https?:\/\/[^\s]+/gi, '[url]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '[token]')
    .slice(0, 120);
};

export function logPlaybackEvent({
  event,
  songId = null,
  queueIndex = null,
  requestId = null,
  currentTime = null,
  duration = null,
  ttfsMs = null,
  gapMs = null,
  trigger = '',
  url = '',
  detail = '',
  network = currentNetworkLabel(),
  visibility = currentVisibilityLabel(),
} = {}) {
  if (!event) return null;
  const list = readStorage().slice();
  const entry = {
    ts: new Date().toISOString(),
    event: String(event),
    ...(songId ? { songId: String(songId) } : {}),
    ...(Number.isInteger(queueIndex) ? { queueIndex } : {}),
    ...(Number.isInteger(requestId) ? { requestId } : {}),
    ...(Number.isFinite(currentTime) ? { currentTime: Math.round(currentTime * 10) / 10 } : {}),
    ...(Number.isFinite(duration) ? { duration: Math.round(duration * 10) / 10 } : {}),
    ...(Number.isFinite(ttfsMs) && ttfsMs >= 0 ? { ttfs_ms: Math.round(ttfsMs) } : {}),
    ...(Number.isFinite(gapMs) && gapMs >= 0 ? { gap_ms: Math.round(gapMs) } : {}),
    network,
    visibility,
    ...(trigger ? { trigger: String(trigger) } : {}),
    ...(url ? { host: safeHostOf(url) } : {}),
    ...(detail ? { detail: sanitizeShort(detail) } : {}),
  };
  list.push(entry);
  if (list.length > MAX_PLAYBACK_LOG_ENTRIES) {
    list.splice(0, list.length - MAX_PLAYBACK_LOG_ENTRIES);
  }
  writeStorage(list);
  return entry;
}

export function getPlaybackLog() {
  return readStorage().slice();
}

export function formatPlaybackLog() {
  return JSON.stringify(getPlaybackLog(), null, 2);
}

export function clearPlaybackLog() {
  writeStorage([]);
}

const EVENT_TYPE_MAP = {
  play: 'playback_started',
  playing: 'playback_started',
  playback_started: 'playback_started',
  error: 'playback_failed',
  audio_error: 'playback_failed',
  playback_failed: 'playback_failed',
  stalled: 'buffering_occurred',
  waiting: 'buffering_occurred',
  buffering: 'buffering_occurred',
  buffering_occurred: 'buffering_occurred',
  pause: 'playback_stopped',
  ended: 'playback_stopped',
  playback_stopped: 'playback_stopped',
  retry: 'retry',
};

/**
 * Extract privacy-safe playback diagnostic events for a specific song.
 * Includes only relative timestamps, technical event types, and error categories.
 */
export function getReportDiagnostics(songId, limit = 20) {
  const all = readStorage();
  const matching = songId ? all.filter((e) => e.songId === songId) : all;
  const recent = matching.slice(-Math.min(25, Math.max(1, limit)));
  const firstTs = recent[0]?.ts ? Date.parse(recent[0].ts) : Date.now();
  const baseMs = Number.isNaN(firstTs) ? Date.now() : firstTs;

  const events = [];
  for (const item of recent) {
    const rawEvent = String(item.event || '').toLowerCase();
    const mapped = EVENT_TYPE_MAP[rawEvent] || (rawEvent.includes('error') ? 'playback_failed' : rawEvent.includes('buffer') || rawEvent.includes('stall') ? 'buffering_occurred' : null);
    if (!mapped) continue;
    const itemMs = item.ts ? Date.parse(item.ts) : baseMs;
    const offsetMs = Number.isNaN(itemMs) ? 0 : Math.max(0, itemMs - baseMs);
    events.push({
      type: mapped,
      offsetMs,
      ...(mapped === 'buffering_occurred' ? { buffering: true } : {}),
      ...(item.trigger ? { errorCategory: sanitizeShort(item.trigger)?.slice(0, 48) } : {}),
      ...(item.detail ? { detail: sanitizeShort(item.detail) } : {}),
    });
  }

  return {
    sessionStartedAt: new Date(baseMs).toISOString(),
    events,
  };
}
