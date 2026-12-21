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

// 3. Official FA FA FA credits + multi-role artistMap & actor/composer isolation
{
  const meta = normalizeJioSaavnMetadata({
    id: 'om_1',
    song: 'FA FA FA (From &quot;O.M: Operation Mole&quot;)',
    year: '2026',
    more_info: {
      album: 'O.M: Operation Mole',
      music: 'Sai Abhyankkar',
      lyricist: 'Thamizh Aadhavan',
      artistMap: {
        primary_artists: [{ name: 'Sai Abhyankkar' }, { name: 'Some Actor' }],
        artists: [
          { name: 'Sai Abhyankkar', role: 'singer, music' },
          { name: 'Thamizh Aadhavan', role: 'singer, lyricist' },
          { name: 'Some Actor', role: 'starring' },
        ],
      },
    },
  });
  assert.equal(meta.title, 'FA FA FA (From "O.M: Operation Mole")');
  assert.equal(meta.singers, 'Sai Abhyankkar, Thamizh Aadhavan');
  assert.equal(meta.composer, 'Sai Abhyankkar');
  assert.equal(meta.lyricist, 'Thamizh Aadhavan');
  assert.equal(meta.movie, 'O.M: Operation Mole');
  assert.equal(meta.year, 2026);
}

// 3b. Never falls back singers to composer when singers are absent
{
  const meta = normalizeJioSaavnMetadata({
    id: 'sep_1',
    song: 'Instrumental Theme',
    more_info: { music: 'Anirudh Ravichander' },
  });
  assert.equal(meta.composer, 'Anirudh Ravichander');
  assert.equal(meta.singers, null);
  assert.equal(meta.lyricist, null);
}

// 4. Movie vs single-song album vs non-film album regression cases
{
  // Film song with album = movie
  const poovukkul = normalizeJioSaavnMetadata({
    id: 'pv_1',
    song: 'Poovukkul',
    more_info: { album: 'Jeans', music: 'A.R. Rahman', lyricist: 'Vairamuthu', year: '1998' },
  });
  assert.equal(poovukkul.movie, 'Jeans');
  assert.equal(poovukkul.album, 'Jeans');

  // Single-song album repeating song title + movie in "(From ...)"
  const fafafa = normalizeJioSaavnMetadata({
    id: 'om_2',
    song: 'FA FA FA (From "O.M: Operation Mole")',
    more_info: { album: 'FA FA FA' },
  });
  assert.equal(fafafa.title, 'FA FA FA (From "O.M: Operation Mole")');
  assert.equal(fafafa.movie, 'O.M: Operation Mole');
  assert.equal(fafafa.album, null);

  // Standalone single repeating title with no movie -> null (never repeats title)
  const standalone = normalizeJioSaavnMetadata({
    id: 'st_1',
    song: 'Solo Breeze',
    more_info: { album: 'Solo Breeze' },
  });
  assert.equal(standalone.movie, null);
  assert.equal(standalone.album, null);

  // Non-film album preserves genuine album name
  const indie = normalizeJioSaavnMetadata({
    id: 'in_1',
    song: 'Kaathu Veesuthu',
    more_info: { album: 'Mellisai Independent Vol. 1' },
  });
  assert.equal(indie.album, 'Mellisai Independent Vol. 1');
  assert.equal(indie.movie, 'Mellisai Independent Vol. 1');
}

console.log('✓ song-metadata: deduplication, missing year/composer/lyricist, and providerId verified');
