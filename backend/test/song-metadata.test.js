import assert from 'node:assert/strict';
import { normalizeJioSaavnMetadata } from '../src/services/music/songMetadata.js';
import { JioSaavnProvider } from '../src/services/music/jiosaavnProvider.js';

// 1. Duplicate artists, multiple singers, composer, lyricist, movie, and year
{
  const meta = normalizeJioSaavnMetadata({
    id: 'abc123',
    song: 'Naa Ready &amp; Co',
    album: 'Leo',
    year: '2023',
    primary_artists: 'Anirudh Ravichander, Vijay, Anirudh Ravichander',
    singers: 'Vijay, Asal Kolaar',
    more_info: {
      album: 'Leo',
      music: 'Anirudh Ravichander',
      lyricist: 'Vishnu Edavan',
      artistMap: {
        primary_artists: [{ name: 'Anirudh Ravichander' }, { name: 'Vijay' }],
        featured_artists: [{ name: 'Asal Kolaar' }],
        artists: [
          { name: 'Vijay', role: 'singer' },
          { name: 'Anirudh Ravichander', role: 'music' },
          { name: 'Vishnu Edavan', role: 'lyricist' },
        ],
      },
    },
  });

  assert.equal(meta.providerId, 'abc123');
  assert.equal(meta.title, 'Naa Ready & Co');
  assert.equal(meta.canonicalTitle, 'Naa Ready & Co');
  assert.equal(meta.primaryArtist, 'Anirudh Ravichander');
  assert.deepEqual(meta.featuredArtists, ['Asal Kolaar']);
  assert.equal(meta.artist, 'Anirudh Ravichander, Vijay, Asal Kolaar');
  assert.equal(meta.composer, 'Anirudh Ravichander');
  assert.equal(meta.lyricist, 'Vishnu Edavan');
  assert.equal(meta.album, 'Leo');
  assert.equal(meta.movie, 'Leo');
  assert.equal(meta.year, 2023);
}

// 2. Missing release year, composer, and lyricist must remain null (never fabricated '2024')
{
  const provider = new JioSaavnProvider();
  const song = provider._formatSong({
    id: 'xyz789',
    song: 'Classic Melody',
    primary_artists: 'Ilaiyaraaja',
    duration: 245,
    media_url: 'https://aac.saavncdn.com/test_320.mp4',
  });

  assert.equal(song.id, 'saavn_xyz789');
  assert.equal(song.provider, 'jiosaavn');
  assert.equal(song.providerId, 'xyz789');
  assert.equal(song.year, null);
  assert.equal(song.composer, null);
  assert.equal(song.lyricist, null);
  assert.equal(song.album, null);
  assert.equal(song.streamUrl, 'https://aac.saavncdn.com/test_320.mp4');
  assert.equal(song.isPlayable, true);
}

console.log('✓ song-metadata: deduplication, missing year/composer/lyricist, and providerId verified');
