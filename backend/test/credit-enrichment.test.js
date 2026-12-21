import assert from 'node:assert/strict';
import { parseLabelDescriptionCredits } from '../src/services/credits/labelCreditParser.js';
import { enrichSongCredits, resetCreditEnricherCache } from '../src/services/credits/creditEnricher.js';

// 1. Official label description parser keeps roles separate & ignores cast/actors
{
  const parsed = parseLabelDescriptionCredits(`
    FA FA FA (From "O.M: Operation Mole")
    Singers: Sai Abhyankkar, Thamizh Aadhavan
    Music: Sai Abhyankkar
    Lyrics: Thamizh Aadhavan
    Movie: O.M: Operation Mole
    Starring: Dhanush, Mammootty, Sai Pallavi, Sreeleela
    Directed by: Example Director
    Year: 2026
  `);
  assert.equal(parsed.singers, 'Sai Abhyankkar, Thamizh Aadhavan');
  assert.equal(parsed.composer, 'Sai Abhyankkar');
  assert.equal(parsed.lyricist, 'Thamizh Aadhavan');
  assert.equal(parsed.movie, 'O.M: Operation Mole');
  assert.equal(parsed.year, 2026);
}

// 2. FA FA FA enrichment from allowlisted official label YouTube description + cache hit
{
  resetCreditEnricherCache();
  let fetchCount = 0;
  const fakeFetch = async (url) => {
    fetchCount += 1;
    assert.ok(url.includes('googleapis.com/youtube/v3/videos'));
    return {
      ok: true,
      json: async () => ({
        items: [
          {
            snippet: {
              channelId: 'UC_DIVO_OFFICIAL',
              channelTitle: 'Divo Music',
              description: [
                'Song: FA FA FA',
                'Singers: Sai Abhyankkar, Thamizh Aadhavan',
                'Music: Sai Abhyankkar',
                'Lyricist: Thamizh Aadhavan',
                'Starring: Dhanush, Mammootty, Sai Pallavi, Sreeleela',
              ].join('\n'),
            },
          },
        ],
      }),
    };
  };

  const baseSong = {
    id: 'saavn_3xoxFPY_',
    title: 'FA FA FA (From "O.M: Operation Mole")',
    singers: 'Sai Abhyankkar, Thamizh Aadhavan',
    composer: 'Sai Abhyankkar',
    lyricist: null,
    movie: 'O.M: Operation Mole',
    year: 2026,
    videoId: 'AZ3U1PkKpYo',
  };

  const videoConfig = { youtubeApiKey: 'test-key', videoChannelAllowlist: ['UC_DIVO_OFFICIAL'] };
  const enriched1 = await enrichSongCredits(baseSong, { fetchImpl: fakeFetch, videoConfig });
  assert.equal(enriched1.lyricist, 'Thamizh Aadhavan');
  assert.equal(enriched1.singers, 'Sai Abhyankkar, Thamizh Aadhavan');
  assert.equal(enriched1.composer, 'Sai Abhyankkar');
  assert.equal(enriched1.creditMeta.lyricist.source, 'youtube_official_label');
  assert.equal(enriched1.creditMeta.lyricist.label, 'Divo Music');
  assert.equal(enriched1.creditMeta.lyricist.status, 'verified_official_label');
  assert.equal(enriched1.creditMeta.composer.source, 'jiosaavn');
  assert.equal(fetchCount, 1);

  // Second call hits cache (zero extra external fetches)
  const enriched2 = await enrichSongCredits(baseSong, { fetchImpl: fakeFetch, videoConfig });
  assert.equal(enriched2.lyricist, 'Thamizh Aadhavan');
  assert.equal(fetchCount, 1);
}

// 3. Rejects non-allowlisted YouTube channels and never leaks credits across songs
{
  resetCreditEnricherCache();
  const fakeFetch = async () => ({
    ok: true,
    json: async () => ({
      items: [
        {
          snippet: {
            channelId: 'UC_RANDOM_REUPLOADER',
            channelTitle: 'Random Lyrics Channel',
            description: 'Lyrics: Unverified Guesser\nMusic: Wrong Composer',
          },
        },
      ],
    }),
  });

  const song = {
    id: 'saavn_other_1',
    title: 'Mystery Track',
    composer: 'A.R. Rahman',
    lyricist: null,
    videoId: 'vid123',
  };
  const enriched = await enrichSongCredits(song, {
    fetchImpl: fakeFetch,
    videoConfig: { youtubeApiKey: 'test-key', videoChannelAllowlist: ['UC_DIVO_OFFICIAL'] },
  });
  assert.equal(enriched.lyricist, null);
  assert.equal(enriched.composer, 'A.R. Rahman'); // never overwritten
}

// 4. MusicBrainz ISRC fallback stays marked unverified_open_catalog and never overrides JioSaavn
{
  resetCreditEnricherCache();
  const fakeFetch = async (url) => {
    assert.ok(url.includes('musicbrainz.org/ws/2/isrc/INABC2600001'));
    return {
      ok: true,
      json: async () => ({
        recordings: [
          {
            relations: [
              { type: 'lyricist', artist: { name: 'Vairamuthu' } },
              { type: 'composer', artist: { name: 'Someone Else' } },
            ],
          },
        ],
      }),
    };
  };

  const song = {
    id: 'saavn_mb_1',
    title: 'Classic Song',
    composer: 'A.R. Rahman',
    lyricist: null,
    isrc: 'INABC2600001',
  };
  const enriched = await enrichSongCredits(song, {
    fetchImpl: fakeFetch,
    videoConfig: { youtubeApiKey: '', videoChannelAllowlist: [] },
  });
  assert.equal(enriched.composer, 'A.R. Rahman'); // preserved reliable JioSaavn credit
  assert.equal(enriched.lyricist, 'Vairamuthu');
  assert.equal(enriched.creditMeta.lyricist.source, 'musicbrainz_isrc');
  assert.equal(enriched.creditMeta.lyricist.status, 'unverified_open_catalog');
}

console.log('✓ credit-enrichment: label parser, official YouTube allowlist, MusicBrainz status, and cache isolation verified');
