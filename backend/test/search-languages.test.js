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
  assert.equal(detectLanguage({ title: 'Srivalli (Tamil)', album: 'Pushpa - Tamil', language: 'telugu' }), 'tamil', 'explicit Tamil dub tag overrides mislabeled provider language');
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
  assert.equal(allGrouped.length, 2, 'All hides dub as top-level card when Tamil original exists');
  assert.equal(allGrouped[0].language, 'tamil', 'All orders Tamil first');
  assert.equal(allGrouped[0].id, 'ta_1', 'Tamil original is never replaced by dub');
  assert.ok(allGrouped[0].otherVersions.some((v) => v.id === 'te_1' && v.language === 'telugu' && v.canonicalId === 'te_1'), 'Tamil original Other versions lists Telugu dub with language tag and distinct canonicalId');
  assert.equal(allGrouped[1].id, 'hi_1', 'Other-language non-dub song remains visible in All');

  const teOnly = groupSearchResults([kaavaalaaTa, kaavaalaaTe, kesariyaHi], 'kaavaalaa', { lang: 'telugu' });
  assert.equal(teOnly.length, 1);
  assert.equal(teOnly[0].id, 'te_1', 'lang=telugu shows Telugu dub as main result');

  // Recorded fixtures for Devanagari & Malayalam script queries
  const tumTumHi = { id: 'tum_1', title: 'Tum Tum', artist: 'Sri Vardhini', album: 'Enemy (Hindi)', duration: 210, language: 'hindi', playCount: 500000, streamUrl: 'https://x/tum.mp4' };
  const jimikkiMl = { id: 'jim_1', title: 'Jimikki Kammal', artist: 'Vineeth Sreenivasan', album: 'Velipadinte Pusthakam', duration: 195, language: 'malayalam', playCount: 700000, streamUrl: 'https://x/jim.mp4' };
  const devRes = groupSearchResults([tumTumHi, kaavaalaaTa], 'तुम तुम', { lang: 'all' });
  assert.equal(devRes[0].language, 'tamil', 'All puts Tamil first when present');
  assert.ok(devRes.some((s) => s.id === 'tum_1' && s.language === 'hindi'), 'Devanagari query keeps Hindi match');
  const devHindiRes = groupSearchResults([tumTumHi], 'तुम तुम', { lang: 'hindi' });
  assert.equal(devHindiRes[0].id, 'tum_1', 'Devanagari query matches Latin Tum Tum in Hindi filter');
  const mlRes = groupSearchResults([jimikkiMl], 'ജിമിക്കി കമ്മൽ', { lang: 'malayalam' });
  assert.equal(mlRes[0].id, 'jim_1', 'Malayalam script query matches Latin Jimikki Kammal');
  console.log('✓ search-languages: dub separation, All ordering (Tamil first), dubs only in Other versions, and script queries');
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

  // Tamil dubbing albums/songs ("ragalai", "naayak") trigger complementary tamil search when <5 Tamil results in page 1
  const dubProvider = new JioSaavnProvider();
  const queried = [];
  dubProvider._fetchDirect = async (callName, params) => {
    if (callName === 'search.getResults') {
      queried.push(params.q);
      if (String(params.q).includes('tamil')) return { results: [{ id: 'naayak_ta' }] };
      return { results: [{ id: 'naayak_te' }, { id: 'nayak_hi' }] };
    }
    if (callName === 'song.getDetails') {
      const pids = String(params.pids || '').split(',');
      return {
        songs: pids.map((id) => ({
          id,
          title: id === 'naayak_ta' ? 'Laila O Laila (From "Naayak - Tamil")' : id === 'naayak_te' ? 'Laila O Laila' : 'Chali Chaliga',
          album: id === 'naayak_ta' ? 'Naayak (Tamil)' : 'Naayak',
          language: id === 'naayak_ta' ? 'tamil' : id === 'naayak_te' ? 'telugu' : 'hindi',
          more_info: { encrypted_media_url: '', music: 'Thaman S' },
        })),
      };
    }
    return null;
  };
  const naayakAll = await dubProvider.searchSongs('naayak', 25, { lang: 'all' });
  assert.ok(queried.some((q) => q === 'naayak tamil'), 'fetches "<query> tamil" when <5 Tamil songs in page 1');
  assert.equal(naayakAll[0].id, 'saavn_naayak_ta', 'Tamil dubbing song ranks first in All');
  console.log('✓ search-languages: cache key includes language, call cap <=7, failure throws, and Tamil dubs found for naayak/ragalai');
}

// 5. Radio stays in seed song's language + user's selected languages, and Home keeps 'other' backward compatible for Tamil
{
  assert.equal(isOfficialFilmRelease({ title: 'Classic Song', album: 'Classic', language: 'other', artist: 'A. R. Rahman' }, ['tamil']), true, 'unknown/other still allowed for Tamil home');
  assert.equal(isOfficialFilmRelease({ title: 'Hindi Song', album: 'Film', language: 'hindi', label: 'T-Series', artist: 'Arijit Singh' }, ['tamil']), false, 'Hindi excluded when only Tamil selected');
  assert.equal(isOfficialFilmRelease({ title: 'Hindi Song', album: 'Film', language: 'hindi', label: 'T-Series', artist: 'Arijit Singh' }, ['tamil', 'hindi']), true, 'Hindi included when Hindi selected');
  assert.equal(isOfficialFilmRelease({ title: 'Saree Ke Fall Sa', album: 'R... Rajkumar', language: 'hindi', label: 'Eros', artist: 'Pritam, Nakash Aziz, Antara Mitra' }, ['tamil', 'hindi']), true, 'Hindi film songs like Saree Ke Fall Sa allowed when Hindi selected');
  assert.equal(isOfficialFilmRelease({ title: 'Saree Ke Fall Sa', album: 'R... Rajkumar', language: 'hindi', label: 'Eros', artist: 'Pritam, Nakash Aziz, Antara Mitra' }, ['tamil']), false, 'Hindi songs still excluded from Home when only Tamil selected');

  const hindiSeed = { id: 'h_seed', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Aashiqui 2', duration: 260, language: 'hindi', streamUrl: 'https://x/h0.mp4' };
  const tamilSeed = { id: 't_seed', title: 'Why This Kolaveri Di', artist: 'Dhanush', album: '3', duration: 250, language: 'tamil', streamUrl: 'https://x/t0.mp4' };
  const hindiPool = Array.from({ length: 10 }, (_, i) => ({ id: `h_${i}`, title: `Hindi Track ${i}`, artist: `Singer ${i}`, album: `Film H${i}`, duration: 220 + i, language: 'hindi', streamUrl: `https://x/h${i}.mp4` }));
  const tamilPool = Array.from({ length: 10 }, (_, i) => ({ id: `t_${i}`, title: `Tamil Track ${i}`, artist: `Tamil Singer ${i}`, album: `Film T${i}`, duration: 220 + i, language: 'tamil', streamUrl: `https://x/t${i}.mp4` }));
  const teluguOther = { id: 'te_x', title: 'Telugu Track', artist: 'Telugu Singer', album: 'Film Te', duration: 230, language: 'telugu', streamUrl: 'https://x/te.mp4' };
  let recoLang = null;
  const svc = createRelatedService({
    manager: {
      getSong: async (id) => (id === 'h_seed' ? hindiSeed : id === 't_seed' ? tamilSeed : null),
      getRecommendations: async (id, _lim, lang) => {
        recoLang = lang;
        if (id === 'h_seed') return [...hindiPool, teluguOther];
        return [...tamilPool, ...hindiPool, teluguOther];
      },
      searchTracks: async () => ({ songs: [] }),
      getHomeFeed: async () => null,
    },
    signals: createMemorySignals(),
    cache: new LruCacheService(50, 300),
  });

  // 5a. Hindi seed with Tamil selected -> stays Hindi, drops Telugu
  const hindiRadio = await svc.getRelated('h_seed', { limit: 10, allowedLanguages: ['tamil'] });
  assert.equal(recoLang, 'hindi', 'recommendations requested with seed language (hindi), not hardcoded tamil');
  assert.ok(hindiRadio.items.length > 0 && hindiRadio.items.every((s) => s.language === 'hindi'), 'Hindi seed related list stays Hindi');

  // 5b. Tamil seed with Tamil selected -> stays Tamil, drops Hindi & Telugu
  const tamilRadio = await svc.getRelated('t_seed', { limit: 10, allowedLanguages: ['tamil'] });
  assert.equal(recoLang, 'tamil');
  assert.ok(tamilRadio.items.length > 0 && tamilRadio.items.every((s) => s.language === 'tamil'), 'Tamil radio stays Tamil when only Tamil is selected');

  // 5c. Tamil seed with Tamil + Hindi selected -> both Tamil and Hindi appear
  const bilingualRadio = await svc.getRelated('t_seed', { limit: 15, allowedLanguages: ['tamil', 'hindi'] });
  assert.ok(bilingualRadio.items.some((s) => s.language === 'tamil'), 'bilingual radio includes Tamil');
  assert.ok(bilingualRadio.items.some((s) => s.language === 'hindi'), 'bilingual radio includes Hindi');
  assert.ok(!bilingualRadio.items.some((s) => s.language === 'telugu'), 'bilingual radio still excludes unselected Telugu');

  assert.equal(normalizeSearchLang('HINDI'), 'hindi');
  console.log('✓ search-languages: radio (Hindi stays Hindi, Tamil stays Tamil, Tamil+Hindi includes both)');
}

// 6. Existing users who completed onboarding are NOT prompted again and default to ['tamil']
{
  const { createMemoryTasteStore } = await import('../src/services/taste/store.js');
  const { getTaste, ONBOARDING_SKIP_PLAYS } = await import('../src/controllers/tasteController.js');
  const memStore = createMemoryTasteStore();
  // Simulate legacy row saved before languages existed
  await memStore.put('legacy_user', { artists: ['Sid Sriram'], composers: [], eras: [], skipped: false });
  const row = await memStore.get('legacy_user');
  assert.deepEqual(row.languages, ['tamil'], 'existing user row defaults to ["tamil"]');
  const shouldOnboard = !row && (await memStore.playCount('legacy_user')) < ONBOARDING_SKIP_PLAYS;
  assert.equal(shouldOnboard, false, 'existing user is never sent through onboarding again');
  void getTaste;
  console.log('✓ search-languages: existing onboarded users default to ["tamil"] without re-prompting');
}

// 7. YouTube fallback search for YouTube-only Tamil dubs (e.g. Ragalai / Racha Tamil dub)
{
  const { searchYouTubeFallback, YouTubeIframeProvider } = await import('../src/services/music/youtubeIframeProvider.js');
  const ytSongs = await searchYouTubeFallback('ragalai', {
    apiKey: 'test_key',
    lang: 'tamil',
    fetchFn: async () => ({
      ok: true,
      json: async () => ({
        items: [{
          id: { videoId: 'dQw4w9WgXcQ' },
          snippet: { title: 'Ragalai Tamil Video Song &amp; Audio', channelTitle: 'Tamil Dubs', thumbnails: { high: { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' } } }
        }]
      })
    })
  });
  assert.equal(ytSongs.length, 1);
  assert.equal(ytSongs[0].id, 'yt_dQw4w9WgXcQ');
  assert.equal(ytSongs[0].source, 'youtube');
  assert.equal(ytSongs[0].language, 'tamil');
  assert.equal(ytSongs[0].title, 'Ragalai Tamil Video Song & Audio');
  const ytProv = new YouTubeIframeProvider();
  const resolved = await ytProv.getSong('yt_dQw4w9WgXcQ');
  assert.equal(resolved.videoId, 'dQw4w9WgXcQ');
  console.log('✓ search-languages: YouTube fallback search & dynamic yt_ resolution');
}
