import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import Toast from './Toast';
import { MUSIC_COVER_FALLBACK } from '../../lib/coverFallback';

describe('Toast positioning & shared crimson fallback', () => {
  it('positions toast below TopNav/FullScreenPlayer header on mobile and full-screen', () => {
    const htmlNormal = renderToString(<Toast toast={{ id: 1, message: 'Skipped' }} onDismiss={vi.fn()} />);
    expect(htmlNormal).toContain('top-[calc(4.75rem+var(--safe-top))]');
    expect(htmlNormal).toContain('md:bottom-24');

    const htmlFs = renderToString(<Toast toast={{ id: 1, message: 'Skipped' }} isFullScreen onDismiss={vi.fn()} />);
    expect(htmlFs).toContain('top-[calc(4.75rem+var(--safe-top))]');
    expect(htmlFs).not.toContain('md:bottom-24');
  });

  it('uses TamilTune crimson fallback artwork without legacy green colors', () => {
    expect(MUSIC_COVER_FALLBACK).toContain('e11d48');
    expect(MUSIC_COVER_FALLBACK).not.toContain('1db954');
    expect(MUSIC_COVER_FALLBACK).not.toContain('143d24');
  });
});
