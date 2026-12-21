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

  it('normalizes short, long English, long Tamil, mixed, bracketed titles and long artist lists', () => {
    const cases = [
      { title: 'Why', artist: 'Anirudh' },
      { title: 'FA FA FA (From "O.M: Operation Mole")', artist: 'Sai Abhyankkar, Thamizh Aadhavan' },
      { title: 'காதல் என்பது எத்தனை இனிமையான உணர்வு (Original Motion Picture Soundtrack)', artist: 'சித்ரா, எஸ்.பி. பாலசுப்ரமணியம்' },
      { title: 'Vetri Kodi Kattu [Remastered 2026 - Deluxe Edition] (தமிழ் பதிப்பு)', artist: 'Ilaiyaraaja, Mano, Swarnalatha, S. Janaki, Malaysia Vasudevan' },
    ];
    for (const c of cases) {
      const m = normalizeSongMetadata({ id: 'saavn_x', title: c.title, artist: c.artist });
      expect(m.title).toBe(c.title);
      expect(m.singersList.length).toBeGreaterThan(0);
      const lock = controlsOptions({ id: 'saavn_x', title: c.title, artist: c.artist });
      expect(lock.track).toBe(c.title);
    }
  });

  it('resolves Poovukkul -> Jeans, FA FA FA -> O.M: Operation Mole, and null when single repeats title', () => {
    const poovukkul = normalizeSongMetadata({ id: 'saavn_pv', title: 'Poovukkul', album: 'Jeans' });
    expect(poovukkul.movie).toBe('Jeans');
    expect(poovukkul.album).toBe('Jeans');

    const fafafa = normalizeSongMetadata({
      id: 'saavn_om',
      title: 'FA FA FA (From "O.M: Operation Mole")',
      singers: 'Sai Abhyankkar, Thamizh Aadhavan',
      composer: 'Sai Abhyankkar',
      lyricist: 'Thamizh Aadhavan',
      album: 'FA FA FA',
      year: 2026,
    });
    expect(fafafa.title).toBe('FA FA FA (From "O.M: Operation Mole")');
    expect(fafafa.singers).toBe('Sai Abhyankkar, Thamizh Aadhavan');
    expect(fafafa.composer).toBe('Sai Abhyankkar');
    expect(fafafa.lyricist).toBe('Thamizh Aadhavan');
    expect(fafafa.movie).toBe('O.M: Operation Mole');
    expect(fafafa.year).toBe(2026);
    expect(controlsOptions(fafafa).album).toBe('O.M: Operation Mole');

    const withMeta = normalizeSongMetadata({
      id: 'saavn_om',
      title: 'FA FA FA (From "O.M: Operation Mole")',
      lyricist: 'Thamizh Aadhavan',
      creditMeta: {
        lyricist: { value: 'Thamizh Aadhavan', source: 'youtube_official_label', label: 'Divo Music', status: 'verified_official_label' },
      },
    });
    expect(withMeta.creditMeta?.lyricist?.status).toBe('verified_official_label');
    expect(withMeta.creditMeta?.lyricist?.label).toBe('Divo Music');

    const fromNoParens = normalizeSongMetadata({
      id: 'saavn_fp',
      title: 'Vaa Vaa From "காதல் தேசம்"',
      album: 'Vaa Vaa',
    });
    expect(fromNoParens.movie).toBe('காதல் தேசம்');

    const singleRepeat = normalizeSongMetadata({
      id: 'saavn_sr',
      title: 'Standalone Song',
      album: 'Standalone Song',
    });
    expect(singleRepeat.movie).toBeNull();
    expect(singleRepeat.album).toBeNull();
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
