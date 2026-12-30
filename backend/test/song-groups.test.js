import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areSameSongGroup,
  pickBestVersion,
  collapseSongGroups,
  dedupeHomeFeedGlobally,
} from '../src/services/dedupe/songGroups.js';

test('same song under tt_ and three saavn_ IDs yields 1 home appearance and 1 collapsed group', () => {
  const copies = [
    { id: 'tt_trending_1', title: 'Vaathi Coming', artist: 'Anirudh Ravichander, Gana Balachandar', album: 'Master', year: 2020, streamUrl: 'https://example.com/1.mp3' },
    { id: 'saavn_v1', title: 'Vaathi Coming (From "Master")', artist: 'Anirudh Ravichander', album: 'Master Hits', year: 2024, streamUrl: 'https://example.com/2.mp3' },
    { id: 'saavn_v2', title: 'Vaathi Coming', artist: 'Anirudh Ravichander', album: 'Master', year: 2020, albumStatus: 'verified', label: 'Sony Music', streamUrl: 'https://example.com/3.mp3' },
    { id: 'saavn_v3', title: 'Vaathi Coming', artist: 'Gana Balachandar', album: 'Best Of Anirudh', year: 2025, streamUrl: 'https://example.com/4.mp3' },
    { id: 'saavn_v4', title: 'Vaathi Coming', artist: 'Anirudh Ravichander', album: 'Master', year: 2020, streamUrl: 'https://example.com/5.mp3' },
  ];

  assert.equal(areSameSongGroup(copies[0], copies[1]), true);
  const groups = collapseSongGroups(copies);
  assert.equal(groups.length, 1, 'Vaathi Coming x5 must collapse to 1 group');
  assert.equal(groups[0].best.id, 'saavn_v2', 'Best version should prefer verified film album + official label');
  assert.equal(groups[0].others.length, 4);

  const { feed } = dedupeHomeFeedGlobally({
    trending: [copies[0], copies[1]],
    gana: [copies[2], copies[3], copies[4]],
  });
  assert.equal(feed.trending.length, 1);
  assert.equal(feed.gana.length, 0, 'Global dedupe across shelves prevents duplicate appearance');
});

test('different songs with the same title and different artists both survive', () => {
  const a = { id: 'saavn_a', title: 'Kanmani', artist: 'Ilaiyaraaja', year: 1991, streamUrl: 'https://example.com/a.mp3' };
  const b = { id: 'saavn_b', title: 'Kanmani', artist: 'Anirudh Ravichander', year: 2022, streamUrl: 'https://example.com/b.mp3' };
  assert.equal(areSameSongGroup(a, b), false);
  const groups = collapseSongGroups([a, b]);
  assert.equal(groups.length, 2);
});

test('remix/version tags stay separate from original song', () => {
  const orig = { id: 's1', title: 'Badass (From "Leo")', artist: 'Anirudh Ravichander', streamUrl: 'https://example.com/1.mp3' };
  const remix = { id: 's2', title: 'Badass (Remix)', artist: 'Anirudh Ravichander', streamUrl: 'https://example.com/2.mp3' };
  assert.equal(areSameSongGroup(orig, remix), false);
  assert.equal(collapseSongGroups([orig, remix]).length, 2);
});

test('pickBestVersion keeps a playable version when the best metadata version has no stream', () => {
  const unplayableVerified = { id: 'no_stream', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', year: 2006, albumStatus: 'verified', label: 'Sony Music', streamUrl: null };
  const playableUnverified = { id: 'has_stream', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', year: 2006, albumStatus: 'unverified', streamUrl: 'https://example.com/play.mp3' };
  assert.equal(pickBestVersion([unplayableVerified, playableUnverified]).id, 'has_stream');
});

test('backfill cannot reintroduce an already-used song group', () => {
  const s1a = { id: 's1a', title: 'Song One', artist: 'Artist A', streamUrl: 'https://example.com/1a.mp3' };
  const s1b = { id: 's1b', title: 'Song One', artist: 'Artist A', streamUrl: 'https://example.com/1b.mp3' };
  const s2 = { id: 's2', title: 'Song Two', artist: 'Artist B', streamUrl: 'https://example.com/2.mp3' };
  const s3 = { id: 's3', title: 'Song Three', artist: 'Artist C', streamUrl: 'https://example.com/3.mp3' };

  const { feed } = dedupeHomeFeedGlobally({
    trending: [s1a],
    melodies: [s1b, s2, s3],
  }, ['trending', 'melodies'], 2);

  assert.deepEqual(feed.trending.map((s) => s.id), ['s1a']);
  assert.deepEqual(feed.melodies.map((s) => s.id), ['s2', 's3'], 'melodies backfills with s2 & s3, never s1b');
});

test('queue v1 and v2 exclude seed and collapse tt_ + saavn_ duplicates to 1 slot', async () => {
  const { generateSmartQueue, resetQueueCacheForTests } = await import('../src/services/recommendation/queueService.js');
  resetQueueCacheForTests();

  const seed = {
    id: 'tt_trending_1',
    title: 'Vaathi Coming',
    artist: 'Anirudh Ravichander, Gana Balachandar',
    album: 'Master',
    language: 'tamil',
    year: 2020,
    streamUrl: 'https://example.com/seed.mp3',
  };
  const extraPool = [
    { id: 'saavn_seed_dup', title: 'Vaathi Coming (From "Master")', artist: 'Anirudh Ravichander', album: 'Master', language: 'tamil', year: 2020, streamUrl: 'https://example.com/d.mp3' },
    { id: 'tt_other_1', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander, Jonita Gandhi', album: 'Beast', language: 'tamil', year: 2022, streamUrl: 'https://example.com/ak1.mp3' },
    { id: 'saavn_ak_1', title: 'Arabic Kuthu (From "Beast")', artist: 'Anirudh Ravichander', album: 'Beast', language: 'tamil', year: 2022, streamUrl: 'https://example.com/ak2.mp3' },
    { id: 'saavn_ak_2', title: 'Arabic Kuthu', artist: 'Jonita Gandhi', album: 'Beast', language: 'tamil', year: 2022, streamUrl: 'https://example.com/ak3.mp3' },
    { id: 'saavn_distinct', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', album: 'Sillunu Oru Kaadhal', language: 'tamil', year: 2006, streamUrl: 'https://example.com/mv.mp3' },
  ];
  const mockProvider = { getHomeFeed: async () => ({ trending: extraPool }), getSong: async () => null };

  for (const algo of ['v1', 'v2']) {
    resetQueueCacheForTests();
    const res = await generateSmartQueue({
      seedId: seed.id,
      seedSong: seed,
      algo,
      limit: 10,
      provider: mockProvider,
      database: null,
      extraPool,
      nodeEnv: 'test',
    });
    assert.equal(res.seedFound, true);
    const ids = res.items.map((s) => s.id);
    assert.equal(ids.includes('tt_trending_1'), false, `${algo}: seed must never appear in its own queue`);
    assert.equal(ids.includes('saavn_seed_dup'), false, `${algo}: duplicate of seed must be excluded`);
    const akCount = res.items.filter((s) => s.title.toLowerCase().includes('arabic kuthu')).length;
    assert.equal(akCount, 1, `${algo}: tt_ + saavn_ Arabic Kuthu copies must yield 1 slot`);
    assert.equal(res.items.length, 2, `${algo}: only Arabic Kuthu (1) and Munbe Vaa (1) should remain`);
  }
});
