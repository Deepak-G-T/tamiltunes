import { describe, it, expect } from 'vitest';
import {
  parseText,
  parseCsv,
  parseSpotifyJson,
  parseImportPayload,
  isSpotifyLink,
  SPOTIFY_LINK_MESSAGE,
} from './playlistParser';

describe('Frontend Playlist Parser', () => {
  it('parses text lines identically with artist splitting and track number stripping', () => {
    const text = `
    1. Naa Ready - Anirudh Ravichander
    02 - Kaavaalaa, Anirudh
    [3] Hukum - Thalaivar
    4) Pudhu Vellai Mazhai - A.R. Rahman
    Vaseegara
    `;
    const songs = parseText(text);
    expect(songs).toHaveLength(5);
    expect(songs[0]).toEqual({
      title: 'Naa Ready',
      artist: 'Anirudh Ravichander',
      album: '',
      raw: '1. Naa Ready - Anirudh Ravichander',
    });
    expect(songs[1]).toEqual({
      title: 'Kaavaalaa',
      artist: 'Anirudh',
      album: '',
      raw: '02 - Kaavaalaa, Anirudh',
    });
    expect(songs[4]).toEqual({
      title: 'Vaseegara',
      artist: '',
      album: '',
      raw: 'Vaseegara',
    });
  });

  it('parses CSV with commas, quotes, and headers identically', () => {
    const csv = `Track Name,Artist Name(s),Album Name
"Naa Ready","Anirudh Ravichander, Vijay","Leo"
"Kaavaalaa","Anirudh, Shilpa Rao","Jailer"
"Pudhu Vellai Mazhai, Vol 1","A.R. Rahman","Roja"
`;
    const songs = parseCsv(csv);
    expect(songs).toHaveLength(3);
    expect(songs[0]).toEqual({
      title: 'Naa Ready',
      artist: 'Anirudh Ravichander, Vijay',
      album: 'Leo',
      raw: 'Naa Ready - Anirudh Ravichander, Vijay - Leo',
    });
    expect(songs[2].title).toBe('Pudhu Vellai Mazhai, Vol 1');
  });

  it('parses Spotify Playlist1.json export structure identically', () => {
    const json = JSON.stringify({
      playlists: [
        {
          name: 'Tamil Chill',
          items: [
            {
              track: {
                trackName: 'Vaseegara',
                artistName: 'Bombay Jayashri',
                albumName: 'Minnale',
              },
            },
            {
              track: {
                trackName: 'Venmathi',
                artistName: 'Roop Kumar Rathod, Tippu',
                albumName: 'Minnale',
              },
            },
          ],
        },
      ],
    });
    const result = parseSpotifyJson(json);
    expect(result.name).toBe('Tamil Chill');
    expect(result.songs).toHaveLength(2);
    expect(result.songs[0]).toEqual({
      title: 'Vaseegara',
      artist: 'Bombay Jayashri',
      album: 'Minnale',
      raw: 'Vaseegara - Bombay Jayashri',
    });
  });

  it('detects Spotify links and gives neutral advice without naming third-party tools or promising future features', () => {
    const url = 'https://open.spotify.com/playlist/37i9dQZF1DX4g8Gs5vgqyY?si=abc';
    expect(isSpotifyLink(url)).toBe(true);
    expect(isSpotifyLink('spotify:playlist:37i9dQZF1DX4g8Gs5vgqyY')).toBe(true);
    expect(isSpotifyLink('Naa Ready - Anirudh')).toBe(false);

    const res = parseImportPayload({ type: 'text', content: url });
    expect(res.isSpotifyLink).toBe(true);
    expect(res.message).toBe(SPOTIFY_LINK_MESSAGE);
    expect(res.message).toMatch(/Spotify playlist link cannot be read directly/i);
    expect(res.message).not.toMatch(/Exportify|TuneMyMusic|Soundiiz/i);
    expect(res.message).not.toMatch(/future|coming soon|roadmap/i);
  });

  it('caps at 500 songs and enforces 2 MB limit', () => {
    const manyLines = Array.from({ length: 550 }, (_, i) => `Song ${i} - Artist ${i}`).join('\n');
    const songs = parseText(manyLines);
    expect(songs).toHaveLength(500);

    const oversized = 'a'.repeat(2 * 1024 * 1024 + 50);
    expect(() => parseImportPayload({ type: 'text', content: oversized })).toThrow(/too large/i);
  });
});
