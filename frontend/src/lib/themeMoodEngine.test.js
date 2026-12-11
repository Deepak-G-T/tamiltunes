import { describe, it, expect } from 'vitest';
import {
  MOOD_THEMES,
  detectSongMood,
  buildMoodPalette,
  scalePaletteIntensity,
} from './themeMoodEngine.js';
import { contrastRatio, hexToRgb } from './themePalette.js';

describe('themeMoodEngine', () => {
  it('detects all 8 music moods deterministically from song metadata', () => {
    expect(detectSongMood({ title: 'Kadhal Kanave', artist: 'Anirudh' })).toBe('romantic');
    expect(detectSongMood({ title: 'Alone', artist: 'Marshmello' })).toBe('party');
    expect(detectSongMood({ title: 'Moonlit Lo-Fi Breeze' })).toBe('chill');
    expect(detectSongMood({ title: 'Mazhai Kaatru Forest' })).toBe('nature');
    expect(detectSongMood({ title: 'Gramathu Folk Gaana' })).toBe('folk');
    expect(detectSongMood({ title: 'Vikram Mass Rock Anthem' })).toBe('rock');
    expect(detectSongMood({ title: 'Kanneer Sad Memories' })).toBe('sad');
    expect(detectSongMood({ title: 'Carnatic Veena Raga' })).toBe('classical');
  });

  it('builds WCAG-AA compliant dark palettes for all 8 mood themes', () => {
    expect(MOOD_THEMES).toHaveLength(8);
    for (const m of MOOD_THEMES) {
      const p = buildMoodPalette(m.id, 0.9);
      const bg1 = hexToRgb(p.bg1);
      const bg2 = hexToRgb(p.bg2);
      expect(contrastRatio(hexToRgb(p.text), bg1)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(p.text), bg2)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(p.accent), bg1)).toBeGreaterThanOrEqual(4.5);
      expect(p.mood).toBe(m.id);
    }
  });

  it('scales intensity while preserving AA contrast', () => {
    const base = buildMoodPalette('party', 0.95);
    const subtle = scalePaletteIntensity(base, 0.45);
    expect(contrastRatio(hexToRgb(subtle.text), hexToRgb(subtle.bg1))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(hexToRgb(subtle.accent), hexToRgb(subtle.bg1))).toBeGreaterThanOrEqual(4.5);
  });
});
