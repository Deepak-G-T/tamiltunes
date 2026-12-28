import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Ensure default ALLOWED_ORIGINS works even when CORS_ORIGIN is unset/empty
process.env.CORS_ORIGIN = '';

const { default: app, isOriginAllowed } = await import('../src/app.js');

test('isOriginAllowed allows Capacitor native origins by default when CORS_ORIGIN is empty', () => {
  assert.equal(isOriginAllowed('https://localhost'), true);
  assert.equal(isOriginAllowed('capacitor://localhost'), true);
  assert.equal(isOriginAllowed(undefined), true);
  assert.equal(isOriginAllowed('http://localhost'), false);
  assert.equal(isOriginAllowed('https://localhost:8443'), false);
  assert.equal(isOriginAllowed('https://evil.example'), false);
});

test('GET /api/health returns Access-Control-Allow-Origin for https://localhost', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { Origin: 'https://localhost' }
    });
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
