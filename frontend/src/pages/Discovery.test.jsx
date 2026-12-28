import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Discovery from './Discovery';

vi.mock('../context/AudioContext', () => ({
  useAudio: () => ({
    currentSong: { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
    playSong: vi.fn(),
    addToQueue: vi.fn(),
    showToast: vi.fn(),
  }),
}));

vi.mock('../services/discoveryApi', () => ({
  discoveryApi: {
    getHome: vi.fn().mockResolvedValue({ moods: [], recommendedForYou: [] }),
    getPreferences: vi.fn().mockResolvedValue({
      personalizationConsent: true,
      preferredArtists: ['A. R. Rahman'],
      preferredGenres: ['Melody'],
      preferredMoods: ['romantic'],
    }),
    updatePreferences: vi.fn().mockResolvedValue({
      personalizationConsent: true,
      preferredArtists: ['A. R. Rahman'],
      preferredGenres: ['Melody'],
      preferredMoods: ['romantic'],
    }),
    sendFeedback: vi.fn().mockResolvedValue({ id: 'fb1', feedbackType: 'like' }),
    startMoodSession: vi.fn().mockResolvedValue({ tracks: [] }),
    getSongDna: vi.fn().mockResolvedValue(null),
    getMemories: vi.fn().mockResolvedValue(null),
    getTimeMachine: vi.fn().mockResolvedValue({ tracks: [] }),
    getLivingPlaylist: vi.fn().mockResolvedValue({ tracks: [] }),
    askAssistant: vi.fn().mockResolvedValue({ reply: 'ok', tracks: [] }),
  },
}));

describe('Discovery AI Hub Page', () => {
  it('renders all 6 TamilTune AI Discovery tabs cleanly', () => {
    const html = renderToString(
      <MemoryRouter initialEntries={['/discover?tab=moods']}>
        <Discovery />
      </MemoryRouter>
    );
    expect(html).toContain('TamilTune AI Discovery');
    expect(html).toContain('Mood Universe');
    expect(html).toContain('Song DNA');
    expect(html).toContain('Music Memory');
    expect(html).toContain('Time Machine');
    expect(html).toContain('Living Mix');
    expect(html).toContain('AI Assistant');
  });

  it('renders AI Taste Preferences controls on the Music Memory tab', () => {
    const html = renderToString(
      <MemoryRouter initialEntries={['/discover?tab=memory']}>
        <Discovery />
      </MemoryRouter>
    );
    expect(html).toContain('AI Taste Preferences');
    expect(html).toContain('Preferred Artists');
    expect(html).toContain('Preferred Genres');
    expect(html).toContain('Preferred Moods');
    expect(html).toContain('Save Preferences');
  });
});
