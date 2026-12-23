import assert from 'node:assert/strict';
import test from 'node:test';
import {
  scoreTrending,
  rankNewReleases,
  buildUserProfile,
  scorePersonalized,
  rankPersonalized,
  pickHiddenGems,
  pickRediscoverFavourites,
  pickBecauseYouListenedTo,
} from '../src/services/homeFeed/recommender.js';
import { istDayKey, istWeekKey, intervalBucketKey, istTimeOfDaySlot } from '../src/services/homeFeed/seed.js';
import { REFRESH_INTERVALS, RECOMMENDATION_WEIGHTS } from '../src/services/homeFeed/config.js';
import { buildHome, clearHomeCache, invalidateUserHomeCache } from '../src/services/homeFeed/homeFeedService.js';
import { musicService } from '../src/services/music/providerManager.js';

const song = (id, title, artist, album = 'Album', year = '2025', extra = {}) => ({
  id,
  title,
  artist,
  singers: artist,
  album,
  year: String(year),
  duration: 210,
  streamUrl: `https://example.com/${id}.mp3`,
  source: 'audio',
  ...extra,
});

test('1. Trending calculation rewards unique listeners and resists single-user spam', () => {
  const now = Date.UTC(2026, 11, 24, 12, 0);
  const s1 = song('t1', 'Organic Hit', 'Anirudh');
  const s2 = song('t2', 'Spammed Song', 'Other');
  const events = [
    // 4 unique users playing s1 recently
    { songId: 't1', userId: 'u1', completed: true, listenedSec: 200, playedAt: new Date(now - 3600e3).toISOString() },
    { songId: 't1', userId: 'u2', completed: true, listenedSec: 200, playedAt: new Date(now - 7200e3).toISOString() },
    { songId: 't1', userId: 'u3', completed: false, listenedSec: 45, playedAt: new Date(now - 3600e3).toISOString() },
    { songId: 't1', userId: 'u4', completed: true, listenedSec: 200, playedAt: new Date(now - 3600e3).toISOString() },
    // 1 user spamming s2 20 times (capped at maxPlaysPerUser = 3)
    ...Array.from({ length: 20 }, (_, i) => ({
      songId: 't2',
      userId: 'spammer',
      completed: true,
      listenedSec: 200,
      playedAt: new Date(now - (i + 1) * 1000).toISOString(),
    })),
  ];
  const ranked = scoreTrending([s2, s1], events, { now });
  assert.equal(ranked[0].id, 't1');
  assert.equal(ranked[0].trendSource, 'listener-activity');
});

test('2. New release detection sorts newest first and excludes old/compilation tracks', () => {
  const now = Date.UTC(2026, 11, 24);
  const old = song('old', 'Old Classic', 'Ilaiyaraaja', 'Nayakan', '1987');
  const comp = song('comp', 'Hits Mix', 'Various', 'Best of 2026', '2026');
  const n25 = song('n25', '2025 Hit', 'Anirudh', 'Movie 25', '2025');
  const n26 = song('n26', '2026 Fresh', 'Sai Abhyankkar', 'O.M', '2026');
  const ranked = rankNewReleases([old, comp, n25, n26], now);
  assert.deepEqual(ranked.map((s) => s.id), ['n26', 'n25']);
});

test('3. Personalized ranking uses preferences, composer, skips, and older favorite rediscovery', () => {
  const now = Date.UTC(2026, 11, 24, 12, 0);
  const favArtistSong = song('p1', 'Preferred Track', 'Sid Sriram', 'Film A', '2024', { composer: 'A. R. Rahman' });
  const skippedSong = song('p2', 'Skipped Track', 'Sid Sriram', 'Film B', '2024');
  const unrelatedSong = song('p3', 'Unrelated Track', 'Unknown', 'Film C', '2010');
  const oldFav = song('p4', 'Old Fav', 'Sid Sriram', 'Film D', '2018');

  const profile = buildUserProfile({
    favorites: [{ song: favArtistSong }, { song: oldFav }],
    playEvents: [
      { songId: 'p1', song: favArtistSong, completed: true, listenedSec: 200, playedAt: new Date(now - 2 * 86400e3).toISOString() },
      { songId: 'p2', song: skippedSong, completed: false, listenedSec: 8, playedAt: new Date(now - 86400e3).toISOString() },
      { songId: 'p4', song: oldFav, completed: true, listenedSec: 200, playedAt: new Date(now - 30 * 86400e3).toISOString() },
    ],
    taste: { languages: ['tamil'], artists: ['Sid Sriram'], composers: ['A. R. Rahman'] },
    now,
  });

  const ranked = rankPersonalized([unrelatedSong, skippedSong, favArtistSong], profile, {
    trendingSet: new Set(['p1']),
    newReleaseSet: new Set(),
    weights: RECOMMENDATION_WEIGHTS,
    now,
  });
  assert.equal(ranked[0].id, 'p1');
  assert.ok(scorePersonalized(skippedSong, profile, { now }) < scorePersonalized(favArtistSong, profile, { now }));

  const rediscover = pickRediscoverFavourites([{ song: favArtistSong }, { song: oldFav }], profile, now);
  assert.deepEqual(rediscover.map((s) => s.id), ['p4']);
});

test('4. IST daily/weekly rotation & interval buckets advance on simulated time progression', () => {
  // 2026-12-23 18:29 UTC == 2026-12-23 23:59 IST
  const beforeMidnightIst = Date.UTC(2026, 11, 23, 18, 29);
  // 2026-12-23 18:31 UTC == 2026-12-24 00:01 IST
  const afterMidnightIst = Date.UTC(2026, 11, 23, 18, 31);
  assert.equal(istDayKey(beforeMidnightIst), '2026-12-23');
  assert.equal(istDayKey(afterMidnightIst), '2026-12-24');
  assert.notEqual(istWeekKey(beforeMidnightIst), istWeekKey(beforeMidnightIst + 7 * 86400e3));
  assert.notEqual(
    intervalBucketKey(beforeMidnightIst, REFRESH_INTERVALS.trendingMs),
    intervalBucketKey(beforeMidnightIst + REFRESH_INTERVALS.trendingMs + 1000, REFRESH_INTERVALS.trendingMs)
  );
  assert.equal(istTimeOfDaySlot(Date.UTC(2026, 11, 24, 3, 0)), 'morning'); // 08:30 IST
});

test('5. Hidden gems & Because You Listened To avoid skipped/overplayed songs', () => {
  const anchor = song('a1', 'Hukum', 'Anirudh', 'Jailer', '2023');
  const related = song('a2', 'Kaavaalaa', 'Anirudh', 'Jailer', '2023');
  const gem = song('g1', 'Quiet Gem', 'Pradeep Kumar', 'Indha', '2021');
  const profile = buildUserProfile({ playEvents: [], favorites: [] });

  const because = pickBecauseYouListenedTo([anchor], [anchor, related, gem]);
  assert.ok(because.title.includes('Anirudh'));
  assert.deepEqual(because.pool.map((s) => s.id), ['a2']);

  const gems = pickHiddenGems([anchor, gem], profile, new Set(['a1']));
  assert.deepEqual(gems.map((s) => s.id), ['g1']);
});

test('6. buildHome: guest cold-start, dedupe, user isolation, SWR, and last-known-good fallback on provider outage', async () => {
  clearHomeCache();
  const makePool = (prefix, count, year = '2026') =>
    Array.from({ length: count }, (_, i) => song(`${prefix}${i}`, `${prefix} Song ${i}`, `${prefix} Artist ${i}`, `${prefix} Film ${i}`, year));

  const mockFeed = {
    trending: makePool('tr', 14, '2026'),
    latest: makePool('nw', 14, '2026'),
    melodies: makePool('ml', 14, '2024'),
    love: makePool('lv', 14, '2024'),
    gana: makePool('gn', 14, '2024'),
    nineties: makePool('n9', 14, '1996'),
    twoThousands: makePool('t2', 14, '2006'),
    folk: makePool('fk', 14, '2024'),
    popularAlbums: [{ id: 'alb1', name: 'Leo', artist: 'Anirudh' }],
    albums: [{ id: 'alb1', name: 'Leo', artist: 'Anirudh' }],
  };

  const origGetHomeFeed = musicService.getHomeFeed.bind(musicService);
  let calls = 0;
  let shouldFail = false;
  musicService.getHomeFeed = async () => {
    calls++;
    if (shouldFail) {
      const err = new Error('429 rate limited');
      err.status = 429;
      throw err;
    }
    return mockFeed;
  };

  try {
    const t0 = Date.UTC(2026, 11, 24, 6, 0);
    // Concurrent guest requests deduplicate
    const [g1, g2] = await Promise.all([
      buildHome({ userId: null, now: t0, visit: 'v1' }),
      buildHome({ userId: null, now: t0, visit: 'v1' }),
    ]);
    assert.equal(calls, 1, 'concurrent identical requests deduplicate');
    assert.ok(g1.sections.some((s) => s.id === 'trending'));
    assert.ok(g1.sections.some((s) => s.id === 'new'));
    assert.ok(g1.sections.some((s) => s.id === 'recommended-playlists'));
    assert.equal(g1.sections.length, g2.sections.length);

    // No duplicate song IDs across any section
    const allIds = g1.sections.filter((s) => s.kind === 'songs').flatMap((s) => s.items.map((x) => x.id));
    assert.equal(new Set(allIds).size, allIds.length, 'zero duplicate song IDs across sections');

    // User isolation + cache invalidation
    const u1 = await buildHome({ userId: 'user-A', now: t0, visit: 'v1' });
    assert.equal(calls, 2);
    assert.equal(invalidateUserHomeCache('user-A'), 1);
    assert.ok(u1.refreshSchedule.dailyMixIstDay);

    // Last-known-good fallback when provider throws 429 after cache expiration
    shouldFail = true;
    clearHomeCache(); // clear primary cache? wait: clearHomeCache clears LKG too, so test with expired TTL via invalidateUserHomeCache
    // Re-populate user-B, then invalidate primary cache and fail provider -> wait: invalidateUserHomeCache leaves LKG intact!
    shouldFail = false;
    await buildHome({ userId: 'user-B', now: t0, visit: 'v1' });
    invalidateUserHomeCache('user-B');
    shouldFail = true;
    const fallback = await buildHome({ userId: 'user-B', now: t0 + 10000, visit: 'v1' });
    assert.equal(fallback.fallback, true);
    assert.equal(fallback.stale, true);
    assert.ok(fallback.sections.length > 0);
  } finally {
    musicService.getHomeFeed = origGetHomeFeed;
    clearHomeCache();
  }
});
