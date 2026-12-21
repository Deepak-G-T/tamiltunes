import assert from 'node:assert/strict';
import { normalizeTamilText, stripTamilStopwords, expandTamilSynonyms } from '../src/services/music/tamilSearch.js';
import { buildSearchQueryVariants } from '../src/services/music/searchHelpers.js';

// 1. Tamil Unicode NFC normalization & zero-width stripping
const rawWithZwnj = '  ஹரிஷ்\u200B   ஜயராஜ்  ';
assert.equal(normalizeTamilText(rawWithZwnj), 'ஹரிஷ் ஜயராஜ்');

// 2. Conservative stopword removal (keeps query non-empty when all tokens are stopwords)
assert.equal(stripTamilStopwords('ஒரு புதிய பாடல் மற்றும் இசை'), 'புதிய பாடல் இசை');
assert.equal(stripTamilStopwords('இது ஒரு'), 'இது ஒரு');

// 3. Synonym expansion for Tamil composer/lyricist variants
const expanded = expandTamilSynonyms('ஹரிஷ் ஜயராஜ்');
assert.ok(expanded.includes('ஹரிஷ் ஜயராஜ்'));
assert.ok(expanded.some((v) => v.includes('ஹாரிஸ்') && v.includes('ஜெயராஜ்')));

const madhan = expandTamilSynonyms('மாதன் கார்க்கி');
assert.ok(madhan.includes('மதன் கார்க்கி'));

// 4. Integrated search query variants preserve Tamil and expand transliteration
const variants = buildSearchQueryVariants('ஹரிஷ் ஜெயராஜ்');
assert.ok(variants.length >= 2);
assert.equal(variants[0], 'ஹரிஷ் ஜெயராஜ்');

console.log('✓ tamil-search: Unicode normalization, stopwords, synonym expansion, and search variants verified');
