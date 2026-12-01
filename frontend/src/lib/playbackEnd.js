/**
 * When is a song finished, which length is the real one, retry/backoff rules, and stream verification.
 * Pure rules used by AudioContext (tests: playbackEnd.test.js).
 */
import { titleSimilarity } from './songIdentity';

export const NEAR_END_SECONDS = 8;         // only within 8s of the real duration counts as near-end
export const STALL_FINISH_MS = 5000;       // stuck buffering this long within NEAR_END_SECONDS: finished
export const PAUSE_FINISH_MS = 1500;       // paused by something other than the person within NEAR_END_SECONDS: finished
export const TRANSITION_WATCHDOG_MS = 20000; // max transition hold on slow mobile connections
export const DEBOUNCE_PAUSE_MS = 8000;     // debounce native paused state across track handover / source change
export const SYNTHETIC_NEXT_MS = 12000;    // last-resort native timer on normal network (scaled up on slow networks)
export const SYNTHETIC_NEXT_SLOW_MS = 20000;
export const NOTIFICATION_WAIT_MS = 3000;  // wait this long for the real length before showing the notification without it
export const DURATION_TOLERANCE_SECONDS = 3;
export const STREAM_VERIFY_DURATION_TOLERANCE = 10;
export const ERROR_RETRY_BACKOFF_MS = [800, 2000];
const MIN_PLAYED_SECONDS = 3;              // an error before this is a stream that never started (try candidates / refresh URL)

const VARIANT_RE = /\b(?:remix|lo-?fi|slowed|reverb|sped\s*up|unplugged|acoustic|karaoke|instrumental|8d|mashup|cover|reprise|live|ringtone)\b/i;

export const isUsableDuration = (d) => Number.isFinite(d) && d > 0;

/** The ONE length of a song: the audio element's real duration once known, the catalog's only when the element has none. */
export function resolveDuration({ audioDuration, catalogDuration } = {}) {
  if (isUsableDuration(audioDuration)) return audioDuration;
  return isUsableDuration(catalogDuration) ? catalogDuration : 0;
}

/** True when the catalog and the real length agree to within a few seconds (otherwise the catalog is ignored). */
export const durationsAgree = (a, b, tolerance = DURATION_TOLERANCE_SECONDS) => isUsableDuration(a) && isUsableDuration(b) && Math.abs(a - b) <= tolerance;

export const remainingSeconds = ({ currentTime, duration } = {}) => (isUsableDuration(duration) && Number.isFinite(currentTime) ? duration - currentTime : Infinity);
export const isNearEnd = (p, within = NEAR_END_SECONDS) => (p?.currentTime > 0) && remainingSeconds(p) <= within;

/**
 * Last-resort synthetic next delay scaled by network state.
 * Returns null when offline so the native layer never skips through the queue offline.
 */
export function syntheticNextDelayMs(network = 'online') {
  const n = String(network || '').toLowerCase();
  if (n.includes('offline')) return null;
  if (n.includes('2g') || n.includes('3g')) return SYNTHETIC_NEXT_SLOW_MS;
  return SYNTHETIC_NEXT_MS;
}

/**
 * What a 'pause' event means.
 *  'finished' the element reached its end (an 'ended' event follows at once)
 *  'suspect'  paused by something else (not the person, not a seek) within NEAR_END_SECONDS of real duration
 *  'normal'   a real pause
 */
export function pauseKind({ ended, userPaused, seeking, currentTime, duration } = {}) {
  if (ended) return 'finished';
  if (userPaused || seeking) return 'normal';
  return isNearEnd({ currentTime, duration }) ? 'suspect' : 'normal';
}

/** Stuck buffering within NEAR_END_SECONDS for STALL_FINISH_MS: the rest of the song is not coming. */
export const stallShouldFinish = ({ stalledForMs, currentTime, duration, online = true }) => online && stalledForMs >= STALL_FINISH_MS && isNearEnd({ currentTime, duration });

/**
 * What to do on an audio 'error'.
 *  'pause-offline' device is offline: pause and do not skip through queue
 *  'candidates'    the song never really started: try alternate URLs / fresh URL
 *  'finish'        within NEAR_END_SECONDS: the song is finished, go to the next one
 *  'retry'         mid-song, within retry budget: wait backoff and retry same second
 *  'skip'          exhausted retries: show toast, log reason, go to next track
 */
export function errorAction({ currentTime, duration, midSongErrors = 0, online = true } = {}) {
  if (!online) return 'pause-offline';
  if (!(currentTime > MIN_PLAYED_SECONDS)) return 'candidates';
  if (isNearEnd({ currentTime, duration })) return 'finish';
  return midSongErrors < ERROR_RETRY_BACKOFF_MS.length ? 'retry' : 'skip';
}

/**
 * Verifies a freshly resolved or prefetched track against the expected queue song.
 * Prevents wrong songs (mismatched title, remix/cover/unplugged swap, or wildly different duration).
 */
export function verifyResolvedTrack(expected, resolved) {
  if (!expected || !resolved) return { ok: false, reason: 'missing_track' };
  const url = resolved.streamUrl || resolved.downloadUrl || resolved.media_url;
  if (!url || typeof url !== 'string') return { ok: false, reason: 'no_stream' };

  const expVariant = VARIANT_RE.test(String(expected.title || ''));
  const resVariant = VARIANT_RE.test(String(resolved.title || ''));
  if (!expVariant && resVariant) return { ok: false, reason: 'unexpected_variant' };

  const sim = titleSimilarity(expected, resolved);
  if (sim < 0.70) return { ok: false, reason: 'title_mismatch' };

  const dExp = Number(expected.duration);
  const dRes = Number(resolved.duration);
  if (!expected.durationEstimated && !resolved.durationEstimated && isUsableDuration(dExp) && isUsableDuration(dRes)) {
    if (Math.abs(dExp - dRes) > STREAM_VERIFY_DURATION_TOLERANCE) {
      return { ok: false, reason: 'duration_mismatch' };
    }
  }

  return { ok: true };
}
