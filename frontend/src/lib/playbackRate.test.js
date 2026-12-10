import { describe, it, expect } from 'vitest';
import {
  PLAYBACK_RATES,
  normalizePlaybackRate,
  nextPlaybackRate,
  loadPlaybackRate,
  savePlaybackRate,
} from './playbackRate';

describe('playbackRate helpers', () => {
  it('supports 0.75x, 1x, 1.25x, 1.5x and cycles cleanly', () => {
    expect(PLAYBACK_RATES).toEqual([0.75, 1, 1.25, 1.5]);
    expect(nextPlaybackRate(1)).toBe(1.25);
    expect(nextPlaybackRate(1.25)).toBe(1.5);
    expect(nextPlaybackRate(1.5)).toBe(0.75);
    expect(nextPlaybackRate(0.75)).toBe(1);
    expect(normalizePlaybackRate(99)).toBe(1);
  });

  it('persists and restores playback rate from storage', () => {
    const store = new Map();
    const storage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
    };
    expect(loadPlaybackRate(storage)).toBe(1);
    savePlaybackRate(storage, 1.25);
    expect(loadPlaybackRate(storage)).toBe(1.25);
  });
});
