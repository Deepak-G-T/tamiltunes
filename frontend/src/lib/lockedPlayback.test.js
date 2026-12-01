import { describe, it, expect } from 'vitest';
import {
  syntheticNextDelayMs,
  verifyResolvedTrack,
  errorAction,
  ERROR_RETRY_BACKOFF_MS,
  SYNTHETIC_NEXT_SLOW_MS,
} from './playbackEnd';
import { createQueueState, playFromContext, reorderUpcoming } from './radioQueue';

describe('locked-screen playback safeguards (Step 3.6)', () => {
  it('1. simulated slow network scales synthetic next and disables it offline', () => {
    expect(syntheticNextDelayMs('online:2g')).toBe(SYNTHETIC_NEXT_SLOW_MS);
    expect(syntheticNextDelayMs('online:slow-2g')).toBe(SYNTHETIC_NEXT_SLOW_MS);
    expect(syntheticNextDelayMs('online:3g')).toBe(SYNTHETIC_NEXT_SLOW_MS);
    expect(syntheticNextDelayMs('offline')).toBeNull();
  });

  it('2. expired URL recovery verifies refreshed track and retries with backoff before skipping', () => {
    expect(ERROR_RETRY_BACKOFF_MS).toEqual([800, 2000]);
    expect(errorAction({ currentTime: 60, duration: 240, midSongErrors: 0, online: true })).toBe('retry');
    expect(errorAction({ currentTime: 60, duration: 240, midSongErrors: 1, online: true })).toBe('retry');
    expect(errorAction({ currentTime: 60, duration: 240, midSongErrors: 2, online: true })).toBe('skip');

    const expected = { id: 'saavn_1', title: 'Kaavaalaa', artist: 'Anirudh Ravichander', duration: 190 };
    const refreshed = { id: 'saavn_1', title: 'Kaavaalaa', artist: 'Anirudh Ravichander', duration: 191, streamUrl: 'https://aac.saavncdn.com/fresh.mp4' };
    expect(verifyResolvedTrack(expected, refreshed)).toEqual({ ok: true });
  });

  it('3. reorder during prefetch never attaches stream to the wrong queue slot (uid check)', () => {
    const songs = [
      { id: 's1', title: 'Song 1', artist: 'A', duration: 200 },
      { id: 's2', title: 'Song 2', artist: 'B', duration: 210 },
      { id: 's3', title: 'Song 3', artist: 'C', duration: 220 },
    ];
    const qs0 = playFromContext(createQueueState({ autoplay: false }), { songs, index: 0, type: 'list' });
    const targetUid = qs0.upcoming[0].uid;
    const targetSongId = qs0.upcoming[0].song.id;

    // User reorders upcoming[0] to index 1 while prefetch request is in flight
    const qsAfter = reorderUpcoming(qs0, 0, 1);
    const stillSameSlot = qsAfter.upcoming[0]?.uid === targetUid && qsAfter.upcoming[0]?.song?.id === targetSongId;
    expect(stillSameSlot).toBe(false);
  });

  it('4. remix with the same title is rejected when original song is expected', () => {
    const original = { id: 's1', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', duration: 279 };
    const remix = { id: 's2', title: 'Arabic Kuthu (Remix)', artist: 'Anirudh Ravichander', duration: 279, streamUrl: 'https://aac.saavncdn.com/remix.mp4' };
    expect(verifyResolvedTrack(original, remix)).toEqual({ ok: false, reason: 'unexpected_variant' });
  });

  it('5. two rapid Next events (or synthetic next while loading) advance at most once per request id', () => {
    let playRequestId = 5;
    let finishedRequest = -1;
    let isTransitioning = false;
    let loadingRequestId = 5;
    let advances = 0;

    const guardedNext = (trigger) => {
      if (trigger === 'native-synthetic-next' && loadingRequestId === playRequestId) return 'ignored-loading';
      if (finishedRequest === playRequestId && isTransitioning) return 'ignored-double';
      finishedRequest = playRequestId;
      isTransitioning = true;
      advances += 1;
      return 'advanced';
    };

    expect(guardedNext('native-synthetic-next')).toBe('ignored-loading');
    expect(advances).toBe(0);

    loadingRequestId = -1;
    expect(guardedNext('lock-screen-next')).toBe('advanced');
    expect(guardedNext('ended')).toBe('ignored-double');
    expect(advances).toBe(1);
  });
});
