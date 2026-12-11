// Now Playing Styles Playwright audit:
// Tests Vinyl Stage (default), Cassette Deck, and Classic across:
// - Desktop: 1280x720, 1920x1080
// - Mobile: 360x640, 390x844, 412x915, 390x844 @130% font scale
// - Record spin (playing vs paused), seek via mouse/keyboard, tonearm progress angle,
//   cassette tape reel shift, rapid skip, prefers-reduced-motion static render,
//   and 4x CPU throttled FPS comparison (Vinyl vs Cassette vs Classic).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4183;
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
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + size * 3);
  row[0] = 0;
  for (let x = 0; x < size; x++) {
    row[1 + x * 3] = r;
    row[1 + x * 3 + 1] = g;
    row[1 + x * 3 + 2] = b;
  }
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const ART_WARM = makeSolidPng(230, 92, 34);
const ART_COOL = makeSolidPng(28, 176, 212);

const SONGS = Array.from({ length: 8 }, (_, i) => ({
  id: `s${i + 1}`,
  title: `Stage Track ${i + 1}`,
  artist: 'Anirudh Ravichander, Sid Sriram',
  album: `Stage Album ${i + 1}`,
  duration: 180,
  image: `https://c.saavncdn.com/stage/${i % 2 === 0 ? 'warm' : 'cool'}-${i + 1}.png`,
  streamUrl: `https://aac.saavncdn.com/s${i + 1}.mp4`,
  source: 'audio',
}));

const FEED = {
  trending: SONGS.slice(0, 6),
  latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [],
  popularAlbums: [], popularArtists: [], albums: [], artists: [],
};

function parseColor(color) {
  const s = String(color || '').trim();
  const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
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
    .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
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

async function setup(page, { style = 'vinyl', reduceEffects = '0' } = {}) {
  await page.addInitScript(({ st, re }) => {
    localStorage.setItem('tamiltunes_require_login', 'false');
    localStorage.setItem('tamiltunes_token', 'audit_token');
    localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
    localStorage.setItem('tt_player_style_v2', st);
    localStorage.setItem('tt_reduce_effects_v1', re);

    // Keep mock audio cleanly playable without decode errors or auto-skip
    const origAdd = HTMLMediaElement.prototype.addEventListener;
    HTMLMediaElement.prototype.addEventListener = function (type, fn, opts) {
      if (type === 'error' || type === 'ended') return;
      return origAdd.call(this, type, fn, opts);
    };
    let fakeTime = 0;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      configurable: true,
      get() { return fakeTime; },
      set(v) {
        fakeTime = Number(v) || 0;
        try { this.dispatchEvent(new Event('timeupdate')); } catch {}
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'duration', {
      configurable: true,
      get() { return 180; },
    });
    HTMLMediaElement.prototype.play = function () {
      try {
        this.dispatchEvent(new Event('loadedmetadata'));
        this.dispatchEvent(new Event('playing'));
      } catch {}
      return Promise.resolve();
    };
  }, { st: style, re: reduceEffects });

  await page.route(/\/api\//, (r) => {
    const u = r.request().url();
    if (/\/auth\/me/.test(u)) return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
    if (/\/me\/taste/.test(u)) return r.fulfill({ json: { success: true, taste: { artists: [], composers: [], eras: [], languages: ['tamil'], playerStyle: style, skipped: false } } });
    if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: FEED } });
    if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: SONGS.slice(0, 6) }] } });
    if (/\/songs\/[^/]+\/related/.test(u)) return r.fulfill({ json: { success: true, items: SONGS.slice(1) } });
    return r.fulfill({ json: { success: true } });
  });
  await page.route(/c\.saavncdn\.com\/stage\//, (r) => {
    const isWarm = r.request().url().includes('warm');
    return r.fulfill({
      status: 200,
      contentType: 'image/png',
      body: isWarm ? ART_WARM : ART_COOL,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
}

async function openPlayer(page, isMobile) {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('text=Stage Track 1');
  await page.getByText('Stage Track 1').first().click();
  if (isMobile) {
    await page.waitForSelector('[aria-label="Open now playing full screen"]');
    await page.locator('[aria-label="Open now playing full screen"]').click({ position: { x: 20, y: 10 } });
  } else {
    await page.waitForSelector('[title="Full screen view"]');
    await page.locator('[title="Full screen view"]').click();
  }
  await page.waitForSelector('[data-testid="fs-root"]');
  await page.waitForTimeout(850);
}

async function auditViewport(browser, { width, height, isMobile, fontScale = 1 }) {
  const tag = `${width}x${height}${fontScale > 1 ? ` font ${Math.round(fontScale * 100)}%` : ''}`;
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    isMobile,
    hasTouch: isMobile,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page, { style: 'vinyl', reduceEffects: '0' });
  await openPlayer(page, isMobile);
  if (fontScale !== 1) {
    await page.addStyleTag({ content: `html { font-size: ${fontScale * 100}% !important; }` });
    await page.waitForTimeout(150);
  }

  // 1. Vinyl stage visible, no horizontal overflow, AA contrast
  const info = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const stage = document.querySelector('[data-testid="fs-stage-layout"]');
    const art = document.querySelector('[data-testid="fs-artwork"]');
    const play = document.querySelector('[data-testid="fs-play"]');
    const slider = document.querySelector('[data-testid="fs-bottom"] input[title="Seek playback"]');
    const timeEl = document.querySelector('[data-testid="progress-current"]');
    return {
      style: stage?.getAttribute('data-player-style'),
      hasVinylStage: Boolean(document.querySelector('[data-testid="vinyl-stage"]')),
      hasTonearm: Boolean(document.querySelector('[data-testid="vinyl-tonearm"]')),
      stageW: stage ? Math.round(stage.getBoundingClientRect().width) : 0,
      artRect: art ? art.getBoundingClientRect() : null,
      playRect: play ? play.getBoundingClientRect() : null,
      sliderPresent: Boolean(slider),
      timeFontSize: timeEl ? parseFloat(getComputedStyle(timeEl).fontSize) : 0,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      accent: cs.getPropertyValue('--theme-accent').trim(),
      bg1: cs.getPropertyValue('--theme-bg-1').trim(),
      text: cs.getPropertyValue('--theme-text').trim(),
    };
  });

  check(`[${tag}] Vinyl Stage is active by default`, info.style === 'vinyl' && info.hasVinylStage && info.hasTonearm, JSON.stringify(info));
  check(`[${tag}] no horizontal overflow`, !info.overflow, String(info.overflow));
  check(`[${tag}] seek slider visible & time labels >= 14px (${info.timeFontSize}px)`, info.sliderPresent && info.timeFontSize >= 14, String(info.timeFontSize));
  if (!isMobile) {
    check(`[${tag}] desktop stage uses full width (${info.stageW} >= ${Math.round(width * 0.72)})`, info.stageW >= width * 0.72, `${info.stageW} of ${width}`);
  }
  const aaOk = contrastRatio(parseColor(info.text), parseColor(info.bg1)) >= 4.5 && contrastRatio(parseColor(info.accent), parseColor(info.bg1)) >= 4.5;
  check(`[${tag}] WCAG AA contrast passes`, aaOk, `${info.text} / ${info.accent} on ${info.bg1}`);

  // 2. Spin while playing -> pauses cleanly
  const rot1 = await page.locator('[data-testid="vinyl"]').evaluate((el) => el.style.transform);
  await page.waitForTimeout(260);
  const rot2 = await page.locator('[data-testid="vinyl"]').evaluate((el) => el.style.transform);
  check(`[${tag}] record spins while playing`, rot1 !== rot2, `${rot1} -> ${rot2}`);

  await page.locator('[data-testid="fs-play"]').click();
  await page.waitForTimeout(1000); // allow smooth deceleration to settle
  const rotPaused1 = await page.locator('[data-testid="vinyl"]').evaluate((el) => el.style.transform);
  await page.waitForTimeout(240);
  const rotPaused2 = await page.locator('[data-testid="vinyl"]').evaluate((el) => el.style.transform);
  check(`[${tag}] record stops spinning when paused`, rotPaused1 === rotPaused2, `${rotPaused1} -> ${rotPaused2}`);
  // Resume
  await page.locator('[data-testid="fs-play"]').click();

  // 3. Tonearm follows seek (keyboard + slider)
  const armStart = Number(await page.locator('[data-testid="vinyl-tonearm"]').getAttribute('data-arm-angle'));
  const slider = page.locator('[data-testid="fs-bottom"] input[title="Seek playback"]');
  await slider.focus();
  await slider.evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, '120');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(150);
  const armAfterSeek = Number(await page.locator('[data-testid="vinyl-tonearm"]').getAttribute('data-arm-angle'));
  check(`[${tag}] tonearm angle advances with progress (${armStart} -> ${armAfterSeek})`, armAfterSeek > armStart, `${armStart} -> ${armAfterSeek}`);

  // Keyboard ArrowRight on slider
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  const valAfterKey = Number(await slider.inputValue());
  check(`[${tag}] keyboard ArrowRight adjusts seek slider (${valAfterKey})`, valAfterKey >= 120, String(valAfterKey));

  // 4. Switch to Cassette Deck via ... -> Player style sheet
  await page.locator('[aria-label="More actions for this song"]').click();
  await page.waitForSelector('text=Player style');
  await page.getByText('Player style').click();
  await page.waitForSelector('[data-testid="player-style-sheet"]');
  await page.locator('[data-testid="sheet-style-cassette"]').click();
  await page.waitForSelector('[data-testid="cassette-deck"]');
  const leftFill = Number(await page.locator('[data-testid="cassette-reel-left"]').getAttribute('data-tape-fill'));
  const rightFill = Number(await page.locator('[data-testid="cassette-reel-right"]').getAttribute('data-tape-fill'));
  check(`[${tag}] Cassette Deck renders & take-up reel reflects progress`, rightFill > leftFill, `left=${leftFill} right=${rightFill}`);

  // Switch back to Classic briefly
  await page.locator('[aria-label="More actions for this song"]').click();
  await page.getByText('Player style').click();
  await page.locator('[data-testid="sheet-style-classic"]').click();
  const classicStyle = await page.locator('[data-testid="fs-stage-layout"]').getAttribute('data-player-style');
  check(`[${tag}] Classic style selectable`, classicStyle === 'classic', classicStyle);

  // Switch back to Vinyl and test rapid skip
  await page.locator('[aria-label="More actions for this song"]').click();
  await page.getByText('Player style').click();
  await page.locator('[data-testid="sheet-style-vinyl"]').click();
  for (let s = 0; s < 5; s++) {
    await page.locator('[data-testid="fs-root"] [aria-label="Next track"]').click();
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(800);
  check(`[${tag}] rapid skip completes with zero page errors`, errors.length === 0, errors.join('; '));

  await ctx.close();
}

async function auditReducedMotion(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('tamiltunes_require_login', 'false');
    localStorage.setItem('tamiltunes_token', 'audit_token');
    localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
    localStorage.setItem('tt_player_style_v2', 'vinyl');
    // Note: do NOT set tt_reduce_effects_v1 so auto-detection from prefers-reduced-motion runs!
  });
  await page.route(/\/api\//, (r) => {
    const u = r.request().url();
    if (/\/auth\/me/.test(u)) return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
    if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: FEED } });
    if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: SONGS.slice(0, 6) }] } });
    if (/\/songs\/[^/]+\/related/.test(u)) return r.fulfill({ json: { success: true, items: SONGS.slice(1) } });
    return r.fulfill({ json: { success: true } });
  });
  await page.route(/c\.saavncdn\.com\/stage\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: ART_WARM, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.goto(`${BASE}/`);
  await page.waitForSelector('text=Stage Track 1');
  await page.getByText('Stage Track 1').first().click();
  await page.waitForSelector('[aria-label="Open now playing full screen"]');
  await page.locator('[aria-label="Open now playing full screen"]').click({ position: { x: 20, y: 10 } });
  await page.waitForSelector('[data-testid="vinyl"]');
  const spinning = await page.locator('[data-testid="vinyl"]').getAttribute('data-spinning');
  const reducedAttr = await page.evaluate(() => document.documentElement.getAttribute('data-reduce-effects'));
  check('prefers-reduced-motion renders statically (no spin)', spinning === 'false' && reducedAttr === 'true', `spinning=${spinning}, attr=${reducedAttr}`);
  await ctx.close();
}

async function measureStyleFps(browser, style) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await setup(page, { style, reduceEffects: '0' });
  await openPlayer(page, true);
  await page.waitForTimeout(500);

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
  console.log(`PERF_4X_${style.toUpperCase()} ${JSON.stringify(perf)}`);
  check(`4x CPU throttled ${style} stays >= 45 fps (${perf.fps} fps)`, perf.fps >= 45, JSON.stringify(perf));
  await ctx.close();
}

const server = await startPreview();
const browser = await chromium.launch();
try {
  await auditViewport(browser, { width: 1280, height: 720, isMobile: false });
  await auditViewport(browser, { width: 1920, height: 1080, isMobile: false });
  await auditViewport(browser, { width: 360, height: 640, isMobile: true });
  await auditViewport(browser, { width: 390, height: 844, isMobile: true });
  await auditViewport(browser, { width: 412, height: 915, isMobile: true });
  await auditViewport(browser, { width: 390, height: 844, isMobile: true, fontScale: 1.3 });
  await auditReducedMotion(browser);
  await measureStyleFps(browser, 'vinyl');
  await measureStyleFps(browser, 'cassette');
  await measureStyleFps(browser, 'classic');
} finally {
  await browser.close();
  try { process.kill(server.pid); } catch {}
}

console.log(`\nNow Playing Styles audit: ${pass} passed, ${fail} failed.`);
process.exit(fail > 0 ? 1 : 0);
