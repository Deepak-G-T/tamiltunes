// Invoked by test-import-postgres.mjs --live. No provider fixtures or fetch overrides.
import assert from 'node:assert/strict';
import pg from 'pg';
import { initDb, usingPostgres, closeDb, db } from '../src/prisma/client.js';
import {
  preview,
  confirm,
} from '../src/services/playlistImport/directImport.js';
import {
  resolveUrl,
  ImportError,
} from '../src/services/playlistImport/playlistUrlResolver.js';

const socket = process.env.TT_IMPORT_PG_SOCKET;
if (
  process.env.NODE_ENV !== 'test' ||
  !/^\/tmp\/tt-import-[a-zA-Z0-9]+$/.test(socket || '') ||
  process.env.DATABASE_URL !==
    'postgresql://postgres@localhost/import_regression?host=' + socket
)
  throw new Error('Use the isolated PostgreSQL runner.');
const sql = new pg.Client({
  host: socket,
  user: 'postgres',
  database: 'import_regression',
  port: 5432,
  ssl: false,
});
const sources = [
  [
    'spotify',
    process.env.SPOTIFY_PLAYLIST_URL ||
      'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
  ],
  [
    'youtube',
    process.env.YOUTUBE_MUSIC_PLAYLIST_URL ||
      'https://music.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
  ],
];
try {
  await sql.connect();
  await initDb();
  assert.ok(usingPostgres(), 'Memory fallback is forbidden');
  assert.equal(
    (await sql.query('SELECT count(*)::int AS n FROM users')).rows[0].n,
    0
  );
  const user = await db.user.create({
    data: { email: 'local-import@example.invalid', name: 'Local Import' },
  });
  for (const [provider, url] of sources) {
    let stage = 'URL validation';
    try {
      const source = resolveUrl(url);
      assert.ok(source.provider === provider && !source.single);
      stage = 'provider preview';
      const review = await preview(user.id, { url });
      assert.ok(review.tracks.length > 0);
      stage = 'confirmation';
      const result = await confirm(user.id, { previewId: review.previewId });
      assert.ok(result.added > 0);
      stage = 'repeat import';
      const repeat = await preview(user.id, { url });
      const again = await confirm(user.id, { previewId: repeat.previewId });
      assert.equal(again.added, 0);
      assert.equal(again.playlist.id, result.playlist.id);
      stage = 'SQL persistence';
      const { rows } = await sql.query(
        `SELECT count(*)::int AS total, count(DISTINCT t->>'sourceId')::int AS unique_ids,
     count(ps."songId")::int AS matched
     FROM playlist_metadata m CROSS JOIN LATERAL jsonb_array_elements(m.tracks) t
     LEFT JOIN playlist_songs ps ON ps."playlistId"=m."playlistId" AND ps."songId"=t->>'songId'
     WHERE m."playlistId"=$1 AND t->>'provider'=$2`,
        [result.playlist.id, provider]
      );
      assert.equal(rows[0].total, result.added);
      assert.equal(rows[0].unique_ids, result.added);
      assert.equal(rows[0].matched, result.matched);
      console.log(provider, 'live verification passed', {
        found: review.tracks.length,
        matched: result.matched,
        metadataOnly: result.unmatched,
        unavailable: result.unavailable,
        duplicates: result.duplicates,
        repeatAdded: again.added,
      });
    } catch (e) {
      process.exitCode = 1;
      console.error(
        provider,
        stage,
        e instanceof ImportError ? e.message : 'verification failed'
      );
    }
  }
} finally {
  await closeDb();
  await sql.end();
}
