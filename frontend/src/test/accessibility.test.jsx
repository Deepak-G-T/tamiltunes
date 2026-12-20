import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createPortal: (node) => node,
  };
});

const prevDocument = globalThis.document;
beforeAll(() => {
  if (typeof globalThis.document === 'undefined') {
    globalThis.document = { body: {} };
  }
});
afterAll(() => {
  if (prevDocument === undefined) delete globalThis.document;
  else globalThis.document = prevDocument;
});

import ProgressBar from '../components/player/ProgressBar';
import VolumeSlider from '../components/player/VolumeSlider';
import Toast from '../components/common/Toast';
import SongInfoSheet from '../components/common/SongInfoSheet';
import SongReportDialog from '../components/common/SongReportDialog';

describe('Accessibility markup & ARIA attributes (Phase 4)', () => {
  it('ProgressBar exposes range ARIA attributes, valuetext, and 44px touch container', () => {
    const html = renderToStaticMarkup(
      <ProgressBar currentTime={65} duration={210} onSeek={() => {}} isBuffering={false} />
    );
    expect(html).toContain('aria-label="Seek playback"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="210"');
    expect(html).toContain('aria-valuenow="65"');
    expect(html).toContain('aria-valuetext="1:05 of 3:30"');
    expect(html).toContain('h-11');
    expect(html).toContain('min-w-12');
  });

  it('VolumeSlider exposes mute aria-pressed, 44px button target, and volume valuetext', () => {
    const html = renderToStaticMarkup(
      <VolumeSlider volume={0.65} isMuted={false} onVolumeChange={() => {}} onToggleMute={() => {}} />
    );
    expect(html).toContain('aria-label="Mute"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('min-w-11 min-h-11');
    expect(html).toContain('aria-label="Volume"');
    expect(html).toContain('aria-valuetext="65%"');

    const mutedHtml = renderToStaticMarkup(
      <VolumeSlider volume={0.65} isMuted={true} onVolumeChange={() => {}} onToggleMute={() => {}} />
    );
    expect(mutedHtml).toContain('aria-label="Unmute"');
    expect(mutedHtml).toContain('aria-pressed="true"');
    expect(mutedHtml).toContain('aria-valuetext="0%"');
  });

  it('Toast uses polite live region and 44px dismiss target', () => {
    const html = renderToStaticMarkup(
      <Toast toast={{ message: 'Added to your favourites.', action: { label: 'Undo', onClick: () => {} } }} onDismiss={() => {}} />
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="Dismiss"');
    expect(html).toContain('min-h-11 min-w-11');
  });

  it('SongInfoSheet renders accessible dialog with clickable credits', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SongInfoSheet
          song={{
            id: 'song-1',
            title: 'Munbe Vaa',
            singers: 'Shreya Ghoshal, Naresh Iyer',
            composer: 'A.R. Rahman',
            album: 'Sillunu Oru Kaadhal',
            year: '2006',
          }}
          open={true}
          onClose={() => {}}
        />
      </MemoryRouter>
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('min-h-11');
    expect(html).toContain('Shreya Ghoshal');
    expect(html).toContain('A.R. Rahman');
  });

  it('SongReportDialog renders accessible dialog with selectable reasons', () => {
    const html = renderToStaticMarkup(
      <SongReportDialog
        song={{
          id: 'song-1',
          title: 'Munbe Vaa',
          artist: 'Shreya Ghoshal',
        }}
        open={true}
        onClose={() => {}}
      />
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Wrong song');
    expect(html).toContain('Submit');
  });
});
