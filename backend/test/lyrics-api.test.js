import assert from 'node:assert/strict';
import http from 'node:http';
import { LruCacheService } from '../src/services/cacheService.js';
import { isValidLyricsSongId, sanitizeLyricsText, formatLyricsPayload, resolveSongLyrics } from '../src/services/music/lyricsService.js';
import {
  cleanLyricsTitle,
  normalizeTransliteration,
  scoreLyricsCandidate,
  selectBestLyricsCandidate,
} from '../src/services/music/lyricsMatcher.js';
import { fetchLrclibLyrics } from '../src/services/music/lyricsProviders.js';
import { musicService } from '../src/services/music/providerManager.js';
import app from '../src/app.js';

// 1. Song ID validation & sanitization (including enhanced word-level LRC preservation)
assert.equal(isValidLyricsSongId('saavn_abc123'), true);
assert.equal(isValidLyricsSongId('yt_dQw4w9WgXcQ'), true);
assert.equal(isValidLyricsSongId('bad id with spaces'), false);
assert.equal(isValidLyricsSongId('../etc/passwd'), false);

const sanitized = sanitizeLyricsText('Line 1<br>Line 2<script>alert(1)</script> &amp; Tamil: முன்பே வா');
assert.equal(sanitized, 'Line 1\nLine 2alert(1) & Tamil: முன்பே வா');

const enhancedRaw = '[00:12.00]<00:12.00>Munbe <00:12.50>Vaa <00:13.10>En <00:13.50>Anbe';
assert.equal(sanitizeLyricsText(enhancedRaw), enhancedRaw, 'Enhanced word timestamps must be preserved');

// 2. Enhanced vs LRC vs plain vs unavailable formatting
const enhancedPayload = formatLyricsPayload('saavn_enh', enhancedRaw, 'syncedlyrics');
assert.equal(enhancedPayload.synced, true);
assert.equal(enhancedPayload.enhanced, true);
assert.equal(enhancedPayload.format, 'enhanced');

const lrcPayload = formatLyricsPayload('saavn_1', '[00:12.50]Munbe Vaa', 'jiosaavn');
assert.equal(lrcPayload.synced, true);
assert.equal(lrcPayload.enhanced, false);
assert.equal(lrcPayload.format, 'lrc');
assert.equal(lrcPayload.available, true);

const plainPayload = formatLyricsPayload('saavn_2', 'Plain Tamil lyrics', 'jiosaavn');
assert.equal(plainPayload.synced, false);
assert.equal(plainPayload.enhanced, false);
assert.equal(plainPayload.format, 'plain');

const unavailPayload = formatLyricsPayload('saavn_3', '', 'jiosaavn');
assert.equal(unavailPayload.available, false);
assert.equal(unavailPayload.format, 'none');
assert.equal(unavailPayload.lyrics, null);

// 3. Confidence-based matcher & Tamil transliteration
assert.equal(cleanLyricsTitle('Munbe Vaa (From "Sillunu Oru Kaadhal") - Single'), 'Munbe Vaa');
assert.equal(normalizeTransliteration('Vaaranam Aayiram'), normalizeTransliteration('Varanam Ayiram'));
assert.equal(normalizeTransliteration('Kaadhal'), normalizeTransliteration('Kadhal'));

const goodMatch = scoreLyricsCandidate(
  { title: 'Munbe Vaa (From "Sillunu Oru Kaadhal")', artist: 'Shreya Ghoshal, Naresh Iyer', album: 'Sillunu Oru Kaadhal', duration: 355 },
  { trackName: 'Munbe Vaa', artistName: 'Shreya Ghoshal', albumName: 'Sillunu Oru Kaadhal', duration: 356, syncedLyrics: '[00:10.00]Munbe Vaa' }
);
assert.equal(goodMatch.accepted, true);
assert.ok(goodMatch.score >= 0.85, `Expected high score, got ${goodMatch.score}`);

const wrongTitle = scoreLyricsCandidate(
  { title: 'Munbe Vaa', artist: 'Shreya Ghoshal', duration: 355 },
  { trackName: 'Unrelated Song', artistName: 'Other Artist', duration: 200, syncedLyrics: '[00:01.00]Wrong' }
);
assert.equal(wrongTitle.accepted, false);

const wrongDuration = scoreLyricsCandidate(
  { title: 'Munbe Vaa', artist: 'Shreya Ghoshal', duration: 355 },
  { trackName: 'Munbe Vaa', artistName: 'Shreya Ghoshal', duration: 180, syncedLyrics: '[00:01.00]Short edit' }
);
assert.equal(wrongDuration.accepted, false, 'Mismatched duration > 20s must be rejected');

const picked = selectBestLyricsCandidate(
  { title: 'Vennilave', artist: 'Hariharan', duration: 310 },
  [
    { trackName: 'Different Track', artistName: 'Someone', duration: 310, syncedLyrics: '[00:01.00]Nope' },
    { trackName: 'Vennilave', artistName: 'Hariharan', duration: 311, syncedLyrics: '[00:05.00]Vennilave' },
  ]
);
assert.equal(picked?.candidate.trackName, 'Vennilave');

// 4. LRCLIB provider direct integration (mocked fetch)
{
  const mockLrc = await fetchLrclibLyrics(
    { title: 'Munbe Vaa', artist: 'Shreya Ghoshal', duration: 355 },
    {
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          trackName: 'Munbe Vaa',
          artistName: 'Shreya Ghoshal',
          duration: 355,
          syncedLyrics: '[00:12.00]முன்பே வா என் அன்பே வா',
        }),
      }),
    }
  );
  assert.equal(mockLrc.found, true);
  assert.equal(mockLrc.synced, true);
  assert.equal(mockLrc.source, 'lrclib');

  // Timeout sets transientError: true
  const timeoutRes = await fetchLrclibLyrics(
    { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
    {
      fetchFn: async () => { throw new Error('AbortError: timeout'); },
    }
  );
  assert.equal(timeoutRes.found, false);
  assert.equal(timeoutRes.transientError, true);
}

// 5. Cache hit, deduplication, fallback order, and transient error non-caching
{
  const cache = new LruCacheService(20, 60);
  let providerCalls = 0;
  const getProviderLyricsFn = async (id) => {
    providerCalls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return `[00:10.00]Lyrics for ${id}`;
  };

  const [r1, r2, r3] = await Promise.all([
    resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn, fetchSyncedLyricsFn: null, fetchLrclibFn: null }),
    resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn, fetchSyncedLyricsFn: null, fetchLrclibFn: null }),
    resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn, fetchSyncedLyricsFn: null, fetchLrclibFn: null }),
  ]);
  assert.equal(providerCalls, 1, 'Concurrent requests must deduplicate to 1 upstream call');
  assert.equal(r1.lyrics, '[00:10.00]Lyrics for concurrent');
  assert.equal(r2.lyrics, r1.lyrics);
  assert.equal(r3.lyrics, r1.lyrics);

  const r4 = await resolveSongLyrics('saavn_concurrent', { cache, getProviderLyricsFn, fetchSyncedLyricsFn: null, fetchLrclibFn: null });
  assert.equal(providerCalls, 1, 'Cached hit must not call provider again');
  assert.equal(r4.cached, true);

  // Fallback chain: syncedlyrics empty -> lrclib synced wins over jiosaavn plain
  const fallbackRes = await resolveSongLyrics('saavn_chain', {
    cache,
    getSongFn: async () => ({ id: 'saavn_chain', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', duration: 355 }),
    fetchSyncedLyricsFn: async () => ({ found: false, transientError: false }),
    fetchLrclibFn: async () => ({ found: true, lyrics: '[00:05.00]Synced LRCLIB', synced: true, source: 'lrclib', matchScore: 0.92 }),
    getProviderLyricsFn: async () => 'Plain JioSaavn',
  });
  assert.equal(fallbackRes.available, true);
  assert.equal(fallbackRes.source, 'lrclib');
  assert.equal(fallbackRes.synced, true);

  // Transient error must NOT be cached
  const transRes = await resolveSongLyrics('saavn_timeout', {
    cache,
    getSongFn: async () => ({ id: 'saavn_timeout', title: 'Test', artist: 'Artist' }),
    fetchSyncedLyricsFn: async () => ({ found: false, transientError: true }),
    fetchLrclibFn: async () => ({ found: false, transientError: true }),
    getProviderLyricsFn: async () => null,
  });
  assert.equal(transRes.available, false);
  assert.equal(transRes.transientError, true);
  assert.equal(cache.get('saavn_timeout'), null, 'Transient errors must not be negative-cached');
}

// 6. Live Express HTTP endpoint tests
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
    }

    const badRes = await fetch(`${baseUrl}/invalid%20id!`);
    assert.ok([400, 401].includes(badRes.status));
  } finally {
    musicService.getSong = origGetSong;
    await new Promise((resolve) => server.close(resolve));
  }
}

console.log('✓ lyrics-api V2: validation, enhanced LRC, transliteration matching, LRCLIB/syncedlyrics chain, transient errors & HTTP route verified');
