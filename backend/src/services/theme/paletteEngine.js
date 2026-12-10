/**
 * Pure dynamic music theme palette engine (mirrors frontend/src/lib/themePalette.js).
 * Generates WCAG-AA compliant dark-cinematic palettes from 48x48 RGBA pixels.
 */

export const EXTRACT_SIZE = 48;

export const DEFAULT_DARK_PALETTE = Object.freeze({
  accent: '#e4e4e7',
  accentRgb: '228 228 231',
  accent2: '#a1a1aa',
  accent2Rgb: '161 161 170',
  onAccent: '#09090b',
  bg1: '#141417',
  bg1Rgb: '20 20 23',
  bg2: '#09090b',
  bg2Rgb: '9 9 11',
  glass: 'rgba(28, 28, 32, 0.56)',
  border: 'rgba(228, 228, 231, 0.16)',
  text: '#f4f4f5',
  textMuted: '#b4b4bc',
  isMonochrome: true,
});

const clamp = (val, min, max) => Math.min(max, Math.max(min, val));

export function rgbToHex([r, g, b]) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsl([r, g, b]) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [(h / 6) * 360, s * 100, l * 100];
}

export function hslToRgb([h, s, l]) {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

export function relativeLuminance([r, g, b]) {
  const linear = [r, g, b].map((c) => {
    const srgb = clamp(c, 0, 255) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastRatio(rgbA, rgbB) {
  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ensureContrastOnDark(fgHsl, bgRgbs, minRatio = 4.5) {
  let [h, s, l] = fgHsl;
  for (let step = 0; step < 24; step++) {
    const candidate = hslToRgb([h, s, l]);
    if (bgRgbs.every((bg) => contrastRatio(candidate, bg) >= minRatio)) {
      return candidate;
    }
    l = Math.min(98, l + 4);
    if (l >= 96) s = Math.max(0, s - 12);
  }
  const white = [250, 250, 252];
  if (bgRgbs.every((bg) => contrastRatio(white, bg) >= minRatio)) return white;
  return [255, 255, 255];
}

function medianCutBox(pixels) {
  let minR = 255, maxR = 0;
  let minG = 255, maxG = 0;
  let minB = 255, maxB = 0;
  for (let i = 0; i < pixels.length; i++) {
    const [r, g, b] = pixels[i];
    if (r < minR) minR = r; if (r > maxR) maxR = r;
    if (g < minG) minG = g; if (g > maxG) maxG = g;
    if (b < minB) minB = b; if (b > maxB) maxB = b;
  }
  const rRange = maxR - minR;
  const gRange = maxG - minG;
  const bRange = maxB - minB;
  const channel = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;
  return { pixels, channel, range: Math.max(rRange, gRange, bRange) };
}

export function extractDominantColors(rgbaData, maxColors = 6) {
  if (!rgbaData || rgbaData.length < 4) return [];

  const colorful = [];
  const allOpaque = [];

  for (let i = 0; i < rgbaData.length; i += 4) {
    const a = rgbaData[i + 3];
    if (a < 128) continue;
    const r = rgbaData[i];
    const g = rgbaData[i + 1];
    const b = rgbaData[i + 2];
    const px = [r, g, b];
    allOpaque.push(px);

    const [, s, l] = rgbToHsl(px);
    const isNearWhite = l > 90 || (r > 236 && g > 236 && b > 236);
    const isNearBlack = l < 9 || (r < 20 && g < 20 && b < 20);
    const isDesaturated = s < 14;
    if (!isNearWhite && !isNearBlack && !isDesaturated) {
      colorful.push(px);
    }
  }

  if (allOpaque.length === 0) return [];

  const useColorful = colorful.length >= Math.max(8, allOpaque.length * 0.05);
  const source = useColorful ? colorful : allOpaque;
  const total = source.length;
  const targetBuckets = clamp(maxColors, 4, 6);

  let boxes = [medianCutBox(source)];
  while (boxes.length < targetBuckets) {
    boxes.sort((a, b) => (b.range * b.pixels.length) - (a.range * a.pixels.length));
    const largest = boxes[0];
    if (!largest || largest.pixels.length < 2 || largest.range === 0) break;
    boxes.shift();
    const sorted = largest.pixels.slice().sort((a, b) => a[largest.channel] - b[largest.channel]);
    const mid = Math.floor(sorted.length / 2);
    boxes.push(medianCutBox(sorted.slice(0, mid)));
    boxes.push(medianCutBox(sorted.slice(mid)));
  }

  return boxes
    .filter((box) => box.pixels.length > 0)
    .map((box) => {
      let sr = 0, sg = 0, sb = 0;
      for (const [r, g, b] of box.pixels) {
        sr += r; sg += g; sb += b;
      }
      const len = box.pixels.length;
      const rgb = [Math.round(sr / len), Math.round(sg / len), Math.round(sb / len)];
      return { rgb, weight: len / total };
    })
    .sort((a, b) => b.weight - a.weight);
}

function hueDistance(h1, h2) {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function generatePaletteFromSwatches(swatches) {
  if (!Array.isArray(swatches) || swatches.length === 0) {
    return { ...DEFAULT_DARK_PALETTE };
  }

  const analyzed = swatches.map((sw) => {
    const hsl = rgbToHsl(sw.rgb);
    const vibrancy = (hsl[1] / 100) * (1 - Math.abs(hsl[2] - 52) / 55);
    const score = sw.weight * (0.45 + vibrancy * 1.4);
    return { ...sw, hsl, score };
  });

  const maxSat = Math.max(...analyzed.map((a) => a.hsl[1]));
  const isMonochrome = maxSat < 13;

  const byScore = analyzed.slice().sort((a, b) => b.score - a.score);
  const primary = byScore[0];
  const secondary =
    byScore.find((c) => hueDistance(c.hsl[0], primary.hsl[0]) >= 28) ||
    byScore[1] ||
    primary;

  const [pH, pS] = primary.hsl;
  const [sH, sS] = secondary.hsl;

  const bg1Hsl = isMonochrome
    ? [pH, clamp(pS, 0, 5), 11]
    : [pH, clamp(pS * 0.65, 20, 46), 11];
  const bg2Hsl = isMonochrome
    ? [sH, clamp(sS, 0, 4), 5]
    : [hueDistance(sH, pH) >= 28 ? sH : (pH + 18) % 360, clamp(sS * 0.55, 16, 38), 5];

  const bg1Rgb = hslToRgb(bg1Hsl);
  const bg2Rgb = hslToRgb(bg2Hsl);
  const bgRgbs = [bg1Rgb, bg2Rgb];

  const rawAccentHsl = isMonochrome
    ? [pH, clamp(pS, 0, 8), 76]
    : [pH, clamp(pS, 50, 86), clamp(primary.hsl[2], 54, 66)];
  const accentRgb = ensureContrastOnDark(rawAccentHsl, bgRgbs, 4.5);

  const secHue = hueDistance(sH, pH) >= 28 ? sH : (pH + 30) % 360;
  const rawAccent2Hsl = isMonochrome
    ? [secHue, clamp(sS, 0, 8), 64]
    : [secHue, clamp(sS || pS, 44, 80), clamp(secondary.hsl[2], 52, 66)];
  const accent2Rgb = ensureContrastOnDark(rawAccent2Hsl, bgRgbs, 4.0);

  const onAccent = contrastRatio(accentRgb, [10, 10, 12]) >= 4.5 ? '#0a0a0c' : '#ffffff';
  const glassRgb = hslToRgb(isMonochrome ? [pH, 4, 18] : [pH, clamp(pS * 0.4, 14, 34), 17]);
  const borderRgb = hslToRgb(isMonochrome ? [pH, 6, 72] : [pH, clamp(pS * 0.5, 24, 56), 64]);

  const textRgb = ensureContrastOnDark([pH, isMonochrome ? 0 : 10, 96], bgRgbs, 7.0);
  const textMutedRgb = ensureContrastOnDark([pH, isMonochrome ? 0 : 12, 74], bgRgbs, 4.5);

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
    border: `rgba(${borderRgb[0]}, ${borderRgb[1]}, ${borderRgb[2]}, 0.22)`,
    text: rgbToHex(textRgb),
    textMuted: rgbToHex(textMutedRgb),
    isMonochrome,
  };
}
