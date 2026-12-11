/**
 * Pure geometry helpers for Vinyl Stage tonearm and Cassette Deck tape reels.
 */

const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export function computeProgress(currentTime, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return clamp01((Number(currentTime) || 0) / duration);
}

/**
 * Tonearm angle in degrees:
 * - Outer groove at progress=0 -> 22 deg
 * - Inner groove at progress=1 -> 38 deg
 * - When paused and not reduced-motion, lifts slightly outward (-4 deg) to cue lifted arm.
 */
export function computeTonearmAngle(progress, { isPlaying = false, reduceEffects = false } = {}) {
  const p = clamp01(progress);
  const grooveAngle = 22 + p * 16; // 22..38 deg
  if (reduceEffects) return Number(grooveAngle.toFixed(2));
  return Number((isPlaying ? grooveAngle : grooveAngle - 4).toFixed(2));
}

/**
 * Cassette tape reel fill factors (0.38..1.0) representing tape wound on left vs right reel.
 * Uses area-preserving square-root interpolation so total tape looks physically conserved.
 */
export function computeCassetteReels(progress) {
  const p = clamp01(progress);
  const minR = 0.38;
  const maxR = 1.0;
  const r2Min = minR * minR;
  const r2Max = maxR * maxR;
  const leftRadius = Math.sqrt(r2Max - p * (r2Max - r2Min));
  const rightRadius = Math.sqrt(r2Min + p * (r2Max - r2Min));
  return {
    leftFill: Number(leftRadius.toFixed(3)),
    rightFill: Number(rightRadius.toFixed(3)),
  };
}
