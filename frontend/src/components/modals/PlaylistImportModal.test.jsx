import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PlaylistImportModal, {
  getSourceLinkMeta,
  isConfidentSuggestion,
  dedupeCandidatesForDisplay,
  formatDuration,
} from './PlaylistImportModal';

vi.mock('../../services/api', () => ({
  default: {
    get: vi.fn(async () => ({ data: { items: [], hasMore: false, data: { songs: [] } } })),
    post: vi.fn(async () => ({ data: { success: true, results: [] } })),
  },
}));

describe('PlaylistImportModal v4 helpers & rendering', () => {
  it('returns accurate provider link labels and hides invalid links', () => {
    expect(getSourceLinkMeta('https://music.youtube.com/watch?v=abc12345678')).toEqual({
      label: 'Open in YouTube Music',
      href: 'https://music.youtube.com/watch?v=abc12345678',
    });
    expect(getSourceLinkMeta('https://www.youtube.com/watch?v=abc12345678')).toEqual({
      label: 'Open in YouTube',
      href: 'https://www.youtube.com/watch?v=abc12345678',
    });
    expect(getSourceLinkMeta('https://open.spotify.com/track/1234567890123456789012')).toEqual({
      label: 'Open in Spotify',
      href: 'https://open.spotify.com/track/1234567890123456789012',
    });
    expect(getSourceLinkMeta('')).toBeNull();
    expect(getSourceLinkMeta('javascript:alert(1)')).toBeNull();
  });

  it('excludes ambiguous, low-confidence, missing-metadata, and user-touched rows from confident bulk acceptance', () => {
    const highConfSingle = {
      status: 'uncertain',
      ambiguous: false,
      selected: null,
      skipped: false,
      userSelected: false,
      candidates: [{ id: 's1', title: 'Vaseegara', confidence: 'high', score: 0.90 }],
    };
    const lowConfSingle = {
      ...highConfSingle,
      candidates: [{ id: 's1', title: 'Vaseegara', confidence: 'medium', score: 0.65 }],
    };
    const missingAmbiguous = {
      ...highConfSingle,
      ambiguous: null,
    };
    const ambiguousMulti = {
      ...highConfSingle,
      ambiguous: true,
      candidates: [
        { id: 's1', confidence: 'high', score: 0.90 },
        { id: 's2', confidence: 'high', score: 0.90 },
      ],
    };
    const userSkipped = { ...highConfSingle, skipped: true };
    const userPicked = { ...highConfSingle, userSelected: true };

    expect(isConfidentSuggestion(highConfSingle)).toBe(true);
    expect(isConfidentSuggestion(lowConfSingle)).toBe(false);
    expect(isConfidentSuggestion(missingAmbiguous)).toBe(false);
    expect(isConfidentSuggestion(ambiguousMulti)).toBe(false);
    expect(isConfidentSuggestion(userSkipped)).toBe(false);
    expect(isConfidentSuggestion(userPicked)).toBe(false);
  });

  it('deduplicates visually identical candidates by canonicalId and formats duration', () => {
    const deduped = dedupeCandidatesForDisplay([
      { id: 'c1', canonicalId: 'canon_1', title: 'Aalaporan' },
      { id: 'c2', canonicalId: 'canon_1', title: 'Aalaporan' },
      { id: 'c3', canonicalId: 'canon_2', title: 'Mersal' },
    ]);
    expect(deduped.map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(formatDuration(348)).toBe('5:48');
    expect(formatDuration(0)).toBeNull();
  });

  it('renders full-screen mobile safe-area modal above mini-player (z-[70])', () => {
    const html = renderToString(
      <MemoryRouter>
        <PlaylistImportModal isOpen={true} onClose={() => {}} />
      </MemoryRouter>
    );
    expect(html).toContain('z-[70]');
    expect(html).toContain('Import Playlist');
    expect(html).toContain('h-[100dvh]');
    expect(html).toContain('safe-area-inset-top');
    expect(html).toContain('safe-area-inset-bottom');
  });
});
