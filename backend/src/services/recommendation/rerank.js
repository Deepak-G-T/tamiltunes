/**
 * Stage 3: Smart Queue Re-ranker
 * Applies MMR diversity, max 2 consecutive songs by the same artist,
 * soft mood-flow penalty (never a hard block), and ~15% exploration slots.
 */
import { splitPeople } from './retrieval.js';

const MOOD_ENERGY = {
  kuthu: 3,
  melody: 1,
  devotional: 0,
  sad: 0,
};

export function primaryArtist(song) {
  return splitPeople(song?.artist || song?.singers)[0] || '';
}

function moodJumpPenalty(prevSong, candSong) {
  const m1 = String(prevSong?.moodTag || '').trim().toLowerCase();
  const m2 = String(candSong?.moodTag || '').trim().toLowerCase();
  if (!m1 || !m2 || !(m1 in MOOD_ENERGY) || !(m2 in MOOD_ENERGY)) return 0; // untagged = 0 penalty
  const diff = Math.abs(MOOD_ENERGY[m1] - MOOD_ENERGY[m2]);
  if (diff >= 3) return 0.12; // soft penalty for kuthu <-> devotional/sad jump
  if (diff === 2) return 0.06;
  return 0;
}

function similarityBetween(a, b) {
  if (!a || !b) return 0;
  let sim = 0;
  if (primaryArtist(a) && primaryArtist(a) === primaryArtist(b)) sim += 0.6;
  if (a.composer && b.composer && String(a.composer).toLowerCase() === String(b.composer).toLowerCase()) sim += 0.25;
  if (a.album && b.album && String(a.album).toLowerCase() === String(b.album).toLowerCase()) sim += 0.15;
  return Math.min(1, sim);
}

/**
 * Re-rank scored candidates into final `limit` items.
 */
export function rerankCandidates(scored, {
  limit = 20,
  mmrLambda = 0.75,
  explorationRatio = 0.15,
  maxConsecutiveSameArtist = 2,
} = {}) {
  if (!Array.isArray(scored) || !scored.length || limit <= 0) return [];

  const targetTotal = Math.min(limit, scored.length);
  const explorationTarget = Math.max(0, Math.round(targetTotal * explorationRatio));

  const remaining = [...scored];
  const selected = [];
  let explorationCount = 0;

  const violatesArtistCap = (cand) => {
    const art = primaryArtist(cand);
    if (!art || selected.length < maxConsecutiveSameArtist) return false;
    const tail = selected.slice(-maxConsecutiveSameArtist);
    return tail.every((s) => primaryArtist(s) === art);
  };

  while (selected.length < targetTotal && remaining.length > 0) {
    const slotsLeft = targetTotal - selected.length;
    const needExploration = explorationCount < explorationTarget && slotsLeft <= (explorationTarget - explorationCount + 1);

    let bestIdx = -1;
    let bestUtility = -Infinity;

    // First pass respects maxConsecutiveSameArtist; fallback pass allows any if forced
    for (const enforceCap of [true, false]) {
      for (let i = 0; i < remaining.length; i += 1) {
        const cand = remaining[i];
        if (enforceCap && violatesArtistCap(cand)) continue;
        if (needExploration && !cand._isUnseen) continue;

        const maxSim = selected.reduce((m, s) => Math.max(m, similarityBetween(s, cand)), 0);
        const softMoodPen = selected.length > 0 ? moodJumpPenalty(selected[selected.length - 1], cand) : 0;
        const mmrUtility = mmrLambda * (cand._score || 0) - (1 - mmrLambda) * maxSim - softMoodPen;

        if (mmrUtility > bestUtility) {
          bestUtility = mmrUtility;
          bestIdx = i;
        }
      }
      if (bestIdx !== -1) break;
    }

    // If exploration-only pass found no unseen left, pick best regardless of unseen
    if (bestIdx === -1) {
      for (let i = 0; i < remaining.length; i += 1) {
        if (!violatesArtistCap(remaining[i])) { bestIdx = i; break; }
      }
      if (bestIdx === -1) bestIdx = 0;
    }

    const [picked] = remaining.splice(bestIdx, 1);
    const isExpSlot = Boolean(picked._isUnseen && explorationCount < explorationTarget && (needExploration || selected.length % 6 === 5));
    if (isExpSlot) {
      explorationCount += 1;
      picked.reasons = [...(picked.reasons || []), 'exploration slot (~15%)'];
    }
    selected.push({ ...picked, _isExploration: isExpSlot });
  }

  return selected;
}
