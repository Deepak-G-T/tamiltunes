import assert from 'node:assert/strict';
import { parseAssistantIntent, runDiscoveryAssistant } from '../src/services/discovery/livingPlaylistAndAssistant.js';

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

console.log('✓ assistant-intent: actor/composer/singer/movie/combo/disambiguation/missing-metadata verified');
