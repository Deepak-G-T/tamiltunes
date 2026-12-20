/**
 * Validation and privacy-safe sanitization for SongProblem reports.
 * Never retains URLs, emails, tokens, IP addresses, or personal data.
 */

export const REPORT_REASONS = {
  wrong_song: 'WRONG_SONG',
  wrong_title_or_artist: 'WRONG_METADATA',
  wont_play: 'WONT_PLAY',
  bad_quality: 'BAD_QUALITY',
};

export const REASON_FROM_ENUM = Object.fromEntries(
  Object.entries(REPORT_REASONS).map(([k, v]) => [v, k])
);

export const REPORT_STATUSES = {
  pending: 'PENDING',
  reviewing: 'REVIEWING',
  resolved: 'RESOLVED',
  rejected: 'REJECTED',
};

export const STATUS_FROM_ENUM = Object.fromEntries(
  Object.entries(REPORT_STATUSES).map(([k, v]) => [v, k])
);

const ALLOWED_EVENT_TYPES = new Set([
  'playback_started',
  'playback_failed',
  'buffering_occurred',
  'playback_stopped',
  'retry',
  'error',
]);

const SONG_ID_RE = /^[a-zA-Z0-9_-]{2,120}$/;
export const MAX_DIAGNOSTIC_EVENTS = 25;
export const MAX_DIAGNOSTICS_BYTES = 16 * 1024;

export function isValidSongId(id) {
  return typeof id === 'string' && SONG_ID_RE.test(id.trim());
}

export function normalizeReason(reason) {
  if (typeof reason !== 'string') return null;
  const key = reason.trim().toLowerCase();
  if (REPORT_REASONS[key]) return { api: key, prisma: REPORT_REASONS[key] };
  const upper = reason.trim().toUpperCase();
  if (REASON_FROM_ENUM[upper]) return { api: REASON_FROM_ENUM[upper], prisma: upper };
  return null;
}

export function normalizeStatus(status) {
  if (typeof status !== 'string') return null;
  const key = status.trim().toLowerCase();
  if (REPORT_STATUSES[key]) return { api: key, prisma: REPORT_STATUSES[key] };
  const upper = status.trim().toUpperCase();
  if (STATUS_FROM_ENUM[upper]) return { api: STATUS_FROM_ENUM[upper], prisma: upper };
  return null;
}

export function scrubText(value, maxLen = 120) {
  if (value == null) return undefined;
  return String(value)
    .replace(/https?:\/\/[^\s]+/gi, '[redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '[redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]')
    .trim()
    .slice(0, maxLen);
}

/**
 * Validate and sanitize diagnostic payload to strictly allow technical playback events.
 */
export function sanitizeDiagnostics(raw) {
  if (raw == null) return { ok: true, diagnostics: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'Diagnostics must be a JSON object.' };
  }

  let serializedSize = 0;
  try {
    serializedSize = Buffer.byteLength(JSON.stringify(raw), 'utf8');
  } catch {
    return { ok: false, message: 'Invalid diagnostics payload.' };
  }
  if (serializedSize > MAX_DIAGNOSTICS_BYTES) {
    return { ok: false, message: 'Diagnostics payload is too large.' };
  }

  const eventsIn = raw.events;
  if (eventsIn != null && !Array.isArray(eventsIn)) {
    return { ok: false, message: 'Diagnostics events must be an array.' };
  }

  const events = [];
  for (const item of (eventsIn || []).slice(-MAX_DIAGNOSTIC_EVENTS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, message: 'Invalid diagnostic event entry.' };
    }
    const type = typeof item.type === 'string' ? item.type.trim().toLowerCase() : '';
    if (!ALLOWED_EVENT_TYPES.has(type)) {
      return { ok: false, message: `Unsupported diagnostic event type: ${type || 'empty'}` };
    }
    const offsetMs = Number.isFinite(Number(item.offsetMs))
      ? Math.max(0, Math.min(86400000, Math.round(Number(item.offsetMs))))
      : 0;
    const errorCategory = item.errorCategory ? scrubText(item.errorCategory, 48) : undefined;
    const detail = item.detail ? scrubText(item.detail, 120) : undefined;
    events.push({
      type,
      offsetMs,
      ...(errorCategory ? { errorCategory } : {}),
      ...(typeof item.buffering === 'boolean' ? { buffering: item.buffering } : {}),
      ...(detail ? { detail } : {}),
    });
  }

  const sessionStartedAt =
    typeof raw.sessionStartedAt === 'string' && !Number.isNaN(Date.parse(raw.sessionStartedAt))
      ? new Date(raw.sessionStartedAt).toISOString()
      : null;

  return {
    ok: true,
    diagnostics: {
      ...(sessionStartedAt ? { sessionStartedAt } : {}),
      events,
    },
  };
}
