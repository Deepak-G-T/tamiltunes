import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import Toast, { ALBUM_FINISHED_TOAST, shouldSuppressToast } from './Toast';
import { MUSIC_COVER_FALLBACK } from '../../lib/coverFallback';

describe('Toast positioning, Queue suppression & narrow-screen layout', () => {
  it('positions toast below TopNav/FullScreenPlayer header on mobile and full-screen', () => {
    const htmlNormal = renderToString(<Toast toast={{ id: 1, message: 'Skipped' }} onDismiss={vi.fn()} />);
    expect(htmlNormal).toContain('top-[calc(4.75rem+var(--safe-top))]');
    expect(htmlNormal).toContain('md:bottom-24');

    const htmlFs = renderToString(<Toast toast={{ id: 1, message: 'Skipped' }} isFullScreen onDismiss={vi.fn()} />);
    expect(htmlFs).toContain('top-[calc(4.75rem+var(--safe-top))]');
    expect(htmlFs).not.toContain('md:bottom-24');
  });

  it('suppresses the album-finished toast when the Queue view is visible', () => {
    const albumToast = { id: 2, message: ALBUM_FINISHED_TOAST, action: { label: 'Keep playing similar songs', onClick: vi.fn() } };
    expect(shouldSuppressToast(albumToast, { isQueueViewVisible: true })).toBe(true);
    expect(shouldSuppressToast(albumToast, { isQueueOpen: true })).toBe(true);
    expect(renderToString(<Toast toast={albumToast} isFullScreen isQueueViewVisible onDismiss={vi.fn()} />)).toBe('');
  });

  it('still displays the album-finished toast outside the Queue view', () => {
    const albumToast = { id: 3, message: ALBUM_FINISHED_TOAST, action: { label: 'Keep playing similar songs', onClick: vi.fn() } };
    expect(shouldSuppressToast(albumToast, { isQueueOpen: false, isQueueViewVisible: false })).toBe(false);
    const html = renderToString(<Toast toast={albumToast} isFullScreen onDismiss={vi.fn()} />);
    expect(html).toContain(ALBUM_FINISHED_TOAST);
    expect(html).toContain('Keep playing similar songs');
  });

  it('leaves playlist and general completion messages unchanged even when Queue is visible', () => {
    const playlistToast = { id: 4, message: 'This playlist has finished.' };
    const listToast = { id: 5, message: 'That list has finished.' };
    expect(shouldSuppressToast(playlistToast, { isQueueViewVisible: true })).toBe(false);
    expect(shouldSuppressToast(listToast, { isQueueViewVisible: true })).toBe(false);
    expect(renderToString(<Toast toast={playlistToast} isQueueViewVisible onDismiss={vi.fn()} />)).toContain('This playlist has finished.');
    expect(renderToString(<Toast toast={listToast} isQueueViewVisible onDismiss={vi.fn()} />)).toContain('That list has finished.');
  });

  it('wraps action button underneath the message below 400px with 44px touch targets', () => {
    const albumToast = { id: 6, message: ALBUM_FINISHED_TOAST, action: { label: 'Keep playing similar songs', onClick: vi.fn() } };
    const html = renderToString(<Toast toast={albumToast} isFullScreen onDismiss={vi.fn()} />);
    expect(html).toContain('flex-wrap');
    expect(html).toContain('min-[400px]:flex-nowrap');
    expect(html).toContain('basis-full');
    expect(html).toContain('min-[400px]:basis-auto');
    expect(html).toContain('min-h-11');
    expect(html).toContain('min-w-11');
  });

  it('uses TamilTune crimson fallback artwork without legacy green colors', () => {
    expect(MUSIC_COVER_FALLBACK).toContain('e11d48');
    expect(MUSIC_COVER_FALLBACK).not.toContain('1db954');
    expect(MUSIC_COVER_FALLBACK).not.toContain('143d24');
  });
});
