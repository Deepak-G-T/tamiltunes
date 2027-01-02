import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import app from '../src/app.js';
import { config } from '../src/config/env.js';
import {
  normalizeEntityName,
  collapseTransliteration,
  classifyAlbumMembership,
  sanitizeMovieInput,
} from '../src/modules/catalog/normalizer.js';
import {
  matchCanonicalSong,
  shouldPreferMetadata,
  buildAlbumTrackRelation,
} from '../src/modules/catalog/matcher.js';

test('normalizer handles Tanglish, From-cues, and compilation classification', () => {
  assert.equal(normalizeEntityName('Kaattumalli (From "Viduthalai")'), 'kaattumalli');
  assert.equal(collapseTransliteration('Kaathal'), collapseTransliteration('Kadal'));
  assert.equal(classifyAlbumMembership('This is Kaadhal'), 'compilation');
  assert.equal(classifyAlbumMembership('Viduthalai (Original Motion Picture Soundtrack)'), 'soundtrack');
  assert.equal(classifyAlbumMembership('Jailer'), 'original');
  assert.equal(classifyAlbumMembership(''), 'single');
});

test('sanitizeMovieInput preserves missing fields as null (never fabricates)', () => {
  const sparse = sanitizeMovieInput({ title: 'Test Movie' });
  assert.equal(sparse.title, 'Test Movie');
  assert.equal(sparse.releaseYear, null);
  assert.equal(sparse.datePrecision, null);
  assert.equal(sparse.posterUrl, null);
  assert.equal(sparse.synopsis, null);
  assert.equal(sparse.tmdbId, null);
});

test('matchCanonicalSong prioritizes provider ID -> verified ISRC -> exact title+artist -> alias', () => {
  const songs = [
    { id: 's1', title: 'Kaattumalli', artist: 'Ilaiyaraaja, Ananya Bhat', album: 'Viduthalai', movie: 'Viduthalai', duration: 306 },
    { id: 's2', title: 'Kaattumalli', artist: 'Ilaiyaraaja, Ananya Bhat', album: 'This is Kaadhal', duration: 306 },
  ];
  const mappings = [
    { songId: 's1', sourceId: 'jiosaavn', externalId: 'ext_1', isrc: 'INXYZ2300001', isVerified: true },
    { songId: 's2', sourceId: 'youtube', externalId: 'yt_unverified', isrc: 'INUNV9999999', isVerified: false },
  ];
  const aliases = [{ songId: 's1', normalizedAlias: 'kattumalli' }];

  assert.equal(
    matchCanonicalSong({ title: 'Any', sourceId: 'jiosaavn', externalId: 'ext_1' }, { songs, mappings }).reason,
    'exact_provider_id'
  );
  assert.equal(
    matchCanonicalSong({ title: 'Any', isrc: 'inxyz2300001' }, { songs, mappings }).reason,
    'exact_isrc'
  );
  // Unverified ISRC must not independently establish song identity.
  assert.equal(
    matchCanonicalSong({ title: 'Unrelated', isrc: 'INUNV9999999' }, { songs, mappings }).matchedSong,
    null
  );
  const exact = matchCanonicalSong({ title: 'Kaattumalli', artist: 'Ilaiyaraaja', duration: 306 }, { songs, mappings });
  assert.equal(exact.reason, 'exact_title_artist');
  assert.equal(exact.matchedSong.id, 's1', 'prefers non-compilation canonical song');

  const aliasHit = matchCanonicalSong({ title: 'Kattumalli', artist: 'Ilaiyaraaja', duration: 306 }, { songs, mappings, aliases });
  assert.equal(aliasHit.reason, 'alias_match');
  assert.ok(aliasHit.confidence < exact.confidence, 'alias confidence must stay below exact match');

  // Duration conflict blocks false merge
  assert.equal(
    matchCanonicalSong({ title: 'Kaattumalli', artist: 'Ilaiyaraaja', duration: 90 }, { songs, mappings }).matchedSong,
    null
  );
});

test('matchCanonicalSong blocks transliteration collisions, different artists, different movies, and ambiguous albums', () => {
  // 1. Transliteration collision (th/dh -> d) must NOT establish song identity
  const translitSongs = [
    { id: 's_kadal', title: 'Kadal', artist: 'A. R. Rahman', album: 'Kadal', movie: 'Kadal', duration: 240 },
  ];
  const translitRes = matchCanonicalSong(
    { title: 'Kaathal', artist: 'A. R. Rahman', duration: 240 },
    { songs: translitSongs }
  );
  assert.equal(translitRes.matchedSong, null);
  assert.equal(translitRes.reason, 'ambiguous_transliteration');
  assert.equal(translitRes.confidence, 0);
  assert.equal(translitRes.candidates?.length, 1);

  // 2. Different artists never match even with identical title & duration
  const diffArtistRes = matchCanonicalSong(
    { title: 'Kadal', artist: 'Anirudh Ravichander', duration: 240 },
    { songs: translitSongs }
  );
  assert.equal(diffArtistRes.matchedSong, null);
  assert.equal(diffArtistRes.reason, 'no_match');

  // 3. Different movies never match even with identical title, artist & duration
  const diffMovieRes = matchCanonicalSong(
    { title: 'Kadal', artist: 'A. R. Rahman', movie: 'Ponniyin Selvan', duration: 240 },
    { songs: translitSongs }
  );
  assert.equal(diffMovieRes.matchedSong, null);
  assert.equal(diffMovieRes.reason, 'no_match');

  // 4. Ambiguous non-compilation album matches never auto-merge
  const ambiguousAlbums = [
    { id: 's_a', title: 'Theme', artist: 'Anirudh Ravichander', album: 'Master', movie: 'Master', duration: 180 },
    { id: 's_b', title: 'Theme', artist: 'Anirudh Ravichander', album: 'Leo', movie: 'Leo', duration: 180 },
  ];
  const ambigRes = matchCanonicalSong(
    { title: 'Theme', artist: 'Anirudh Ravichander', duration: 180 },
    { songs: ambiguousAlbums }
  );
  assert.equal(ambigRes.matchedSong, null);
  assert.equal(ambigRes.reason, 'ambiguous_album_match');
  assert.equal(ambigRes.candidates?.length, 2);

  // 5. Conflicting non-compilation album on incoming vs single candidate does not auto-merge
  const conflictAlbumRes = matchCanonicalSong(
    { title: 'Kadal', artist: 'A. R. Rahman', album: 'Roja', duration: 240 },
    { songs: translitSongs }
  );
  assert.equal(conflictAlbumRes.matchedSong, null);
  assert.equal(conflictAlbumRes.reason, 'ambiguous_album_match');

  // 6. Duplicate verified ISRC mapped to two distinct songs does not auto-merge
  const dupIsrcRes = matchCanonicalSong(
    { title: 'Any', isrc: 'INDUP0000001' },
    {
      songs: ambiguousAlbums,
      mappings: [
        { songId: 's_a', sourceId: 'jiosaavn', externalId: 'a1', isrc: 'INDUP0000001', isVerified: true },
        { songId: 's_b', sourceId: 'itunes', externalId: 'b1', isrc: 'INDUP0000001', isVerified: true },
      ],
    }
  );
  assert.equal(dupIsrcRes.matchedSong, null);
  assert.equal(dupIsrcRes.reason, 'ambiguous_isrc');
  assert.equal(dupIsrcRes.candidates?.length, 2);
});

test('shouldPreferMetadata respects editorial precedence and confidence', () => {
  assert.equal(shouldPreferMetadata({ sourceId: 'editorial', isVerified: true, confidence: 1.0 }, { sourceId: 'jiosaavn', confidence: 1.0 }), false);
  assert.equal(shouldPreferMetadata({ sourceId: 'community', confidence: 0.9 }, { sourceId: 'editorial', confidence: 0.6 }), true);
  assert.equal(shouldPreferMetadata({ sourceId: 'community', confidence: 0.4 }, { sourceId: 'itunes', confidence: 0.9 }), true);
});

test('buildAlbumTrackRelation never marks compilations as primary movie albums', () => {
  const comp = buildAlbumTrackRelation({ albumId: 'a_comp', albumName: 'This is Kaadhal', songId: 's1', confidence: 0.95 });
  assert.equal(comp.membershipType, 'compilation');
  assert.equal(comp.isPrimary, false);

  const ost = buildAlbumTrackRelation({ albumId: 'a_vid', albumName: 'Viduthalai (Original Motion Picture Soundtrack)', songId: 's1', confidence: 0.95 });
  assert.equal(ost.membershipType, 'soundtrack');
  assert.equal(ost.isPrimary, true);
});

test('/api/v2/catalog and /api/v2/universe return canonical curated data cleanly', async () => {
  const origRequireLogin = config.requireLogin;
  config.requireLogin = false;
  const server = app.listen(5033);
  try {
    const searchRes = await fetch('http://127.0.0.1:5033/api/v2/catalog/search?q=jailer');
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.equal(searchJson.success, true);
    assert.ok(searchJson.data.albums.some((a) => a.id === 'album_jailer'));

    const albumRes = await fetch('http://127.0.0.1:5033/api/v2/catalog/albums/album_jailer');
    assert.equal(albumRes.status, 200);
    const albumJson = await albumRes.json();
    assert.equal(albumJson.data.isCompilation, false);
    assert.ok(albumJson.data.tracks.length >= 2);

    const uniRes = await fetch('http://127.0.0.1:5033/api/v2/universe/album/album_jailer');
    assert.equal(uniRes.status, 200);
    const uniJson = await uniRes.json();
    assert.equal(uniJson.data.root.type, 'album');
    assert.equal(uniJson.data.root.id, 'album_jailer');
    assert.ok(uniJson.data.edges.length >= 2);

    // Missing / valid / clamped / malformed query params on /catalog/movies and /catalog/search
    const moviesDefault = await fetch('http://127.0.0.1:5033/api/v2/catalog/movies');
    assert.equal(moviesDefault.status, 200);
    const moviesDefaultJson = await moviesDefault.json();
    assert.equal(moviesDefaultJson.success, true);
    assert.equal(moviesDefaultJson.meta.limit, 20);

    const moviesHighLimit = await fetch('http://127.0.0.1:5033/api/v2/catalog/movies?limit=999');
    assert.equal(moviesHighLimit.status, 200);
    assert.equal((await moviesHighLimit.json()).meta.limit, 50);

    const moviesNegLimit = await fetch('http://127.0.0.1:5033/api/v2/catalog/movies?limit=-5');
    assert.equal(moviesNegLimit.status, 200);
    assert.equal((await moviesNegLimit.json()).meta.limit, 1);

    const moviesZeroLimit = await fetch('http://127.0.0.1:5033/api/v2/catalog/movies?limit=0');
    assert.equal(moviesZeroLimit.status, 200);
    assert.equal((await moviesZeroLimit.json()).meta.limit, 1);

    const moviesValidYearDecade = await fetch('http://127.0.0.1:5033/api/v2/catalog/movies?year=2023&decade=2020&limit=10');
    assert.equal(moviesValidYearDecade.status, 200);
    assert.equal((await moviesValidYearDecade.json()).meta.limit, 10);

    for (const badQuery of [
      '/api/v2/catalog/movies?year=abc',
      '/api/v2/catalog/movies?year=-2023',
      '/api/v2/catalog/movies?year=99',
      '/api/v2/catalog/movies?year=1850',
      '/api/v2/catalog/movies?year=2999',
      '/api/v2/catalog/movies?year=2023&year=2024',
      '/api/v2/catalog/movies?decade=abc',
      '/api/v2/catalog/movies?decade=1995',
      '/api/v2/catalog/movies?decade=-1990',
      '/api/v2/catalog/movies?decade=1800',
      '/api/v2/catalog/movies?decade=2990',
      '/api/v2/catalog/movies?decade=1990&decade=2000',
      '/api/v2/catalog/movies?limit=abc',
      '/api/v2/catalog/movies?limit=12.5',
      '/api/v2/catalog/movies?limit=10&limit=20',
      '/api/v2/catalog/search?q=a&q=b',
      '/api/v2/catalog/search?q=jailer&limit=notanumber',
    ]) {
      const r = await fetch(`http://127.0.0.1:5033${badQuery}`);
      assert.equal(r.status, 400, `expected 400 for ${badQuery}`);
      const j = await r.json();
      assert.equal(j.success, false);
      assert.equal(j.code, 'VALIDATION_ERROR');
    }

    const badType = await fetch('http://127.0.0.1:5033/api/v2/universe/invalid/123');
    assert.equal(badType.status, 400);
  } finally {
    config.requireLogin = origRequireLogin;
    server.close();
  }
});

test('canonical catalogue migration verifies confdeltype and confupdtype and never drops/replaces mismatched FKs', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const sqlPath = path.resolve(__dirname, '../prisma/migrations/20270102000000_canonical_catalogue/migration.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  // Must remain strictly additive and never swallow duplicate_object or drop constraints
  assert.doesNotMatch(sql, /\bDROP\s+CONSTRAINT\b/i);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /EXCEPTION\s+WHEN\s+duplicate_object/i);

  // Must verify both confdeltype and confupdtype (CASCADE = 'c') and raise a descriptive exception
  assert.match(sql, /SELECT\s+c\.conname,\s*c\.confdeltype,\s*c\.confupdtype/i);
  assert.match(sql, /expected_upd_code\s+CONSTANT\s+"char"\s*:=\s*'c'/i);
  assert.match(sql, /WHEN\s+'CASCADE'\s+THEN\s+'c'/i);
  assert.match(sql, /WHEN\s+'SET NULL'\s+THEN\s+'n'/i);
  assert.match(sql, /existing_fk\.confdeltype\s*<>\s*expected_del_code\s+OR\s+existing_fk\.confupdtype\s*<>\s*expected_upd_code/i);
  assert.match(sql, /RAISE\s+EXCEPTION[\s\S]*Foreign key action mismatch/i);

  // Parse all VALUES rows from the FK verification block and validate expected actions
  const fkTupleRe = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  const fks = [];
  let m;
  while ((m = fkTupleRe.exec(sql)) !== null) {
    fks.push({
      srcTable: m[1],
      srcCol: m[2],
      refTable: m[3],
      refCol: m[4],
      constraintName: m[5],
      onDelete: m[6],
    });
  }
  assert.equal(fks.length, 22, 'expected all 22 canonical catalogue foreign keys');

  const delCode = { CASCADE: 'c', 'SET NULL': 'n', RESTRICT: 'r', 'NO ACTION': 'a', 'SET DEFAULT': 'd' };
  const checkExistingFk = (fk, existing) => {
    const expDel = delCode[fk.onDelete];
    const expUpd = 'c';
    if (!expDel) throw new Error(`Unsupported ON DELETE action: ${fk.onDelete}`);
    if (existing.confdeltype !== expDel || existing.confupdtype !== expUpd) {
      throw new Error(
        `Foreign key action mismatch on ${fk.srcTable} (${existing.conname}): expected confdeltype=${expDel} (${fk.onDelete}) / confupdtype=${expUpd} (CASCADE), found confdeltype=${existing.confdeltype} / confupdtype=${existing.confupdtype}`
      );
    }
    return true;
  };

  // Exact match passes idempotently
  for (const fk of fks) {
    assert.equal(checkExistingFk(fk, { conname: fk.constraintName, confdeltype: delCode[fk.onDelete], confupdtype: 'c' }), true);
  }

  // Wrong confdeltype fails loudly
  const movieSourceFk = fks.find((f) => f.constraintName === 'movies_source_id_fkey');
  assert.throws(
    () => checkExistingFk(movieSourceFk, { conname: 'legacy_movies_source_fk', confdeltype: 'c', confupdtype: 'c' }),
    /Foreign key action mismatch.*confdeltype=n \(SET NULL\).*found confdeltype=c/
  );

  // Wrong confupdtype fails loudly
  const albumTrackFk = fks.find((f) => f.constraintName === 'album_tracks_album_id_fkey');
  assert.throws(
    () => checkExistingFk(albumTrackFk, { conname: 'album_tracks_album_id_fkey', confdeltype: 'c', confupdtype: 'a' }),
    /Foreign key action mismatch.*confupdtype=c \(CASCADE\).*found confdeltype=c \/ confupdtype=a/
  );
});
