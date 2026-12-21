import assert from 'node:assert/strict';
import {
  extractYouTubeVideoId,
  parseIsoDuration,
  searchYouTubeFallbackDetailed,
} from '../src/services/music/youtubeIframeProvider.js';
import { LruCacheService } from '../src/services/cacheService.js';

// 1. Link extraction for youtube.com, music.youtube.com, and youtu.be
assert.equal(extractYouTubeVideoId('https://music.youtube.com/watch?v=dNaW_BJgclk'), 'dNaW_BJgclk');
assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=IqwIOlhfCak&list=PL123'), 'IqwIOlhfCak');
assert.equal(extractYouTubeVideoId('https://youtu.be/1F3hm6MfR1k?si=abc'), '1F3hm6MfR1k');
assert.equal(extractYouTubeVideoId('https://open.spotify.com/track/123'), null);
assert.equal(parseIsoDuration('PT3M49S'), 229);
assert.equal(parseIsoDuration('PT1H2M3S'), 3723);
console.log('✓ youtube-fallback: extracts video IDs from youtube.com, music.youtube.com, and youtu.be');

// 2. Validates embeddability, duration, official channel ranking, and rejects covers/remixes/unembeddable videos
{
  const cache = new LruCacheService(50, 3600);
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('/search?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            { id: { videoId: 'vidCover1111' }, snippet: { title: 'Naa Ready (Cover)', channelTitle: 'Random Cover', thumbnails: {} } },
            { id: { videoId: 'vidNoEmbed1' }, snippet: { title: 'Naa Ready', channelTitle: 'Sony Music South', thumbnails: {} } },
            { id: { videoId: 'vidShort111' }, snippet: { title: 'Naa Ready Promo', channelTitle: 'Sony Music South', thumbnails: {} } },
            { id: { videoId: 'vidOfficial' }, snippet: { title: 'Naa Ready - Leo', channelTitle: 'Sony Music South', thumbnails: {} } },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          { id: 'vidCover1111', snippet: { title: 'Naa Ready (Cover)', channelTitle: 'Random Cover' }, contentDetails: { duration: 'PT4M00S' }, status: { embeddable: true, privacyStatus: 'public' } },
          { id: 'vidNoEmbed1', snippet: { title: 'Naa Ready', channelTitle: 'Sony Music South' }, contentDetails: { duration: 'PT4M08S' }, status: { embeddable: false, privacyStatus: 'public' } },
          { id: 'vidShort111', snippet: { title: 'Naa Ready Promo', channelTitle: 'Sony Music South' }, contentDetails: { duration: 'PT25S' }, status: { embeddable: true, privacyStatus: 'public' } },
          { id: 'vidOfficial', snippet: { title: 'Naa Ready - Leo', channelTitle: 'Sony Music South' }, contentDetails: { duration: 'PT4M08S' }, status: { embeddable: true, privacyStatus: 'public' } },
        ],
      }),
    };
  };

  const [r1, r2] = await Promise.all([
    searchYouTubeFallbackDetailed('Naa Ready', { apiKey: 'test-key', artist: 'Anirudh', album: 'Leo', duration: 248, fetchFn, cache }),
    searchYouTubeFallbackDetailed('Naa Ready', { apiKey: 'test-key', artist: 'Anirudh', album: 'Leo', duration: 248, fetchFn, cache }),
  ]);

  assert.equal(calls.length, 2, 'concurrent identical searches deduplicate to 1 search.list + 1 videos.list');
  assert.equal(r1.songs.length, 1);
  assert.equal(r2.songs.length, 1);
  assert.equal(r1.songs[0].id, 'yt_vidOfficial');
  assert.equal(r1.songs[0].duration, 248);
  assert.equal(r1.songs[0].isOfficialChannel, true);
  assert.equal(r1.songs[0].confidence, 'high');

  // Cached hit makes zero API calls
  const r3 = await searchYouTubeFallbackDetailed('Naa Ready', { apiKey: 'test-key', artist: 'Anirudh', album: 'Leo', duration: 248, fetchFn, cache });
  assert.equal(r3.songs[0].id, 'yt_vidOfficial');
  assert.equal(calls.length, 2, 'cached result makes zero extra API calls');
  console.log('✓ youtube-fallback: deduplicates, caches, validates embeddability/duration, and rejects covers');
}

// 3. Direct youtu.be link skips search.list (1 quota unit) and handles quota exhaustion gracefully
{
  const cache = new LruCacheService(50, 3600);
  const urls = [];
  const res = await searchYouTubeFallbackDetailed('https://youtu.be/dNaW_BJgclk', {
    apiKey: 'test-key',
    cache,
    fetchFn: async (u) => {
      urls.push(u);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [{ id: 'dNaW_BJgclk', snippet: { title: 'FA FA FA', channelTitle: 'Divo Music' }, contentDetails: { duration: 'PT3M10S' }, status: { embeddable: true, privacyStatus: 'public' } }],
        }),
      };
    },
  });
  assert.equal(urls.length, 1);
  assert.ok(urls[0].includes('/videos?'), 'direct link uses videos.list only');
  assert.equal(res.songs[0].videoId, 'dNaW_BJgclk');

  const quotaRes = await searchYouTubeFallbackDetailed('Quota Song', {
    apiKey: 'test-key',
    cache,
    fetchFn: async () => ({ ok: false, status: 403 }),
  });
  assert.equal(quotaRes.quotaExhausted, true);
  assert.deepEqual(quotaRes.songs, []);
  console.log('✓ youtube-fallback: direct links use videos.list only and quota exhaustion fails gracefully');
}

process.exit(0);
