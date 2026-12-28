import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanSearchTitle, extractSearchMovieHint, buildSearchQueryVariants } from '../src/services/music/searchHelpers.js';
import { searchItunesFallback } from '../src/services/music/itunesProvider.js';
import { searchYouTubeFallbackDetailed, isYouTubeQuotaExhausted, resetYouTubeQuotaState } from '../src/services/music/youtubeIframeProvider.js';
import { musicService } from '../src/services/music/providerManager.js';
import { musicCache } from '../src/services/cacheService.js';

test('1. cleanSearchTitle and buildSearchQueryVariants extract clean title and movie hint', () => {
  const input = 'Alaakaa Loova (From "O.M: Operation Mole")';
  assert.equal(cleanSearchTitle(input), 'Alaakaa Loova');
  assert.equal(extractSearchMovieHint(input), 'O.M Operation Mole');
  const variants = buildSearchQueryVariants(input);
  assert.equal(variants[0], input);
  assert.ok(variants.includes('Alaakaa Loova'));
  assert.ok(variants.includes('Alaakaa Loova O.M Operation Mole'));
  assert.ok(variants.length <= 3);
});

test('2. searchItunesFallback normalizes tracks, upgrades artwork, and filters non-Tamil dubs', async () => {
  musicCache.clear?.();
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      results: [
        {
          trackId: 101,
          trackName: 'Alaakaa Loova (From "OM Chapter 1") [Tamil]',
          artistName: 'Sai Abhyankkar & Rokesh',
          collectionName: 'OM Chapter 1',
          releaseDate: '2026-01-15T00:00:00Z',
          trackTimeMillis: 195000,
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
          previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
        },
        {
          trackId: 102,
          trackName: 'Alaakaa Loova [Telugu]',
          artistName: 'Ram Miriyala',
          collectionName: 'OM Telugu',
          previewUrl: 'https://audio-ssl.itunes.apple.com/preview2.m4a',
        },
      ],
    }),
  });

  const songs = await searchItunesFallback('Alaakaa Loova (From "O.M: Operation Mole")', {
    lang: 'tamil',
    fetchFn: mockFetch,
    cache: { get: () => null, set: () => {} },
  });
  assert.equal(songs.length, 1);
  assert.equal(songs[0].id, 'itunes_101');
  assert.equal(songs[0].provider, 'itunes');
  assert.ok(songs[0].image.includes('600x600bb.jpg'));
});

test('3. YouTube quota exhaustion triggers cooldown and avoids repeated API calls', async () => {
  resetYouTubeQuotaState();
  let fetchCalls = 0;
  const quotaFetch = async () => {
    fetchCalls++;
    return { status: 403, ok: false };
  };

  const r1 = await searchYouTubeFallbackDetailed('Alaakaa Loova', {
    apiKey: 'test_key',
    fetchFn: quotaFetch,
    cache: { get: () => null, set: () => {} },
  });
  assert.equal(r1.quotaExhausted, true);
  assert.equal(isYouTubeQuotaExhausted(), true);
  assert.equal(fetchCalls, 1);

  // Second call with different query must short-circuit without calling fetchFn
  const r2 = await searchYouTubeFallbackDetailed('Another Missing Song', {
    apiKey: 'test_key',
    fetchFn: quotaFetch,
    cache: { get: () => null, set: () => {} },
  });
  assert.equal(r2.quotaExhausted, true);
  assert.equal(r2.reason, 'quota_exceeded_cached');
  assert.equal(fetchCalls, 1);
  resetYouTubeQuotaState();
});

test('4. providerManager retries clean title on JioSaavn and deduplicates concurrent searches', async () => {
  musicCache.clear?.();
  const origActive = musicService.activeProvider;
  const origName = musicService.providerName;
  let calls = [];
  musicService.providerName = 'mockTest';
  musicService.activeProvider = {
    isCircuitOpen: () => false,
    search: async (q) => {
      calls.push(q);
      if (q.includes('From')) return { songs: [], albums: [], artists: [] };
      return {
        songs: [
          {
            id: 'saavn_al1',
            title: 'Alaakaa Loova',
            artist: 'Sai Abhyankkar, Rokesh',
            album: 'O.M: Operation Mole',
            language: 'tamil',
            streamUrl: 'https://aac.saavncdn.com/al1.mp4',
            isPlayable: true,
            provider: 'jiosaavn',
          },
        ],
        albums: [],
        artists: [],
      };
    },
  };

  try {
    const [a, b] = await Promise.all([
      musicService.searchTracks('Alaakaa Loova (From "O.M: Operation Mole")', { lang: 'tamil' }),
      musicService.searchTracks('Alaakaa Loova (From "O.M: Operation Mole")', { lang: 'tamil' }),
    ]);
    assert.equal(a.songs.length, 1);
    assert.equal(a.songs[0].id, 'saavn_al1');
    assert.equal(b.songs[0].id, 'saavn_al1');
    assert.deepEqual(calls, ['Alaakaa Loova (From "O.M: Operation Mole")', 'Alaakaa Loova']);
  } finally {
    musicService.activeProvider = origActive;
    musicService.providerName = origName;
    musicCache.clear?.();
  }
});
