import { describe, it, expect } from 'vitest';
import { ASPECT_MODES, nextAspectMode, aspectLabel, seekByDelta } from './vlcVideo';

describe('vlcVideo helpers', () => {
  it('cycles aspect modes Fit -> Fill -> Zoom -> Fit', () => {
    expect(ASPECT_MODES).toEqual(['fit', 'fill', 'zoom']);
    expect(nextAspectMode('fit')).toBe('fill');
    expect(nextAspectMode('fill')).toBe('zoom');
    expect(nextAspectMode('zoom')).toBe('fit');
    expect(aspectLabel('fit')).toBe('Fit');
    expect(aspectLabel('fill')).toBe('Fill');
    expect(aspectLabel('zoom')).toBe('Zoom');
  });

  it('clamps +/-10s seek deltas within [0, duration]', () => {
    expect(seekByDelta({ currentTime: 5, duration: 200, deltaSec: -10 })).toBe(0);
    expect(seekByDelta({ currentTime: 25, duration: 200, deltaSec: -10 })).toBe(15);
    expect(seekByDelta({ currentTime: 195, duration: 200, deltaSec: 10 })).toBe(200);
    expect(seekByDelta({ currentTime: 50, duration: 200, deltaSec: 10 })).toBe(60);
  });
});
