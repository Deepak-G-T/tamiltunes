import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import playlistRoutes from '../src/routes/playlistRoutes.js';
import { config } from '../src/config/env.js';
import { db } from '../src/prisma/client.js';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/api/playlists', playlistRoutes);

const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

try {
  // Seed two users and one playlist owned by A
  db.users.set('bulk_uA', { id: 'bulk_uA', email: 'bulka@example.com', name: 'Owner' });
  db.users.set('bulk_uB', { id: 'bulk_uB', email: 'bulkb@example.com', name: 'Other' });
  const tokenA = jwt.sign({ userId: 'bulk_uA' }, config.jwtSecret);
  const tokenB = jwt.sign({ userId: 'bulk_uB' }, config.jwtSecret);

  const created = await fetch(`${base}/api/playlists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ name: 'Bulk Test' }),
  });
  assert.equal(created.status, 201);
  const { playlist } = await created.json();

  // 1. Auth required (401)
  const unauth = await fetch(`${base}/api/playlists/${playlist.id}/songs/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ songs: [{ songId: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' }] }),
  });
  assert.equal(unauth.status, 401, 'Bulk add must require auth');

  // 2. Ownership enforced (403)
  const forbidden = await fetch(`${base}/api/playlists/${playlist.id}/songs/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
    body: JSON.stringify({ songs: [{ songId: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' }] }),
  });
  assert.equal(forbidden.status, 403, 'Bulk add must reject non-owner with 403');

  // 3. Max 300 cap enforced (400)
  const overCap = Array.from({ length: 301 }, (_, i) => ({ songId: `s_${i}`, title: `Song ${i}`, artist: 'Artist' }));
  const capRes = await fetch(`${base}/api/playlists/${playlist.id}/songs/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ songs: overCap }),
  });
  assert.equal(capRes.status, 400, 'Bulk add must reject >300 songs with 400');

  // 4. First bulk add: dedupes duplicate song group inside same batch
  const first = await fetch(`${base}/api/playlists/${playlist.id}/songs/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      songs: [
        { songId: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
        { songId: 's1_copy', title: 'Munbe Vaa (From "Sillunu Oru Kaadhal")', artist: 'Shreya Ghoshal' },
        { songId: 's2', title: 'Vaseegara', artist: 'Bombay Jayashri' },
      ],
    }),
  });
  assert.equal(first.status, 201);
  const firstJson = await first.json();
  assert.equal(firstJson.added, 2);
  assert.equal(firstJson.skipped, 1);

  // 5. Second bulk add: skips songs already in playlist by song group
  const second = await fetch(`${base}/api/playlists/${playlist.id}/songs/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      songs: [
        { songId: 's1_other_id', title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
        { songId: 's3', title: 'Rowdy Baby', artist: 'Dhanush' },
      ],
    }),
  });
  assert.equal(second.status, 201);
  const secondJson = await second.json();
  assert.equal(secondJson.added, 1);
  assert.equal(secondJson.skipped, 1);

  console.log('✓ playlist-bulk: auth (401), ownership (403), 300-cap (400), server-side song-group dedupe, { added, skipped } verified');
} finally {
  server.close();
}
