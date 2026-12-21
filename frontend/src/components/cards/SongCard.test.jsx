import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import SongCard, { partitionOtherVersions } from './SongCard';

const playSongMock = vi.fn();

vi.mock('../../context/AudioContext', () => ({
  useAudio: () => ({ currentSong: null, isPlaying: false, playSong: playSongMock, togglePlay: vi.fn() }),
}));

vi.mock('../common/SongActionsSheet', () => ({
  useSongActions: () => ({ open: vi.fn() }),
}));

describe('SongCard search states', () => {
  it('shows Not available for unplayable songs without dropping them', () => {
    const html = renderToString(
      <SongCard song={{ id: 's1', title: 'Kodana Kodi', artist: 'Yuvan', streamUrl: null, isPlayable: false }} />
    );
    expect(html).toContain('Kodana Kodi');
    expect(html).toContain('Not available');
  });

  it('shows Other versions toggle when duplicate group has alternates', () => {
    const html = renderToString(
      <SongCard
        onAddToPlaylist={vi.fn()}
        song={{
          id: 's1',
          title: 'Saroja Saman Nikolo',
          artist: 'Premgi',
          streamUrl: 'https://s/1.mp4',
          isPlayable: true,
          otherVersions: [
            { id: 's2', title: 'Saroja Saman Nikolo', album: 'Tamil Wedding Songs', streamUrl: 'https://s/2.mp4' },
            { id: 's3', title: 'Saroja Saman Nikolo', album: 'Best of Yuvan', streamUrl: 'https://s/3.mp4' },
          ],
        }}
      />
    );
    expect(html.replace(/<!-- -->/g, '')).toContain('Other versions (2)');
  });

  it('orders original/album releases first by playCount, caps default visible at 5, and puts generic compilations behind Show more', () => {
    const versions = [
      { id: 'c1', title: 'Saroja', album: 'Tamil Wedding Hits', playCount: 999999, streamUrl: 'https://s/c1.mp4' },
      { id: 'c2', title: 'Saroja', album: 'Yuvan Jukebox', playCount: 888888, streamUrl: 'https://s/c2.mp4' },
      { id: 'c3', title: 'Saroja', album: 'Best of 2008', playCount: 777777, streamUrl: 'https://s/c3.mp4' },
      { id: 'c4', title: 'Saroja', album: 'Premji Special', playCount: 666666, streamUrl: 'https://s/c4.mp4' },
      { id: 'c5', title: 'Saroja', album: 'Golden Collection', playCount: 555555, streamUrl: 'https://s/c5.mp4' },
      { id: 'c6', title: 'Saroja', album: 'Party Mashup', playCount: 444444, streamUrl: 'https://s/c6.mp4' },
      { id: 'c7', title: 'Saroja', album: 'Top Hits, Vol. 2', playCount: 333333, streamUrl: 'https://s/c7.mp4' },
      { id: 'a1', title: 'Saroja', album: 'Chennai-600028 (Low)', playCount: 100, streamUrl: 'https://s/a1.mp4' },
      { id: 'a2', title: 'Saroja', album: 'Chennai-600028 (High)', playCount: 50000, streamUrl: 'https://s/a2.mp4' },
      { id: 'a3', title: 'Saroja', album: 'Saroja (Deluxe)', playCount: 25000, streamUrl: 'https://s/a3.mp4' },
      { id: 'a4', title: 'Saroja', album: 'Saroja (Acoustic)', playCount: 12000, streamUrl: 'https://s/a4.mp4' },
      { id: 'a5', title: 'Saroja', album: 'Saroja (Live)', playCount: 8000, streamUrl: 'https://s/a5.mp4' },
      { id: 'a6', title: 'Saroja', album: 'Saroja (Unplugged)', playCount: 4000, streamUrl: 'https://s/a6.mp4' },
    ];

    const { visible, hidden, all } = partitionOtherVersions(versions);

    // At most 5 visible by default, all non-compilations ordered by playCount desc
    expect(visible.map((v) => v.id)).toEqual(['a2', 'a3', 'a4', 'a5', 'a6']);
    // Overflow non-compilation (a1) + all 7 generic compilations go behind "Show more"
    expect(hidden.map((v) => v.id)).toEqual(['a1', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
    expect(all).toHaveLength(13);

    // When only generic compilations exist, still cap default visible at 5 ordered by playCount desc
    const compOnly = partitionOtherVersions(versions.filter((v) => v.id.startsWith('c')));
    expect(compOnly.visible.map((v) => v.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    expect(compOnly.hidden.map((v) => v.id)).toEqual(['c6', 'c7']);
  });

  it('renders Video badge in the metadata area instead of overlaying artwork action buttons', () => {
    const html = renderToString(
      <SongCard
        showLanguage
        onAddToPlaylist={vi.fn()}
        onToggleFavorite={vi.fn()}
        song={{
          id: 's-vid-1',
          title: 'Leo Das Entry',
          artist: 'Anirudh Ravichander',
          language: 'tamil',
          streamUrl: 'https://s/1.mp4',
          videoId: 'ZdMZ40GSVmc',
          isPlayable: true,
        }}
      />
    );
    expect(html).toContain('data-testid="song-video-icon"');
    expect(html).toContain('data-testid="song-video-badge"');
    expect(html).not.toContain('top-2 left-2');
  });

  it('places Favourite button in the title row rather than crowding top-right artwork buttons', () => {
    const html = renderToString(
      <SongCard
        onAddToPlaylist={vi.fn()}
        onToggleFavorite={vi.fn()}
        isFavorite={false}
        song={{
          id: 's-home-1',
          title: 'Neethanae',
          artist: 'A.R. Rahman',
          streamUrl: 'https://s/1.mp4',
          isPlayable: true,
        }}
      />
    );
    const artworkEnd = html.indexOf('<!-- Info -->');
    expect(html).toContain('aria-label="Add Neethanae to favourites"');
    // The Favourite button should render in the info section (outside top-right artwork overlay)
    const favIdx = html.indexOf('aria-label="Add Neethanae to favourites"');
    const moreIdx = html.indexOf('aria-label="More actions for Neethanae"');
    expect(favIdx).toBeGreaterThan(moreIdx);
    if (artworkEnd !== -1) expect(favIdx).toBeGreaterThan(artworkEnd);
  });

  it('renders subtle catalog provider badges without confusing provider with playback format', () => {
    const saavnHtml = renderToString(
      <SongCard song={{ id: 'saavn_123', title: 'Track A', artist: 'Artist', streamUrl: 'https://s/1.mp4', isPlayable: true }} />
    );
    expect(saavnHtml).toContain('data-testid="song-source-badge"');
    expect(saavnHtml).toContain('JioSaavn');

    const ytHtml = renderToString(
      <SongCard song={{ id: 'yt_abc', title: 'Track B', artist: 'Artist', source: 'youtube', videoId: 'abc12345678' }} />
    );
    expect(ytHtml).toContain('YouTube');
    expect(ytHtml).toContain('data-testid="song-video-badge"');

    const localHtml = renderToString(
      <SongCard song={{ id: 'local_1', title: 'Track C', artist: 'Artist', provider: 'local', streamUrl: '/audio/1.mp3', isPlayable: true }} />
    );
    expect(localHtml).toContain('Local');
  });
});
