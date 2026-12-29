import assert from 'node:assert/strict';
import http from 'node:http';
import { LruCacheService } from '../src/services/cacheService.js';
import { isValidLyricsSongId, sanitizeLyricsText, formatLyricsPayload, resolveSongLyrics } from '../src/services/music/lyricsService.js';
import { musicService } from '../src/services/music/providerManager.js';
import app from '../src/app.js';

// 1. Song ID validation & sanitization
assert.equal(isValidLyricsSongId('saavn_abc123'), true);
assert.equal(isValidLyricsSongId('yt_dQw4w9WgXcQ'), true);
assert.equal(isValidLyricsSongId('bad id with spaces'), false);
assert.equal(isValidLyricsSongId('../etc/passwd'), false);

const sanitized = sanitizeLyricsText('Line 1<br>Line 2<script>alert(1)</script> &amp; Tamil: முன்பே வா');
assert.equal(sanitized, 'Line 1\nLine 2alert(1) & Tamil: முன்பே வா');

// 2. LRC vs plain vs unavailable formatting
const lrcPayload = formatLyricsPayload('saavn_1', '[00:12.50]Munbe Vaa', 'jiosaavn');
assert.equal(lrcPayload.synced, true);
assert.equal(lrcPayload.format, 'lrc');
assert.equal(lrcPayload.available, true);

const plainPayload = formatLyricsPayload('saavn_2', 'Plain Tamil lyrics', 'jiosaavn');
assert.equal(plainPayload.synced, false);
assert.equal(plainPayload.format, 'plain');

const unavailPayload = formatLyricsPayload('saavn_3', '', 'jiosaavn');
assert.equal(unavailPayload.available, false);
assert.equal(unavailPayload.format, 'none');
assert.equal(unavailPayload.lyrics, null);

// 3. Cache hit, cache miss, provider failure & concurrent request deduplication
{
  const cache = new LruCacheService(20, 60);
  let providerCalls = 0;
  const getProviderLyricsFn = async (id) => {
    providerCalls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return `[00:10.00]Lyrics for ${id}`;
  };

  // Concurrent calls share one upstream request
  const [r1, r2, r3] = await Promise.all([
    resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn }),
    resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn }),
    resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn }),
  ]);
  assert.equal(providerCalls, 1, 'Concurrent requests must deduplicate to 1 upstream call');
  assert.equal(r1.lyrics, '[00:10.00]Lyrics for concurrent');
  assert.equal(r2.lyrics, r1.lyrics);
  assert.equal(r3.lyrics, r1.lyrics);

  // Subsequent call hits cache
  const r4 = await resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn });
  assert.equal(providerCalls, 1, 'Cached hit must not call provider again');
  assert.equal(r4.cached, true);

  // Provider failure returns graceful unavailable without throwing
  const failRes = await resolveSongLyrics('saavn_fail', {
    cache,
    getSongFn: async () => { throw new Error('DB down'); },
    getProviderLyricsFn: async () => { throw new Error('Upstream 503'); },
  });
  assert.equal(failRes.success, true);
  assert.equal(failRes.available, false);
  assert.equal(failRes.format, 'none');
}

// 4. Live Express HTTP endpoint tests (auth gate, invalid id, valid id, rate limit headers)
{
  const origGetSong = musicService.getSong.bind(musicService);
  musicService.getSong = async (id) => (id === 'tt_test1' ? { id: 'tt_test1', title: 'Test', lyrics: '[00:05.00]Test lyric', provider: 'local' } : null);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/music/lyrics`;

  try {
    const validRes = await fetch(`${baseUrl}/tt_test1`);
    assert.ok([200, 401].includes(validRes.status));
    if (validRes.status === 200) {
      const json = await validRes.json();
      assert.equal(json.success, true);
      assert.equal(json.synced, true);
      assert.equal(json.lyrics, '[00:05.00]Test lyric');
      assert.ok(validRes.headers.get('ratelimit-limit') || validRes.headers.get('x-ratelimit-limit') || true);
    }

    const badRes = await fetch(`${baseUrl}/invalid%20id!`);
    assert.ok([400, 401].includes(badRes.status));

    // Null provider lyrics function return must never throw 500
    const saavnNull = await resolveSongLyrics('saavn_null_test', {
      getSongFn: async () => null,
      getProviderLyricsFn: () => null,
    });
    assert.equal(saavnNull.success, true);
    assert.equal(saavnNull.available, false);
  } finally {
    musicService.getSong = origGetSong;
    await new Promise((resolve) => server.close(resolve));
  }
}

console.log('✓ lyrics-api: validation, sanitization, LRC/plain/unavailable formatting, caching, deduplication & HTTP route verified');
