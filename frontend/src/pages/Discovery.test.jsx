import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Discovery from './Discovery';

vi.mock('../context/AudioContext', () => ({
  useAudio: () => ({
    currentSong: { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
    playSong: vi.fn(),
    updateDiscoveryQueue: vi.fn(),
    addToQueue: vi.fn(),
    showToast: vi.fn(),
    playbackError: null,
  }),
}));

vi.mock('../services/discoveryApi', () => ({
  discoveryApi: {
    askAssistant: vi.fn().mockResolvedValue({ reply: 'ok', tracks: [] }),
  },
}));

describe('Discovery AI Assistant Only Page', () => {
  it('renders only the AI Assistant experience and removes old discovery tabs', () => {
    const html = renderToString(
      <MemoryRouter initialEntries={['/discover']}>
        <Discovery />
      </MemoryRouter>
    );
    expect(html).toContain('TamilTune AI Assistant');
    expect(html).toContain('ai-assistant-panel');
    expect(html).toContain('Play Vijay songs');
    expect(html).toContain('Play songs composed by A.R. Rahman');
    expect(html).toContain('Play songs from Ghilli');

    // Old tabs must not appear in the visible UI
    expect(html).not.toContain('Mood Universe');
    expect(html).not.toContain('Song DNA');
    expect(html).not.toContain('Music Memory');
    expect(html).not.toContain('Time Machine');
    expect(html).not.toContain('Living Mix');
  });

  it('renders chat input, send button, and conversation container', () => {
    const html = renderToString(
      <MemoryRouter initialEntries={['/discover']}>
        <Discovery />
      </MemoryRouter>
    );
    expect(html).toContain('assistant-input');
    expect(html).toContain('assistant-send');
    expect(html).toContain('assistant-reset');
    expect(html).toContain('assistant-conversation');
  });
});
