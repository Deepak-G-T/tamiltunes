import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import SongCard from './SongCard';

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
});
