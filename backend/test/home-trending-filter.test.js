import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIncompleteForRecommendation,
  isOfficialFilmRelease,
  isSpamTrack,
  MIN_FULL_SONG_DURATION_SEC,
} from '../src/services/music/providerManager.js';
import { scoreTrending } from '../src/services/homeFeed/recommender.js';

const KAATTUMALLI_TRENDING_VERSION = {
  id: 'saavn_f3QFNdzF',
  title: 'Kaattumalli (Trending Version)',
  artist: 'Ilaiyaraaja, Ananya Bhat',
  album: null,
  year: 2023,
  duration: 90,
  language: 'tamil',
  streamUrl: 'https://example.invalid/short.mp4',
};

const KAATTUMALLI_FULL_ORIGINAL = {
  id: 'saavn_erj50UJC',
  title: 'Kaattumalli',
  artist: 'Ilaiyaraaja, Ananya Bhat',
  album: 'Viduthalai',
  year: 2023,
  duration: 306,
  language: 'tamil',
  streamUrl: 'https://example.invalid/full.mp4',
};

const KAATTUMALLI_LOFI_FLIP = {
  id: 'saavn_AZ6X0kSc',
  title: 'Kaattumalli (Lofi Flip)',
  artist: 'Ashwathama, Ilaiyaraaja, Ananya Bhat',
  album: null,
  year: 2023,
  duration: 172,
  language: 'tamil',
  streamUrl: 'https://example.invalid/flip.mp4',
};

const MADHARAASI_THEME = {
  id: 'saavn_yJc84MWg',
  title: 'Madharaasi Theme',
  artist: 'Anirudh Ravichander',
  album: 'Madharaasi (Original Motion Picture Soundtrack)',
  year: 2025,
  duration: 72,
  language: 'tamil',
  streamUrl: 'https://example.invalid/theme.mp4',
};

const MADHARAASI_SALAMBALA = {
  id: 'saavn_7MF7RpB9',
  title: 'Salambala',
  artist: 'Anirudh Ravichander',
  album: 'Madharaasi (Original Motion Picture Soundtrack)',
  year: 2025,
  duration: 207,
  language: 'tamil',
  streamUrl: 'https://example.invalid/salambala.mp4',
};

test('rejects Kaattumalli (Trending Version) and Lofi Flip while keeping full-length Viduthalai original', () => {
  assert.equal(isSpamTrack(KAATTUMALLI_TRENDING_VERSION), true);
  assert.equal(isIncompleteForRecommendation(KAATTUMALLI_TRENDING_VERSION), true);
  assert.equal(isOfficialFilmRelease(KAATTUMALLI_TRENDING_VERSION, ['tamil']), false);

  assert.equal(isSpamTrack(KAATTUMALLI_LOFI_FLIP), true);
  assert.equal(isIncompleteForRecommendation(KAATTUMALLI_LOFI_FLIP), true);

  assert.equal(isSpamTrack(KAATTUMALLI_FULL_ORIGINAL), false);
  assert.equal(isIncompleteForRecommendation(KAATTUMALLI_FULL_ORIGINAL), false);
  assert.equal(isOfficialFilmRelease(KAATTUMALLI_FULL_ORIGINAL, ['tamil']), true);
});

test('rejects short non-theme incomplete clips under MIN_FULL_SONG_DURATION_SEC and snippet labels', () => {
  assert.equal(MIN_FULL_SONG_DURATION_SEC, 120);
  assert.equal(
    isIncompleteForRecommendation({
      id: 'saavn_short_1',
      title: 'Some Song',
      artist: 'Anirudh',
      duration: 60,
    }),
    true
  );
  assert.equal(
    isIncompleteForRecommendation({
      id: 'saavn_reel_1',
      title: 'Some Song (Reel Version)',
      artist: 'Anirudh',
      duration: 210,
    }),
    true
  );
  assert.equal(isSpamTrack(MADHARAASI_THEME), false);
  assert.equal(isIncompleteForRecommendation(MADHARAASI_THEME), false);
  assert.equal(isIncompleteForRecommendation(MADHARAASI_SALAMBALA), false);
});

test('trending filter excludes short Trending Version and keeps full-length original', () => {
  const candidates = [KAATTUMALLI_TRENDING_VERSION, KAATTUMALLI_LOFI_FLIP, KAATTUMALLI_FULL_ORIGINAL, MADHARAASI_SALAMBALA]
    .filter((s) => !isIncompleteForRecommendation(s));
  const ranked = scoreTrending(candidates, []);
  const ids = ranked.map((s) => s.id);
  assert.equal(ids.includes('saavn_f3QFNdzF'), false);
  assert.equal(ids.includes('saavn_AZ6X0kSc'), false);
  assert.equal(ids.includes('saavn_erj50UJC'), true);
  assert.equal(ids.includes('saavn_7MF7RpB9'), true);
});
