import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import SongMoreButton from './SongMoreButton';
import { SongActionsProvider } from './SongActionsSheet';

vi.mock('../../context/AudioContext', () => ({
  useAudio: () => ({ startRadio: vi.fn(), playNext: vi.fn(), addToQueue: vi.fn() }),
}));

describe('SongMoreButton & SongActionsSheet', () => {
  it('renders SongMoreButton with onRemoveFromPlaylist prop without error', () => {
    const html = renderToString(
      <MemoryRouter>
        <SongActionsProvider>
          <SongMoreButton song={{ id: 's1', title: 'Naa Ready', artist: 'Anirudh' }} onRemoveFromPlaylist={vi.fn()} />
        </SongActionsProvider>
      </MemoryRouter>
    );
    expect(html).toContain('More actions for Naa Ready');
  });
});
