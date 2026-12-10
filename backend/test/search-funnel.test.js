import assert from 'node:assert/strict';
import { analyzeSearchFunnel } from '../scripts/search-funnel.mjs';

const song = (id, title, extra = {}) => ({
  id,
  title,
  album: extra.album || 'Album',
  artist: extra.artist || 'Artist',
  language: extra.language || 'tamil',
  streamUrl: extra.streamUrl !== undefined ? extra.streamUrl : `https://aac.saavncdn.com/${id}.mp4`,
  isPlayable: extra.isPlayable !== undefined ? extra.isPlayable : true,
  ...extra,
});

// 1. not_in_provider
assert.equal(
  analyzeSearchFunnel({ query: 'Missing Song', rawCandidates: [] }).classification,
  'not_in_provider'
);

// 2. unplayable
assert.equal(
  analyzeSearchFunnel({
    query: 'Vaathi Coming',
    rawCandidates: [song('1', 'Vaathi Coming', { isPlayable: false, streamUrl: '' })],
  }).classification,
  'unplayable'
);

// 3. wrong_language_label
assert.equal(
  analyzeSearchFunnel({
    query: 'Naayak',
    lang: 'tamil',
    rawCandidates: [song('2', 'Naayak', { language: 'telugu' })],
  }).classification,
  'wrong_language_label'
);

// 4. spelling_mismatch
assert.equal(
  analyzeSearchFunnel({
    query: 'Zebra Xylophone',
    rawCandidates: [song('3', 'Completely Different Track', { album: 'Other' })],
  }).classification,
  'spelling_mismatch'
);

// 5. cut_by_limit
{
  const many = Array.from({ length: 6 }, (_, i) => song(`s${i}`, `Ragalai ${i}`));
  const res = analyzeSearchFunnel({
    query: 'Ragalai 5',
    limit: 2,
    rawCandidates: many,
    finalSongs: many.slice(0, 2),
  });
  assert.equal(res.classification, 'cut_by_limit');
}

// 6. hidden_by_filter
assert.equal(
  analyzeSearchFunnel({
    query: 'Ragalai',
    rawCandidates: [song('4', 'Ragalai')],
    finalSongs: [],
  }).classification,
  'hidden_by_filter'
);

// 7. found
{
  const res = analyzeSearchFunnel({
    query: 'Kaavaalaa',
    rawCandidates: [song('5', 'Kaavaalaa', { language: 'tamil' })],
  });
  assert.equal(res.classification, 'found');
  assert.equal(res.funnel.final, 1);
}

console.log('✓ search-funnel: all 7 coverage classifications verified');
