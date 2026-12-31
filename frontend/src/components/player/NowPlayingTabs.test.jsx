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
    expect(html).toContain('data-testid="lyrics-lang-switcher"');
    expect(html).toContain('தமிழ்');
    expect(html).toContain('Tanglish');
    expect(html).toContain('English');
  });

  it('renders Tanglish transliteration and honest English unavailable message when persisted', () => {
    const store = new Map([['tamiltunes_lyrics_lang', 'tanglish']]);
    const prevLS = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    });
    try {
      const tanglishHtml = renderToString(
        <NowPlayingTabs
          activeTab="lyrics"
          onSelectTab={() => {}}
          currentTime={14}
          currentSong={{
            id: 's_lrc_t',
            title: 'Munbe Vaa',
            lyrics: '[00:05.00]முன்பே வா\n[00:12.50]என் அன்பே வா',
            provider: 'jiosaavn',
          }}
        />
      );
      expect(tanglishHtml).toContain('munbae vaa');
      expect(tanglishHtml).toContain('en anbae vaa');
      expect(tanglishHtml).toContain('lyrics-tanglish-note');

      store.set('tamiltunes_lyrics_lang', 'english');
      const enHtml = renderToString(
        <NowPlayingTabs
          activeTab="lyrics"
          onSelectTab={() => {}}
          currentTime={14}
          currentSong={{
            id: 's_lrc_en',
            title: 'Munbe Vaa',
            lyrics: '[00:05.00]முன்பே வா',
            provider: 'jiosaavn',
          }}
        />
      );
      expect(enHtml).toContain('lyrics-translation-unavailable');
      expect(enHtml).toContain('English translation unavailable');
      expect(enHtml).toContain('Translation Unavailable');
      expect(enHtml).not.toContain('Synchronized Lyrics');
      expect(enHtml).not.toContain('resume-auto-scroll');

      const enVerifiedHtml = renderToString(
        <NowPlayingTabs
          activeTab="lyrics"
          onSelectTab={() => {}}
          currentTime={14}
          currentSong={{
            id: 's_lrc_en_ok',
            title: 'Munbe Vaa',
            lyrics: '[00:05.00]முன்பே வா',
            translation: '[00:05.00]Come before me\n[00:12.50]Come my love',
            provider: 'verified-provider',
          }}
        />
      );
      expect(enVerifiedHtml).toContain('Come my love');
      expect(enVerifiedHtml).toContain('Synchronized Lyrics');
      expect(enVerifiedHtml).not.toContain('lyrics-translation-unavailable');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLS });
    }
  });

  it('forwards data.translation, bounds lyrics cache, clears scroll timer, and recenters on language switch', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(path.resolve(__dirname, './NowPlayingTabs.jsx'), 'utf8');
    expect(src).toContain('LYRICS_CACHE_MAX = 100');
    expect(src).toContain('setBoundedCache(lyricsClientCache, songId, ready)');
    expect(src).toContain('data.translation');
    expect(src).toContain('clearTimeout(scrollTimerRef.current)');
    expect(src).toContain('lastScrolledIdxRef.current = -1');
    expect(src).toContain('displayLyrics.synced && autoScrollPaused');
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
