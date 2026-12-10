import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import {
  validateImageUrl,
  isPrivateIp,
  decodeAndDownsample,
  getPaletteForImageUrl,
  clearPaletteCache,
} from '../src/services/theme/paletteService.js';
import { contrastRatio } from '../src/services/theme/paletteEngine.js';

function hexToRgb(hex) {
  const c = hex.replace('#', '');
  return [
    parseInt(c.slice(0, 2), 16),
    parseInt(c.slice(2, 4), 16),
    parseInt(c.slice(4, 6), 16),
  ];
}

function makePngBuffer(width, height, [r, g, b, a = 255]) {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data[i * 4] = r;
    png.data[i * 4 + 1] = g;
    png.data[i * 4 + 2] = b;
    png.data[i * 4 + 3] = a;
  }
  return PNG.sync.write(png);
}

test('validateImageUrl rejects non-https, non-allowlisted hosts, and credentials', () => {
  assert.throws(() => validateImageUrl('http://c.saavncdn.com/a.jpg'), /https/);
  assert.throws(() => validateImageUrl('https://evil.example.com/a.jpg'), /allow-listed/);
  assert.throws(() => validateImageUrl('https://user:pass@c.saavncdn.com/a.jpg'), /Credentials/);
  assert.throws(() => validateImageUrl('https://127.0.0.1/a.jpg'), /allow-listed/);
  const ok = validateImageUrl('https://c.saavncdn.com/123/test-500x500.jpg');
  assert.equal(ok.hostname, 'c.saavncdn.com');
});

test('isPrivateIp blocks loopback, link-local, RFC1918, and IPv6 private ranges', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('172.16.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('fe80::1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('getPaletteForImageUrl rejects DNS resolving to private IP or redirect to private host', async () => {
  clearPaletteCache();
  await assert.rejects(
    () =>
      getPaletteForImageUrl('https://c.saavncdn.com/a.png', {
        lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    /private IP/
  );

  await assert.rejects(
    () =>
      getPaletteForImageUrl('https://c.saavncdn.com/a.png', {
        lookupFn: async () => [{ address: '104.18.1.1', family: 4 }],
        fetchFn: async () => ({
          status: 302,
          headers: new Headers({ location: 'https://169.254.169.254/latest/meta-data' }),
        }),
      }),
    /allow-listed/
  );
});

test('getPaletteForImageUrl decodes PNG, generates AA palette, and caches results', async () => {
  clearPaletteCache();
  const pngBuf = makePngBuffer(64, 64, [230, 85, 35, 255]);
  let fetchCalls = 0;

  const opts = {
    lookupFn: async () => [{ address: '104.18.1.1', family: 4 }],
    fetchFn: async () => {
      fetchCalls += 1;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-length': String(pngBuf.length) }),
        arrayBuffer: async () => pngBuf,
      };
    },
  };

  const first = await getPaletteForImageUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg', opts);
  assert.equal(first.cached, false);
  assert.ok(first.palette.accent.startsWith('#'));
  assert.ok(contrastRatio(hexToRgb(first.palette.text), hexToRgb(first.palette.bg1)) >= 4.5);
  assert.ok(contrastRatio(hexToRgb(first.palette.accent), hexToRgb(first.palette.bg1)) >= 4.5);

  const second = await getPaletteForImageUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg', opts);
  assert.equal(second.cached, true);
  assert.equal(fetchCalls, 1);
});

test('decodeAndDownsample produces 48x48 RGBA buffer', () => {
  const pngBuf = makePngBuffer(100, 100, [40, 180, 220, 255]);
  const out = decodeAndDownsample(pngBuf);
  assert.equal(out.length, 48 * 48 * 4);
  assert.equal(out[0], 40);
  assert.equal(out[1], 180);
  assert.equal(out[2], 220);
});
