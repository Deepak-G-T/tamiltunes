import assert from 'node:assert/strict';
import {
  detectLanguage,
  buildSearchQueryVariants,
  groupSearchResults,
  normalizeSearchLang,
} from '../src/services/music/searchHelpers.js';
import { isSameSong, clusterSongs, transliterateIndic } from '../src/services/related/identity.js';
import { isOfficialFilmRelease } from '../src/services/music/providerManager.js';
import { JioSaavnProvider } from '../src/services/music/jiosaavnProvider.js';
import { createRelatedService } from '../src/services/related/relatedService.js';
import { createMemorySignals } from '../src/services/related/signalsStore.js';
import { LruCacheService } from '../src/services/cacheService.js';

// 1. Reliable language detection: provider field -> script -> title heuristics -> 'other'
{
  assert.equal(detectLanguage({ title: 'Kaavaalaa', language: 'telugu' }), 'telugu', 'provider field wins');
  assert.equal(detectLanguage({ title: 'तुम तुम', language: '' }), 'hindi', 'Devanagari script detected as hindi');
  assert.equal(detectLanguage({ title: 'కావాలా', language: 'unknown' }), 'telugu', 'Telugu script detected as telugu');
  assert.equal(detectLanguage({ title: 'ಕಾಂತಾರ' }), 'kannada', 'Kannada script detected as kannada');
  assert.equal(detectLanguage({ title: 'ജിമിക്കി കമ്മൽ' }), 'malayalam', 'Malayalam script detected as malayalam');
  assert.equal(detectLanguage({ title: 'பவழ மல்லி' }), 'tamil', 'Tamil script detected as tamil');
  assert.equal(detectLanguage({ title: 'Kaavaalaa (Telugu)', album: 'Jailer' }), 'telugu', 'title heuristic detects telugu');
  assert.equal(detectLanguage({ title: 'Kesariya (Hindi)' }), 'hindi', 'title heuristic detects hindi');
  assert.equal(detectLanguage({ title: 'Unknown Track 123', album: 'Random Album' }), 'other', 'unknown defaults to other');
  console.log('✓ search-languages: detection priority (provider -> script -> title -> other)');
}

// 2. Non-Latin script transliteration (Devanagari, Telugu, Kannada, Malayalam, Tamil)
{
  assert.ok(transliterateIndic('तुम तुम').toLowerCase().includes('tum'), 'Devanagari transliterates');
  assert.ok(transliterateIndic('కావాలా').toLowerCase().includes('kaavaalaa'), 'Telugu transliterates');
  assert.ok(transliterateIndic('ಕಾಂತಾರ').toLowerCase().includes('ka'), 'Kannada transliterates');
  assert.ok(transliterateIndic('ജിമിക്കി').toLowerCase().includes('ji'), 'Malayalam transliterates');
  const devVariants = buildSearchQueryVariants('तुम तुम');
  assert.ok(devVariants.some((v) => /tum/i.test(v)), 'Devanagari query produces Latin variant');
  const taVariants = buildSearchQueryVariants('காதல்');
  assert.ok(taVariants.some((v) => /katal|kadhal|kaathal/i.test(v)), 'Tamil script search preserved');
  console.log('✓ search-languages: Indic script transliteration');
}

// 3. Real dub pair: Tamil & Telugu Kaavaalaa never merge in canonical grouping, dub appears in Other versions with language tag
{
  const kaavaalaaTa = {
    id: 'ta_1',
    title: 'Kaavaalaa (From "Jailer")',
    artist: 'Anirudh Ravichander, Shilpa Rao',
    singers: 'Anirudh Ravichander, Shilpa Rao',
    album: 'Jailer',
    duration: 190,
    language: 'tamil',
    playCount: 9000000,
    streamUrl: 'https://x/ta.mp4',
  };
  const kaavaalaaTe = {
    id: 'te_1',
    title: 'Kaavaalaa (From "Jailer")',
    artist: 'Anirudh Ravichander, Shilpa Rao',
    singers: 'Anirudh Ravichander, Shilpa Rao',
    album: 'Jailer (Telugu)',
    duration: 190,
    language: 'telugu',
    playCount: 3000000,
    streamUrl: 'https://x/te.mp4',
  };
  const kesariyaHi = {
    id: 'hi_1',
    title: 'Kesariya',
    artist: 'Arijit Singh',
    singers: 'Arijit Singh',
    album: 'Brahmastra',
    duration: 268,
    language: 'hindi',
    playCount: 8000000,
    streamUrl: 'https://x/hi.mp4',
  };

  assert.equal(isSameSong(kaavaalaaTa, kaavaalaaTe), false, 'Tamil and Telugu dubs are never merged as same song');
  assert.equal(clusterSongs([kaavaalaaTa, kaavaalaaTe]).groups.length, 2, 'clusterSongs keeps Tamil and Telugu dubs separate');

  const allGrouped = groupSearchResults([kaavaalaaTe, kesariyaHi, kaavaalaaTa], 'kaavaalaa', { lang: 'all' });
  assert.equal(allGrouped.length, 3, 'All keeps every language');
  assert.equal(allGrouped[0].language, 'tamil', 'All orders Tamil first');
  assert.ok(allGrouped[0].otherVersions.some((v) => v.id === 'te_1' && v.language === 'telugu'), 'Tamil original Other versions lists Telugu dub with language tag');

  const teOnly = groupSearchResults([kaavaalaaTa, kaavaalaaTe, kesariyaHi], 'kaavaalaa', { lang: 'telugu' });
  assert.equal(teOnly.length, 1);
  assert.equal(teOnly[0].id, 'te_1', 'lang=telugu filters to Telugu');
  console.log('✓ search-languages: dub separation, All ordering (Tamil first), and lang chip filtering');
}

// 4. Cache key includes language & provider failure throws (never silently empty)
{
  const provider = new JioSaavnProvider();
  let calls = 0;
  provider._fetchDirect = async (callName, params) => {
    calls++;
    if (callName === 'search.getResults') {
      const q = String(params.q || '');
      if (q.includes('telugu')) return { results: [{ id: 'te_k' }] };
      return { results: [{ id: 'ta_k' }] };
    }
    if (callName === 'song.getDetails') {
      const pids = String(params.pids || '').split(',');
      return {
        songs: pids.map((id) => ({
          id,
          title: id === 'te_k' ? 'Kaavaalaa Telugu' : 'Kaavaalaa',
          language: id === 'te_k' ? 'telugu' : 'tamil',
          more_info: { encrypted_media_url: '', music: 'Anirudh' },
        })),
      };
    }
    return null;
  };
  const resAll = await provider.searchSongs('kaavaalaa', 25, { lang: 'all' });
  const callsAfterAll = calls;
  assert.ok(callsAfterAll <= 7, `All search capped at <=7 calls (got ${callsAfterAll})`);
  const resTe = await provider.searchSongs('kaavaalaa', 25, { lang: 'telugu' });
  assert.ok(calls > callsAfterAll, 'different lang misses cache and uses separate cache key');
  assert.ok(resTe.every((s) => s.language === 'telugu'), 'lang=telugu returns telugu');
  assert.ok(resAll.some((s) => s.language === 'tamil'), 'lang=all returned tamil');

  // Failure case throws instead of returning []
  const failProvider = new JioSaavnProvider();
  failProvider._fetchDirect = async () => null;
  await assert.rejects(() => failProvider.searchSongs('kaavaalaa', 25, { lang: 'all' }), /unavailable/i);
  console.log('✓ search-languages: cache key includes language, call cap <=7, and failure throws for retry');
}

// 5. Radio stays in seed song's language + user's selected languages, and Home keeps 'other' backward compatible for Tamil
{
  assert.equal(isOfficialFilmRelease({ title: 'Classic Song', album: 'Classic', language: 'other', artist: 'A. R. Rahman' }, ['tamil']), true, 'unknown/other still allowed for Tamil home');
  assert.equal(isOfficialFilmRelease({ title: 'Hindi Song', album: 'Film', language: 'hindi', label: 'T-Series', artist: 'Arijit Singh' }, ['tamil']), false, 'Hindi excluded when only Tamil selected');
  assert.equal(isOfficialFilmRelease({ title: 'Hindi Song', album: 'Film', language: 'hindi', label: 'T-Series', artist: 'Arijit Singh' }, ['tamil', 'hindi']), true, 'Hindi included when Hindi selected');

  const hindiSeed = { id: 'h_seed', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Aashiqui 2', duration: 260, language: 'hindi', streamUrl: 'https://x/h0.mp4' };
  const hindiPool = Array.from({ length: 8 }, (_, i) => ({ id: `h_${i}`, title: `Hindi Track ${i}`, artist: `Singer ${i}`, album: `Film H${i}`, duration: 220 + i, language: 'hindi', streamUrl: `https://x/h${i}.mp4` }));
  const tamilPool = Array.from({ length: 4 }, (_, i) => ({ id: `t_${i}`, title: `Tamil Track ${i}`, artist: `Tamil Singer ${i}`, album: `Film T${i}`, duration: 220 + i, language: 'tamil', streamUrl: `https://x/t${i}.mp4` }));
  const teluguOther = { id: 'te_x', title: 'Telugu Track', artist: 'Telugu Singer', album: 'Film Te', duration: 230, language: 'telugu', streamUrl: 'https://x/te.mp4' };
  let recoLang = null;
  const svc = createRelatedService({
    manager: {
      getSong: async (id) => (id === 'h_seed' ? hindiSeed : null),
      getRecommendations: async (_id, _lim, lang) => { recoLang = lang; return [...hindiPool, ...tamilPool, teluguOther]; },
      searchTracks: async () => ({ songs: [] }),
      getHomeFeed: async () => null,
    },
    signals: createMemorySignals(),
    cache: new LruCacheService(50, 300),
  });
  const radio = await svc.getRelated('h_seed', { limit: 10, allowedLanguages: ['tamil'] });
  assert.equal(recoLang, 'hindi', 'recommendations requested with seed language (hindi), not hardcoded tamil');
  assert.ok(radio.items.some((s) => s.language === 'hindi'), 'radio keeps Hindi candidates for Hindi seed');
  assert.ok(!radio.items.some((s) => s.language === 'telugu'), 'radio drops unselected Telugu');
  assert.equal(normalizeSearchLang('HINDI'), 'hindi');
  console.log('✓ search-languages: radio uses seed language + user Languages, and Home backward compatibility preserved');
}
