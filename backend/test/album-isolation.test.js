import test from 'node:test';
import assert from 'node:assert/strict';
import { isCompilationAlbumName, resolveMovieAndAlbum, mergeMetadataFieldByField } from '../src/services/music/songMetadata.js';
import { pickBestVersion } from '../src/services/dedupe/songGroups.js';
import { isCompilation, releaseRank } from '../src/services/related/identity.js';
import { matchOneSong } from '../src/services/playlistImport/matcher.js';

test('isCompilationAlbumName flags editorial playlists like "This is Kaadhal" while preserving real movie albums', () => {
  assert.equal(isCompilationAlbumName('This is Kaadhal'), true);
  assert.equal(isCompilationAlbumName('This is Anirudh'), true);
  assert.equal(isCompilationAlbumName('All Out 2000s Tamil'), true);
  assert.equal(isCompilationAlbumName('Thalapathy Vijay Kondattam'), true);
  assert.equal(isCompilationAlbumName('Trend Setter Mani Ratnam Hits'), true);
  assert.equal(isCompilationAlbumName('Anirudh Certified Bangers'), true);
  assert.equal(isCompilationAlbumName('Tamil Essentials'), true);

  // Genuine movie albums / soundtracks must NOT be flagged
  assert.equal(isCompilationAlbumName('Viduthalai'), false);
  assert.equal(isCompilationAlbumName('Viduthalai (Original Motion Picture Soundtrack)'), false);
  assert.equal(isCompilationAlbumName('Kanaa'), false);
  assert.equal(isCompilationAlbumName('Aadhavan'), false);
  assert.equal(isCompilationAlbumName('Master'), false);
  assert.equal(isCompilationAlbumName('Leo'), false);
  assert.equal(isCompilationAlbumName('Madras Gig'), false);
});

test('resolveMovieAndAlbum uses From-cue movie when album is an editorial compilation like "This is Kaadhal"', () => {
  const res = resolveMovieAndAlbum({
    title: 'Kaattumalli (From "Viduthalai")',
    rawMovie: '',
    rawAlbum: 'This is Kaadhal',
  });
  assert.equal(res.movie, 'Viduthalai');
  assert.equal(res.album, 'This is Kaadhal');
});

test('mergeMetadataFieldByField replaces editorial compilation album and artwork with canonical movie album', () => {
  const fromCompilation = {
    id: 'saavn_comp_1',
    title: 'Kaattumalli (From "Viduthalai")',
    artist: 'Ilaiyaraaja, Ananya Bhat',
    album: 'This is Kaadhal',
    movie: 'Viduthalai',
    image: 'https://c.saavncdn.com/editorial/this-is-kaadhal-500x500.jpg',
  };
  const canonicalMovie = {
    id: 'saavn_orig_1',
    title: 'Kaattumalli',
    artist: 'Ilaiyaraaja, Ananya Bhat',
    album: 'Viduthalai (Original Motion Picture Soundtrack)',
    movie: 'Viduthalai',
    image: 'https://c.saavncdn.com/123/Viduthalai-500x500.jpg',
    year: 2023,
  };
  const merged = mergeMetadataFieldByField(fromCompilation, canonicalMovie, { confidence: 0.92 });
  assert.equal(merged.album, 'Viduthalai (Original Motion Picture Soundtrack)');
  assert.equal(merged.movie, 'Viduthalai');
  assert.equal(merged.image, canonicalMovie.image);
});

test('songGroups pickBestVersion prefers canonical movie album over "This is Kaadhal" compilation', () => {
  const compTrack = {
    id: 'saavn_comp',
    title: 'Kaattumalli (From "Viduthalai")',
    artist: 'Ilaiyaraaja, Ananya Bhat',
    album: 'This is Kaadhal',
    year: 2024,
    streamUrl: 'https://aac.saavncdn.com/1.mp4',
  };
  const origTrack = {
    id: 'saavn_orig',
    title: 'Kaattumalli',
    artist: 'Ilaiyaraaja, Ananya Bhat',
    album: 'Viduthalai',
    year: 2023,
    streamUrl: 'https://aac.saavncdn.com/2.mp4',
  };
  const best = pickBestVersion([compTrack, origTrack]);
  assert.equal(best.id, 'saavn_orig');
});

test('related/identity isCompilation detects editorial compilations and preserves genuine movie albums', () => {
  const compilations = [
    'This is Kaadhal',
    'This is Anirudh',
    'All Out 2000s Tamil',
    'Love Of Ilaiyaraaja',
    'Sound Of Kollywood',
    'Thalapathy Vijay Kondattam',
    'Trend Setter Mani Ratnam Hits',
  ];
  for (const album of compilations) {
    assert.equal(isCompilation({ album }), true, `Expected compilation: ${album}`);
    assert.equal(releaseRank({ album }), 2, `Expected rank 2 for compilation: ${album}`);
  }

  const realAlbums = ['Viduthalai', 'Kanaa', 'Aadhavan', 'Master', 'Leo', 'Madras Gig'];
  for (const album of realAlbums) {
    assert.equal(isCompilation({ album }), false, `Expected genuine album: ${album}`);
    assert.equal(releaseRank({ album }), 0, `Expected rank 0 for genuine album: ${album}`);
  }
});

test('playlistImport matcher preserves valid albumId and movie without fabricating missing values', async () => {
  const withCanonical = {
    id: 'saavn_v1',
    title: 'Kaattumalli',
    artist: 'Ilaiyaraaja, Ananya Bhat',
    album: 'Viduthalai',
    albumId: 'album_1001',
    movie: 'Viduthalai',
    duration: 306,
    language: 'tamil',
    image: 'https://c.saavncdn.com/111/Viduthalai-500x500.jpg',
  };
  const compTrack = {
    id: 'saavn_comp',
    title: 'Kaattumalli (From "Viduthalai")',
    artist: 'Ilaiyaraaja, Ananya Bhat',
    album: 'This is Kaadhal',
    duration: 306,
    language: 'tamil',
    image: 'https://c.saavncdn.com/editorial/this-is-kaadhal-500x500.jpg',
  };
  const res = await matchOneSong(
    { title: 'Kaattumalli', artist: 'Ilaiyaraaja', album: 'Viduthalai', duration: 306 },
    async () => ({ songs: [compTrack, withCanonical] })
  );
  assert.equal(res.status, 'matched');
  assert.equal(res.selected.id, 'saavn_v1');
  assert.equal(res.selected.albumId, 'album_1001');
  assert.equal(res.selected.movie, 'Viduthalai');

  const sparse = {
    id: 'saavn_s1',
    title: 'Rare Track',
    artist: 'Ilaiyaraaja',
    album: 'Unknown Single',
    duration: 210,
    language: 'tamil',
  };
  const sparseRes = await matchOneSong(
    { title: 'Rare Track', artist: 'Ilaiyaraaja', duration: 210 },
    async () => ({ songs: [sparse] })
  );
  assert.equal(sparseRes.status, 'matched');
  assert.equal('albumId' in sparseRes.selected, false);
  assert.equal('movie' in sparseRes.selected, false);
});
