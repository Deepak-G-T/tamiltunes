import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { initDb, db } from '../src/prisma/client.js';
import { generateToken } from '../src/controllers/authController.js';
import { resetMemoryReportStore } from '../src/services/songReports/store.js';

await initDb();

function request(server, method, path, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(data); } catch {}
          resolve({ status: res.statusCode, json, text: data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

resetMemoryReportStore();
db.songs.set('saavn_rep1', { id: 'saavn_rep1', title: 'Leo Title Track', artist: 'Anirudh Ravichander' });
db.songs.set('saavn_rep2', { id: 'saavn_rep2', title: 'Kaavaalaa', artist: 'Shilpa Rao' });

const prevAdmins = process.env.ADMIN_EMAILS;
process.env.ADMIN_EMAILS = 'admin@example.com';

const regularUser = { id: 'u_rep_1', email: 'user@example.com', name: 'Listener', role: 'user', isActive: true };
const adminUser = { id: 'u_rep_admin', email: 'admin@example.com', name: 'Admin', role: 'admin', isActive: true };
db.users.set(regularUser.id, regularUser);
db.users.set(adminUser.id, adminUser);

const userToken = generateToken(regularUser.id);
const adminToken = generateToken(adminUser.id);

const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});

try {
  // 1. Valid report submission with privacy-safe diagnostics
  const valid = await request(server, 'POST', '/api/songs/saavn_rep1/report', {
    token: userToken,
    body: {
      reason: 'wont_play',
      diagnostics: {
        sessionStartedAt: '2026-12-20T10:00:00.000Z',
        ip: '1.2.3.4',
        email: 'user@example.com',
        events: [
          { type: 'playback_started', offsetMs: 0 },
          { type: 'playback_failed', offsetMs: 1200, errorCategory: 'network', detail: 'https://aac.saavncdn.com/secret.mp4 failed for user@example.com' },
        ],
      },
    },
  });
  assert.equal(valid.status, 201);
  assert.equal(valid.json.success, true);
  assert.equal(valid.json.report.reason, 'wont_play');
  assert.equal(valid.json.report.status, 'pending');
  const reportId = valid.json.report.id;

  // 2. Duplicate spam prevention
  const dup = await request(server, 'POST', '/api/songs/saavn_rep1/report', {
    token: userToken,
    body: { reason: 'wont_play' },
  });
  assert.equal(dup.status, 409);

  // 3. Invalid song ID and unknown non-provider song ID
  const badId = await request(server, 'POST', '/api/songs/bad$id!/report', {
    token: userToken,
    body: { reason: 'wrong_song' },
  });
  assert.equal(badId.status, 400);

  const missingSong = await request(server, 'POST', '/api/songs/unknown_nonexistent_id/report', {
    token: userToken,
    body: { reason: 'wrong_song' },
  });
  assert.equal(missingSong.status, 404);

  // 4. Invalid reason
  const badReason = await request(server, 'POST', '/api/songs/saavn_rep1/report', {
    token: userToken,
    body: { reason: 'made_up_reason' },
  });
  assert.equal(badReason.status, 400);

  // 5. Invalid diagnostic payload
  const badDiag = await request(server, 'POST', '/api/songs/saavn_rep1/report', {
    token: userToken,
    body: {
      reason: 'bad_quality',
      diagnostics: { events: [{ type: 'steal_passwords', offsetMs: 10 }] },
    },
  });
  assert.equal(badDiag.status, 400);

  // 6. Oversized payload
  const big = await request(server, 'POST', '/api/songs/saavn_rep1/report', {
    token: userToken,
    body: {
      reason: 'bad_quality',
      diagnostics: {
        events: [{ type: 'playback_failed', offsetMs: 1, detail: 'x'.repeat(25000) }],
      },
    },
  });
  assert.equal(big.status, 413);

  // 7. Unauthorized admin access
  const unauthAdmin = await request(server, 'GET', '/api/admin/reports');
  assert.equal(unauthAdmin.status, 401);

  const nonAdmin = await request(server, 'GET', '/api/admin/reports', { token: userToken });
  assert.equal(nonAdmin.status, 403);

  // 8. Second valid report for filtering, pagination, and repeated-count verification
  const second = await request(server, 'POST', '/api/songs/saavn_rep2/report', {
    token: userToken,
    body: { reason: 'wrong_title_or_artist' },
  });
  assert.equal(second.status, 201);

  // 9. Authorized admin list, filter, detail, and status update
  const listAll = await request(server, 'GET', '/api/admin/reports?page=1&limit=1', { token: adminToken });
  assert.equal(listAll.status, 200);
  assert.equal(listAll.json.items.length, 1);
  assert.equal(listAll.json.total, 2);
  assert.equal(listAll.json.totalPages, 2);

  const filtered = await request(server, 'GET', '/api/admin/reports?reason=wont_play&search=Leo', { token: adminToken });
  assert.equal(filtered.status, 200);
  assert.equal(filtered.json.items.length, 1);
  const storedDiag = filtered.json.items[0].diagnostics;
  assert.equal(storedDiag.ip, undefined);
  assert.equal(storedDiag.email, undefined);
  assert.equal(storedDiag.events[1].detail.includes('saavncdn.com'), false);
  assert.equal(storedDiag.events[1].detail.includes('user@example.com'), false);

  const updated = await request(server, 'PATCH', `/api/admin/reports/${reportId}`, {
    token: adminToken,
    body: { status: 'resolved', adminNote: 'Fixed stream source' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.report.status, 'resolved');
  assert.equal(updated.json.report.adminNote, 'Fixed stream source');
  assert.ok(updated.json.report.resolvedAt);

  // 10. Rate limit enforcement (max 10 requests per 15 min per user/IP)
  let hit429 = false;
  for (let i = 0; i < 12; i += 1) {
    const r = await request(server, 'POST', `/api/songs/saavn_rl_${i}/report`, {
      token: userToken,
      body: { reason: 'wrong_song' },
    });
    if (r.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true, 'expected songReportLimiter to return 429');

  console.log('✓ song-reports: validation, privacy scrubbing, duplicate guard, rate limit, and admin RBAC verified');
} finally {
  if (prevAdmins === undefined) delete process.env.ADMIN_EMAILS;
  else process.env.ADMIN_EMAILS = prevAdmins;
  server.close();
}
