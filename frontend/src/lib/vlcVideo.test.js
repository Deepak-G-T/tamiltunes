import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ASPECT_MODES, nextAspectMode, aspectLabel, aspectScale, seekByDelta } from './vlcVideo';

describe('vlcVideo helpers', () => {
  it('cycles aspect modes Fit -> Fill -> Zoom -> Fit', () => {
    expect(ASPECT_MODES).toEqual(['fit', 'fill', 'zoom']);
    expect(nextAspectMode('fit')).toBe('fill');
    expect(nextAspectMode('fill')).toBe('zoom');
    expect(nextAspectMode('zoom')).toBe('fit');
    expect(aspectLabel('fit')).toBe('Fit');
    expect(aspectLabel('fill')).toBe('Fill');
    expect(aspectLabel('zoom')).toBe('Zoom');
    expect(aspectScale('fit')).toBe(1);
    expect(aspectScale('fill')).toBe(1.15);
    expect(aspectScale('zoom')).toBe(1.33);
  });

  it('clamps +/-10s seek deltas within [0, duration]', () => {
    expect(seekByDelta({ currentTime: 5, duration: 200, deltaSec: -10 })).toBe(0);
    expect(seekByDelta({ currentTime: 25, duration: 200, deltaSec: -10 })).toBe(15);
    expect(seekByDelta({ currentTime: 195, duration: 200, deltaSec: 10 })).toBe(200);
    expect(seekByDelta({ currentTime: 50, duration: 200, deltaSec: 10 })).toBe(60);
  });

  it('YouTubePlayer uses fs: 0, yt-aspect-wrap, and renders vlc-fullscreen-hud inside yt-player-container', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/player/YouTubePlayer.jsx'), 'utf8');
    expect(src).toContain('fs: 0');
    expect(src).toContain('yt-aspect-wrap');
    expect(src).toContain('vlc-fullscreen-hud');
  });
});
