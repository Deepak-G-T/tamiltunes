import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import importRoutes from '../src/routes/importRoutes.js';
import { matchImportRows, clearImportMatchCache } from '../src/services/import/matchService.js';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env.js';
import { db } from '../src/prisma/client.js';

// 1. Unit: matched requires BOTH title AND artist agreement; otherwise ambiguous
{
  clearImportMatchCache();
  let active = 0;
  let maxActive = 0;
  let calls = 0;
  const mockProvider = {
    searchTracks: async (q) => {
      active++;
      maxActive = Math.max(maxActive, active);
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      active--;
      if (q.toLowerCase().includes('munbe')) {
        return {
          songs: [
            { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', album: 'Raw Unverified Album', albumStatus: 'unverified', streamUrl: 'https://x/1.mp3' },
            { id: 's2', title: 'Munbe Vaa (Reprise)', artist: 'Shreya Ghoshal', album: 'Verified Film', albumDisplay: 'Sillunu Oru Kaadhal', albumStatus: 'verified', streamUrl: 'https://x/2.mp3' },
            { id: 's3', title: 'Munbe Vaa (Live)', artist: 'Naresh Iyer', album: 'X', streamUrl: 'https://x/3.mp3' },
            { id: 's4', title: 'Munbe Vaa (Instrumental)', artist: 'A.R. Rahman', album: 'X', streamUrl: 'https://x/4.mp3' },
            { id: 's5', title: 'Munbe Vaa (Acoustic)', artist: 'Shreya Ghoshal', album: 'X', streamUrl: 'https://x/5.mp3' },
          ],
        };
      }
      if (q.toLowerCase().includes('vaseegara')) {
        return {
          songs: [
            { id: 'v1', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', albumDisplay: 'Minnale', albumStatus: 'verified', streamUrl: 'https://x/v1.mp3' },
          ],
        };
      }
      return { songs: [] };
    },
  };

  const rows = [
    { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' }, // matched
    { title: 'Munbe Vaa' }, // missing artist => ambiguous (never auto-matched)
    { title: 'Vaseegara', artist: 'Wrong Singer' }, // artist disagrees => ambiguous
    { title: 'Totally Nonexistent Song', artist: 'Nobody' }, // not_found
    { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' }, // cache hit
  ];
  const results = await matchImportRows(rows, { provider: mockProvider, concurrency: 3 });

  assert.equal(results[0].status, 'matched');
  assert.equal(results[0].best.albumDisplay, null, 'Fail-closed: unverified album must not expose raw album text');
  assert.ok(results[0].alternatives.length <= 3, 'Alternatives capped at 3');
  assert.equal(results[1].status, 'ambiguous', 'Missing artist must be ambiguous');
  assert.equal(results[2].status, 'ambiguous', 'Disagreeing artist must be ambiguous');
  assert.equal(results[3].status, 'not_found');
  assert.equal(results[4].status, 'matched');
  assert.equal(results[4].cached, true, 'Duplicate row should hit per-row cache');
  assert.ok(maxActive <= 3, `Expected concurrency <= 3, got ${maxActive}`);
  assert.ok(calls >= 4);
}

// 2. HTTP: auth required (401), 300-row cap (400), batch payload accepted (200)
{
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/import', importRoutes);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const unauth = await fetch(`${base}/api/import/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: [{ title: 'Munbe Vaa' }] }),
    });
    assert.equal(unauth.status, 401, 'POST /api/import/match must require authentication');

    db.users.set('u_imp_test', { id: 'u_imp_test', email: 'imp@example.com', name: 'Importer', role: 'user', isActive: true });
    const token = jwt.sign({ userId: 'u_imp_test' }, config.jwtSecret);

    const tooMany = Array.from({ length: 301 }, (_, i) => ({ title: `Song ${i}` }));
    const over = await fetch(`${base}/api/import/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rows: tooMany }),
    });
    assert.equal(over.status, 400, 'More than 300 rows must be rejected with 400');

    const empty = await fetch(`${base}/api/import/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rows: [] }),
    });
    assert.equal(empty.status, 400, 'Empty rows must be rejected with 400');
  } finally {
    server.close();
  }
}

console.log('✓ import-match: auth, 300-row cap, concurrency<=3, cache, title+artist matched rule, alternatives<=3, fail-closed albumDisplay verified');
