import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeQuery,
  collapseTransliteration,
  scoreCandidate,
  rerankSongs,
  suggestDidYouMean,
  isExactTitleMatch,
} from '../src/services/search/matcher.js';
import { evaluateSearchCases } from '../scripts/evalSearch.js';
import { MusicProviderManager } from '../src/services/music/providerManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. normalizeQuery & Tamil transliteration collapsing
assert.equal(normalizeQuery('Munbe Vaa (From "Sillunu Oru Kaadhal")!'), 'munbe vaa');
assert.equal(collapseTransliteration('Vaanam'), collapseTransliteration('Vanam'));
assert.equal(collapseTransliteration('Thaanaa'), collapseTransliteration('Tana'));
assert.equal(collapseTransliteration('Vaseegara'), collapseTransliteration('Vasigara'));
assert.equal(collapseTransliteration('Vaathi Comming'), collapseTransliteration('Vathi Coming'));
assert.equal(isExactTitleMatch('Munbe Vaa (From "24")', 'munbe vaa'), true);
assert.equal(isExactTitleMatch('Vaanam', 'Vanam'), false);

// 2. Exact normalized title ALWAYS beats collapsed transliteration match
const exactSong = { id: 's_exact', title: 'Vaanam', artist: 'Singer X', playCount: 10 };
const collapsedSong = { id: 's_coll', title: 'Vanam', artist: 'Singer X', playCount: 9999999 };
const exactScore = scoreCandidate('Vaanam', exactSong);
const collapsedScore = scoreCandidate('Vaanam', collapsedSong);
assert.equal(exactScore.exactTitleMatch, true);
assert.equal(collapsedScore.collapsedTitleMatch, true);
assert.ok(
  exactScore.score > collapsedScore.score,
  `Exact score (${exactScore.score}) must strictly beat collapsed score (${collapsedScore.score})`
);
const rankedTie = rerankSongs('Vaanam', [collapsedSong, exactSong]);
assert.equal(rankedTie[0].song.id, 's_exact');

// 3. Version penalty (remix/slowed/cover/karaoke penalized unless requested)
const original = { id: 'o1', title: 'Rowdy Baby', artist: 'Dhanush', playCount: 100 };
const remix = { id: 'r1', title: 'Rowdy Baby (Remix)', artist: 'Dhanush', playCount: 100000 };
const slowed = { id: 'sl1', title: 'Rowdy Baby Slowed Reverb', artist: 'Dhanush', playCount: 100000 };
const rankedPlain = rerankSongs('Rowdy Baby', [remix, slowed, original]);
assert.equal(rankedPlain[0].song.id, 'o1');
assert.ok(rankedPlain.find((x) => x.song.id === 'r1').variantPenalty > 0);
const rankedRemix = rerankSongs('Rowdy Baby Remix', [original, remix]);
assert.equal(rankedRemix[0].song.id, 'r1');
assert.equal(rankedRemix[0].variantPenalty, 0);

// 4. didYouMean on low best score
const lowScored = rerankSongs('vaathi commmmming', [{ id: '1', title: 'Vaathi Coming', artist: 'Anirudh' }]);
assert.equal(suggestDidYouMean('vaathi commmmming', [{ ...lowScored[0], score: 50 }]), 'Vaathi Coming');
assert.equal(suggestDidYouMean('Vaathi Coming', [{ ...lowScored[0], score: 100 }]), null);

// 5. searchTracks: exact title beats artist whitelist, <=3 upstream calls, normalized extra call, explain=1
{
  const manager = new MusicProviderManager();
  let calls = [];
  manager.providerName = 'jiosaavn';
  manager.activeProvider = {
    search: async (q) => {
      calls.push(q);
      return {
        songs: [
          {
            id: 'raw_exact',
            title: 'Zebra Indie Track',
            artist: 'Completely Unknown Indie',
            language: 'tamil',
            streamUrl: 'https://example.invalid/1.mp3',
          },
          {
            id: 'raw_drop',
            title: 'Unrelated Song',
            artist: 'Completely Unknown Singer',
            language: 'tamil',
            streamUrl: 'https://example.invalid/2.mp3',
          },
          {
            id: 'raw_nostream',
            title: 'No Stream Track',
            artist: 'Anirudh Ravichander',
            language: 'tamil',
            streamUrl: '',
          },
        ],
        albums: [],
        artists: [],
      };
    },
  };

  const out = await manager.searchTracks('Zebra Indie Track', { explain: true });
  assert.ok(calls.length <= 3, `Expected <=3 upstream calls, got ${calls.length}`);
  assert.ok(out.songs.some((s) => s.id === 'raw_exact'), 'Exact title match must not be dropped by artist whitelist');
  assert.ok(!out.songs.some((s) => s.id === 'raw_drop'), 'Non-exact unknown artist track must still be filtered');
  assert.ok(Array.isArray(out.explain) && out.explain.length >= 2, 'explain=1 must report dropped reasons in non-prod');
  assert.ok(out.explain.some((e) => e.id === 'raw_drop' && e.reason === 'artist_whitelist'));
  assert.ok(out.explain.some((e) => e.id === 'raw_nostream' && e.reason === 'no_stream_url'));
}

// 6. evalSearch fixture skips "to be confirmed by owner"
{
  const fixtures = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'fixtures/search_cases.json'), 'utf8'));
  const res = evaluateSearchCases(fixtures, () => [
    { id: 'x', title: 'Other Song', artist: 'Other' },
    { id: 'v', title: 'Vaathi Coming', artist: 'Anirudh Ravichander' },
  ]);
  assert.equal(res.counted, 1, 'Only confirmed fixture cases must count toward accuracy');
  assert.equal(res.skipped, fixtures.length - 1, 'Unconfirmed cases must be skipped');
  assert.equal(res.before.top1, 0);
  assert.equal(res.after.top1, 1);
}

console.log('✓ search-matcher: transliteration, exact>collapsed, version penalty, whitelist bypass, explain=1, didYouMean, and evalSearch verified');
