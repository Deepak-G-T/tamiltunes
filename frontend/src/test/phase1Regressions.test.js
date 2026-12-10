import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel) => readFileSync(resolve(process.cwd(), rel), 'utf8');

describe('Phase 1 regressions', () => {
  it('NativeBridge and useHomeFeed update refs inside useEffect, never during render', () => {
    for (const rel of ['src/components/native/NativeBridge.jsx', 'src/hooks/useHomeFeed.js']) {
      const src = read(rel);
      const beforeEffect = src.split('useEffect(')[0];
      expect(beforeEffect).not.toMatch(/\.current\s*=/);
    }
  });

  it('QueueItem tracks swipe offset in a ref with pointer capture and Toast action has a 44px touch target', () => {
    const itemSrc = read('src/components/player/queue/QueueItem.jsx');
    expect(itemSrc).toContain('dxRef');
    expect(itemSrc).toContain('setPointerCapture');

    const toastSrc = read('src/components/common/Toast.jsx');
    expect(toastSrc).toContain('type="button"');
    expect(toastSrc).toContain('min-h-11');
  });
});
