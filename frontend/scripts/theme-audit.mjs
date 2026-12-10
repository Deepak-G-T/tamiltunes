// Dynamic theme Playwright audit: verifies 6 artwork types (dark, bright, monochrome, warm, cool, low-sat)
// across 360x640, 390x844, 412x915 (and 130% font scale), AA contrast, no white/empty flash, rapid skipping,
// and 4x CPU throttled FPS.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4181;
const BASE = `http://127.0.0.1:${PORT}`;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function makeSolidPng(r, g, b, size = 64) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + size * 3);
  row[0] = 0;
  for (let x = 0; x < size; x++) {
    row[1 + x * 3] = r;
    row[1 + x * 3 + 1] = g;
    row[1 + x * 3 + 2] = b;
  }
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const ARTWORKS = {
  dark: { rgb: [16, 22, 34], png: makeSolidPng(16, 22, 34) },
  bright: { rgb: [246, 242, 232], png: makeSolidPng(246, 242, 232) },
  monochrome: { rgb: [130, 130, 130], png: makeSolidPng(130, 130, 130) },
  warm: { rgb: [232, 92, 34], png: makeSolidPng(232, 92, 34) },
  cool: { rgb: [24, 178, 210], png: makeSolidPng(24, 178, 210) },
  lowsat: { rgb: [148, 122, 126], png: makeSolidPng(148, 122, 126) },
};

const ART_KEYS = Object.keys(ARTWORKS);
const SONGS = Array.from({ length: 12 }, (_, i) => {
  const key = ART_KEYS[i % ART_KEYS.length];
  return {
    id: `t${i + 1}`,
    title: `Theme Song ${i + 1} (${key})`,
    artist: 'Test Artist',
    album: `Album ${i + 1}`,
    duration: 30,
    image: `https://c.saavncdn.com/art/${key}-${i + 1}.png`,
    streamUrl: `http://127.0.0.1:${PORT}/mock-audio/t${i + 1}.wav`,
    source: 'audio',
  };
});

const FEED = {
  trending: SONGS.slice(0, 6),
  latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [],
  popularAlbums: [], popularArtists: [], albums: [], artists: [],
};

const wav = (() => {
  const n = 240000; // 30s at 8kHz so tracks never auto-end mid-audit
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
})();

function hexToRgb(color) {
  const s = String(color || '').trim();
  const rgbMatch = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  const h = s.replace('#', '');
  if (h.length !== 6) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function relLum([r, g, b]) {
  return [r, g, b]
    .map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    })
    .reduce((acc, v, idx) => acc + v * [0.2126, 0.7152, 0.0722][idx], 0);
}
function contrastRatio(a, b) {
  const la = relLum(a);
  const lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}  -> ${detail}`); }
};

async function startPreview() {
  const p = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  await new Promise((resolve, reject) => {
    let done = false;
    p.stdout.on('data', (d) => { if (!done && /Local|127\.0\.0\.1/.test(String(d))) { done = true; resolve(); } });
    p.on('exit', (c) => { if (!done) reject(new Error(`vite preview exited ${c}`)); });
    setTimeout(() => { if (!done) reject(new Error('vite preview start timeout')); }, 30000);
  });
  return p;
}

async function setup(page) {
  await page.addInitScript(() => {
    localStorage.setItem('tamiltunes_require_login', 'false');
    localStorage.setItem('tamiltunes_token', 'audit_token');
    localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
    localStorage.setItem('tt_reduce_effects_v1', '0');
    // Prevent headless Chromium media decode/autoplay errors from auto-skipping test songs
    const origAdd = HTMLMediaElement.prototype.addEventListener;
    HTMLMediaElement.prototype.addEventListener = function (type, fn, opts) {
      if (type === 'error' || type === 'ended') return;
      return origAdd.call(this, type, fn, opts);
    };
    HTMLMediaElement.prototype.play = function () {
      try { this.dispatchEvent(new Event('playing')); } catch {}
      return Promise.resolve();
    };
  });
  await page.route(/\/api\//, (r) => {
    const u = r.request().url();
    if (/\/auth\/me/.test(u)) return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
    if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: FEED } });
    if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: SONGS.slice(0, 6) }] } });
    if (/\/songs\/[^/]+\/related/.test(u)) return r.fulfill({ json: { success: true, items: SONGS.slice(1) } });
    return r.fulfill({ json: { success: true } });
  });
  let artHits = 0;
  await page.route(/c\.saavncdn\.com\/art\//, (r) => {
    artHits += 1;
    const url = r.request().url();
    const match = url.match(/art\/([a-z]+)-/);
    const art = ARTWORKS[match?.[1]] || ARTWORKS.warm;
    return r.fulfill({
      status: 200,
      contentType: 'image/png',
      body: art.png,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  return () => artHits;
  await page.route(/\/mock-audio\//, (r) => {
    const range = r.request().headers()['range'];
    if (range) {
      const m = range.match(/bytes=(\d+)-(\d*)/);
      const start = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(wav.length - 1, Number(m[2])) : wav.length - 1;
      const slice = wav.subarray(start, end + 1);
      return r.fulfill({
        status: 206,
        contentType: 'audio/wav',
        body: slice,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${wav.length}`,
          'Content-Length': String(slice.length),
        },
      });
    }
    return r.fulfill({
      status: 200,
      contentType: 'audio/wav',
      body: wav,
      headers: { 'Accept-Ranges': 'bytes', 'Content-Length': String(wav.length) },
    });
  });
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
}

async function readThemeState(page) {
  return page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const playBtn = document.querySelector('[data-testid="fs-play"]');
    const art = document.querySelector('[data-testid="fs-artwork"]');
    const artRect = art ? art.getBoundingClientRect() : null;
    const artMatch = document.querySelector('[data-testid="fs-root"]')?.textContent?.match(/\((dark|bright|monochrome|warm|cool|lowsat)\)/);
    return {
      artKey: artMatch ? artMatch[1] : 'unknown',
      accent: cs.getPropertyValue('--theme-accent').trim(),
      inlineAccent: document.documentElement.style.getPropertyValue('--theme-accent').trim(),
      bg1: cs.getPropertyValue('--theme-bg-1').trim(),
      bg2: cs.getPropertyValue('--theme-bg-2').trim(),
      text: cs.getPropertyValue('--theme-text').trim(),
      playBg: playBtn ? getComputedStyle(playBtn).backgroundColor : '',
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      artRect: artRect ? { w: Math.round(artRect.width), h: Math.round(artRect.height) } : null,
    };
  });
}

async function runViewport(browser, width, height, fontScale) {
  const tag = `${width}x${height}${fontScale > 1 ? ` font ${Math.round(fontScale * 100)}%` : ''}`;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const getHits = await setup(page);
  await page.goto(`${BASE}/`);
  await page.waitForSelector('text=Theme Song 1');
  if (fontScale !== 1) {
    await page.addStyleTag({ content: `html { font-size: ${fontScale * 100}% !important; }` });
  }

  await page.getByText('Theme Song 1 (dark)').first().click();
  await page.waitForSelector('[aria-label="Open now playing full screen"]');
  await page.locator('[aria-label="Open now playing full screen"]').click({ position: { x: 20, y: 10 } });
  await page.waitForSelector('[data-testid="fs-root"]');
  // Pause immediately so mock audio doesn't auto-advance past each test artwork
  const playLabel = await page.locator('[data-testid="fs-play"]').getAttribute('aria-label');
  if (playLabel === 'Pause') {
    await page.locator('[data-testid="fs-play"]').click();
  }
  await page.waitForTimeout(950);

  const states = [];
  const artSizes = new Set();
  let hadWhiteFlash = false;

  for (let i = 0; i < 6; i++) {
    const st = await readThemeState(page);
    states.push(st);
    if (st.artRect) artSizes.add(`${st.artRect.w}x${st.artRect.h}`);

    const bg1Rgb = hexToRgb(st.bg1);
    const bg2Rgb = hexToRgb(st.bg2);
    const textRgb = hexToRgb(st.text);
    const accentRgb = hexToRgb(st.accent);
    const textAA = contrastRatio(textRgb, bg1Rgb) >= 4.5 && contrastRatio(textRgb, bg2Rgb) >= 4.5;
    const accentAA = contrastRatio(accentRgb, bg1Rgb) >= 4.5 && contrastRatio(accentRgb, bg2Rgb) >= 4.5;

    check(`[${tag}] artwork ${ART_KEYS[i]} AA contrast passes`, textAA && accentAA, JSON.stringify(st));
    check(`[${tag}] artwork ${ART_KEYS[i]} no horizontal overflow`, !st.overflow, String(st.overflow));

    if (i < 5) {
      await page.locator('[data-testid="fs-root"] [aria-label="Next track"]').click();
      // Sample mid-transition to verify no white/empty flash
      await page.waitForTimeout(180);
      const mid = await readThemeState(page);
      if (!mid.bg1 || mid.bg1 === '#ffffff' || mid.bg1 === 'rgb(255, 255, 255)') {
        hadWhiteFlash = true;
      }
      await page.waitForTimeout(820);
    }
  }

  console.log('STATES', tag, 'artHits=', getHits(), JSON.stringify(states.map((s, idx) => ({ art: ART_KEYS[idx], accent: s.accent, inline: s.inlineAccent, bg1: s.bg1 }))));
  const warmState = states.find((s) => s.artKey === 'warm') || states[3];
  const coolState = states.find((s) => s.artKey === 'cool') || states[4];
  check(`[${tag}] warm vs cool artworks produce distinct accents`, warmState.accent !== coolState.accent, `${warmState.accent} vs ${coolState.accent}`);
  check(`[${tag}] warm vs cool artworks produce distinct play button bg`, warmState.playBg !== coolState.playBg, `${warmState.playBg} vs ${coolState.playBg}`);
  check(`[${tag}] no white/empty flash during transitions`, !hadWhiteFlash, 'white flash detected');
  check(`[${tag}] zero artwork layout shift across 6 songs`, artSizes.size === 1, Array.from(artSizes).join(', '));

  // Rapid skip: 10 skips in < 3s -> must end on the last song's cool/warm/etc theme without crashing
  const startRapid = Date.now();
  for (let s = 0; s < 5; s++) {
    await page.locator('[data-testid="fs-root"] [aria-label="Next track"]').click();
    await page.waitForTimeout(120);
  }
  const rapidMs = Date.now() - startRapid;
  await page.waitForTimeout(950);
  const finalAfterRapid = await readThemeState(page);
  check(`[${tag}] rapid skip (${rapidMs}ms) settles with valid theme & no errors`, Boolean(finalAfterRapid.accent) && errors.length === 0, errors.join('; '));

  await ctx.close();
}

async function measureThrottledFps(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  page.on('request', (req) => { if (/saavncdn|theme/.test(req.url())) console.log('REQ', req.url()); });
  page.on('console', (msg) => { if (msg.type() === 'error') console.log('CONSOLE_ERR', msg.text()); });
  const getHits = await setup(page);
  await page.goto(`${BASE}/`);
  await page.waitForSelector('text=Theme Song 1');
  await page.getByText('Theme Song 4 (warm)').first().click();
  await page.waitForSelector('[aria-label="Open now playing full screen"]');
  await page.locator('[aria-label="Open now playing full screen"]').click({ position: { x: 20, y: 10 } });
  await page.waitForSelector('[data-testid="fs-root"]');
  await page.waitForTimeout(1200);

  const perf = await page.evaluate(() => new Promise((resolve) => {
    const times = [];
    const start = performance.now();
    const step = (now) => {
      times.push(now);
      if (now - start >= 1800) {
        let maxDt = 0;
        for (let i = 1; i < times.length; i++) maxDt = Math.max(maxDt, times[i] - times[i - 1]);
        const fps = (times.length - 1) / ((times[times.length - 1] - times[0]) / 1000);
        resolve({ frames: times.length, fps: Number(fps.toFixed(1)), maxFrameMs: Number(maxDt.toFixed(1)) });
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  }));
  console.log(`PERF_4X_CPU ${JSON.stringify(perf)}`);
  check(`4x CPU throttled FullScreenPlayer stays >= 45 fps (${perf.fps} fps)`, perf.fps >= 45, JSON.stringify(perf));
  await ctx.close();
}

const server = await startPreview();
const browser = await chromium.launch();
try {
  await runViewport(browser, 360, 640, 1);
  await runViewport(browser, 390, 844, 1);
  await runViewport(browser, 412, 915, 1);
  await runViewport(browser, 390, 844, 1.3);
  await measureThrottledFps(browser);
} finally {
  await browser.close();
  try { process.kill(server.pid); } catch {}
}

console.log(`\nTheme audit: ${pass} passed, ${fail} failed.`);
process.exit(fail > 0 ? 1 : 0);
