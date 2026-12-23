import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import app from '../src/app.js';
import { db } from '../src/prisma/client.js';
import {
  parseYouTubeTrackMetadata,
  matchYouTubeTrack,
} from '../src/services/playlistImport/youtubeMatching.js';
import { exactMatch } from '../src/services/playlistImport/directImport.js';

test('F-11: initial direct matching and secondary YouTube matching parity on language conflicts', async () => {
  const parsed = parseYouTubeTrackMetadata({
    rawTitle: 'Mersal - Unique Test Melody Tamil Lyric Video',
    channel: 'SonyMusicSouthVEVO',
  });
  assert.equal(parsed.language, 'tamil');
  assert.equal(parsed.title, 'Unique Test Melody');
  assert.equal(parsed.movie, 'Mersal');

  const teluguCand = {
    id: 'tel_1',
    title: 'Unique Test Melody',
    artist: 'Artist',
    album: 'Mersal',
    language: 'Telugu',
    duration: 240,
    canonicalId: 'shared_lang_canon',
    isPlayable: true,
  };

  // Initial direct catalog match rejects conflicting Telugu language
  assert.equal(exactMatch(parsed, [teluguCand]), undefined);

  // Secondary YouTube matcher also rejects conflicting Telugu language
  const ytRes = await matchYouTubeTrack(
    { title: 'Mersal - Unique Test Melody Tamil Lyric Video', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=f11_1' },
    async () => [teluguCand]
  );
  assert.equal(ytRes.selected, null);

  // Genuine Tamil copy matches cleanly regardless of reversed order
  const tamilCand = { ...teluguCand, id: 'tam_1', language: 'Tamil', album: 'Mersal - Tamil' };
  const ytGood = await matchYouTubeTrack(
    { title: 'Mersal - Unique Test Melody Tamil Lyric Video', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=f11_2' },
    async () => [teluguCand, tamilCand]
  );
  assert.equal(ytGood.status, 'matched');
  assert.equal(ytGood.selected?.id, 'tam_1');
});

test('F-12: direct import manual skips, duplicate non-reservation, and exact final statistics', async () => {
  process.env.YOUTUBE_DATA_API_KEY = 'mock';
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const origFetch = global.fetch;

  try {
    const s1 = { id: 'v42_s1', title: 'Song One', artist: 'Singer A', album: 'Film One', duration: 200, isPlayable: true };
    const s2 = { id: 'v42_s2', title: 'Song Two', artist: 'Singer B', album: 'Film Two', duration: 210, isPlayable: true };
    await db.song.upsert({ where: { id: s1.id }, create: s1, update: {} });
    await db.song.upsert({ where: { id: s2.id }, create: s2, update: {} });

    const reg = await origFetch(`${base}auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'V42 Tester', email: 'v42.skip@example.com', password: 'TestPassword123!' }),
    });
    const { token } = await reg.json();

    // Mixed playlist: [Song One (matched), Song Two (skip), Song Two (dup sourceId -> should NOT be blocked by skipped row!), Unmatched, Unavailable]
    global.fetch = async (raw) => {
      const u = new URL(raw);
      if (u.pathname.endsWith('/playlists')) {
        return new Response(JSON.stringify({ items: [{ snippet: { title: 'F12 Mixed' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        items: [
          { snippet: { title: 'Film One - Song One Video', videoOwnerChannelTitle: 'Singer A - Topic', resourceId: { videoId: 'v42_a' } } },
          { snippet: { title: 'Film Two - Song Two Video', videoOwnerChannelTitle: 'Singer B - Topic', resourceId: { videoId: 'v42_b' } } },
          { snippet: { title: 'Film Two - Song Two Video', videoOwnerChannelTitle: 'Singer B - Topic', resourceId: { videoId: 'v42_c' } } },
          { snippet: { title: 'Rare Metadata Only', videoOwnerChannelTitle: 'SonyMusicSouthVEVO', resourceId: { videoId: 'v42_d' } } },
          { snippet: { title: '[Deleted video]', resourceId: { videoId: 'v42_e' } } },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    const prevRes = await origFetch(`${base}playlists/import/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ url: 'https://music.youtube.com/playlist?list=PL_v42_f12' }),
    });
    const prev = await prevRes.json();
    assert.equal(prevRes.status, 200);

    // Skip index 1 (first Song Two); index 2 (second Song Two with different videoId) must STILL be imported!
    const confRes = await origFetch(`${base}playlists/import/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        previewId: prev.previewId,
        name: 'F12 Verified Counts',
        overrides: [{ index: 1, songId: null }],
      }),
    });
    const conf = await confRes.json();
    assert.equal(confRes.status, 200);
    assert.equal(conf.total, 5);
    assert.equal(conf.matched, 2); // Song One + second Song Two
    assert.equal(conf.unmatched, 1); // Rare Metadata Only
    assert.equal(conf.manuallySkipped, 1);
    assert.equal(conf.unavailable, 1);
    assert.equal(conf.duplicates, 0);
    assert.equal(conf.skipped, 2); // 1 unavailable + 1 manuallySkipped
    assert.equal(conf.added, 3); // 2 matched + 1 unmatched

    const plRes = await origFetch(`${base}playlists/${conf.playlist.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { playlist } = await plRes.json();
    assert.equal(playlist.songs.length, 2);
    assert.equal(playlist.sourceTracks.length, 3);
    assert.ok(!playlist.sourceTracks.some((t) => t.sourceId === 'v42_b'), 'Manually skipped row must be absent from stored metadata');
  } finally {
    global.fetch = origFetch;
    server.close();
  }
});
