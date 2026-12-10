import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPaletteToRoot } from '../context/ThemeContext.jsx';
import {
  DEFAULT_DARK_PALETTE,
  generatePaletteFromSwatches,
  createPaletteRequestTracker,
} from '../lib/themePalette.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYER_DIR = path.resolve(__dirname, '../components/player');

function listJsxFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listJsxFiles(full));
    } else if (entry.name.endsWith('.jsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('dynamic theme guardrails', () => {
  it('player components contain no hardcoded brand/red/blue/purple color classes or brand hexes', () => {
    const files = listJsxFiles(PLAYER_DIR);
    expect(files.length).toBeGreaterThan(5);

    const forbidden = /\b(?:bg|text|border|ring|fill|from|to|via|outline)-(?:brand|red|blue|purple)-\d{2,3}\b|#1db954|#1ed760/i;
    const violations = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (forbidden.test(line)) {
          violations.push(`${path.relative(PLAYER_DIR, file)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it('applyPaletteToRoot writes all --theme-* CSS variables onto one root element', () => {
    const set = new Map();
    const fakeRoot = { style: { setProperty: (k, v) => set.set(k, v) } };
    const palette = generatePaletteFromSwatches([{ rgb: [225, 90, 40], weight: 1 }]);
    applyPaletteToRoot(fakeRoot, palette);

    for (const key of [
      '--theme-accent',
      '--theme-accent-2',
      '--theme-bg-1',
      '--theme-bg-2',
      '--theme-glass',
      '--theme-border',
      '--theme-text',
      '--theme-text-muted',
      '--theme-on-accent',
    ]) {
      expect(set.get(key)).toBeTruthy();
    }
  });

  it('keeps previous palette on failed extraction and ignores stale out-of-order responses', async () => {
    const tracker = createPaletteRequestTracker();
    let activePalette = generatePaletteFromSwatches([{ rgb: [40, 170, 220], weight: 1 }]);

    const firstId = tracker.next();
    const secondId = tracker.next();

    // Second fails -> keep previous palette (do not flash default or brand)
    const secondResult = null;
    if (tracker.isCurrent(secondId) && secondResult) {
      activePalette = secondResult;
    }
    expect(activePalette.accent).not.toBe(DEFAULT_DARK_PALETTE.accent);

    // Stale first resolves late -> must NOT override activePalette
    const staleResult = generatePaletteFromSwatches([{ rgb: [240, 70, 70], weight: 1 }]);
    if (tracker.isCurrent(firstId)) {
      activePalette = staleResult;
    }
    expect(activePalette.accent).not.toBe(staleResult.accent);
  });
});
