import { describe, it, expect } from 'vitest';
import {
  extractDominantColors,
  generatePaletteFromSwatches,
  contrastRatio,
  hexToRgb,
  createPaletteCache,
  createPaletteRequestTracker,
  DEFAULT_DARK_PALETTE,
  PALETTE_CACHE_VERSION,
} from './themePalette.js';

function makeSolidBuffer(r, g, b, a = 255, count = 48 * 48) {
  const buf = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

function makeMultiColorBuffer(regions) {
  const total = 48 * 48;
  const buf = new Uint8ClampedArray(total * 4);
  let idx = 0;
  for (const { rgb, fraction } of regions) {
    const n = Math.round(total * fraction);
    for (let i = 0; i < n && idx < total; i++, idx++) {
      buf[idx * 4] = rgb[0];
      buf[idx * 4 + 1] = rgb[1];
      buf[idx * 4 + 2] = rgb[2];
      buf[idx * 4 + 3] = 255;
    }
  }
  while (idx < total) {
    const [r, g, b] = regions[0].rgb;
    buf[idx * 4] = r;
    buf[idx * 4 + 1] = g;
    buf[idx * 4 + 2] = b;
    buf[idx * 4 + 3] = 255;
    idx++;
  }
  return buf;
}

function assertPaletteContrastAA(palette) {
  const bg1 = hexToRgb(palette.bg1);
  const bg2 = hexToRgb(palette.bg2);
  const text = hexToRgb(palette.text);
  const muted = hexToRgb(palette.textMuted);
  const accent = hexToRgb(palette.accent);
  const accent2 = hexToRgb(palette.accent2);

  expect(contrastRatio(text, bg1)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(text, bg2)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(muted, bg1)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(muted, bg2)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(accent, bg1)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(accent, bg2)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(accent2, bg1)).toBeGreaterThanOrEqual(3.0);
  expect(contrastRatio(accent2, bg2)).toBeGreaterThanOrEqual(3.0);
}

describe('themePalette engine', () => {
  it('quantizes multi-color artwork into 4-6 dominant swatches', () => {
    const buf = makeMultiColorBuffer([
      { rgb: [220, 70, 30], fraction: 0.45 },
      { rgb: [30, 160, 210], fraction: 0.30 },
      { rgb: [235, 195, 45], fraction: 0.15 },
      { rgb: [248, 248, 248], fraction: 0.10 }, // near-white ignored
    ]);
    const swatches = extractDominantColors(buf, 6);
    expect(swatches.length).toBeGreaterThanOrEqual(4);
    expect(swatches.length).toBeLessThanOrEqual(6);
    const totalWeight = swatches.reduce((acc, s) => acc + s.weight, 0);
    expect(totalWeight).toBeCloseTo(1, 2);
  });

  it('handles edge-case fixtures (dark, bright, monochrome, low-sat, multi, transparent) with AA contrast', () => {
    const fixtures = [
      { name: 'very-dark', buf: makeSolidBuffer(12, 14, 18) },
      { name: 'very-bright', buf: makeSolidBuffer(250, 248, 242) },
      { name: 'monochrome', buf: makeMultiColorBuffer([{ rgb: [80, 80, 80], fraction: 0.5 }, { rgb: [180, 180, 180], fraction: 0.5 }]) },
      { name: 'low-saturation', buf: makeSolidBuffer(132, 122, 118) },
      {
        name: 'many-colors',
        buf: makeMultiColorBuffer([
          { rgb: [240, 90, 40], fraction: 0.25 },
          { rgb: [35, 190, 140], fraction: 0.25 },
          { rgb: [240, 190, 40], fraction: 0.25 },
          { rgb: [180, 70, 210], fraction: 0.25 },
        ]),
      },
      { name: 'transparent', buf: makeSolidBuffer(200, 50, 50, 0) },
    ];

    for (const fx of fixtures) {
      const swatches = extractDominantColors(fx.buf, 6);
      const palette = generatePaletteFromSwatches(swatches);
      assertPaletteContrastAA(palette);
      // Backgrounds must always stay dark cinematic
      expect(hexToRgb(palette.bg1)[0]).toBeLessThan(80);
      expect(hexToRgb(palette.bg2)[0]).toBeLessThan(60);
    }

    expect(generatePaletteFromSwatches([])).toEqual(DEFAULT_DARK_PALETTE);
  });

  it('caches palettes in memory and versioned bounded localStorage', () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    };
    const cache = createPaletteCache({ storage: mockStorage, maxEntries: 3 });
    const p1 = generatePaletteFromSwatches([{ rgb: [210, 80, 40], weight: 1 }]);
    cache.set('https://example.com/1.jpg', p1);
    cache.set('https://example.com/2.jpg', p1);
    cache.set('https://example.com/3.jpg', p1);
    cache.set('https://example.com/4.jpg', p1);

    expect(cache.size()).toBe(3);
    expect(cache.get('https://example.com/1.jpg')).toBeNull();
    expect(cache.get('https://example.com/4.jpg')?.accent).toBe(p1.accent);

    // Reload from storage in a fresh cache instance
    const reloaded = createPaletteCache({ storage: mockStorage, maxEntries: 3 });
    expect(reloaded.get('https://example.com/4.jpg')?.accent).toBe(p1.accent);
    const saved = JSON.parse(store.get('tt_theme_palette_cache_v1'));
    expect(saved.version).toBe(PALETTE_CACHE_VERSION);
  });

  it('protects against out-of-order async extraction races', async () => {
    const tracker = createPaletteRequestTracker();
    let applied = null;

    const req1 = tracker.next();
    const req2 = tracker.next();

    // Simulate req2 finishing before req1
    await Promise.resolve();
    if (tracker.isCurrent(req2)) applied = 'song-2';
    await Promise.resolve();
    if (tracker.isCurrent(req1)) applied = 'song-1';

    expect(applied).toBe('song-2');
  });
});
