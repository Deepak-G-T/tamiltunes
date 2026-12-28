import { describe, it, expect } from 'vitest';
import {
  createQueueState,
  playFromContext,
  playFromSearch,
  removeFromUpcoming,
  previous,
  setRepeat,
  setShuffle,
  toFlatQueue,
} from '../../lib/radioQueue';
import { toSaved, fromSaved } from '../../lib/queuePersist';
import { advanceToEligible } from './queueManager';
import { createTransitionController } from './transitionController';

const makeSong = (n) => ({
  id: `song_${n}`,
  title: `Tamil Track ${n}`,
  artist: `Artist ${n}`,
  album: `Album ${n}`,
  duration: 210 + n,
  streamUrl: `https://cdn.example.com/track_${n}.mp3`,
});

const FIVE_SONGS = [makeSong(1), makeSong(2), makeSong(3), makeSong(4), makeSong(5)];

describe('Queue playback flow with 5 distinct songs', () => {
  it('plays the first queued song and advances sequentially through all 5 songs on track end', () => {
    const ctrl = createTransitionController({ debug: false });
    let state = playFromContext(createQueueState({ repeat: 'off' }), {
      songs: FIVE_SONGS,
      index: 0,
      type: 'playlist',
    });

    expect(state.current.id).toBe('song_1');
    const playedOrder = [state.current.id];

    for (let step = 0; step < 4; step += 1) {
      const inst = ctrl.beginPlayback({ song: state.current, upcoming: state.upcoming });
      const tx = ctrl.beginTransition({ reason: 'ended', instanceId: inst, currentSong: state.current });
      expect(tx.ok).toBe(true);

      // Duplicate ended event for the same playback instance must be rejected
      const dupTx = ctrl.beginTransition({ reason: 'ended', instanceId: inst, currentSong: state.current });
      expect(dupTx.ok).toBe(false);

      const res = advanceToEligible(state, { reason: 'ended' });
      expect(res.status).toBe('playing');
      ctrl.finishTransition(tx.transitionId);
      state = res.state;
      playedOrder.push(state.current.id);
    }

    expect(playedOrder).toEqual(['song_1', 'song_2', 'song_3', 'song_4', 'song_5']);

    // After the 5th song ends with repeat off, playback ends without repeating
    const finalRes = advanceToEligible(state, { reason: 'ended' });
    expect(finalRes.status).toBe('ended');
    expect(finalRes.song).toBeNull();
  });

  it('Next advances exactly one position and Previous returns to the previous song', () => {
    let state = playFromContext(createQueueState(), { songs: FIVE_SONGS, index: 0, type: 'playlist' });
    expect(state.current.id).toBe('song_1');

    // Next -> song_2
    let res = advanceToEligible(state, { reason: 'skip' });
    expect(res.status).toBe('playing');
    state = res.state;
    expect(state.current.id).toBe('song_2');

    // Next -> song_3
    res = advanceToEligible(state, { reason: 'skip' });
    expect(res.status).toBe('playing');
    state = res.state;
    expect(state.current.id).toBe('song_3');

    // Previous when > 3s restarts current song (song_3)
    const restart = previous(state, { currentTime: 15, restartThreshold: 3 });
    expect(restart.status).toBe('restart');
    expect(restart.song.id).toBe('song_3');

    // Previous when <= 3s returns to song_2, and puts song_3 back at front of upcoming
    const back = previous(state, { currentTime: 1.5, restartThreshold: 3 });
    expect(back.status).toBe('playing');
    expect(back.song.id).toBe('song_2');
    expect(back.state.upcoming[0].song.id).toBe('song_3');
  });

  it('removing a song updates the queue cleanly without breaking advancement', () => {
    let state = playFromContext(createQueueState(), { songs: FIVE_SONGS, index: 0, type: 'playlist' });
    // upcoming is [song_2, song_3, song_4, song_5]; remove song_3 (index 1)
    state = removeFromUpcoming(state, 1);
    expect(state.upcoming.map((e) => e.song.id)).toEqual(['song_2', 'song_4', 'song_5']);

    const r1 = advanceToEligible(state, { reason: 'ended' });
    expect(r1.song.id).toBe('song_2');
    const r2 = advanceToEligible(r1.state, { reason: 'ended' });
    expect(r2.song.id).toBe('song_4');
  });

  it('survives persistence round-trip (navigation/reload) with all 5 songs intact', () => {
    let state = playFromContext(createQueueState(), { songs: FIVE_SONGS, index: 1, type: 'playlist' });
    const saved = toSaved(state, { positionSec: 42 });
    const songsById = Object.fromEntries(FIVE_SONGS.map((s) => [s.id, s]));
    const restored = fromSaved(saved, songsById);

    expect(restored).not.toBeNull();
    expect(restored.currentSong.id).toBe('song_2');
    expect(restored.positionSec).toBe(42);
    const flat = toFlatQueue(restored.state);
    expect(flat.queue.map((s) => s.id)).toEqual(['song_1', 'song_2', 'song_3', 'song_4', 'song_5']);
    expect(flat.queueIndex).toBe(1);
  });

  it('Repeat One repeats only on ended, and Repeat All restarts only after the last song', () => {
    let state = playFromContext(setRepeat(createQueueState(), 'one'), { songs: FIVE_SONGS, index: 0, type: 'playlist' });

    // Ended with repeat=one -> repeats song_1
    const rep = advanceToEligible(state, { reason: 'ended' });
    expect(rep.status).toBe('repeat-one');
    expect(rep.song.id).toBe('song_1');

    // Manual skip with repeat=one -> advances to song_2
    const skip = advanceToEligible(state, { reason: 'skip' });
    expect(skip.status).toBe('playing');
    expect(skip.song.id).toBe('song_2');

    // Repeat All restarts only after song_5
    let allState = playFromContext(setRepeat(createQueueState(), 'all'), { songs: FIVE_SONGS, index: 4, type: 'playlist' });
    expect(allState.current.id).toBe('song_5');
    expect(allState.upcoming.length).toBe(0);

    const wrapped = advanceToEligible(allState, { reason: 'ended' });
    expect(wrapped.status).toBe('playing');
    expect(wrapped.song.id).toBe('song_1');
    expect(wrapped.state.upcoming.map((e) => e.song.id)).toEqual(['song_2', 'song_3', 'song_4', 'song_5']);
  });

  it('shuffle and radio duplicate suppression never cause accidental repetition of the same song', () => {
    const state = playFromContext(setShuffle(createQueueState(), true), {
      songs: FIVE_SONGS,
      index: 0,
      type: 'playlist',
      rng: () => 0.4,
    });
    const ids = [state.current.id, ...state.upcoming.map((e) => e.song.id)];
    expect(new Set(ids).size).toBe(5);

    const radio = playFromSearch(createQueueState(), FIVE_SONGS[0], { fallback: FIVE_SONGS });
    expect(radio.current.id).toBe('song_1');
    expect(radio.fallback.some((s) => s.id === 'song_1')).toBe(false);
  });
});
