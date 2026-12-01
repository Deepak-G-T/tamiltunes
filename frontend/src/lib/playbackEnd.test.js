import { describe, it, expect } from 'vitest';
import {
  resolveDuration,
  durationsAgree,
  remainingSeconds,
  isNearEnd,
  pauseKind,
  stallShouldFinish,
  errorAction,
  syntheticNextDelayMs,
  verifyResolvedTrack,
  NEAR_END_SECONDS,
  STALL_FINISH_MS,
  SYNTHETIC_NEXT_MS,
  SYNTHETIC_NEXT_SLOW_MS,
} from './playbackEnd';

describe('one length per song', () => {
  it('the audio element wins, the catalog only fills in when the element has no length', () => {
    expect(resolveDuration({ audioDuration: 328, catalogDuration: 379 })).toBe(328);
    expect(resolveDuration({ audioDuration: NaN, catalogDuration: 379 })).toBe(379);
    expect(resolveDuration({ audioDuration: Infinity, catalogDuration: 200 })).toBe(200);
    expect(resolveDuration({ audioDuration: 0, catalogDuration: undefined })).toBe(0);
    expect(resolveDuration()).toBe(0);
  });
  it('a catalog length that differs by more than a few seconds is not trusted', () => {
    expect(durationsAgree(328, 330)).toBe(true);
    expect(durationsAgree(328, 379)).toBe(false);
    expect(durationsAgree(328, 0)).toBe(false);
  });
});

describe('near the end', () => {
  it('counts only the last 8 seconds of the REAL length (never cuts 25s early)', () => {
    expect(remainingSeconds({ currentTime: 322, duration: 328 })).toBe(6);
    expect(isNearEnd({ currentTime: 322, duration: 328 })).toBe(true);
    expect(isNearEnd({ currentTime: 300, duration: 328 })).toBe(false); // 28s remaining (> 8s)
    expect(isNearEnd({ currentTime: 322, duration: 379 })).toBe(false); // stale catalog length
    expect(isNearEnd({ currentTime: 0, duration: 10 })).toBe(false);
    expect(isNearEnd({ currentTime: 100, duration: NaN })).toBe(false);
    expect(NEAR_END_SECONDS).toBe(8);
  });
});

describe('a song whose stream stops early must still advance', () => {
  it("'pause' at the natural end keeps saying playing (the next song decides)", () => {
    expect(pauseKind({ ended: true, userPaused: false, currentTime: 328, duration: 328 })).toBe('finished');
  });
  it('a pause near the end that nobody asked for is suspect (finished if it stays paused)', () => {
    expect(pauseKind({ ended: false, userPaused: false, seeking: false, currentTime: 323, duration: 328 })).toBe('suspect');
  });
  it('the person pausing, or seeking, or pausing 20s before end is a normal pause', () => {
    expect(pauseKind({ ended: false, userPaused: true, currentTime: 323, duration: 328 })).toBe('normal');
    expect(pauseKind({ ended: false, userPaused: false, seeking: true, currentTime: 323, duration: 328 })).toBe('normal');
    expect(pauseKind({ ended: false, userPaused: false, currentTime: 308, duration: 328 })).toBe('normal');
  });
  it('stuck buffering near the end for 5 seconds is finished; earlier, or in the middle, is not', () => {
    expect(stallShouldFinish({ stalledForMs: STALL_FINISH_MS, currentTime: 323, duration: 328 })).toBe(true);
    expect(stallShouldFinish({ stalledForMs: 4000, currentTime: 323, duration: 328 })).toBe(false);
    expect(stallShouldFinish({ stalledForMs: 9000, currentTime: 300, duration: 328 })).toBe(false);
  });
  it('stuck buffering near the end while offline does not finish (offline should pause, not skip)', () => {
    expect(stallShouldFinish({ stalledForMs: STALL_FINISH_MS, currentTime: 323, duration: 328, online: false })).toBe(false);
  });
});

describe('errors & synthetic next scaling', () => {
  it('an error while offline always pauses instead of skipping or retrying', () => {
    expect(errorAction({ currentTime: 323, duration: 328, midSongErrors: 0, online: false })).toBe('pause-offline');
    expect(errorAction({ currentTime: 100, duration: 328, midSongErrors: 0, online: false })).toBe('pause-offline');
    expect(errorAction({ currentTime: 100, duration: 328, midSongErrors: 2, online: false })).toBe('pause-offline');
  });
  it('an error near the end advances', () => {
    expect(errorAction({ currentTime: 323, duration: 328, midSongErrors: 0 })).toBe('finish');
  });
  it('an error in the middle retries with backoff (2 retries), then skips', () => {
    expect(errorAction({ currentTime: 100, duration: 328, midSongErrors: 0 })).toBe('retry');
    expect(errorAction({ currentTime: 100, duration: 328, midSongErrors: 1 })).toBe('retry');
    expect(errorAction({ currentTime: 100, duration: 328, midSongErrors: 2 })).toBe('skip');
  });
  it('an error before the song really started tries the other stream addresses', () => {
    expect(errorAction({ currentTime: 0, duration: NaN })).toBe('candidates');
    expect(errorAction({ currentTime: 2, duration: 328 })).toBe('candidates');
  });
  it('scales synthetic next delay by network and disables when offline', () => {
    expect(syntheticNextDelayMs('offline')).toBeNull();
    expect(syntheticNextDelayMs('online:2g')).toBe(SYNTHETIC_NEXT_SLOW_MS);
    expect(syntheticNextDelayMs('online:3g')).toBe(SYNTHETIC_NEXT_SLOW_MS);
    expect(syntheticNextDelayMs('online:4g')).toBe(SYNTHETIC_NEXT_MS);
  });
});

describe('verifyResolvedTrack', () => {
  const baseSong = { id: 's1', title: 'Naa Ready', artist: 'Anirudh Ravichander', duration: 248 };

  it('accepts matching original track', () => {
    expect(verifyResolvedTrack(baseSong, { ...baseSong, streamUrl: 'https://aac.saavncdn.com/1.mp4' })).toEqual({ ok: true });
  });

  it('rejects a remix when the expected song is original', () => {
    const res = verifyResolvedTrack(baseSong, { id: 's2', title: 'Naa Ready (Remix)', artist: 'Anirudh', duration: 248, streamUrl: 'https://aac.saavncdn.com/2.mp4' });
    expect(res).toEqual({ ok: false, reason: 'unexpected_variant' });
  });

  it('rejects a different song or mismatched duration', () => {
    expect(verifyResolvedTrack(baseSong, { id: 's3', title: 'Completely Different Song', duration: 248, streamUrl: 'https://aac.saavncdn.com/3.mp4' })).toEqual({ ok: false, reason: 'title_mismatch' });
    expect(verifyResolvedTrack(baseSong, { id: 's4', title: 'Naa Ready', duration: 120, streamUrl: 'https://aac.saavncdn.com/4.mp4' })).toEqual({ ok: false, reason: 'duration_mismatch' });
  });
});
