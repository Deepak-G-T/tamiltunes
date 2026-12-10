import dns from 'node:dns/promises';
import net from 'node:net';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import {
  EXTRACT_SIZE,
  extractDominantColors,
  generatePaletteFromSwatches,
} from './paletteEngine.js';

export const ALLOWED_IMAGE_HOSTS = new Set([
  'c.saavncdn.com',
  'c.sop.saavncdn.com',
  'pli.saavncdn.com',
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'img.youtube.com',
  'lh3.googleusercontent.com',
  'yt3.ggpht.com',
  'is1-ssl.mzstatic.com',
]);

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const FETCH_TIMEOUT_MS = 4000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

const paletteCache = new Map();

export function isPrivateIp(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export function validateImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw Object.assign(new Error('Missing img query parameter'), { status: 400 });
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error('Invalid image URL'), { status: 400 });
  }
  if (parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Only https image URLs are allowed'), { status: 400 });
  }
  if (parsed.username || parsed.password) {
    throw Object.assign(new Error('Credentials in URL are not allowed'), { status: 400 });
  }
  if (parsed.port && parsed.port !== '443') {
    throw Object.assign(new Error('Custom ports are not allowed'), { status: 400 });
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_IMAGE_HOSTS.has(host)) {
    throw Object.assign(new Error('Image host is not allow-listed'), { status: 403 });
  }
  if (net.isIP(host)) {
    throw Object.assign(new Error('Direct IP URLs are not allowed'), { status: 403 });
  }
  return parsed;
}

async function assertPublicHost(hostname, lookupFn = dns.lookup) {
  const records = await lookupFn(hostname, { all: true });
  if (!records || records.length === 0) {
    throw Object.assign(new Error('Unable to resolve image host'), { status: 502 });
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw Object.assign(new Error('Blocked private IP target'), { status: 403 });
    }
  }
}

async function readLimitedBytes(response, maxBytes = MAX_IMAGE_BYTES) {
  const contentLen = Number(response.headers?.get?.('content-length') || 0);
  if (contentLen > maxBytes) {
    throw Object.assign(new Error('Image exceeds size limit'), { status: 413 });
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) {
      throw Object.assign(new Error('Image exceeds size limit'), { status: 413 });
    }
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw Object.assign(new Error('Image exceeds size limit'), { status: 413 });
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export function decodeAndDownsample(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) {
    throw Object.assign(new Error('Empty or invalid image buffer'), { status: 422 });
  }
  let width = 0;
  let height = 0;
  let data = null;

  // PNG magic: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    const decoded = PNG.sync.read(buffer);
    width = decoded.width;
    height = decoded.height;
    data = decoded.data;
  } else if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    // JPEG magic: FF D8
    const decoded = jpeg.decode(buffer, { useTArray: true, maxMemoryUsageInMB: 64 });
    width = decoded.width;
    height = decoded.height;
    data = decoded.data;
  } else {
    throw Object.assign(new Error('Unsupported image format (PNG/JPEG only)'), { status: 415 });
  }

  if (!width || !height || !data) {
    throw Object.assign(new Error('Failed to decode image pixels'), { status: 422 });
  }

  const out = new Uint8ClampedArray(EXTRACT_SIZE * EXTRACT_SIZE * 4);
  for (let y = 0; y < EXTRACT_SIZE; y++) {
    const sy = Math.min(height - 1, Math.floor((y * height) / EXTRACT_SIZE));
    for (let x = 0; x < EXTRACT_SIZE; x++) {
      const sx = Math.min(width - 1, Math.floor((x * width) / EXTRACT_SIZE));
      const srcIdx = (sy * width + sx) * 4;
      const dstIdx = (y * EXTRACT_SIZE + x) * 4;
      out[dstIdx] = data[srcIdx];
      out[dstIdx + 1] = data[srcIdx + 1];
      out[dstIdx + 2] = data[srcIdx + 2];
      out[dstIdx + 3] = data[srcIdx + 3];
    }
  }
  return out;
}

export async function getPaletteForImageUrl(
  rawUrl,
  { fetchFn = fetch, lookupFn = dns.lookup, bypassCache = false } = {}
) {
  const initialUrl = validateImageUrl(rawUrl);
  const cacheKey = initialUrl.toString();

  if (!bypassCache && paletteCache.has(cacheKey)) {
    const hit = paletteCache.get(cacheKey);
    if (Date.now() - hit.ts < CACHE_TTL_MS) {
      return { palette: hit.palette, cached: true };
    }
    paletteCache.delete(cacheKey);
  }

  let currentUrl = initialUrl;
  let response = null;

  for (let hops = 0; hops < 3; hops++) {
    await assertPublicHost(currentUrl.hostname, lookupFn);
    response = await fetchFn(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: 'image/png,image/jpeg,image/*;q=0.8' },
    });

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers?.get?.('location');
      if (!loc) {
        throw Object.assign(new Error('Invalid redirect without location'), { status: 502 });
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = validateImageUrl(nextUrl);
      continue;
    }
    break;
  }

  if (!response || !response.ok) {
    throw Object.assign(new Error(`Upstream image fetch failed (${response?.status || 'network'})`), {
      status: 502,
    });
  }

  const bytes = await readLimitedBytes(response, MAX_IMAGE_BYTES);
  const rgba48 = decodeAndDownsample(bytes);
  const swatches = extractDominantColors(rgba48, 6);
  const palette = generatePaletteFromSwatches(swatches);

  if (paletteCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = paletteCache.keys().next().value;
    paletteCache.delete(oldest);
  }
  paletteCache.set(cacheKey, { palette, ts: Date.now() });

  return { palette, cached: false };
}

export function clearPaletteCache() {
  paletteCache.clear();
}
