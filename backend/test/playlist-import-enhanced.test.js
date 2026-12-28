import test from 'node:test';
import assert from 'node:assert/strict';
import { matchBatch, _resetLookups } from '../src/services/playlistImport/matcher.js';

const VEDALAM_ART = 'https://c.saavncdn.com/323/Vedalam-Tamil-2015-20260120201356-500x500.jpg';
const BANGERS_ART = 'https://c.saavncdn.com/999/Anirudh-Certified-Bangers-500x500.jpg';
const MASTER_ART = 'https://c.saavncdn.com/111/Master-500x500.jpg';

test('matchBatch rejects compilation artwork and preserves song-specific metadata', async () => {
  _resetLookups();
  const searchFn = async () => ({
    songs: [
      {
        id: 'saavn_comp_aaluma',
        title: 'Aaluma Doluma',
        artist: 'Anirudh Ravichander',
        album: 'Anirudh Certified Bangers',
        image: BANGERS_ART,
        duration: 258,
        language: 'tamil',
      },
      {
        id: 'saavn_orig_aaluma',
        title: 'Aaluma Doluma',
        artist: 'Anirudh Ravichander, Badshah',
        singers: 'Anirudh Ravichander, Badshah',
        composer: 'Anirudh Ravichander',
        album: 'Vedalam',
        image: VEDALAM_ART,
        duration: 258,
        language: 'tamil',
      },
    ],
  });

  const results = await matchBatch(
    [{ title: 'Aaluma Doluma', artist: 'Anirudh Ravichander', duration: 258 }],
    { userId: 'test_user_art', searchFn }
  );

  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'matched');
  assert.equal(results[0].selected.id, 'saavn_orig_aaluma');
  assert.equal(results[0].selected.image, VEDALAM_ART);
  assert.equal(results[0].selected.album, 'Vedalam');
  assert.equal(results[0].selected.composer, 'Anirudh Ravichander');
});

test('matchBatch strips compilation cover when no original release is available', async () => {
  _resetLookups();
  const searchFn = async () => ({
    songs: [
      {
        id: 'saavn_only_comp',
        title: 'Vaathi Coming',
        artist: 'Anirudh Ravichander',
        album: 'Tamil Party Mix',
        image: BANGERS_ART,
        duration: 228,
        language: 'tamil',
      },
    ],
  });

  const results = await matchBatch(
    [{ title: 'Vaathi Coming', artist: 'Anirudh Ravichander', album: 'Tamil Party Mix', duration: 228 }],
    { userId: 'test_user_strip', searchFn }
  );

  assert.equal(results[0].selected.image, null);
});

test('matchBatch with tamilOnly rejects confirmed non-Tamil tracks while keeping Tamil tracks', async () => {
  _resetLookups();
  const searchFn = async (q) => {
    if (q.toLowerCase().includes('kesariya')) {
      return {
        songs: [
          {
            id: 'saavn_hindi_1',
            title: 'Kesariya',
            artist: 'Arijit Singh',
            album: 'Brahmastra',
            image: MASTER_ART,
            duration: 268,
            language: 'hindi',
          },
        ],
      };
    }
    return {
      songs: [
        {
          id: 'saavn_tamil_1',
          title: 'Aaluma Doluma',
          artist: 'Anirudh Ravichander, Badshah',
          album: 'Vedalam',
          image: VEDALAM_ART,
          duration: 258,
          language: 'tamil',
        },
      ],
    };
  };

  const results = await matchBatch(
    [
      { title: 'Aaluma Doluma', artist: 'Anirudh Ravichander', duration: 258 },
      { title: 'Kesariya', artist: 'Arijit Singh', duration: 268 },
    ],
    { userId: 'test_user_tamil', tamilOnly: true, searchFn }
  );

  assert.equal(results[0].status, 'matched');
  assert.equal(results[0].selected.id, 'saavn_tamil_1');
  assert.equal(results[1].status, 'rejected_language');
  assert.equal(results[1].selected, null);
});

test('matchBatch handles large batch (40 items) and partial provider failure gracefully', async () => {
  _resetLookups();
  const items = Array.from({ length: 40 }, (_, i) => ({
    title: `Tamil Song ${i + 1}`,
    artist: 'Anirudh Ravichander',
    duration: 220,
  }));

  let call = 0;
  const searchFn = async (q) => {
    call += 1;
    if (q.includes('Tamil Song 5')) {
      throw new Error('Upstream timeout');
    }
    return {
      songs: [
        {
          id: `saavn_${call}`,
          title: q.replace(' Anirudh Ravichander', ''),
          artist: 'Anirudh Ravichander',
          album: 'Master',
          image: MASTER_ART,
          duration: 220,
          language: 'tamil',
        },
      ],
    };
  };

  const results = await matchBatch(items, { userId: 'test_user_large', searchFn });
  assert.equal(results.length, 40);
  assert.equal(results[4].status, 'error');
  assert.equal(results[0].status, 'matched');
});
