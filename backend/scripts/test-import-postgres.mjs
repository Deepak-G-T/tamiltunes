// Run against a fresh private Unix socket, never a configured DATABASE_URL.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import pg from 'pg';

const live = process.argv.includes('--live');
const dir = mkdtempSync('/tmp/tt-import-');
const data = dir + '/data';
const local = { host: dir, user: 'postgres', port: 5432, ssl: false };
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { stdio: 'inherit', ...options });

async function withDb(database, fn) {
  const client = new pg.Client({ ...local, database });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

let started = false;
try {
  run('initdb', [
    '-D',
    data,
    '-U',
    'postgres',
    '--locale=C',
    '-E',
    'UTF8',
    '--auth-local=trust',
    '--auth-host=reject',
  ]);
  run('pg_ctl', [
    '-D',
    data,
    '-l',
    dir + '/postgres.log',
    '-o',
    '-k ' + dir + " -h ''",
    '-w',
    'start',
  ]);
  started = true;
  const database = 'import_regression';
  await withDb('postgres', (c) => c.query('CREATE DATABASE import_regression'));
  await withDb(database, async (c) => {
    // Send each migration intact. SQL comments and functions can contain semicolons.
    const path = 'prisma/migrations';
    const migrations = readdirSync(path)
      .filter((name) => /^\d+_/.test(name))
      .sort();
    for (const name of migrations) {
      await c.query(readFileSync(path + '/' + name + '/migration.sql', 'utf8'));
    }
    console.log(
      'Applied %d migrations to isolated PostgreSQL',
      migrations.length
    );
  });

  const args = live
    ? ['scripts/verify-live-imports.mjs']
    : ['test/direct-import.test.js'];
  if (
    live &&
    process.env.HTTPS_PROXY &&
    process.allowedNodeEnvironmentFlags.has('--use-env-proxy')
  )
    args.unshift('--use-env-proxy');
  run(process.execPath, args, {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MUSIC_PROVIDER: 'mock',
      PRISMA_CLIENT_ENGINE_TYPE: 'client',
      TT_IMPORT_PG_SOCKET: dir,
      DATABASE_URL:
        'postgresql://postgres@localhost/import_regression?host=' + dir,
    },
  });

  // Verify persisted state through a separate connection after the app disconnects.
  if (!live)
    await withDb(database, async (c) => {
      const { rows } = await c.query(`
      SELECT link.position, link."playlistId"
      FROM playlist_songs link
      JOIN playlist_metadata m ON m."playlistId" = link."playlistId"
      CROSS JOIN LATERAL jsonb_array_elements(m.tracks) t
      WHERE t->>'sourceId' = 'track2' AND t->>'songId' = link."songId"
        AND link."songId" = 'recovered'
      ORDER BY link.position`);
      assert.deepEqual(
        rows.map((r) => r.position),
        [1, 7]
      );
      assert.notEqual(rows[0].playlistId, rows[1].playlistId);

      // F-13: Verify isolated manual-override fixture separately
      const ov = await c.query(`
      SELECT link.position, link."playlistId"
      FROM playlist_songs link
      JOIN playlist_metadata m ON m."playlistId" = link."playlistId"
      CROSS JOIN LATERAL jsonb_array_elements(m.tracks) t
      WHERE t->>'sourceId' = 'override_src_2' AND t->>'songId' = link."songId"
        AND link."songId" = 'override_target'
      ORDER BY link.position`);
      assert.deepEqual(
        ov.rows.map((r) => r.position),
        [1]
      );

      // F-12: Manually skipped track must not exist in playlist_metadata
      const skipped = await c.query(`
      SELECT 1 FROM playlist_metadata m
      CROSS JOIN LATERAL jsonb_array_elements(m.tracks) t
      WHERE t->>'sourceId' = 'override_src_skip'`);
      assert.equal(skipped.rows.length, 0);

      // F-11: Telugu conflicting song must never be auto-linked
      const f11 = await c.query(`SELECT 1 FROM playlist_songs WHERE "songId" = 'f11_telugu_conflict'`);
      assert.equal(f11.rows.length, 0);

      console.log(
        'Verified recovered source links [1, 7], isolated override [1], F-11, and F-12 in PostgreSQL.'
      );
    });
} finally {
  if (started) run('pg_ctl', ['-D', data, '-w', 'stop']);
  rmSync(dir, { recursive: true });
}
