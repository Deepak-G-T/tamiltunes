import assert from 'node:assert/strict';
import {
  parseAssistantIntent,
  runDiscoveryAssistant,
  verifyAndSanitizeTrack,
  resetAllAssistantSessionsForTests,
} from '../src/services/discovery/livingPlaylistAndAssistant.js';
import { validateAssistantToolPlan, parseIntentWithOllama, SYSTEM_PROMPT } from '../src/services/discovery/ollamaClient.js';

const testCatalog = [
  {
    id: 'ghilli_1',
    title: 'Appadi Podu',
    movie: 'Ghilli',
    album: 'Ghilli',
    composer: 'Vidyasagar',
    singers: ['KK', 'Anuradha Sriram'],
    artist: 'KK, Anuradha Sriram',
    language: 'tamil',
    duration: 260,
  },
  {
    id: 'kushi_1',
    title: 'Megam Karukuthu',
    movie: 'Kushi',
    album: 'Kushi',
    composer: 'Deva',
    singers: ['Harini'],
    artist: 'Harini',
    language: 'tamil',
    duration: 275,
  },
  {
    id: 'sachien_1',
    title: 'Kanmoodi Thirakkumbothu',
    movie: 'Sachien',
    album: 'Sachien',
    composer: 'Devi Sri Prasad',
    singers: ['Devi Sri Prasad'],
    artist: 'Devi Sri Prasad',
    mood: 'romantic',
    language: 'tamil',
    duration: 250,
  },
  {
    id: 'rahman_1',
    title: 'Munbe Vaa',
    movie: 'Sillunu Oru Kaadhal',
    album: 'Sillunu Oru Kaadhal',
    composer: 'A. R. Rahman',
    singers: ['Shreya Ghoshal', 'Naresh Iyer'],
    artist: 'Shreya Ghoshal, Naresh Iyer',
    mood: 'romantic',
    language: 'tamil',
    duration: 310,
  },
  {
    id: 'sid_1',
    title: 'Thalli Pogathey',
    movie: 'Achcham Yenbadhu Madamaiyada',
    album: 'Achcham Yenbadhu Madamaiyada',
    composer: 'A. R. Rahman',
    singers: ['Sid Sriram'],
    artist: 'Sid Sriram',
    language: 'tamil',
    duration: 265,
  },
  {
    id: 'ilayaraja_1',
    title: 'Thendral Vanthu',
    movie: 'Avatharam',
    album: 'Avatharam',
    composer: 'Ilaiyaraaja',
    singers: ['Ilaiyaraaja', 'S. Janaki'],
    artist: 'Ilaiyaraaja, S. Janaki',
    language: 'tamil',
    duration: 290,
  },
  {
    id: 'vijay_yesudas_1',
    title: 'Malare',
    movie: 'Premam',
    album: 'Premam',
    singers: ['Vijay Yesudas'],
    artist: 'Vijay Yesudas',
    language: 'malayalam',
    duration: 280,
  },
  {
    id: 'vijay_prakash_1',
    title: 'Hosanna',
    movie: 'Vinnaithaandi Varuvaayaa',
    album: 'Vinnaithaandi Varuvaayaa',
    composer: 'A. R. Rahman',
    singers: ['Vijay Prakash', 'Suzanne'],
    artist: 'Vijay Prakash',
    language: 'tamil',
    duration: 300,
  },
  {
    id: 'missing_meta_1',
    title: 'Uncredited Song',
    movie: 'Ghilli',
    language: 'tamil',
    duration: 220,
  },
];

// 1. Vijay defaults to actor (songs from Vijay movies) + includes short ambiguity clarification
{
  const parsed = parseAssistantIntent('Play Vijay songs');
  assert.deepEqual(parsed.actors, ['vijay']);
  assert.equal(parsed.singer, null);
  assert.ok(parsed.clarification && parsed.clarification.includes('Vijay Yesudas'));

  const res = await runDiscoveryAssistant({ message: 'Play Vijay songs', catalog: testCatalog });
  const ids = res.tracks.map((t) => t.id);
  assert.ok(ids.includes('ghilli_1'));
  assert.ok(ids.includes('kushi_1'));
  assert.ok(!ids.includes('rahman_1'));
  assert.ok(!ids.includes('vijay_yesudas_1'));
}

// 2. Explicit Vijay singer disambiguation
{
  const parsed = parseAssistantIntent('Play songs sung by Vijay Prakash');
  assert.deepEqual(parsed.actors, []);
  assert.equal(parsed.singer, 'vijay prakash');

  const res = await runDiscoveryAssistant({ message: 'Play songs sung by Vijay Prakash', catalog: testCatalog });
  assert.deepEqual(res.tracks.map((t) => t.id), ['vijay_prakash_1']);
}

// 3. Composer search (A. R. Rahman & Ilaiyaraaja)
{
  const rahmanRes = await runDiscoveryAssistant({ message: 'Play songs composed by A.R. Rahman', catalog: testCatalog });
  assert.ok(rahmanRes.tracks.some((t) => t.id === 'rahman_1'));
  assert.ok(rahmanRes.tracks.some((t) => t.id === 'sid_1'));
  assert.ok(!rahmanRes.tracks.some((t) => t.id === 'ghilli_1'));

  const rajaRes = await runDiscoveryAssistant({ message: 'Play Ilaiyaraaja songs', catalog: testCatalog });
  assert.deepEqual(rajaRes.tracks.map((t) => t.id), ['ilayaraja_1']);
}

// 4. Singer search (Sid Sriram)
{
  const sidRes = await runDiscoveryAssistant({ message: 'Play songs sung by Sid Sriram', catalog: testCatalog });
  assert.deepEqual(sidRes.tracks.map((t) => t.id), ['sid_1']);
}

// 5. Movie search (Ghilli) & missing metadata preservation (never fabricates composer/singers)
{
  const ghilliRes = await runDiscoveryAssistant({ message: 'Play songs from Ghilli', catalog: testCatalog });
  assert.ok(ghilliRes.tracks.some((t) => t.id === 'ghilli_1'));
  const uncredited = ghilliRes.tracks.find((t) => t.id === 'missing_meta_1');
  assert.ok(uncredited);
  assert.equal(uncredited.composer, undefined);
  assert.equal(uncredited.singers, undefined);
}

// 6. Actor + mood combination & Vijay + Trisha combination
{
  const romVijay = await runDiscoveryAssistant({ message: 'Play romantic songs from Vijay movies', catalog: testCatalog });
  assert.deepEqual(romVijay.tracks.map((t) => t.id), ['sachien_1']);

  const vijayTrisha = await runDiscoveryAssistant({ message: 'Play songs featuring both Vijay and Trisha', catalog: testCatalog });
  assert.ok(vijayTrisha.tracks.some((t) => t.id === 'ghilli_1'));
  assert.ok(!vijayTrisha.tracks.some((t) => t.id === 'kushi_1'));
}

// 7. Empty results & empty message handled cleanly
{
  const emptyRes = await runDiscoveryAssistant({ message: 'Play songs from NonExistentMovie999', catalog: testCatalog });
  assert.equal(emptyRes.tracks.length, 0);
  assert.ok(emptyRes.reply.includes('No verified Tamil tracks found'));

  const blankRes = await runDiscoveryAssistant({ message: '   ', catalog: testCatalog });
  assert.equal(blankRes.tracks.length, 0);
  assert.ok(blankRes.clarification);
}

// 8. Short movie names ('i', '3', '24', '96'), title-only non-matching, and removed filmography entries
{
  const edgeCatalog = [
    { id: 'vikram_i', title: 'Mersalaayitten', movie: 'I', album: 'I', language: 'tamil', duration: 250 },
    { id: 'dhanush_3', title: 'Why This Kolaveri Di', movie: '3', album: '3', language: 'tamil', duration: 250 },
    { id: 'suriya_24', title: 'Naan Un', movie: '24', album: '24', language: 'tamil', duration: 260 },
    { id: 'trisha_96', title: 'Kaathalae Kaathalae', movie: '96', album: '96', language: 'tamil', duration: 245 },
    { id: 'title_only_ghilli', title: 'Ghilli Remix Title', movie: 'Unrelated Film', album: 'Unrelated Film', language: 'tamil', duration: 240 },
    { id: 'minnale_1', title: 'Vaseegara', movie: 'Minnale', album: 'Minnale', language: 'tamil', duration: 290 },
    { id: 'koil_1', title: 'Puyale', movie: 'Kovil', album: 'Kovil', language: 'tamil', duration: 240 },
    { id: 'raanjhanaa_1', title: 'Tum Tak', movie: 'Raanjhanaa', album: 'Raanjhanaa', language: 'tamil', duration: 270 },
    { id: 'unrelated_i', title: 'Idhayam', movie: 'Random Movie', album: 'Random Movie', language: 'tamil', duration: 240 },
  ];

  const vikramRes = await runDiscoveryAssistant({ message: 'Play Vikram songs', catalog: edgeCatalog });
  assert.deepEqual(vikramRes.tracks.map((t) => t.id), ['vikram_i']);

  const dhanushRes = await runDiscoveryAssistant({ message: 'Play Dhanush songs', catalog: edgeCatalog });
  assert.deepEqual(dhanushRes.tracks.map((t) => t.id), ['dhanush_3']);

  const suriyaRes = await runDiscoveryAssistant({ message: 'Play Suriya songs', catalog: edgeCatalog });
  assert.deepEqual(suriyaRes.tracks.map((t) => t.id), ['suriya_24']);

  const trishaRes = await runDiscoveryAssistant({ message: 'Play Trisha songs', catalog: edgeCatalog });
  assert.deepEqual(trishaRes.tracks.map((t) => t.id), ['trisha_96']);

  // Song title alone must not establish Vijay actor credit, and removed Minnale must not match Vijay
  const vijayEdge = await runDiscoveryAssistant({ message: 'Play Vijay songs', catalog: edgeCatalog });
  assert.deepEqual(vijayEdge.tracks, []);

  // Removed Nayanthara entries must not match
  const nayEdge = await runDiscoveryAssistant({ message: 'Play Nayanthara songs', catalog: edgeCatalog });
  assert.deepEqual(nayEdge.tracks, []);
}

// 9. Tanglish requests, Anirudh ambiguity, hallucination prevention, conflicting metadata, follow-up filters & user isolation
{
  resetAllAssistantSessionsForTests();

  const tanglishCatalog = [
    { id: 'saavn_vj_1', title: 'Vathi Coming', movie: 'Master', album: 'Master', composer: 'Anirudh Ravichander', singers: ['Anirudh Ravichander', 'Gana Balachandar'], language: 'tamil', year: 2021, mood: 'celebration', duration: 240, streamUrl: 'https://cdn.saavn.com/vathi.mp4' },
    { id: 'saavn_vj_rom_1', title: 'Kutti Story', movie: 'Master', album: 'Master', composer: 'Anirudh Ravichander', singers: ['Vijay'], language: 'tamil', year: 2021, mood: 'romantic', duration: 280, streamUrl: 'https://cdn.saavn.com/kutti.mp4' },
    { id: 'saavn_vj_rom_old', title: 'Kanmoodi', movie: 'Sachien', album: 'Sachien', composer: 'Devi Sri Prasad', singers: ['Devi Sri Prasad'], language: 'tamil', year: 2005, mood: 'romantic', duration: 250, streamUrl: 'https://cdn.saavn.com/kanmoodi.mp4' },
    { id: 'saavn_sid_1', title: 'Kadhaippoma', movie: 'Oh My Kadavule', album: 'Oh My Kadavule', composer: 'Leon James', singers: ['Sid Sriram'], language: 'tamil', year: 2020, mood: 'romantic', duration: 260, streamUrl: 'https://cdn.saavn.com/kadhaippoma.mp4' },
    { id: 'saavn_sad_1', title: 'Pirivu Kanneer', movie: '7G', album: '7G', composer: 'Yuvan Shankar Raja', singers: ['Yuvan Shankar Raja'], language: 'tamil', year: 2004, mood: 'heartbreak', duration: 270, streamUrl: 'https://cdn.saavn.com/pirivu.mp4' },
    { id: 'saavn_hin_1', title: 'Tum Hi Ho', movie: 'Aashiqui 2', composer: 'Mithoon', singers: ['Arijit Singh'], language: 'hindi', year: 2013, mood: 'heartbreak', duration: 260, streamUrl: 'https://cdn.saavn.com/tum.mp4' },
    { id: 'saavn_unk_1', title: 'Unknown Lang Track', movie: 'Ghilli', duration: 230, streamUrl: 'https://cdn.saavn.com/unk.mp4' },
    { id: 'saavn_conflict_1', title: 'Conflicting Composer Track', movie: 'Leo', composer: 'Anirudh', conflictingComposer: 'Someone Else', language: 'tamil', year: 2023, duration: 240, streamUrl: 'https://cdn.saavn.com/conf.mp4' },
  ];

  // Tanglish: "Sid Sriram paadina songs kudu."
  const sidTanglish = await runDiscoveryAssistant({
    userId: 'u_tanglish',
    message: 'Sid Sriram paadina songs kudu.',
    catalog: tanglishCatalog,
    ollamaParseFn: null,
  });
  assert.deepEqual(sidTanglish.tracks.map((t) => t.id), ['saavn_sid_1']);

  // Tanglish: "Enakku night time sad songs venum." -> excludes Hindi & unknown language
  const sadTanglish = await runDiscoveryAssistant({
    userId: 'u_tanglish',
    message: 'Enakku night time sad songs venum.',
    catalog: tanglishCatalog,
    ollamaParseFn: null,
  });
  assert.ok(sadTanglish.tracks.some((t) => t.id === 'saavn_sad_1'));
  assert.ok(!sadTanglish.tracks.some((t) => t.id === 'saavn_hin_1' || t.id === 'saavn_unk_1'));

  // Anirudh ambiguity clarification
  const aniParsed = parseAssistantIntent('Anirudh songs');
  assert.equal(aniParsed.composer, 'anirudh ravichander');
  assert.ok(aniParsed.clarification && aniParsed.clarification.includes('composed by Anirudh'));

  // Hallucination guard: reject fabricated track IDs, unsafe URLs, SQL/XSS tool args, and conflicting metadata
  assert.equal(verifyAndSanitizeTrack({ id: 'llm_invented_1', title: 'Fake Song' }), null);
  assert.equal(verifyAndSanitizeTrack({ id: 'saavn_bad_url', title: 'Bad', streamUrl: 'javascript:alert(1)' }), null);
  assert.equal(validateAssistantToolPlan({ operation: 'search_songs', actor: 'Vijay; DROP TABLE users;' }).actors.length, 0);
  const cleanConflict = verifyAndSanitizeTrack(tanglishCatalog.find((t) => t.id === 'saavn_conflict_1'));
  assert.equal(cleanConflict.composer, undefined, 'Conflicting composer must be omitted instead of guessed');

  // Mocked Ollama Qwen integration + malformed JSON fallback
  let capturedSystemPrompt = '';
  const mockFetchOk = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    capturedSystemPrompt = body.messages[0].content;
    return {
      ok: true,
      json: async () => ({
        message: {
          content: JSON.stringify({
            operation: 'search_songs',
            actor: 'Vijay',
            mood: 'romantic',
            language: 'tamil',
            trackId: 'hallucinated_id_999', // must be ignored
          }),
        },
      }),
    };
  };
  const llmPlan = await parseIntentWithOllama('Vijay romantic songs play pannu.', {
    fetchFn: mockFetchOk,
    env: { NODE_ENV: 'test', OLLAMA_BASE_URL: 'http://127.0.0.1:11434' },
  });
  assert.equal(capturedSystemPrompt, SYSTEM_PROMPT);
  assert.deepEqual(llmPlan.actors, ['vijay']);
  assert.equal(llmPlan.mood, 'romantic');
  assert.equal(llmPlan.trackId, undefined);

  const malformedPlan = await parseIntentWithOllama('test', {
    fetchFn: async () => ({ ok: true, json: async () => ({ message: { content: 'NOT JSON {{{' } }) }),
    env: { NODE_ENV: 'test', OLLAMA_BASE_URL: 'http://127.0.0.1:11434' },
  });
  assert.equal(malformedPlan, null);

  // Follow-up conversation continuity & user isolation
  await runDiscoveryAssistant({ userId: 'user_A', message: 'Play Vijay songs', catalog: tanglishCatalog, ollamaParseFn: null });
  const step2 = await runDiscoveryAssistant({ userId: 'user_A', message: 'Only romantic songs', catalog: tanglishCatalog, ollamaParseFn: null });
  assert.ok(step2.tracks.some((t) => t.id === 'saavn_vj_rom_1'));
  assert.ok(step2.tracks.some((t) => t.id === 'saavn_vj_rom_old'));
  assert.ok(!step2.tracks.some((t) => t.id === 'saavn_vj_1'));

  const step3 = await runDiscoveryAssistant({ userId: 'user_A', message: 'From 2010 onwards', catalog: tanglishCatalog, ollamaParseFn: null });
  assert.deepEqual(step3.tracks.map((t) => t.id), ['saavn_vj_rom_1']);

  const step4 = await runDiscoveryAssistant({ userId: 'user_A', message: 'Add the first five to queue', catalog: tanglishCatalog, ollamaParseFn: null });
  assert.equal(step4.clientAction?.type, 'queue_tracks');
  assert.deepEqual(step4.clientAction?.tracks.map((t) => t.id), ['saavn_vj_rom_1']);

  // User B must NOT see User A's active filters or previous tracks
  const userBQueue = await runDiscoveryAssistant({ userId: 'user_B', message: 'Add the first five to queue', catalog: tanglishCatalog, ollamaParseFn: null });
  assert.equal(userBQueue.tracks.length, 0);
  assert.equal(userBQueue.clientAction, undefined);
}

// 10. Vijay romantic songs, compilation album "(From ...)" matching, missing mood metadata, false-positive movie guard, & diagnostics
{
  const vijayRomanticCatalog = [
    {
      id: 'saavn_mersal_rom',
      title: 'Neethanae (From "Mersal")',
      album: 'A.R. Rahman Romantic Hits',
      composer: 'A. R. Rahman',
      singers: ['A. R. Rahman', 'Shreya Ghoshal'],
      language: 'tamil',
      duration: 260,
    },
    {
      id: 'saavn_pokkiri_raja_false',
      title: 'Pokkiriku Pokkiri Raja',
      album: 'Pokkiri Raja',
      language: 'tamil',
      duration: 250,
    },
    {
      id: 'saavn_hindi_rom',
      title: 'Tum Hi Ho',
      album: 'Aashiqui 2',
      mood: 'romantic',
      language: 'hindi',
      duration: 262,
    },
    {
      id: 'llm_fake_vijay',
      title: 'Hallucinated Vijay Song',
      album: 'Ghilli',
      language: 'tamil',
      duration: 240,
    },
  ];

  // Compilation album with "(From \"Mersal\")" matches Vijay & excludes Pokkiri Raja, Hindi, and fabricated ID
  const romRes = await runDiscoveryAssistant({
    userId: 'u_vj_rom',
    message: 'Play romantic songs from Vijay movies.',
    catalog: vijayRomanticCatalog,
    ollamaParseFn: null,
  });
  assert.deepEqual(romRes.tracks.map((t) => t.id), ['saavn_mersal_rom']);
  assert.equal(romRes.tracks[0].actor, 'Vijay');
  assert.ok(romRes.diagnostics && romRes.diagnostics.counts.finalVerified === 1);

  // Missing mood metadata on verified Vijay movie track -> still returned with mood=undefined & moodProvenance='unknown'
  const unknownMoodCatalog = [
    {
      id: 'saavn_kushi_plain',
      title: 'Mottu Onru',
      album: 'Kushi(Tamil)',
      language: 'tamil',
      duration: 280,
    },
  ];
  const unknownMoodRes = await runDiscoveryAssistant({
    userId: 'u_vj_unk',
    message: 'Play romantic songs from Vijay movies.',
    catalog: unknownMoodCatalog,
    searchTracksFn: async () => [
      ...unknownMoodCatalog, // duplicate ID from provider must be deduplicated
      { id: 'saavn_pokkiri_raja_2', title: 'Wrong Movie', album: 'Pokkiri Raja', language: 'tamil', duration: 240 },
    ],
    ollamaParseFn: null,
  });
  assert.deepEqual(unknownMoodRes.tracks.map((t) => t.id), ['saavn_kushi_plain']);
  assert.equal(unknownMoodRes.tracks[0].mood, undefined, 'Missing mood must remain unknown, not fabricated');
  assert.equal(unknownMoodRes.tracks[0].moodProvenance, 'unknown');
  assert.ok(/unknown/i.test(unknownMoodRes.reply));

  // Empty provider results & unknown actor metadata -> zero results, never falls back to unrelated popular songs
  const emptyRes = await runDiscoveryAssistant({
    userId: 'u_vj_empty',
    message: 'Play romantic songs from Vijay movies.',
    catalog: [{ id: 'saavn_unrelated', title: 'Random Hit', album: 'Unrelated Film', mood: 'romantic', language: 'tamil', duration: 240 }],
    searchTracksFn: async () => [],
    ollamaParseFn: null,
  });
  assert.equal(emptyRes.tracks.length, 0);
}

// 11. Smart Queue Refill: multi-query refill, partial availability, canonical dedupe, currentTrack exclusion, strict Tamil, no fabrication
{
  const currentPlaying = {
    id: 'saavn_vj_playing',
    canonicalId: 'canon_playing',
    title: 'Mottu Onru',
    album: 'Kushi',
    mood: 'romantic',
    language: 'tamil',
    duration: 280,
  };

  // 5 requested, 5 available across multiple provider queries + excludes currently playing + dedupes canonicalId + excludes Hindi/fake
  let queryCalls = 0;
  const refill5 = await runDiscoveryAssistant({
    userId: 'u_refill_5',
    message: 'Add five romantic Vijay songs to my queue.',
    catalog: [currentPlaying],
    currentTrack: currentPlaying,
    searchTracksFn: async () => {
      queryCalls += 1;
      if (queryCalls === 1) {
        return [
          currentPlaying, // must be excluded because it is currently playing
          { id: 'saavn_r1', canonicalId: 'c1', title: 'Neethanae (From "Mersal")', album: 'AR Hits', mood: 'romantic', language: 'tamil', duration: 260 },
          { id: 'saavn_r1_dup', canonicalId: 'c1', title: 'Neethanae Dup', album: 'Mersal', mood: 'romantic', language: 'tamil', duration: 260 },
          { id: 'saavn_hin_skip', title: 'Hindi Song', album: 'Ghilli', mood: 'romantic', language: 'hindi', duration: 250 },
          { id: 'llm_fake_refill', title: 'Fake Song', album: 'Ghilli', mood: 'romantic', language: 'tamil', duration: 250 },
        ];
      }
      if (queryCalls === 2) {
        return [
          { id: 'saavn_r2', canonicalId: 'c2', title: 'Kannmoodi Thirakkum', album: 'Sachien', language: 'tamil', duration: 270 },
          { id: 'saavn_r3', canonicalId: 'c3', title: 'Vaadi Vaadi', album: 'Sachien', language: 'tamil', duration: 265 },
        ];
      }
      return [
        { id: 'saavn_r4', canonicalId: 'c4', title: 'En Jeevan (From "Theri")', album: 'Theri', language: 'tamil', duration: 290 },
        { id: 'saavn_r5', canonicalId: 'c5', title: 'Selfie Pulla', album: 'Kaththi', language: 'tamil', duration: 285 },
      ];
    },
    ollamaParseFn: null,
  });
  assert.equal(refill5.clientAction?.type, 'queue_tracks');
  assert.equal(refill5.clientAction?.tracks.length, 5);
  assert.ok(!refill5.clientAction.tracks.some((t) => t.id === 'saavn_vj_playing'), 'currently playing track excluded');
  assert.ok(!refill5.clientAction.tracks.some((t) => t.id === 'saavn_r1_dup'), 'canonical duplicate excluded');
  assert.ok(!refill5.clientAction.tracks.some((t) => t.id === 'saavn_hin_skip' || t.id === 'llm_fake_refill'), 'non-Tamil & fabricated excluded');
  assert.ok(refill5.reply.includes('Queued 5 verified Tamil tracks'));

  // 5 requested, only 2 available -> reports 2 of 5 accurately without padding with unrelated popular songs
  const refillPartial = await runDiscoveryAssistant({
    userId: 'u_refill_2',
    message: 'Add five romantic Vijay songs to my queue.',
    catalog: [
      { id: 'saavn_pop_unrelated', title: 'Unrelated Pop', album: 'Other Movie', mood: 'romantic', language: 'tamil', duration: 250 },
    ],
    searchTracksFn: async () => [
      { id: 'saavn_p1', title: 'Song 1', album: 'Kushi', language: 'tamil', duration: 260 },
      { id: 'saavn_p2', title: 'Song 2', album: 'Sachien', language: 'tamil', duration: 260 },
    ],
    ollamaParseFn: null,
  });
  assert.equal(refillPartial.clientAction?.tracks.length, 2);
  assert.equal(refillPartial.clientAction?.requestedCount, 5);
  assert.ok(refillPartial.reply.includes('2 of 5'), `Expected 2 of 5 in reply, got: ${refillPartial.reply}`);
  assert.ok(!refillPartial.clientAction.tracks.some((t) => t.id === 'saavn_pop_unrelated'), 'must not pad with unrelated popular songs');
}

// 12. Follow-up Context & Filter Management (ADD / REPLACE / REMOVE, zero-result recovery, anonymous isolation)
{
  const filterCatalog = [
    { id: 'saavn_vj_2005', title: 'Mottu Onru', album: 'Kushi', mood: 'romantic', year: 2000, singers: ['Hariharan'], language: 'tamil', duration: 280 },
    { id: 'saavn_vj_2017', title: 'Neethanae', album: 'Mersal', mood: 'romantic', year: 2017, singers: ['A. R. Rahman', 'Shreya Ghoshal'], language: 'tamil', duration: 260 },
    { id: 'saavn_vj_2014_kuthu', title: 'Selfie Pulla', album: 'Kaththi', mood: 'kuthu', year: 2014, singers: ['Vijay', 'Sunidhi Chauhan'], language: 'tamil', duration: 285 },
    { id: 'saavn_sid_only', title: 'Ennodu Nee Irundhaal', album: 'I', mood: 'romantic', year: 2015, singers: ['Sid Sriram'], language: 'tamil', duration: 300 },
    { id: 'saavn_ani_1', title: 'Why This Kolaveri Di', album: '3', composer: 'Anirudh Ravichander', year: 2011, singers: ['Dhanush'], language: 'tamil', duration: 240 },
  ];

  // ADD: Vijay romantic + From 2010 onwards -> keeps Vijay + Romantic, filters out 2000 song
  await runDiscoveryAssistant({ sessionId: 'anon_f1', message: 'Play romantic songs from Vijay movies.', catalog: filterCatalog, ollamaParseFn: null });
  const addYear = await runDiscoveryAssistant({ sessionId: 'anon_f1', message: 'From 2010 onwards', catalog: filterCatalog, ollamaParseFn: null });
  assert.deepEqual(addYear.tracks.map((t) => t.id), ['saavn_vj_2017']);
  assert.deepEqual(addYear.activeFilters.actors, ['vijay']);
  assert.equal(addYear.activeFilters.mood, 'romantic');
  assert.equal(addYear.activeFilters.yearFrom, 2010);

  // ADD + Zero-result recovery: "Only Sid Sriram songs." keeps Vijay + Romantic + 2010+, returns 0 + broadenOptions
  const narrowZero = await runDiscoveryAssistant({ sessionId: 'anon_f1', message: 'Only Sid Sriram songs.', catalog: filterCatalog, ollamaParseFn: null });
  assert.equal(narrowZero.tracks.length, 0);
  assert.equal(narrowZero.activeFilters.singer, 'sid sriram');
  assert.deepEqual(narrowZero.activeFilters.actors, ['vijay']);
  assert.ok(narrowZero.broadenOptions.some((o) => o.field === 'singer'));
  assert.ok(narrowZero.broadenOptions.some((o) => o.field === 'actors'));

  // Broaden via filterPatch (remove actors) -> Sid Sriram romantic 2010+ returns saavn_sid_only
  const broadened = await runDiscoveryAssistant({
    sessionId: 'anon_f1',
    message: 'Remove actor: vijay',
    filterPatch: { removeField: 'actors' },
    catalog: filterCatalog,
    ollamaParseFn: null,
  });
  assert.deepEqual(broadened.tracks.map((t) => t.id), ['saavn_sid_only']);

  // REMOVE: "Actually, show all Vijay songs, not just romantic songs." -> removes mood, keeps actor Vijay
  await runDiscoveryAssistant({ sessionId: 'anon_f2', message: 'Play romantic songs from Vijay movies.', catalog: filterCatalog, ollamaParseFn: null });
  const removedMood = await runDiscoveryAssistant({
    sessionId: 'anon_f2',
    message: 'Actually, show all Vijay songs, not just romantic songs.',
    catalog: filterCatalog,
    ollamaParseFn: null,
  });
  assert.equal(removedMood.activeFilters.mood, null);
  assert.deepEqual(removedMood.activeFilters.actors, ['vijay']);
  assert.ok(removedMood.tracks.some((t) => t.id === 'saavn_vj_2014_kuthu'));

  // REPLACE: "Forget Vijay. Show Anirudh songs." -> replaces actor Vijay with composer Anirudh
  const replaced = await runDiscoveryAssistant({
    sessionId: 'anon_f2',
    message: 'Forget Vijay. Show Anirudh songs.',
    catalog: filterCatalog,
    ollamaParseFn: null,
  });
  assert.deepEqual(replaced.activeFilters.actors, []);
  assert.equal(replaced.activeFilters.composer, 'anirudh ravichander');
  assert.deepEqual(replaced.tracks.map((t) => t.id), ['saavn_ani_1']);

  // Anonymous session isolation: anon_f3 must not inherit anon_f2 filters
  const anonOther = await runDiscoveryAssistant({ sessionId: 'anon_f3', message: 'From 2010 onwards', catalog: filterCatalog, ollamaParseFn: null });
  assert.deepEqual(anonOther.activeFilters.actors, []);
  assert.equal(anonOther.activeFilters.composer, null);
}

// 13. Conversation State Inspection: meta-intents, no provider calls, preserves filters/results/queue, guest isolation
{
  const inspectCatalog = [
    { id: 'saavn_vj_ins_1', title: 'Neethanae', album: 'Mersal', mood: 'romantic', year: 2017, language: 'tamil', duration: 260 },
  ];
  let providerCalls = 0;
  let ollamaCalls = 0;
  const spySearch = async () => {
    providerCalls += 1;
    return [];
  };
  const spyOllama = async () => {
    ollamaCalls += 1;
    return null;
  };

  await runDiscoveryAssistant({
    sessionId: 'anon_inspect_1',
    message: 'Play romantic songs from Vijay movies.',
    catalog: inspectCatalog,
    searchTracksFn: spySearch,
    ollamaParseFn: spyOllama,
  });
  await runDiscoveryAssistant({
    sessionId: 'anon_inspect_1',
    message: 'From 2010 onwards',
    catalog: inspectCatalog,
    searchTracksFn: spySearch,
    ollamaParseFn: spyOllama,
  });
  const callsBeforeInspect = providerCalls;
  const ollamaBeforeInspect = ollamaCalls;

  for (const phrase of [
    'Show my current active filters. Do not change my search.',
    'What filters are currently applied?',
    'What did you understand from my search?',
    'Summarize my current search.',
    'Show my current search conditions.',
    'Enna filters active-la irukku?',
    'Ippo enna filters apply pannirukku?',
    'En search-a change pannama current filters sollu.',
  ]) {
    const inspectRes = await runDiscoveryAssistant({
      sessionId: 'anon_inspect_1',
      message: phrase,
      catalog: inspectCatalog,
      searchTracksFn: spySearch,
      ollamaParseFn: spyOllama,
    });
    assert.equal(inspectRes.intent, 'inspect_state', `Failed to detect inspect_state for: ${phrase}`);
    assert.equal(inspectRes.operation, 'inspect_state');
    assert.equal(providerCalls, callsBeforeInspect, 'inspect_state must not call music providers');
    assert.equal(ollamaCalls, ollamaBeforeInspect, 'inspect_state must not invoke Ollama');
    assert.equal(inspectRes.clientAction, undefined, 'inspect_state must not modify playback or queue');
    assert.deepEqual(inspectRes.stateSummary.actor, ['vijay']);
    assert.equal(inspectRes.stateSummary.mood, 'Romantic');
    assert.equal(inspectRes.stateSummary.yearRange, '2010+');
    assert.equal(inspectRes.stateSummary.language, 'tamil');
    assert.equal(inspectRes.stateSummary.resultCount, 1);
    assert.equal(inspectRes.stateSummary.previousRequest, 'From 2010 onwards');
  }

  // Other meta-intent phrasings
  const prevReqRes = await runDiscoveryAssistant({
    sessionId: 'anon_inspect_1',
    message: 'What was my previous request?',
    catalog: inspectCatalog,
    searchTracksFn: spySearch,
    ollamaParseFn: null,
  });
  assert.equal(prevReqRes.intent, 'inspect_state');
  assert.equal(prevReqRes.stateSummary.previousRequest, 'From 2010 onwards');
  assert.equal(providerCalls, callsBeforeInspect);

  // Previous results & filters remain intact after inspection
  const queueAfterInspect = await runDiscoveryAssistant({
    sessionId: 'anon_inspect_1',
    message: 'Add the first five to queue',
    catalog: inspectCatalog,
    searchTracksFn: spySearch,
    ollamaParseFn: null,
  });
  assert.deepEqual(queueAfterInspect.clientAction?.tracks.map((t) => t.id), ['saavn_vj_ins_1']);

  // Inspection with no active filters + guest session isolation
  const emptyInspect = await runDiscoveryAssistant({
    sessionId: 'anon_inspect_empty',
    message: 'What filters are applied?',
    catalog: inspectCatalog,
    searchTracksFn: spySearch,
    ollamaParseFn: null,
  });
  assert.equal(emptyInspect.intent, 'inspect_state');
  assert.equal(emptyInspect.stateSummary.actor, null);
  assert.equal(emptyInspect.stateSummary.previousRequest, null);
  assert.equal(providerCalls, callsBeforeInspect);
}

// 50-result target & deduplication validation across 4 core scenarios
{
  resetAllAssistantSessionsForTests();
  const largeCatalog = [];
  for (let i = 1; i <= 60; i++) {
    largeCatalog.push({
      id: `arr_rom_${i}`,
      title: `Rahman Love Song ${i}`,
      composer: 'A. R. Rahman',
      artist: 'A. R. Rahman, Shreya Ghoshal',
      album: `Film ${i}`,
      mood: 'romantic',
      year: 2010 + (i % 16),
      language: 'tamil',
      duration: 240,
    });
  }
  // Duplicate canonical track should be removed
  largeCatalog.push({ ...largeCatalog[0], id: 'arr_rom_dup_1', canonicalId: 'arr_rom_1' });

  for (let i = 1; i <= 55; i++) {
    largeCatalog.push({
      id: `vj_50_${i}`,
      title: `Vijay Track ${i}`,
      movie: i % 2 === 0 ? 'Leo' : 'Master',
      album: i % 2 === 0 ? 'Leo' : 'Master',
      artist: 'Anirudh Ravichander',
      year: i % 2 === 0 ? 2023 : 2020,
      language: 'tamil',
      duration: 230,
    });
  }

  for (let i = 1; i <= 55; i++) {
    largeCatalog.push({
      id: `sad_50_${i}`,
      title: `Sad Melody ${i}`,
      artist: 'Yuvan Shankar Raja',
      mood: 'heartbreak',
      year: 2012 + (i % 10),
      language: 'tamil',
      duration: 260,
    });
  }

  let providerCalls50 = 0;
  const spy50Search = async () => {
    providerCalls50 += 1;
    return [];
  };

  // 1. Tamil romantic songs by A.R. Rahman -> exactly 50 unique tracks, 0 provider calls needed when local pool >= 50
  const arrRes = await runDiscoveryAssistant({
    sessionId: 'sess_50_arr',
    message: 'Tamil romantic songs by A.R. Rahman.',
    catalog: largeCatalog,
    searchTracksFn: spy50Search,
    ollamaParseFn: null,
  });
  assert.equal(arrRes.tracks.length, 50);
  assert.equal(new Set(arrRes.tracks.map((t) => t.id)).size, 50);
  assert.equal(providerCalls50, 0, 'should not make unnecessary provider calls once 50 unique matches exist');

  // 2. Tamil Vijay movie songs -> 50 tracks
  const vjRes = await runDiscoveryAssistant({
    sessionId: 'sess_50_vj',
    message: 'Tamil Vijay movie songs.',
    catalog: largeCatalog,
    searchTracksFn: spy50Search,
    ollamaParseFn: null,
  });
  assert.equal(vjRes.tracks.length, 50);

  // 3. Tamil sad songs -> 50 tracks
  const sadRes = await runDiscoveryAssistant({
    sessionId: 'sess_50_sad',
    message: 'Tamil sad songs.',
    catalog: largeCatalog,
    searchTracksFn: spy50Search,
    ollamaParseFn: null,
  });
  assert.equal(sadRes.tracks.length, 50);

  // 4. Tamil songs from 2010-2026 -> 50 tracks, all within year range
  const yearRes = await runDiscoveryAssistant({
    sessionId: 'sess_50_year',
    message: 'Tamil songs from 2010 to 2026.',
    catalog: largeCatalog,
    searchTracksFn: spy50Search,
    ollamaParseFn: null,
  });
  assert.equal(yearRes.tracks.length, 50);
  assert.ok(yearRes.tracks.every((t) => t.year >= 2010 && t.year <= 2026));

  // Fewer than 50 matches handled gracefully
  const smallRes = await runDiscoveryAssistant({
    sessionId: 'sess_small',
    message: 'Play songs from Ghilli',
    catalog: testCatalog,
    searchTracksFn: spy50Search,
    ollamaParseFn: null,
  });
  assert.ok(smallRes.tracks.length > 0 && smallRes.tracks.length < 50);
}

console.log('✓ assistant-intent: actor/composer/singer/movie/combo/disambiguation/missing-metadata verified');
