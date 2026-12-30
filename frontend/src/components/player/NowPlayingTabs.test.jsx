import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import NowPlayingTabs, { NowPlayingTabBar, resetNowPlayingCachesForTests } from './NowPlayingTabs';

const MockQueueContent = () => <div data-testid="mock-queue-content">Queue Content</div>;

vi.mock('./queue/QueueContent', () => ({
  default: () => <div data-testid="mock-queue-content">Queue Content</div>,
}));

vi.mock('../../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: { available: false, lyrics: null } }),
  },
}));

vi.mock('../../lib/radioApi', () => ({
  fetchRelated: vi.fn().mockResolvedValue([]),
}));

describe('NowPlayingTabs', () => {
  beforeEach(() => {
    resetNowPlayingCachesForTests();
  });

  it('renders Up Next, Lyrics, and Related tabs with accessible roles', () => {
    const html = renderToString(<NowPlayingTabBar activeTab="lyrics" onSelectTab={() => {}} />);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('Up Next');
    expect(html).toContain('Lyrics');
    expect(html).toContain('Related');
    expect(html).toContain('aria-selected="true"');
  });

  it('renders Up Next tab with embedded queue content', () => {
    const html = renderToString(
      <NowPlayingTabs
        activeTab="up-next"
        onSelectTab={() => {}}
        currentSong={{ id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' }}
        queueComponent={MockQueueContent}
      />
    );
    expect(html).toContain('fs-queue');
    expect(html).toContain('Queue Content');
  });

  it('renders synchronized LRC lyrics with active line highlight and Tamil Unicode', () => {
    const html = renderToString(
      <NowPlayingTabs
        activeTab="lyrics"
        onSelectTab={() => {}}
        currentTime={14}
        currentSong={{
          id: 's_lrc',
          title: 'Munbe Vaa',
          lyrics: '[00:05.00]முன்பே வா\n[00:12.50]என் அன்பே வா\n[00:25.00]பூவே வா',
          provider: 'jiosaavn',
        }}
      />
    );
    expect(html).toContain('np-panel-lyrics');
    expect(html).toContain('Synchronized Lyrics');
    expect(html).toContain('முன்பே வா');
    expect(html).toContain('data-active="true"');
  });

  it('renders plain-text lyrics fallback and handles missing lyrics gracefully', () => {
    const plainHtml = renderToString(
      <NowPlayingTabs
        activeTab="lyrics"
        onSelectTab={() => {}}
        currentSong={{ id: 's_plain', title: 'Song', lyrics: 'Line one\nLine two' }}
      />
    );
    expect(plainHtml).toContain('Line one');
    expect(plainHtml).toContain('Line two');
    expect(plainHtml).toContain('Plain Lyrics');

    const enhancedHtml = renderToString(
      <NowPlayingTabs
        activeTab="lyrics"
        onSelectTab={() => {}}
        currentTime={10.8}
        currentSong={{
          id: 's_enh',
          title: 'Munbe Vaa',
          lyrics: '[00:10.00]<00:10.00>Munbe <00:10.50>Vaa <00:11.20>Anbe',
          provider: 'syncedlyrics',
        }}
      />
    );
    expect(enhancedHtml).toContain('Karaoke Word Sync');
    expect(enhancedHtml).toContain('data-word-active="true"');

    const unavailHtml = renderToString(
      <NowPlayingTabs
        activeTab="lyrics"
        onSelectTab={() => {}}
        currentSong={{ id: 's_empty', title: 'Empty', lyrics: '' }}
      />
    );
    expect(unavailHtml).toContain('np-panel-lyrics');
  });
});
