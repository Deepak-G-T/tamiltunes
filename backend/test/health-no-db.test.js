import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { createGatedServer } from '../src/startup.js';

function getJson(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port, path }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
    });
    req.on('error', reject);
  });
}

// Simulate a database that never resolves (sleeping/unreachable PostgreSQL)
const neverReady = new Promise(() => {});
const server = createGatedServer(app, neverReady, { waitMs: 100 });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

try {
  const { port } = server.address();
  const apiHealth = await getJson(port, '/api/health');
  assert.equal(apiHealth.status, 200);
  assert.equal(apiHealth.json.status, 'ok');
  assert.equal(typeof apiHealth.json.uptime, 'number');

  const rootHealth = await getJson(port, '/health');
  assert.equal(rootHealth.status, 200);
  assert.equal(rootHealth.json.status, 'ok');

  console.log('✓ health-no-db: /api/health and /health return 200 without touching PostgreSQL');
} finally {
  server.close();
}
