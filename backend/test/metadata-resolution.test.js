import assert from 'node:assert/strict';
import {
  classifyReleaseType,
  isCompilationAlbumName,
  mergeMetadataFieldByField,
  normalizeJioSaavnMetadata,
  resolveMovieAndAlbum,
} from '../src/services/music/songMetadata.js';
import {
  clusterSongs,
  compareVersions,
  isCompilation,
  isSameSong,
  pickBest,
  releaseRank,
} from '../src/services/related/identity.js';
import { repairSongMetadataBatch, resolveOriginalMetadataForRepair } from '../src/services/music/metadataRepair.js';
import { LruCacheService } from '../src/services/cacheService.js';

// 1. Generalized release classification across Tamil, Hindi, Telugu, Malayalam, English, Indie, Compilations, Derivatives
{
  assert.equal(classifyReleaseType({ title: 'Pudhu Vellai Mazhai', album: 'Roja (Original Motion Picture Soundtrack)' }), 'soundtrack');
  assert.equal(classifyReleaseType({ title: 'Why This Kolaveri Di', album: '3' }), 'album');
  assert.equal(classifyReleaseType({ title: 'Enjoy Enjaami', album: 'Enjoy Enjaami' }), 'single');
  assert.equal(classifyReleaseType({ title: 'Munbe Vaa', album: 'Best of A.R. Rahman' }), 'compilation');
  assert.equal(classifyReleaseType({ title: 'Uyire', album: 'Bombay (Remastered Deluxe Edition)' }), 're-release');
  assert.equal(classifyReleaseType({ title: 'Vaseegara (Lo-Fi)', album: 'Chill Hits' }), 'remix');
  assert.equal(classifyReleaseType({ title: 'Tum Hi Ho (Acoustic Cover)', album: 'Unplugged Sessions' }), 'cover');
  assert.equal(classifyReleaseType({ title: 'Kanne Kalaimaane (Live at Chennai)', album: 'Concert' }), 'live');
  assert.equal(classifyReleaseType({ title: 'Ilaiyaraaja Theme (Instrumental)', album: 'BGM' }), 'instrumental');
  assert.equal(isCompilationAlbumName('Superhits of Ilaiyaraaja'), true);
  assert.equal(isCompilationAlbumName('Roja (Original Motion Picture Soundtrack)'), false);
  console.log('✓ metadata-resolution: generalized releaseType classification verified');
}

// 2. Compilation album must not overwrite movie hint in title, and independent singles stay non-movie
{
  const compWithHint = resolveMovieAndAlbum({
    title: 'Kanmani Anbodu (From "Guna")',
    rawMovie: '',
    rawAlbum: 'Best of Ilaiyaraaja Vol. 1',
  });
  assert.equal(compWithHint.movie, 'Guna');
  assert.equal(compWithHint.album, 'Best of Ilaiyaraaja Vol. 1');

  const indieSingle = resolveMovieAndAlbum({
    title: 'Katchi Sera',
    rawMovie: '',
    rawAlbum: 'Katchi Sera',
  });
  assert.equal(indieSingle.movie, null, 'independent single must not be forced into a movie');
  assert.equal(indieSingle.album, null);
  console.log('✓ metadata-resolution: compilation vs movie hint & independent single handling verified');
}

// 3. Version ranking: Original soundtrack ALWAYS beats compilation, re-release, and remix even with lower playCount
{
  const original = { id: 'o1', title: 'Poovukkul', artist: 'P. Unnikrishnan', album: 'Jeans', year: 1998, playCount: 100, streamUrl: 'https://s/o1.mp4', image: 'https://img/jeans.jpg', duration: 310 };
  const compilation = { id: 'c1', title: 'Poovukkul', artist: 'P. Unnikrishnan', album: 'Evergreen Romantic Hits', year: 2018, playCount: 50000, streamUrl: 'https://s/c1.mp4', image: 'https://img/comp.jpg', duration: 310 };
  const rerelease = { id: 'r1', title: 'Poovukkul', artist: 'P. Unnikrishnan', album: 'Jeans (Deluxe Edition)', year: 2020, playCount: 2000, streamUrl: 'https://s/r1.mp4', image: 'https://img/deluxe.jpg', duration: 310 };
  const remix = { id: 'x1', title: 'Poovukkul (Slowed & Reverb)', artist: 'P. Unnikrishnan', album: 'Lo-Fi Vibes', year: 2023, playCount: 90000, streamUrl: 'https://s/x1.mp4', image: 'https://img/lofi.jpg', duration: 340 };

  assert.equal(releaseRank(original), 0);
  assert.equal(releaseRank(rerelease), 1);
  assert.equal(releaseRank(compilation), 2);
  assert.equal(releaseRank(remix), 3);
  assert.equal(pickBest([remix, compilation, rerelease, original]).id, 'o1');
  assert.ok(compareVersions(original, compilation) < 0);
  console.log('✓ metadata-resolution: original soundtrack outranks compilation, re-release, and remix');
}

// 4. Prevent merging identical titles from different movies, and prevent merging original with remix/cover
{
  const filmA = { id: 'f1', title: 'Uyire', artist: 'Hariharan', album: 'Bombay', language: 'tamil' };
  const filmB = { id: 'f2', title: 'Uyire', artist: 'Hariharan', album: 'Minnale', language: 'tamil' };
  assert.equal(isSameSong(filmA, filmB), false, 'two distinct non-compilation films with same title/artist must NOT merge when duration is missing');

  const orig = { id: 'm1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', album: 'Sillunu Oru Kaadhal', duration: 355 };
  const cover = { id: 'm2', title: 'Munbe Vaa (Cover)', artist: 'Shreya Ghoshal', album: 'Sillunu Oru Kaadhal', duration: 355 };
  assert.equal(isSameSong(orig, cover), false, 'original and cover/remix must NOT merge');

  const origComp = { id: 'm3', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', album: 'Top Hits of Rahman', duration: 355 };
  assert.equal(isCompilation(origComp), true);
  assert.equal(isSameSong(orig, origComp), true, 'same recording on a compilation clusters with original');
  const clustered = clusterSongs([origComp, orig]);
  assert.equal(clustered.groups.length, 1);
  assert.equal(clustered.groups[0].best.id, 'm1', 'cluster best is original m1');
  console.log('✓ metadata-resolution: prevents cross-movie & original-vs-cover false merges');
}

// 5. Role separation (filter actors/directors, keep singers/composers/lyricists) & field-level merge
{
  const norm = normalizeJioSaavnMetadata({
    id: 'test_101',
    song: 'Vennilave Vennilave',
    album: 'Minsara Kanavu',
    year: '1997',
    more_info: {
      singers: 'Hariharan, Sadhana Sargam',
      music: 'A.R. Rahman',
      lyricist: 'Vairamuthu',
      artistMap: {
        primary_artists: [{ name: 'A.R. Rahman' }],
        artists: [
          { name: 'Prabhu Deva', role: 'starring' },
          { name: 'Kajol', role: 'actress' },
          { name: 'Hariharan', role: 'singer' },
          { name: 'Sadhana Sargam', role: 'singer' },
          { name: 'A.R. Rahman', role: 'music' },
          { name: 'Vairamuthu', role: 'lyricist' },
        ],
      },
    },
  });
  assert.equal(norm.movie, 'Minsara Kanavu');
  assert.equal(norm.singers, 'Hariharan, Sadhana Sargam');
  assert.equal(norm.composer, 'A.R. Rahman');
  assert.equal(norm.lyricist, 'Vairamuthu');
  assert.equal(norm.year, 1997);
  assert.ok(!norm.artist.includes('Prabhu Deva') && !norm.artist.includes('Kajol'), 'actors excluded from display artist');

  const compEntry = { title: 'Vennilave', album: 'Best of Hariharan', movie: null, image: 'https://img/comp.jpg', singers: 'Hariharan' };
  const origEntry = { title: 'Vennilave', album: 'Minsara Kanavu', movie: 'Minsara Kanavu', image: 'https://img/orig.jpg', composer: 'A.R. Rahman', lyricist: 'Vairamuthu', year: 1997 };
  const merged = mergeMetadataFieldByField(compEntry, origEntry, { confidence: 0.92 });
  assert.equal(merged.album, 'Minsara Kanavu');
  assert.equal(merged.movie, 'Minsara Kanavu');
  assert.equal(merged.image, 'https://img/orig.jpg');
  assert.equal(merged.composer, 'A.R. Rahman');
  // Low confidence must NOT overwrite
  assert.equal(mergeMetadataFieldByField(compEntry, origEntry, { confidence: 0.60 }).album, 'Best of Hariharan');
  console.log('✓ metadata-resolution: role separation and confidence-gated field merge verified');
}

// 6. Safe incremental DB & cache repair (dry-run vs apply)
{
  const cache = new LruCacheService(20, 600);
  cache.set('song_jiosaavn_bad1', { id: 'bad1', album: 'Best of 90s' });
  cache.set('song_jiosaavn_ok1', { id: 'ok1', album: 'Roja' });

  const dbRows = new Map([
    ['bad1', { id: 'bad1', title: 'Pudhu Vellai Mazhai', artist: 'Tamil Artist', album: 'Best of 90s', image: 'https://img/comp.jpg' }],
    ['ok1', { id: 'ok1', title: 'Chinna Chinna Aasai', artist: 'Minmini', album: 'Roja', image: 'https://img/roja.jpg' }],
  ]);
  const mockDb = {
    song: {
      update: async ({ where, data }) => {
        const cur = dbRows.get(where.id);
        dbRows.set(where.id, { ...cur, ...data });
      },
    },
  };
  const resolveFn = async (s) => (s.id === 'bad1'
    ? { album: 'Roja', movie: 'Roja', artist: 'Sujatha, Unni Menon', image: 'https://img/roja.jpg', confidence: 0.95 }
    : null);

  const dry = await repairSongMetadataBatch({ songs: [...dbRows.values()], resolveFn, db: mockDb, cache, dryRun: true });
  assert.equal(dry.candidates, 1);
  assert.equal(dry.updated, 0);
  assert.equal(dry.changes.length, 1);
  assert.equal(dbRows.get('bad1').album, 'Best of 90s', 'dry-run does not mutate DB');

  const applied = await repairSongMetadataBatch({ songs: [...dbRows.values()], resolveFn, db: mockDb, cache, dryRun: false });
  assert.equal(applied.updated, 1);
  assert.equal(dbRows.get('bad1').album, 'Roja');
  assert.equal(dbRows.get('bad1').artist, 'Sujatha, Unni Menon');
  assert.equal(cache.get('song_jiosaavn_bad1'), null, 'affected cache key invalidated');
  assert.notEqual(cache.get('song_jiosaavn_ok1'), null, 'unaffected cache key preserved');

  // Verify resolveOriginalMetadataForRepair resolves compilation song.id via catalog search & logs rejected reasons
  const compResolved = await resolveOriginalMetadataForRepair(
    { id: 'comp_s1', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Best of Harris Jayaraj', duration: 298 },
    {
      getSongFn: async () => ({ id: 'comp_s1', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Best of Harris Jayaraj', duration: 298 }),
      searchFn: async () => ({
        songs: [
          { id: 'orig_minnale', title: 'Vaseegara', artist: 'Bombay Jayashri', singers: 'Bombay Jayashri', composer: 'Harris Jayaraj', album: 'Minnale', image: 'https://img/minnale.jpg', duration: 298 },
        ],
      }),
    }
  );
  assert.equal(compResolved.album, 'Minnale');
  assert.ok(compResolved.confidence >= 0.85);

  const compOnly = await resolveOriginalMetadataForRepair(
    { id: 'comp_only', title: 'Rare Track', artist: 'Some Singer', album: 'Hits 2020', duration: 200 },
    {
      getSongFn: async () => ({ id: 'comp_only', title: 'Rare Track', artist: 'Some Singer', album: 'Hits 2020', duration: 200 }),
      searchFn: async () => ({ songs: [] }),
    }
  );
  assert.equal(compOnly.confidence, 0.60);
  assert.equal(compOnly.rejectionReason, 'compilation_only');

  const rejSummary = await repairSongMetadataBatch({
    songs: [{ id: 'comp_only', title: 'Rare Track', artist: 'Some Singer', album: 'Hits 2020', image: null }],
    resolveFn: async () => compOnly,
    dryRun: true,
  });
  assert.equal(rejSummary.skippedLowConfidence, 1);
  assert.equal(rejSummary.rejected[0].reason, 'compilation_only');
  assert.equal(rejSummary.rejected[0].confidence, 0.60);
  console.log('✓ metadata-resolution: safe incremental dry-run and apply DB/cache repair verified');
}

// 7. Diverse 12-track evaluation benchmark (Tamil 90s/00s/20s, Hindi, Telugu, Malayalam, Indie, Compilation vs Original)
{
  const evalSet = [
    { expected: 'o_roja', candidates: [{ id: 'c_roja', title: 'Chinna Chinna Aasai', artist: 'Minmini', album: '90s Hits', year: 2015, playCount: 9000 }, { id: 'o_roja', title: 'Chinna Chinna Aasai', artist: 'Minmini', album: 'Roja', year: 1992, playCount: 200 }] },
    { expected: 'o_alaipayuthey', candidates: [{ id: 'c_ala', title: 'Pachai Nirame', artist: 'Hariharan', album: 'Romantic Hits', year: 2019, playCount: 50000 }, { id: 'o_alaipayuthey', title: 'Pachai Nirame', artist: 'Hariharan', album: 'Alaipayuthey', year: 2000, playCount: 500 }] },
    { expected: 'o_kantara', candidates: [{ id: 'c_kan', title: 'Varaha Roopam', artist: 'Sai Vignesh', album: 'Top Hits 2022', year: 2023, playCount: 8000 }, { id: 'o_kantara', title: 'Varaha Roopam', artist: 'Sai Vignesh', album: 'Kantara', year: 2022, playCount: 300 }] },
    { expected: 'o_aashiqui', candidates: [{ id: 'c_ash', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Best of Arijit Singh', year: 2020, playCount: 40000 }, { id: 'o_aashiqui', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Aashiqui 2', year: 2013, playCount: 1000 }] },
    { expected: 'o_indie', candidates: [{ id: 'r_indie', title: 'Enjoy Enjaami (Remix)', artist: 'Dhee, Arivu', album: 'Party Hits', year: 2022, playCount: 15000 }, { id: 'o_indie', title: 'Enjoy Enjaami', artist: 'Dhee, Arivu', album: 'Enjoy Enjaami', year: 2021, playCount: 400 }] },
    { expected: 'o_premam', candidates: [{ id: 'c_pre', title: 'Malare', artist: 'Vijay Yesudas', album: 'Malayalam Evergreen Hits', year: 2021, playCount: 22000 }, { id: 'o_premam', title: 'Malare', artist: 'Vijay Yesudas', album: 'Premam', year: 2015, playCount: 900 }] },
    { expected: 'o_pushpa', candidates: [{ id: 'c_pus', title: 'Srivalli', artist: 'Sid Sriram', album: 'Superhits of Sid Sriram', year: 2023, playCount: 19000 }, { id: 'o_pushpa', title: 'Srivalli', artist: 'Sid Sriram', album: 'Pushpa', year: 2021, playCount: 600 }] },
    { expected: 'o_en', candidates: [{ id: 'r_en', title: 'Blinding Lights (Live)', artist: 'The Weeknd', album: 'Live Concert', year: 2021, playCount: 12000 }, { id: 'o_en', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', year: 2020, playCount: 1200 }] },
  ];

  const t0 = Date.now();
  let hits = 0;
  for (const row of evalSet) {
    if (pickBest(row.candidates).id === row.expected) hits += 1;
  }
  const ms = Date.now() - t0;
  assert.equal(hits, evalSet.length, `Expected all ${evalSet.length} diverse evaluation tracks to select original release`);
  console.log(`✓ metadata-resolution: ${hits}/${evalSet.length} diverse multi-language/indie/film tracks resolved to original release in ${ms}ms`);
}

process.exit(0);
