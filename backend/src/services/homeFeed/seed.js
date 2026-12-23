// A small seeded random generator: the same seed always gives the same sequence, so a person's home page
// keeps its order for the whole day (refresh, Back button) and looks fresh tomorrow.
import { IST_OFFSET_MS } from './config.js';

/** Turn text into a 32-bit number (xmur3). */
export function hashSeed(text) {
  let h = 1779033703 ^ String(text).length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32: returns a function that gives numbers in [0, 1). */
export function rngFrom(seedText) {
  let a = hashSeed(seedText);
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The day used in the seed (UTC), e.g. "2026-11-18". */
export const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/** Indian Standard Time (UTC+05:30) calendar day key, e.g. "2026-12-24". */
export const istDayKey = (now = Date.now()) => new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);

/** Indian Standard Time (UTC+05:30) Monday-anchored week key, e.g. "2026-W52". */
export function istWeekKey(now = Date.now()) {
  const d = new Date(now + IST_OFFSET_MS);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Coarse bucket key for configurable refresh intervals (e.g. 30m, 2h, 4h, 6h). */
export function intervalBucketKey(now = Date.now(), intervalMs = 30 * 60 * 1000) {
  const step = Math.max(1000, Number(intervalMs) || 30 * 60 * 1000);
  return Math.floor(now / step);
}

/** IST time-of-day slot for contextual recommendations. */
export function istTimeOfDaySlot(now = Date.now()) {
  const h = new Date(now + IST_OFFSET_MS).getUTCHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

/**
 * Weighted random order without replacement (Efraimidis-Spirakis): heavier items tend to come first, but not always.
 * @param {{ item: any, weight: number }[]} entries
 */
export function weightedOrder(entries, rng) {
  return entries
    .map((e) => ({ e, k: Math.pow(Math.max(rng(), 1e-12), 1 / Math.max(e.weight, 1e-6)) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.e.item);
}
