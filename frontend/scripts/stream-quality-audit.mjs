// Stream Quality & Data Saver audit in Chromium against vite preview.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4184;
const BASE = `http://127.0.0.1:${PORT}`;

const SONGS = [
  {
    id: 'saavn_q1',
    title: 'Quality Track One',
    artist: 'Anirudh Ravichander',
    album: 'Leo',
    duration: 120,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/q1_320.mp4',
    streamVariants: {
      low: 'https://aac.saavncdn.com/q1_96.mp4',
      normal: 'https://aac.saavncdn.com/q1_160.mp4',
      high: 'https://aac.saavncdn.com/q1_320.mp4',
    },
    source: 'audio',
  },
  {
    id: 'saavn_q2',
    title: 'Quality Track Two',
    artist: 'A. R. Rahman',
    album: 'Ponniyin Selvan',
    duration: 120,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/q2_320.mp4',
    streamVariants: {
      low: 'https://aac.saavncdn.com/q2_96.mp4',
      normal: 'https://aac.saavncdn.com/q2_160.mp4',
      high: 'https://aac.saavncdn.com/q2_320.mp4',
    },
    source: 'audio',
  },
];

const wav = (() => {
  const n = 8000 * 3, b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
})();

let pass = 0;
let fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? `  -> ${detail}` : ''}`); }
};

const startServer = () =>
  new Promise((resolve, reject) => {
    const p = spawn(
      process.execPath,
      [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' }
    );
    let done = false;
    p.stdout.on('data', (d) => { if (!done && /127\.0\.0\.1:4184|Local/.test(String(d))) { done = true; resolve(p); } });
    p.on('exit', (c) => { if (!done) reject(new Error(`vite preview exited ${c}`)); });
    setTimeout(() => { if (!done) reject(new Error('vite preview start timeout')); }, 30000);
  });

async function setupContext(browser, { width, height, connectionType }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 768,
    hasTouch: width < 768,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  page.on('pageerror', (err) => console.log('PAGEERROR:', err.message));
  const audioHits = [];

  await page.addInitScript((connType) => {
    localStorage.setItem('tamiltunes_token', 'audit_token');
    localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
    if (connType) {
      Object.defineProperty(navigator, 'connection', {
        configurable: true,
        value: { type: connType, addEventListener: () => {}, removeEventListener: () => {} },
      });
    }
  }, connectionType);

  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (/\/auth\/me/.test(u)) return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
    if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: { trending: SONGS, latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [], popularAlbums: [], popularArtists: [], albums: [], artists: [] } } });
    if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: SONGS }] } });
    if (/\/songs\/[^/]+\/related/.test(u)) return r.fulfill({ json: { success: true, items: [SONGS[1]] } });
    if (/\/taste/.test(u)) return r.fulfill({ json: { success: true, taste: { artists: [], composers: [], eras: [], languages: ['tamil'], skipped: true } } });
    if (/\/profile|\/users\/me/.test(u)) return r.fulfill({ json: { success: true, profile: { id: 'u1', name: 'Tester', username: 'tester', email: 'tester@example.com', bio: '', role: 'user', isSelf: true, isPublicProfile: true, showHistory: true, joinedAt: '2025-01-01T00:00:00.000Z', stats: { playlists: 0, favorites: 0, followers: 0, following: 0 } } } });
    return r.fulfill({ json: { success: true, items: [], data: { items: [], total: 0, hasMore: false } } });
  });
  await page.route('https://aac.saavncdn.com/**', (r) => {
    audioHits.push(r.request().url());
    return r.fulfill({ status: 200, contentType: 'audio/wav', body: wav, headers: { 'Accept-Ranges': 'bytes' } });
  });
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));

  return { ctx, page, audioHits };
}

async function run() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    // 1. Mobile (390x844) on cellular: Data Saver default ON -> selects _96.mp4 and skips next-track preload
    {
      const { ctx, page, audioHits } = await setupContext(browser, { width: 390, height: 844, connectionType: 'cellular' });
      await page.goto(`${BASE}/`);
      await page.waitForSelector('text=Quality Track One');
      await page.getByText('Quality Track One').first().click();
      await page.waitForTimeout(900);

      check('[390x844 cellular] plays _96.mp4 with Data Saver ON', audioHits.some((u) => u.includes('q1_96.mp4')), audioHits.join(', '));
      check('[390x844 cellular] skips preloading q2 on cellular with Data Saver ON', !audioHits.some((u) => u.includes('q2_')), audioHits.join(', '));

      await page.goto(`${BASE}/profile`, { waitUntil: 'domcontentloaded' });
      await page.locator('button[aria-label="Settings"]').waitFor({ timeout: 8000 }).catch(async (e) => {
        console.log('DEBUG /profile url:', page.url(), 'text:', (await page.locator('body').innerText()).slice(0, 300));
        throw e;
      });
      await page.locator('button[aria-label="Settings"]').click({ force: true });
      await page.waitForSelector('[data-testid="settings-stream-quality"]');

      const saverChecked = await page.getByRole('switch', { name: /Data Saver on mobile data/i }).getAttribute('aria-checked');
      check('[390x844] Data Saver toggle is ON by default', saverChecked === 'true');

      await page.getByTestId('quality-low').click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check('[390x844] SettingsSheet has no horizontal overflow', !overflow);

      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('button[aria-label="Settings"]').waitFor({ timeout: 8000 });
      await page.locator('button[aria-label="Settings"]').click();
      await page.waitForSelector('[data-testid="settings-stream-quality"]');
      const persisted = await page.getByTestId('quality-low').getAttribute('aria-pressed');
      check('[390x844] Low quality preference persists across reload', persisted === 'true');
      await ctx.close();
    }

    // 2. Desktop (1366x768) on Wi-Fi: High quality plays _320.mp4 and preloads next track
    {
      const { ctx, page, audioHits } = await setupContext(browser, { width: 1366, height: 768, connectionType: 'wifi' });
      await page.goto(`${BASE}/`);
      await page.waitForSelector('text=Quality Track One');
      await page.getByText('Quality Track One').first().click();
      await page.waitForTimeout(900);

      check('[1366x768 wifi] plays _320.mp4 on High quality', audioHits.some((u) => u.includes('q1_320.mp4')), audioHits.join(', '));
      check('[1366x768 wifi] preloads next track q2_320.mp4 on Wi-Fi', audioHits.some((u) => u.includes('q2_320.mp4')), audioHits.join(', '));
      await ctx.close();
    }
  } finally {
    await browser.close();
    try {
      process.platform === 'win32'
        ? spawn('taskkill', ['/pid', String(server.pid), '/f', '/t'])
        : process.kill(-server.pid);
    } catch { /* ignore */ }
  }

  console.log(`\n${pass}/${pass + fail} stream quality checks passed`);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
