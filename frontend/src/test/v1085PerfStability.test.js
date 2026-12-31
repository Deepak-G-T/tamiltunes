import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildGetDedupeKey } from '../services/api';

const root = path.resolve(__dirname, '..');

describe('v1.0.85 performance and stability regressions', () => {
  it('buildGetDedupeKey normalizes parameter ordering and drops undefined values', () => {
    const a = buildGetDedupeKey('/home', { tab: 'all', visit: 'v1', extra: undefined });
    const b = buildGetDedupeKey('/home', { visit: 'v1', tab: 'all' });
    expect(a).toBe(b);
    expect(buildGetDedupeKey('/home')).toBe('/home::{}');
    expect(buildGetDedupeKey('/home', { tab: 'love' })).not.toBe(buildGetDedupeKey('/home', { tab: 'gana' }));
  });

  it('SafeImage and CoverImage use async decoding and avoid setState-in-effect resets', () => {
    const safeImg = fs.readFileSync(path.join(root, 'components/common/SafeImage.jsx'), 'utf8');
    const coverImg = fs.readFileSync(path.join(root, 'components/common/CoverImage.jsx'), 'utf8');
    expect(safeImg).toContain('decoding="async"');
    expect(safeImg).not.toContain('useEffect(');
    expect(coverImg).toContain('decoding="async"');
    expect(coverImg).not.toContain('useEffect(');
  });

  it('FeaturedHero decodes asynchronously and pauses auto-advance when backgrounded', () => {
    const hero = fs.readFileSync(path.join(root, 'components/cards/FeaturedHero.jsx'), 'utf8');
    expect(hero).toContain('decoding="async"');
    expect(hero).toContain('visibilitychange');
    expect(hero).toContain("document.visibilityState !== 'visible'");
    expect(hero).toContain('stopTimer');
  });

  it('SongCard is memoized and memoizes partitionOtherVersions', () => {
    const card = fs.readFileSync(path.join(root, 'components/cards/SongCard.jsx'), 'utf8');
    expect(card).toContain('export default memo(SongCard)');
    expect(card).toContain('useMemo(');
    expect(card).toContain('partitionOtherVersions(song.otherVersions)');
  });

  it('NativeMediaControls clears devToast timeout on unmount', () => {
    const nmc = fs.readFileSync(path.join(root, 'components/native/NativeMediaControls.jsx'), 'utf8');
    expect(nmc).toContain('devToastTimer');
    expect(nmc).toContain('clearTimeout(devToastTimer.current)');
  });
});
