import { describe, it, expect } from 'vitest';
import {
  createEmptyAbLoop,
  setLoopPointA,
  setLoopPointB,
  clearAbLoop,
  shouldLoopAb,
  loadTrackPlaybackMode,
  saveTrackPlaybackMode,
} from './abLoop';
import { shouldCrossfade } from './crossfade';
import { getVideoId, canToggleVideo, engineFor, planSwitch } from './playbackLogic';

function makeMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

describe('Phase 3: Song/Video switching & A-B Loop', () => {
  it('validates Song <-> Video switching, mismatched/malformed videoId, and single active engine', () => {
    const validSong = {
      id: 'saavn_1',
      title: 'Munbe Vaa',
      streamUrl: 'https://cdn.example.com/munbe.mp4',
      videoId: 'dQw4w9WgXcQ',
    };
    expect(canToggleVideo(validSong)).toBe(true);
    expect(engineFor(validSong, 'audio')).toBe('audio');
    expect(engineFor(validSong, 'video')).toBe('youtube');
    expect(planSwitch({ song: validSong, currentMode: 'audio', targetMode: 'video' })).toEqual({ ok: true });
    expect(planSwitch({ song: validSong, currentMode: 'video', targetMode: 'audio' })).toEqual({ ok: true });

    const mismatched = { ...validSong, videoMismatch: true };
    expect(getVideoId(mismatched)).toBeNull();
    expect(canToggleVideo(mismatched)).toBe(false);
    expect(planSwitch({ song: mismatched, currentMode: 'audio', targetMode: 'video' })).toEqual({
      ok: false,
      reason: 'no-video',
    });

    const malformed = { ...validSong, videoId: 'not valid!' };
    expect(getVideoId(malformed)).toBeNull();
    expect(canToggleVideo(malformed)).toBe(false);

    const unavailable = new Set(['dQw4w9WgXcQ']);
    expect(engineFor(validSong, 'video', unavailable)).toBe('audio');
  });

  it('persists and loads per-track playback mode preference safely', () => {
    const storage = makeMemoryStorage();
    expect(loadTrackPlaybackMode(storage, 's1')).toBeNull();
    saveTrackPlaybackMode(storage, 's1', 'video');
    saveTrackPlaybackMode(storage, 's2', 'audio');
    expect(loadTrackPlaybackMode(storage, 's1')).toBe('video');
    expect(loadTrackPlaybackMode(storage, 's2')).toBe('audio');
  });

  it('sets A and B points, rejects invalid ranges, and activates loop', () => {
    let loop = createEmptyAbLoop();
    expect(setLoopPointB(loop, 20, 200)).toEqual({ ok: false, reason: 'missing-a', loop });

    const aRes = setLoopPointA(loop, 15, 200);
    expect(aRes.ok).toBe(true);
    loop = aRes.loop;
    expect(loop).toEqual({ a: 15, b: null, active: false });

    expect(setLoopPointB(loop, 10, 200).reason).toBe('b-before-a');
    expect(setLoopPointB(loop, 15.5, 200).reason).toBe('too-short');

    const bRes = setLoopPointB(loop, 42.5, 200);
    expect(bRes.ok).toBe(true);
    expect(bRes.loop).toEqual({ a: 15, b: 42.5, active: true });
  });

  it('loops only on HTML5 audio at or past B and disables crossfade while active', () => {
    const loop = { a: 20, b: 40, active: true };
    expect(shouldLoopAb({ loop, currentTime: 39.5, isYouTube: false })).toBe(false);
    expect(shouldLoopAb({ loop, currentTime: 40.0, isYouTube: false })).toBe(true);
    expect(shouldLoopAb({ loop, currentTime: 41.0, isYouTube: true })).toBe(false);

    expect(
      shouldCrossfade({
        crossfadeSec: 4,
        isYouTube: false,
        isIos: false,
        repeatOne: false,
        abLoopActive: true,
        duration: 42,
        currentTime: 39,
      })
    ).toBe(false);

    expect(clearAbLoop()).toEqual({ a: null, b: null, active: false });
  });
});
