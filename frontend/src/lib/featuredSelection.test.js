import { describe, it, expect } from 'vitest';
import { selectFeaturedSlides, PREV_HERO_KEY } from './featuredSelection';

const makeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
};

const makeSongs = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: `song_${i + 1}`,
    title: `Tamil Hit ${i + 1}`,
    artist: `Artist ${i + 1}`,
    image: `https://example.com/art_${i + 1}.jpg`,
  }));

describe('selectFeaturedSlides dynamic refresh selection', () => {
  it('never repeats the immediately previous hero across 15 simulated page reloads when alternatives exist', () => {
    const storage = makeStorage();
    const songs = makeSongs(6);
    const chosenIds = [];
    for (let i = 0; i < 15; i += 1) {
      const slides = selectFeaturedSlides(songs, {
        storage,
        random: () => ((i * 0.37) % 1),
      });
      expect(slides.length).toBe(4);
      const lead = slides[0].id;
      if (i > 0) {
        expect(lead).not.toBe(chosenIds[i - 1]);
      }
      chosenIds.push(lead);
      expect(storage.getItem(PREV_HERO_KEY)).toBe(lead);
    }
    expect(new Set(chosenIds).size).toBeGreaterThan(1);
  });

  it('keeps selection stable during the same page session when pinnedId is provided', () => {
    const storage = makeStorage();
    const songs = makeSongs(5);
    const initial = selectFeaturedSlides(songs, { storage, random: () => 0.4 });
    const pinnedId = initial[0].id;
    const rerendered = selectFeaturedSlides(songs, { storage, random: () => 0.9, pinnedId });
    expect(rerendered[0].id).toBe(pinnedId);
  });

  it('returns single song when only one eligible track exists', () => {
    const storage = makeStorage();
    const one = makeSongs(1);
    const res1 = selectFeaturedSlides(one, { storage });
    const res2 = selectFeaturedSlides(one, { storage });
    expect(res1.map((s) => s.id)).toEqual(['song_1']);
    expect(res2.map((s) => s.id)).toEqual(['song_1']);
  });

  it('returns empty array on empty input and deduplicates repeated artwork', () => {
    const storage = makeStorage();
    expect(selectFeaturedSlides([], { storage })).toEqual([]);
    const dupArt = [
      { id: 'a', title: 'Song A', image: 'https://example.com/same.jpg' },
      { id: 'b', title: 'Song B', image: 'https://example.com/same.jpg' },
      { id: 'c', title: 'Song C', image: 'https://example.com/other.jpg' },
    ];
    const res = selectFeaturedSlides(dupArt, { storage, random: () => 0 });
    expect(res.map((s) => s.id)).toEqual(['a', 'c']);
  });
});
