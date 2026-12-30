import assert from 'node:assert/strict';
import test from 'node:test';
import { isSpamTrack, isOfficialFilmRelease, musicService } from '../src/services/music/providerManager.js';
import { isTamilTrack } from '../src/services/recommendation/retrieval.js';

test('rejects titles and albums matching /\\btrending\\s+(version|gana|status)\\b/i', () => {
  const spamSamples = [
    { id: 'saavn_1', title: 'Kanne Kanne - Trending Version', artist: 'A.R. Rahman', album: 'Demo', language: 'tamil', label: 'Sony Music' },
    { id: 'saavn_2', title: 'Trending Gana Surya', artist: 'Indie', album: 'Local', language: 'tamil' },
    { id: 'saavn_3', title: 'Love BGM', artist: 'Unknown', album: 'Viral Trending Status', language: 'tamil' },
    { id: 'saavn_4', title: 'Mass Song', artist: 'Anirudh', album: 'Jailer Trending Version', language: 'tamil', label: 'Sun Pictures' },
  ];

  for (const song of spamSamples) {
    assert.equal(isSpamTrack(song), true, `Expected isSpamTrack=true for: ${song.title} / ${song.album}`);
    assert.equal(isOfficialFilmRelease(song), false, `Expected isOfficialFilmRelease=false for: ${song.title}`);
    assert.equal(isTamilTrack(song), false, `Expected queue isTamilTrack=false for: ${song.title}`);
  }
});

test('does not reject a real film song containing "Trending" (e.g. Trending (From "X"))', () => {
  const legit = {
    id: 'saavn_ok',
    title: 'Trending (From "X")',
    artist: 'Anirudh Ravichander',
    album: 'X',
    language: 'tamil',
    label: 'Sony Music',
    streamUrl: 'https://aac.saavncdn.com/ok_320.mp4',
  };
  assert.equal(isSpamTrack(legit), false);
  assert.equal(isOfficialFilmRelease(legit), true);
  assert.equal(isTamilTrack(legit), true);
});

test('getAlbum applies spam patterns only (not artist whitelist): 10 normal + 1 Trending Version => 10', async () => {
  const origProvider = musicService.activeProvider;
  const normalSongs = Array.from({ length: 10 }, (_, i) => ({
    id: `saavn_alb_${i}`,
    title: `Real Album Song ${i + 1}`,
    artist: `Obscure Debut Singer ${i + 1}`, // intentionally NOT in RECOGNIZED_TAMIL_ARTISTS
    album: 'Indie Film Soundtrack',
    language: 'tamil',
    label: 'Small Label',
    streamUrl: `https://aac.saavncdn.com/alb_${i}_320.mp4`,
  }));
  const spamSong = {
    id: 'saavn_alb_spam',
    title: 'Hit Song - Trending Version',
    artist: 'Anirudh Ravichander',
    album: 'Indie Film Soundtrack',
    language: 'tamil',
    label: 'Sony Music',
    streamUrl: 'https://aac.saavncdn.com/alb_spam_320.mp4',
  };

  musicService.activeProvider = {
    getAlbum: async () => ({
      id: 'album_test_1',
      title: 'Indie Film Soundtrack',
      songs: [...normalSongs, spamSong],
    }),
  };

  try {
    const album = await musicService.getAlbum('album_test_1');
    assert.ok(album);
    assert.equal(album.songs.length, 10);
    assert.equal(
      album.songs.some((s) => /trending\s+version/i.test(s.title)),
      false
    );
  } finally {
    musicService.activeProvider = origProvider;
  }
});
