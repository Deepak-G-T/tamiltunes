import assert from 'node:assert/strict';
import {
  parseSpotifyPlaylistId,
  extractTracksFromEmbedHtml,
  fetchSpotifyPublicPlaylist,
  resetSpotifyEmbedCooldownForTests,
} from '../src/services/playlistImport/spotifyPublicEmbed.js';
import { parseImportPayload, MAX_IMPORT_SONGS } from '../src/services/playlistImport/parser.js';

const buildEmbedHtml = (entity) =>
  `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { state: { data: { entity } } } },
  })}</script></body></html>`;

// 1. URL validation
assert.equal(parseSpotifyPlaylistId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
assert.equal(parseSpotifyPlaylistId('https://open.spotify.com/intl-ta/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'), '37i9dQZF1DXcBWIGoYBM5M');
assert.equal(parseSpotifyPlaylistId('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
assert.equal(parseSpotifyPlaylistId('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
assert.throws(() => parseSpotifyPlaylistId('https://spotify.link/abc123'));
assert.throws(() => parseSpotifyPlaylistId('https://open.spotify.com/playlist/too-short'));
assert.throws(() => parseSpotifyPlaylistId('https://example.com/playlist/37i9dQZF1DXcBWIGoYBM5M'));

// 2. Public embed extraction (preserves order, never exposes audioPreview/streamUrl)
{
  const html = buildEmbedHtml({
    name: 'Tamil Hits',
    trackCount: 2,
    coverArt: { sources: [{ url: 'https://i.scdn.co/image/cover.jpg' }] },
    trackList: [
      { title: 'Munbe Vaa', subtitle: 'Shreya Ghoshal', duration: 357000, audioPreview: { url: 'https://p.scdn.co/mp3-preview/should-never-leak' }, uri: 'spotify:track:1234567890123456789012' },
      { title: 'Vaseegara', subtitle: 'Bombay Jayashri', duration: 299000, uri: 'spotify:track:2234567890123456789012' },
    ],
  });
  const res = extractTracksFromEmbedHtml(html, '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(res.title, 'Tamil Hits');
  assert.equal(res.complete, true);
  assert.equal(res.truncated, false);
  assert.equal(res.tracks.length, 2);
  assert.equal(res.tracks[0].position, 0);
  assert.equal(res.tracks[1].position, 1);
  assert.equal(res.tracks[0].audioPreview, undefined, 'Never expose Spotify audio preview URLs');
  assert.equal(res.tracks[0].streamUrl, undefined, 'Never expose streaming URLs');
}

// 3. Partial / truncated detection (100-track embed limit)
{
  const tracks100 = Array.from({ length: 100 }, (_, i) => ({ title: `Song ${i + 1}`, subtitle: `Artist ${i + 1}` }));
  const htmlTrunc = buildEmbedHtml({ name: 'Big Playlist', trackCount: 500, trackList: tracks100 });
  const resTrunc = extractTracksFromEmbedHtml(htmlTrunc, '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(resTrunc.complete, false);
  assert.equal(resTrunc.truncated, true);
  assert.equal(resTrunc.extractedCount, 100);
  assert.equal(resTrunc.reportedTotal, 500);
  assert.ok(resTrunc.warnings.some((w) => w.includes('100') && w.includes('500')));

  const htmlUnknownTotal = buildEmbedHtml({ name: 'Unknown Total', trackList: tracks100 });
  const resUnk = extractTracksFromEmbedHtml(htmlUnknownTotal, '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(resUnk.complete, false);
  assert.equal(resUnk.truncated, true);
}

// 4. Error handling: 404, 403, 429 (Retry-After), anti-bot HTML
{
  resetSpotifyEmbedCooldownForTests();
  await assert.rejects(
    () => fetchSpotifyPublicPlaylist('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', {
      fetchFn: async () => ({ status: 404, ok: false, text: async () => '' }),
    }),
    (err) => err.status === 404
  );
  await assert.rejects(
    () => fetchSpotifyPublicPlaylist('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', {
      fetchFn: async () => ({ status: 403, ok: false, text: async () => '' }),
    }),
    (err) => err.status === 403
  );
  assert.throws(() => extractTracksFromEmbedHtml('<html>Verify you are human CAPTCHA</html>', 'abc'));
  await assert.rejects(
    () => fetchSpotifyPublicPlaylist('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', {
      fetchFn: async () => ({ status: 429, ok: false, headers: { get: () => '30' }, text: async () => '' }),
    }),
    (err) => err.status === 429 && err.retryAfter === 30
  );
  resetSpotifyEmbedCooldownForTests();
}

// 5. Large playlist CSV & JSON parsing: 300, 500, 1000, and 5000 metadata rows with order preserved
assert.ok(MAX_IMPORT_SONGS >= 5000, 'MAX_IMPORT_SONGS must support at least 5000 rows');
for (const count of [300, 500, 1000, 5000]) {
  const csv = 'Track Name,Artist Name(s),Album Name\n' +
    Array.from({ length: count }, (_, i) => `"Song ${i + 1}","Artist ${(i % 50) + 1}","Album ${(i % 20) + 1}"`).join('\n');
  const parsedCsv = parseImportPayload({ type: 'csv', content: csv });
  assert.equal(parsedCsv.songs.length, count, `CSV must parse all ${count} rows`);
  assert.equal(parsedCsv.songs[0].title, 'Song 1');
  assert.equal(parsedCsv.songs[count - 1].title, `Song ${count}`);

  const json = JSON.stringify(
    Array.from({ length: count }, (_, i) => ({ trackName: `JSON Song ${i + 1}`, artistName: `Artist ${i + 1}`, albumName: `Album ${i + 1}` }))
  );
  const parsedJson = parseImportPayload({ type: 'json', content: json });
  assert.equal(parsedJson.songs.length, count, `JSON must parse all ${count} rows`);
  assert.equal(parsedJson.songs[0].title, 'JSON Song 1');
  assert.equal(parsedJson.songs[count - 1].title, `JSON Song ${count}`);
}

console.log('✓ spotify-public-import: URL validation, embed extraction, 100-cap completeness, errors, and 300/500/1000/5000 CSV+JSON rows verified');
