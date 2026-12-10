import { describe, it, expect } from 'vitest';
import {
  CROSSFADE_OPTIONS,
  normalizeCrossfadeSec,
  loadCrossfadeSec,
  saveCrossfadeSec,
  isIosBrowser,
  shouldCrossfade,
  computeCrossfadeVolumes,
} from './crossfade';

describe('crossfade helpers', () => {
  it('supports Off (0), 2s, and 4s and persists to storage', () => {
    expect(CROSSFADE_OPTIONS).toEqual([0, 2, 4]);
    expect(normalizeCrossfadeSec(2)).toBe(2);
    expect(normalizeCrossfadeSec(4)).toBe(4);
    expect(normalizeCrossfadeSec(9)).toBe(0);

    const store = new Map();
    const storage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
    };
    expect(loadCrossfadeSec(storage)).toBe(0);
    saveCrossfadeSec(storage, 4);
    expect(loadCrossfadeSec(storage)).toBe(4);
  });

  it('gracefully bypasses crossfade on YouTube, iOS, repeat-one, or short tracks', () => {
    const base = { crossfadeSec: 4, isYouTube: false, isIos: false, repeatOne: false, duration: 180, currentTime: 176.5 };
    expect(shouldCrossfade(base)).toBe(true);
    expect(shouldCrossfade({ ...base, crossfadeSec: 0 })).toBe(false);
    expect(shouldCrossfade({ ...base, isYouTube: true })).toBe(false);
    expect(shouldCrossfade({ ...base, isIos: true })).toBe(false);
    expect(shouldCrossfade({ ...base, repeatOne: true })).toBe(false);
    expect(shouldCrossfade({ ...base, duration: 5, currentTime: 2 })).toBe(false);
    expect(shouldCrossfade({ ...base, currentTime: 170 })).toBe(false);
  });

  it('detects iOS browsers where HTMLAudioElement.volume is read-only', () => {
    expect(isIosBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' })).toBe(true);
    expect(isIosBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(false);
  });

  it('computes smooth crossfade volumes respecting master volume and mute', () => {
    expect(computeCrossfadeVolumes({ elapsedMs: 0, durationMs: 2000, masterVolume: 0.8 })).toEqual({
      outVolume: 0.8,
      inVolume: 0,
      done: false,
    });
    expect(computeCrossfadeVolumes({ elapsedMs: 1000, durationMs: 2000, masterVolume: 0.8 })).toEqual({
      outVolume: 0.4,
      inVolume: 0.4,
      done: false,
    });
    expect(computeCrossfadeVolumes({ elapsedMs: 2000, durationMs: 2000, masterVolume: 0.8 })).toEqual({
      outVolume: 0,
      inVolume: 0.8,
      done: true,
    });
    expect(computeCrossfadeVolumes({ elapsedMs: 1000, durationMs: 2000, masterVolume: 0.8, isMuted: true })).toEqual({
      outVolume: 0,
      inVolume: 0,
      done: true ? false : false,
    });
  });
});
