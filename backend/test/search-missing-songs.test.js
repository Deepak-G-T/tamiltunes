import assert from 'node:assert/strict';
import {
  buildSearchQueryVariants,
  shouldDropLanguage,
  groupSearchResults,
} from '../src/services/music/searchHelpers.js';
import { JioSaavnProvider } from '../src/services/music/jiosaavnProvider.js';
import { isCompilation } from '../src/services/related/identity.js';
import { initDb, db } from '../src/prisma/client.js';
import { config } from '../src/config/env.js';
import app from '../src/app.js';

// 1. Query variants: 4 English spellings + Tamil script
for (const q of ['kodana kodi', 'kodanakodi', 'kodaana kodi', 'kodana kodi song']) {
  const variants = buildSearchQueryVariants(q);
  assert.ok(variants.length >= 1 && variants.length <= 3, `Expected 1-3 variants for "${q}"`);
  assert.equal(variants[0], q);
}
const songVariants = buildSearchQueryVariants('kodana kodi song');
assert.ok(songVariants.includes('kodana kodi'), 'Strips filler "song" suffix');

const tamilVariants = buildSearchQueryVariants('கோடான கோடி');
assert.ok(tamilVariants.length >= 2, 'Tamil script generates Latin transliteration variants');
assert.ok(tamilVariants.some((v) => /^[a-z\s]+$/i.test(v)), 'Transliterated variant is Latin');
console.log('✓ buildSearchQueryVariants: 4 English spellings + Tamil script');

// 2. Language filter: drops Telugu/Hindi, keeps clearly Tamil even if provider metadata is mislabeled
assert.equal(shouldDropLanguage({ title: 'Kodithe Kottali', album: 'Tagore', language: 'telugu' }, 'kodana kodi'), true);
assert.equal(shouldDropLanguage({ title: 'Saroja [Telugu]', album: 'Saroja', language: 'tamil' }, 'saroja'), true);
assert.equal(shouldDropLanguage({ title: 'கோடான கோடி', album: 'Saroja', language: 'telugu' }, 'kodana kodi'), false);
assert.equal(shouldDropLanguage({ title: 'Kodana Kodi', album: 'Saroja - Tamil', language: 'english' }, 'kodana kodi'), false);
console.log('✓ shouldDropLanguage: drops Telugu/Hindi, preserves clearly Tamil songs');

// 2b. isCompilation false-positive guard: real movie albums vs generic compilations
const realMovieAlbums = [
  'Special 26',
  'Special Ops',
  'Vedham Pudhithu',
  'The Greatest of All Time',
  'Ponniyin Selvan Vol. 1',
  'Ponniyin Selvan: I (Original Motion Picture Soundtrack)',
  'Wedding Bells',
  'Monsoon Wedding',
  'Best Luck',
  'Saroja - Tamil',
  'Chennai-600028',
  'Varisu',
  'Master Songs',
  '3 (Original Motion Picture Soundtrack)',
];
for (const album of realMovieAlbums) {
  assert.equal(isCompilation({ album }), false, `Real movie album "${album}" must NOT be flagged as compilation`);
}

const realCompilations = [
  'Tamil Wedding Songs',
  'Best Of Dhanush',
  'Hits Of Yuvan Shankar Raja (Vol. 2)',
  'Yuvan Jukebox',
  'Party Mashup',
  'Premji Special',
  'Golden Collection',
  'Top Hits, Vol. 2',
  'Thalapathy Vijay Blast Hits',
  'Super-Dance Hits Of K-Town',
  'Tamil Selected Hit Songs',
  "It's Valentine's Day Special 2025",
  'Kalakal Dance Hits',
  'Romantic Hits',
  'Non-Stop Tamil Hits',
  'Chartbusters (Tamil)',
];
for (const album of realCompilations) {
  assert.equal(isCompilation({ album }), true, `Generic compilation "${album}" MUST be flagged as compilation`);
}
console.log(`✓ isCompilation: ${realMovieAlbums.length} real albums preserved (0 false positives), ${realCompilations.length} compilations detected`);

// 3. Grouping: compilation-only song stays visible; movie album beats "Tamil Wedding Songs"; 3 versions -> best + 2 otherVersions
const compilationOnly = {
  id: 'comp_only_1',
  title: 'Rare Melody',
  artist: 'S. P. Balasubrahmanyam',
  album: 'Tamil Evergreen Hits',
  duration: 240,
  streamUrl: 'https://aac.saavncdn.com/rare.mp4',
  isPlayable: true,
};
const sarojaMovie = {
  id: 'sar_movie',
  title: 'Saroja Saman Nikolo',
  artist: 'Premgi Amaren',
  album: 'Chennai-600028',
  duration: 265,
  playCount: 100,
  streamUrl: 'https://aac.saavncdn.com/sar_movie.mp4',
  isPlayable: true,
};
const sarojaWedding = {
  id: 'sar_wedding',
  title: 'Saroja Saman Nikolo',
  artist: 'Premgi Amaren',
  album: 'Tamil Wedding Songs',
  duration: 265,
  playCount: 99999,
  streamUrl: 'https://aac.saavncdn.com/sar_wedding.mp4',
  isPlayable: true,
};
const sarojaBestOf = {
  id: 'sar_best',
  title: 'Saroja Saman Nikolo',
  artist: 'Premgi Amaren',
  album: 'Best of Yuvan Shankar Raja',
  duration: 265,
  playCount: 50000,
  streamUrl: 'https://aac.saavncdn.com/sar_best.mp4',
  isPlayable: true,
};
const unplayableSong = {
  id: 'unplayable_1',
  title: 'Kodana Kodi (Archive)',
  artist: 'Yuvan Shankar Raja',
  album: 'Saroja - Tamil',
  duration: 250,
  streamUrl: null,
  isPlayable: false,
};

const grouped = groupSearchResults(
  [sarojaWedding, compilationOnly, sarojaBestOf, sarojaMovie, unplayableSong],
  'saroja tamil'
);
const sarojaGroup = grouped.find((s) => s.id === 'sar_movie');
assert.ok(sarojaGroup, 'Movie album Chennai-600028 must beat Tamil Wedding Songs & Best of');
assert.equal(sarojaGroup.otherVersions.length, 2, '3-version duplicate group attaches 2 otherVersions');
assert.ok(grouped.some((s) => s.id === 'comp_only_1'), 'Compilation-only song must still appear');
const unp = grouped.find((s) => s.id === 'unplayable_1');
assert.ok(unp && unp.isPlayable === false, 'Unplayable song is kept with isPlayable=false');
console.log('✓ groupSearchResults: movie beats Tamil Wedding Songs, 3 versions grouped, compilation-only & unplayable kept');

// 4. JioSaavnProvider pagination: fetches page 2 when >30% of page 1 is filtered out
const provider = new JioSaavnProvider();
let fetchedPage2 = false;
provider._fetchDirect = async (method, params) => {
  if (method === 'search.getResults') {
    if (params.p === '2') {
      fetchedPage2 = true;
      return { results: [{ id: 'p2_tamil' }] };
    }
    return { results: [{ id: 'p1_tel1' }, { id: 'p1_tel2' }, { id: 'p1_tam1' }] };
  }
  if (method === 'autocomplete.get') return null;
  if (method === 'song.getDetails') {
    const pids = String(params.pids || '').split(',');
    const map = {
      p1_tel1: { id: 'p1_tel1', song: 'Tel 1', primary_artists: 'A', album: 'A', language: 'telugu', duration: 200, media_url: 'https://s/1.mp4' },
      p1_tel2: { id: 'p1_tel2', song: 'Tel 2', primary_artists: 'A', album: 'A', language: 'telugu', duration: 200, media_url: 'https://s/2.mp4' },
      p1_tam1: { id: 'p1_tam1', song: 'Kodana Kodi', primary_artists: 'Yuvan', album: 'Saroja', language: 'tamil', duration: 250, media_url: 'https://s/3.mp4' },
      p2_tamil: { id: 'p2_tamil', song: 'Kodana Kodi Unplugged', primary_artists: 'Yuvan', album: 'Saroja', language: 'tamil', duration: 240 },
    };
    return { songs: pids.map((id) => map[id]).filter(Boolean) };
  }
  return null;
};

const pResults = await provider.searchSongs('kodana kodi', 25, { lang: 'tamil' });
assert.equal(fetchedPage2, true, 'Page 2 must be fetched when >30% of page 1 was dropped');
assert.equal(pResults.length, 2);
assert.equal(pResults[0].id, 'saavn_p1_tam1');
assert.equal(pResults[1].id, 'saavn_p2_tamil');
assert.equal(pResults[1].isPlayable, false, 'Streamless page-2 song kept with isPlayable=false');
console.log('✓ JioSaavnProvider.searchSongs: fetches page 2 when >30% filtered and keeps streamless tracks');

// 5. Missing-song feedback API + Admin list (works against both memory and real Postgres)
await initDb();
const port = 5031;
const server = app.listen(port);
const BASE = `http://localhost:${port}/api`;
const tag = Math.random().toString(36).slice(2, 7);
const origAdmins = config.adminEmails;
const origRequireLogin = config.requireLogin;
config.requireLogin = false;
const adminEmail = `test_search_admin_${tag}@tamiltunes.test`;
config.adminEmails = [...(origAdmins || []), adminEmail];
const testQuery = `Missing Test Song ${tag}`;
const normalized = testQuery.toLowerCase();
let adminUserId = null;

try {
  const reg = await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'TEST Search Admin', email: adminEmail, password: 'password123' }),
  });
  assert.equal(reg.status, 201);
  const regJson = await reg.json();
  adminUserId = regJson.user.id;
  await db.user.update({ where: { id: adminUserId }, data: { role: 'admin' } }).catch(() => {});
  const adminToken = regJson.token;

  // Report twice -> count increments to 2
  const r1 = await fetch(`${BASE}/music/missing-song`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `  ${testQuery}  ` }),
  });
  assert.equal(r1.status, 201);
  const r2 = await fetch(`${BASE}/music/missing-song`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: testQuery.toLowerCase() }),
  });
  assert.equal(r2.status, 201);

  const adm = await fetch(`${BASE}/admin/missing-songs`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adm.status, 200);
  const admJson = await adm.json();
  const found = admJson.items.find((x) => x.normalizedQuery === normalized);
  assert.ok(found, 'Admin endpoint returns reported missing-song query');
  assert.equal(found.count, 2);
  assert.equal(found.userId, undefined, 'No user data stored');

  // Seed an expired entry (>90 days old) and confirm admin list purges it
  const staleNorm = `stale missing song ${tag}`;
  const staleDate = new Date(Date.now() - 95 * 24 * 60 * 60 * 1000);
  await db.missingSongQuery.upsert({
    where: { normalizedQuery: staleNorm },
    create: { normalizedQuery: staleNorm, displayQuery: staleNorm, count: 5, lastReportedAt: staleDate },
    update: { lastReportedAt: staleDate },
  });
  const admAfter = await fetch(`${BASE}/admin/missing-songs`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(admAfter.status, 200);
  const admAfterJson = await admAfter.json();
  assert.equal(admAfterJson.items.some((x) => x.normalizedQuery === staleNorm), false, 'Expired (>90d) queries are purged');
  console.log('✓ missing-song API & admin list: counts incremented, no user data stored, >90d retention purged');
} finally {
  await db.missingSongQuery.deleteMany({ where: { normalizedQuery: { in: [normalized, `stale missing song ${tag}`] } } }).catch(() => {});
  if (adminUserId) await db.user.delete({ where: { id: adminUserId } }).catch(() => {});
  config.adminEmails = origAdmins;
  config.requireLogin = origRequireLogin;
  server.close();
  await db.$disconnect?.();
}

console.log('--- ALL SEARCH MISSING SONGS TESTS PASSED ---');
process.exit(0);
