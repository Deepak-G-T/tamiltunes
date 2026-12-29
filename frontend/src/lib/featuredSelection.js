export const PREV_HERO_KEY = 'tamiltunes_prev_hero_id';

/**
 * Deduplicate hero candidates by id and non-empty artwork URL, then select a
 * randomized lead track that avoids repeating the previous page visit's hero
 * whenever multiple eligible songs are available.
 */
export function selectFeaturedSlides(
  candidates = [],
  {
    storage = typeof window !== 'undefined' ? window.localStorage : null,
    random = Math.random,
    maxSlides = 4,
    pinnedId = null,
  } = {}
) {
  const seenIds = new Set();
  const seenImages = new Set();
  const unique = [];

  for (const item of candidates) {
    if (!item?.id || !item?.title || seenIds.has(item.id)) continue;
    const img = item.image || '';
    if (img && seenImages.has(img)) continue;
    seenIds.add(item.id);
    if (img) seenImages.add(img);
    unique.push(item);
  }

  if (unique.length === 0) return [];

  if (pinnedId) {
    const pinned = unique.find((s) => s.id === pinnedId);
    if (pinned) {
      return [pinned, ...unique.filter((s) => s.id !== pinned.id)].slice(0, maxSlides);
    }
  }

  if (unique.length === 1) {
    try {
      storage?.setItem(PREV_HERO_KEY, unique[0].id);
    } catch { /* ignore storage quota */ }
    return unique;
  }

  let prevId = null;
  try {
    prevId = storage?.getItem(PREV_HERO_KEY) || null;
  } catch { /* ignore */ }

  const eligible = unique.filter((s) => s.id !== prevId);
  const pool = eligible.length > 0 ? eligible : unique;
  const rawIdx = Math.floor(Math.max(0, Math.min(0.999999, random())) * pool.length);
  const chosen = pool[rawIdx] || pool[0];

  try {
    storage?.setItem(PREV_HERO_KEY, chosen.id);
  } catch { /* ignore storage quota */ }

  return [chosen, ...unique.filter((s) => s.id !== chosen.id)].slice(0, maxSlides);
}
