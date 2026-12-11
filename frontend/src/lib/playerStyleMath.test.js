import { describe, it, expect } from 'vitest';
import { computeProgress, computeTonearmAngle, computeCassetteReels } from './playerStyleMath.js';
import { getPreferredPlayerStyle, setPreferredPlayerStyle, DEFAULT_PLAYER_STYLE } from './taste.js';

describe('playerStyleMath & preferences', () => {
  it('computes clamped progress safely', () => {
    expect(computeProgress(0, 0)).toBe(0);
    expect(computeProgress(60, 120)).toBe(0.5);
    expect(computeProgress(200, 120)).toBe(1);
    expect(computeProgress(-5, 120)).toBe(0);
  });

  it('tracks tonearm angle from outer to inner groove and lifts on pause', () => {
    const startPlaying = computeTonearmAngle(0, { isPlaying: true });
    const midPlaying = computeTonearmAngle(0.5, { isPlaying: true });
    const endPlaying = computeTonearmAngle(1, { isPlaying: true });
    expect(startPlaying).toBe(22);
    expect(midPlaying).toBe(30);
    expect(endPlaying).toBe(38);

    const midPaused = computeTonearmAngle(0.5, { isPlaying: false });
    expect(midPaused).toBeLessThan(midPlaying);

    const midReduced = computeTonearmAngle(0.5, { isPlaying: false, reduceEffects: true });
    expect(midReduced).toBe(midPlaying);
  });

  it('winds cassette tape from left reel to right reel while conserving area', () => {
    const start = computeCassetteReels(0);
    const mid = computeCassetteReels(0.5);
    const end = computeCassetteReels(1);
    expect(start.leftFill).toBeGreaterThan(start.rightFill);
    expect(end.rightFill).toBeGreaterThan(end.leftFill);
    expect(mid.leftFill).toBeCloseTo(mid.rightFill, 2);
  });

  it('defaults playerStyle to artwork on new installs and persists valid choices', () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    };
    expect(getPreferredPlayerStyle(mockStorage)).toBe(DEFAULT_PLAYER_STYLE);
    expect(DEFAULT_PLAYER_STYLE).toBe('artwork');

    setPreferredPlayerStyle('cassette', mockStorage);
    expect(getPreferredPlayerStyle(mockStorage)).toBe('cassette');

    setPreferredPlayerStyle('invalid', mockStorage);
    expect(getPreferredPlayerStyle(mockStorage)).toBe('artwork');
  });
});
