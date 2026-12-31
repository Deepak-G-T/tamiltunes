import { describe, it, expect } from 'vitest';
import {
  parseText,
  parseCsv,
  parseSpotifyJson,
  parseImportPayload,
  isSpotifyLink,
  isYouTubeMusicLink,
  isAppleMusicLink,
  parseYouTubeMusicUrl,
  detectExternalPlaylistLink,
  SPOTIFY_LINK_MESSAGE,
  YOUTUBE_MUSIC_LINK_MESSAGE,
  APPLE_MUSIC_LINK_MESSAGE,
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

  it('parses UTF-8 BOM CSVs and CSVs containing YouTube/Spotify URLs without blocking', () => {
    const bomCsv = '\uFEFFTrack Name,Artist Name(s),Album Name,Track URL\n"Hukum","Anirudh","Jailer","https://www.youtube.com/watch?v=12345678901"\n"Naa Ready","Anirudh","Leo","https://open.spotify.com/playlist/37i9dQZF1DX0XUsuxWHRQd"\n';
    const parsed = parseImportPayload({ type: 'csv', content: bomCsv });
    expect(parsed.isExternalLink).toBeFalsy();
    expect(parsed.songs).toHaveLength(2);
    expect(parsed.songs[0].title).toBe('Hukum');
    expect(parsed.songs[1].album).toBe('Leo');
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

  it('detects YouTube Music and Apple Music links and extracts watch videoId separately from playlistId', () => {
    const ytmPl = 'https://music.youtube.com/playlist?list=PL1234567890_abc';
    const ytmWatch = 'https://music.youtube.com/watch?v=dNaW_BJgclk&list=PL999';
    const applePl = 'https://music.apple.com/in/playlist/tamil-hits/pl.u-123456';

    expect(isYouTubeMusicLink(ytmPl)).toBe(true);
    expect(isYouTubeMusicLink(ytmWatch)).toBe(true);
    expect(isAppleMusicLink(applePl)).toBe(true);

    expect(parseYouTubeMusicUrl(ytmPl)).toEqual({
      matched: true,
      isMusicHost: true,
      videoId: null,
      playlistId: 'PL1234567890_abc',
    });
    expect(parseYouTubeMusicUrl(ytmWatch)).toEqual({
      matched: true,
      isMusicHost: true,
      videoId: 'dNaW_BJgclk',
      playlistId: 'PL999',
    });

    const ytmRes = parseImportPayload({ type: 'text', content: ytmPl });
    expect(ytmRes.isExternalLink).toBe(true);
    expect(ytmRes.isSpotifyLink).toBe(false);
    expect(ytmRes.service).toBe('youtube-music');
    expect(ytmRes.message).toBe(YOUTUBE_MUSIC_LINK_MESSAGE);

    const appleRes = parseImportPayload({ type: 'text', content: applePl });
    expect(appleRes.isExternalLink).toBe(true);
    expect(appleRes.service).toBe('apple-music');
    expect(appleRes.message).toBe(APPLE_MUSIC_LINK_MESSAGE);

    expect(detectExternalPlaylistLink('Naa Ready - Anirudh')).toBeNull();
    expect(parseText(`${ytmPl}\n${applePl}\nNaa Ready - Anirudh`)).toHaveLength(1);
  });

  it('caps at 5000 songs and enforces 10 MB limit', () => {
    const manyLines = Array.from({ length: 5100 }, (_, i) => `Song ${i} - Artist ${i}`).join('\n');
    const songs = parseText(manyLines);
    expect(songs).toHaveLength(5000);

    const oversized = 'a'.repeat(10 * 1024 * 1024 + 50);
    expect(() => parseImportPayload({ type: 'text', content: oversized })).toThrow(/too large/i);
  });

  it('extracts Spotify duration, ISRC, track link, and parses youtu.be links', () => {
    const json = JSON.stringify({
      playlists: [{
        name: 'Spotify Mix',
        items: [{
          track: {
            trackName: 'Badass',
            artistName: 'Anirudh Ravichander',
            albumName: 'Leo',
            duration_ms: 229000,
            external_ids: { isrc: 'INS123' },
            trackUri: 'spotify:track:abc123XYZ',
          },
        }],
      }],
    });
    const parsed = parseSpotifyJson(json);
    expect(parsed.songs[0]).toMatchObject({
      title: 'Badass',
      duration: 229,
      isrc: 'INS123',
      sourceUrl: 'https://open.spotify.com/track/abc123XYZ',
    });

    const ytShort = parseYouTubeMusicUrl('https://youtu.be/IqwIOlhfCak');
    expect(ytShort).toMatchObject({ matched: true, videoId: 'IqwIOlhfCak' });
  });
});
