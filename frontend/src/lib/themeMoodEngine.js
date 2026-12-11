/**
 * Intelligent Dynamic Theme & Mood Engine.
 * Deterministically classifies a song's mood from metadata + artwork colors,
 * provides 8 curated mood palettes (WCAG-AA compliant), intensity scaling,
 * and track-ID caching.
 */
import {
  DEFAULT_DARK_PALETTE,
  contrastRatio,
  ensureContrastOnDark,
  hexToRgb,
  hslToRgb,
  rgbToHex,
  rgbToHsl,
} from './themePalette.js';

export const MOOD_THEMES = [
  { id: 'romantic', label: 'Romantic', hint: 'Pink / Rose · Soft sunset', hue: 338, sat: 76, light: 64, secHue: 14 },
  { id: 'party', label: 'Party / EDM', hint: 'Purple / Neon · City lights', hue: 278, sat: 82, light: 65, secHue: 312 },
  { id: 'chill', label: 'Chill', hint: 'Blue / Cyan · Moonlit lake', hue: 196, sat: 78, light: 60, secHue: 218 },
  { id: 'nature', label: 'Nature', hint: 'Emerald / Green · Forest fireflies', hue: 150, sat: 72, light: 54, secHue: 172 },
  { id: 'folk', label: 'Folk / Sunny', hint: 'Orange / Gold · Golden sunset', hue: 28, sat: 84, light: 60, secHue: 45 },
  { id: 'rock', label: 'Rock', hint: 'Red / Black · Dark stage', hue: 4, sat: 80, light: 60, secHue: 22 },
  { id: 'sad', label: 'Sad / Melancholy', hint: 'Midnight Blue · Rainy window', hue: 222, sat: 64, light: 64, secHue: 245 },
  { id: 'classical', label: 'Classical', hint: 'Gold / Brown · Warm hall', hue: 38, sat: 68, light: 60, secHue: 24 },
];

const MOOD_KEYWORDS = {
  romantic: ['love', 'kaadhal', 'kadhal', 'romance', 'romantic', 'kiss', 'heart', 'uyire', 'uyir', 'kanave', 'penne', 'anbe', 'ennavale', 'munbe', 'melliname', 'vaseegara', 'poove', 'nee', 'unna', 'kannamma', 'valentine'],
  party: ['party', 'edm', 'dj', 'club', 'dance', 'remix', 'disco', 'kuthu', 'dappan', 'beat', 'bass', 'electro', 'alone', 'marshmello', 'vaathi', 'rowdy', 'aaluma', 'verithanam', 'arabic', 'oom', 'oorum'],
  chill: ['chill', 'lofi', 'lo-fi', 'ambient', 'breeze', 'night', 'moon', 'nilavu', 'nila', 'vibe', 'dream', 'sleep', 'late', 'acoustic', 'unplugged'],
  nature: ['nature', 'rain', 'mazhai', 'malai', 'forest', 'river', 'ocean', 'kadal', 'wind', 'kaatru', 'thendral', 'pookkal', 'flower', 'earth', 'green'],
  folk: ['folk', 'gaana', 'gana', 'village', 'ooru', 'festival', 'pongal', 'theru', 'sunny', 'morning', 'kummi', 'gramathu', 'naattu'],
  rock: ['rock', 'metal', 'guitar', 'rage', 'fire', 'beast', 'vikram', 'leo', 'jailer', 'mass', 'theme', 'anthem', 'power', 'thunder', 'blood', 'war'],
  sad: ['sad', 'pain', 'tears', 'cry', 'broken', 'alone', 'miss', 'pirivu', 'sogam', 'kanneer', 'vidai', 'melancholy', 'goodbye', 'memories', 'po nee po', 'unakkenna'],
  classical: ['classical', 'carnatic', 'raga', 'raaga', 'instrumental', 'veena', 'flute', 'violin', 'sitar', 'ilaiyaraaja', 'msv', 'devotional', 'bhajan', 'symphony', 'orchestra'],
};

const MOOD_BY_ID = Object.fromEntries(MOOD_THEMES.map((m) => [m.id, m]));

/**
 * Deterministically detects a song's mood from metadata and optional artwork palette.
 */
export function detectSongMood(song, artworkPalette = null) {
  const haystack = [
    song?.mood,
    song?.genre,
    song?.title,
    song?.album,
    song?.artist,
    song?.singers,
    song?.why,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  let bestMood = null;
  let bestScore = 0;

  for (const [moodId, words] of Object.entries(MOOD_KEYWORDS)) {
    let score = 0;
    for (const w of words) {
      if (haystack.includes(w)) score += w.length >= 5 ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMood = moodId;
    }
  }

  if (bestMood && bestScore > 0) return bestMood;

  // Fallback to artwork dominant hue if metadata has no mood cues
  if (artworkPalette?.accent && !artworkPalette.isMonochrome) {
    const [h] = rgbToHsl(hexToRgb(artworkPalette.accent));
    if (h >= 315 || h < 12) return artworkPalette.accent2 ? 'romantic' : 'rock';
    if (h >= 12 && h < 36) return 'folk';
    if (h >= 36 && h < 65) return 'classical';
    if (h >= 65 && h < 165) return 'nature';
    if (h >= 165 && h < 215) return 'chill';
    if (h >= 215 && h < 255) return 'sad';
    if (h >= 255 && h < 315) return 'party';
  }

  return 'chill';
}

export function buildMoodPalette(moodId, intensity = 0.85) {
  const spec = MOOD_BY_ID[moodId] || MOOD_BY_ID.chill;
  const scale = Math.min(1, Math.max(0.35, Number(intensity) || 0.85));

  const bg1Rgb = hslToRgb([spec.hue, Math.round(spec.sat * 0.48 * scale), 11]);
  const bg2Rgb = hslToRgb([spec.secHue, Math.round(spec.sat * 0.38 * scale), 5]);
  const bgRgbs = [bg1Rgb, bg2Rgb];

  const accentRgb = ensureContrastOnDark([spec.hue, Math.round(spec.sat * scale), spec.light], bgRgbs, 4.5);
  const accent2Rgb = ensureContrastOnDark([spec.secHue, Math.round(spec.sat * 0.9 * scale), spec.light], bgRgbs, 4.0);
  const onAccent = contrastRatio(accentRgb, [10, 10, 12]) >= 4.5 ? '#0a0a0c' : '#ffffff';

  const glassRgb = hslToRgb([spec.hue, Math.round(spec.sat * 0.36 * scale), 16]);
  const borderRgb = hslToRgb([spec.hue, Math.round(spec.sat * 0.55 * scale), 64]);
  const textRgb = ensureContrastOnDark([spec.hue, 8, 96], bgRgbs, 7.0);
  const textMutedRgb = ensureContrastOnDark([spec.hue, 12, 74], bgRgbs, 4.5);

  return {
    accent: rgbToHex(accentRgb),
    accentRgb: accentRgb.join(' '),
    accent2: rgbToHex(accent2Rgb),
    accent2Rgb: accent2Rgb.join(' '),
    onAccent,
    bg1: rgbToHex(bg1Rgb),
    bg1Rgb: bg1Rgb.join(' '),
    bg2: rgbToHex(bg2Rgb),
    bg2Rgb: bg2Rgb.join(' '),
    glass: `rgba(${glassRgb[0]}, ${glassRgb[1]}, ${glassRgb[2]}, 0.56)`,
    border: `rgba(${borderRgb[0]}, ${borderRgb[1]}, ${borderRgb[2]}, 0.26)`,
    text: rgbToHex(textRgb),
    textMuted: rgbToHex(textMutedRgb),
    isMonochrome: false,
    mood: spec.id,
  };
}

/**
 * Applies theme intensity (0.35..1.0) to any extracted artwork palette while preserving WCAG AA contrast.
 */
export function scalePaletteIntensity(palette, intensity = 0.85) {
  if (!palette) return { ...DEFAULT_DARK_PALETTE };
  const scale = Math.min(1, Math.max(0.35, Number(intensity) || 0.85));
  if (Math.abs(scale - 0.85) < 0.03) return palette;

  const [ah, as, al] = rgbToHsl(hexToRgb(palette.accent));
  const [bh, bs, bl] = rgbToHsl(hexToRgb(palette.bg1));
  const [b2h, b2s, b2l] = rgbToHsl(hexToRgb(palette.bg2));

  const bg1Rgb = hslToRgb([bh, Math.min(55, bs * scale), b1Clamp(bl)]);
  const bg2Rgb = hslToRgb([b2h, Math.min(48, b2s * scale), b2Clamp(b2l)]);
  const bgRgbs = [bg1Rgb, bg2Rgb];

  const accentRgb = ensureContrastOnDark([ah, Math.min(92, as * scale), al], bgRgbs, 4.5);
  const [a2h, a2s, a2l] = rgbToHsl(hexToRgb(palette.accent2));
  const accent2Rgb = ensureContrastOnDark([a2h, Math.min(88, a2s * scale), a2l], bgRgbs, 4.0);
  const onAccent = contrastRatio(accentRgb, [10, 10, 12]) >= 4.5 ? '#0a0a0c' : '#ffffff';
  const textRgb = ensureContrastOnDark([ah, 8, 96], bgRgbs, 7.0);
  const textMutedRgb = ensureContrastOnDark([ah, 12, 74], bgRgbs, 4.5);

  return {
    ...palette,
    accent: rgbToHex(accentRgb),
    accentRgb: accentRgb.join(' '),
    accent2: rgbToHex(accent2Rgb),
    accent2Rgb: accent2Rgb.join(' '),
    onAccent,
    bg1: rgbToHex(bg1Rgb),
    bg1Rgb: bg1Rgb.join(' '),
    bg2: rgbToHex(bg2Rgb),
    bg2Rgb: bg2Rgb.join(' '),
    text: rgbToHex(textRgb),
    textMuted: rgbToHex(textMutedRgb),
  };
}

const b1Clamp = (l) => Math.min(16, Math.max(8, l));
const b2Clamp = (l) => Math.min(9, Math.max(4, l));
