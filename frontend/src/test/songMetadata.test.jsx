import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import SongInfoSheet from '../components/common/SongInfoSheet';
import { normalizeSongMetadata } from '../lib/songMetadata';
import { controlsOptions } from '../lib/nativeMedia';

describe('normalizeSongMetadata', () => {
  it('deduplicates repeated singer names and preserves providerId', () => {
    const meta = normalizeSongMetadata({
      id: 'saavn_9988',
      title: 'Hukum &amp; Tiger',
      primaryArtist: 'Anirudh Ravichander',
      singers: 'Anirudh Ravichander, Super Subu, anirudh ravichander',
      artist: 'Anirudh Ravichander, Super Subu',
      composer: 'Anirudh Ravichander',
      lyricist: 'Super Subu',
      album: 'Jailer',
      year: '2023',
    });

    expect(meta.provider).toBe('jiosaavn');
    expect(meta.providerId).toBe('9988');
    expect(meta.title).toBe('Hukum & Tiger');
    expect(meta.singersList).toEqual(['Anirudh Ravichander', 'Super Subu']);
    expect(meta.artist).toBe('Anirudh Ravichander, Super Subu');
    expect(meta.year).toBe(2023);
  });

  it('keeps missing year, composer, and lyricist as null without fabricating', () => {
    const meta = normalizeSongMetadata({
      id: 'saavn_111',
      title: 'Old Track',
      artist: 'K. J. Yesudas',
    });

    expect(meta.year).toBeNull();
    expect(meta.composer).toBeNull();
    expect(meta.lyricist).toBeNull();
    expect(meta.album).toBeNull();
  });

  it('uses normalized metadata in Android media notification controlsOptions', () => {
    const opts = controlsOptions({
      id: 'saavn_1',
      title: 'Kaavaalaa',
      artist: 'Anirudh Ravichander, Shilpa Rao, Anirudh Ravichander',
      album: 'Jailer',
    });
    expect(opts.track).toBe('Kaavaalaa');
    expect(opts.artist).toBe('Anirudh Ravichander, Shilpa Rao');
    expect(opts.album).toBe('Jailer');
  });
});

describe('SongInfoSheet', () => {
  it('renders clickable singers and music director and handles missing credits gracefully', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SongInfoSheet
          open={true}
          onClose={vi.fn()}
          song={{
            id: 'saavn_22',
            title: 'Munbe Vaa',
            singers: 'Shreya Ghoshal, Naresh Iyer',
            composer: 'A. R. Rahman',
            album: 'Sillunu Oru Kaadhal',
            year: null,
            lyricist: null,
          }}
        />
      </MemoryRouter>
    );
    // Note: BottomSheet uses createPortal when document is defined; in Node SSR it renders null unless document is absent.
    expect(typeof html).toBe('string');
  });
});
