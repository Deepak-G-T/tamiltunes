import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel) => readFileSync(resolve(process.cwd(), rel), 'utf8');

describe('Phase 4 bundle split & latency instrumentation', () => {
  it('MusicPlayer dynamically imports FullScreenPlayer and QueueDrawer', () => {
    const src = read('src/components/player/MusicPlayer.jsx');
    expect(src).toContain("import('./QueueDrawer')");
    expect(src).toContain("import('./FullScreenPlayer')");
  });

  it('MainLayout, PlaylistsTab, and Favorites lazy-load PlaylistImportModal', () => {
    for (const rel of [
      'src/components/layout/MainLayout.jsx',
      'src/components/profile/tabs/PlaylistsTab.jsx',
      'src/pages/Favorites.jsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('lazy(');
      expect(src).toContain('PlaylistImportModal');
      expect(src).not.toMatch(/^import\s+PlaylistImportModal\s+from/m);
    }
  });

  it('AudioContext instruments ttfsMs and gapMs on playback start', () => {
    const src = read('src/context/AudioContext.jsx');
    expect(src).toContain('playStartAtRef');
    expect(src).toContain('transitionStartAtRef');
    expect(src).toContain('ttfsMs');
    expect(src).toContain('gapMs');
  });
});
