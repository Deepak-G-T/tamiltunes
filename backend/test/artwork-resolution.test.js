import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCompilationAlbumName,
  isValidSongArtworkUrl,
  mergeMetadataFieldByField,
} from '../src/services/music/songMetadata.js';
import { musicService } from '../src/services/music/providerManager.js';
import { resolveSongs } from '../src/services/queueState/resolve.js';

test('isCompilationAlbumName detects collection/playlist albums while preserving soundtracks', () => {
  assert.equal(isCompilationAlbumName('Anirudh Certified Bangers'), true);
  assert.equal(isCompilationAlbumName('Tamil Essentials'), true);
  assert.equal(isCompilationAlbumName('Kollywood Party Mix'), true);
  assert.equal(isCompilationAlbumName('Vedalam'), false);
  assert.equal(isCompilationAlbumName('Master (Original Motion Picture Soundtrack)'), false);
});

test('isValidSongArtworkUrl rejects placeholder, artist profile, and data URI fallbacks', () => {
  assert.equal(isValidSongArtworkUrl(''), false);
  assert.equal(isValidSongArtworkUrl(null), false);
  assert.equal(isValidSongArtworkUrl('data:image/svg+xml;charset=UTF-8,<svg/>'), false);
  assert.equal(
    isValidSongArtworkUrl('https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500'),
    false
  );
  assert.equal(
    isValidSongArtworkUrl('https://c.saavncdn.com/artists/Anirudh_Ravichander_003_500x500.jpg'),
    false
  );
  assert.equal(
    isValidSongArtworkUrl('https://c.saavncdn.com/323/Vedalam-Tamil-2015-20260120201356-500x500.jpg'),
    true
  );
});

test('mergeMetadataFieldByField replaces compilation artwork and artist with original soundtrack metadata', () => {
  const compilation = {
    id: 'saavn_comp_1',
    title: 'Aaluma Doluma',
    artist: 'Anirudh Ravichander',
    album: 'Anirudh Certified Bangers',
    duration: 258,
    image: 'https://c.saavncdn.com/999/Anirudh-Certified-Bangers-500x500.jpg',
  };
  const original = {
    id: 'tt_gana_2',
    title: 'Aaluma Doluma',
    artist: 'Anirudh Ravichander, Badshah, G. Rokesh',
    singers: 'Anirudh Ravichander, Badshah',
    album: 'Vedalam',
    duration: 258,
    image: 'https://c.saavncdn.com/323/Vedalam-Tamil-2015-20260120201356-500x500.jpg',
  };
  const merged = mergeMetadataFieldByField(compilation, original, { confidence: 0.92 });
  assert.equal(merged.album, 'Vedalam');
  assert.equal(merged.image, original.image);
  assert.equal(merged.artist, original.artist);
});

test('musicService.resolveCanonicalSong fixes Aaluma Doluma from Anirudh Certified Bangers', async () => {
  const resolved = await musicService.resolveCanonicalSong({
    id: 'saavn_aaluma_comp',
    title: 'Aaluma Doluma',
    artist: 'Anirudh Ravichander',
    album: 'Anirudh Certified Bangers',
    duration: 258,
    image: 'https://c.saavncdn.com/999/Anirudh-Certified-Bangers-500x500.jpg',
  });
  assert.equal(resolved.album, 'Vedalam');
  assert.equal(
    resolved.image,
    'https://c.saavncdn.com/323/Vedalam-Tamil-2015-20260120201356-500x500.jpg'
  );
  assert.match(resolved.artist, /Badshah/);
});

test('resolveSongs strips compilation artwork and preserves canonical metadata fields', async () => {
  const out = await resolveSongs(['s1', 's2'], {
    byIds: async () => [
      {
        id: 's1',
        title: 'Aaluma Doluma',
        artist: 'Anirudh Ravichander',
        singers: 'Anirudh Ravichander, Badshah',
        album: 'Anirudh Certified Bangers',
        image: 'https://c.saavncdn.com/999/bangers.jpg',
        duration: 258,
      },
      {
        id: 's2',
        title: 'Vaathi Coming',
        artist: 'Anirudh Ravichander, Gana Balachandar',
        album: 'Master',
        image: 'https://c.saavncdn.com/111/Master-500x500.jpg',
        duration: 228,
        provider: 'jiosaavn',
        providerId: 'vc1',
      },
    ],
    fetchOne: async () => null,
  });

  assert.equal(out.s1.image, null);
  assert.equal(out.s2.image, 'https://c.saavncdn.com/111/Master-500x500.jpg');
  assert.equal(out.s2.provider, 'jiosaavn');
  assert.equal(out.s2.providerId, 'vc1');
});
