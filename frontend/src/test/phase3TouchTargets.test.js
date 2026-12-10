import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel) => readFileSync(resolve(process.cwd(), rel), 'utf8');

describe('Phase 3 mobile touch targets (>= 44px)', () => {
  it('FullScreenPlayer quick action buttons meet 44px min-width and min-height', () => {
    const src = read('src/components/player/FullScreenPlayer.jsx');
    expect(src).toContain('aria-label="Add to playlist"');
    expect(src).toContain('min-w-11 min-h-11');
  });

  it('VolumeSlider mute button and track meet 44px touch target', () => {
    const src = read('src/components/player/VolumeSlider.jsx');
    expect(src).toContain('min-w-11 min-h-11');
    expect(src).toContain('h-11');
  });

  it('SongCard action buttons use 44px (w-11 h-11) targets', () => {
    const src = read('src/components/cards/SongCard.jsx');
    expect(src).not.toContain('w-7 h-7');
    expect(src).toContain('w-11 h-11');
  });

  it('Search filter tabs, language chips, and clear button meet 44px height', () => {
    const src = read('src/pages/Search.jsx');
    expect(src).toContain('aria-label="Clear search"');
    expect(src).toMatch(/shrink-0 min-h-11 px-4/);
    expect(src).toMatch(/shrink-0 min-h-11 px-3\.5/);
  });
});
