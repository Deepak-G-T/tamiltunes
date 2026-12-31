/**
 * Playwright audit for Part 2 (Import flow: paste, review, save) and Part 3 (Library tabs at 360x640 and 390x844).
 * Saves screenshots to audit/screenshots/library_*.png.
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(FRONTEND_DIR, 'dist');
const OUT_DIR = path.resolve(FRONTEND_DIR, '../audit/screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

const staticServer = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

const playlists = [
  {
    id: 'pl_1',
    name: 'Morning Melodies',
    description: 'Tamil chill hits',
    songs: [
      { id: 'ps1', song: { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', albumDisplay: 'Sillunu Oru Kaadhal', albumStatus: 'verified', image: '' } },
    ],
  },
];
const favorites = [
  { id: 'f1', song: { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', albumDisplay: 'Sillunu Oru Kaadhal', albumStatus: 'verified', image: '' } },
  { id: 'f2', song: { id: 's2', title: 'Vaseegara', artist: 'Bombay Jayashri', albumDisplay: null, albumStatus: 'unverified', image: '' } },
];

await new Promise((r) => staticServer.listen(0, '127.0.0.1', r));
const appUrl = `http://127.0.0.1:${staticServer.address().port}`;
const browser = await chromium.launch({ headless: true });

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.error(`FAIL  ${name}${detail ? ` -> ${detail}` : ''}`);
  }
};

try {
  for (const vp of [{ w: 360, h: 640 }, { w: 390, h: 844 }]) {
    const tag = `${vp.w}x${vp.h}`;
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, serviceWorkers: 'block' });
    const page = await ctx.newPage();

    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      if (url.includes('/api/auth/me')) {
        return route.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 't@example.com' } } });
      }
      if (url.includes('/api/playlists') && method === 'GET') {
        return route.fulfill({ json: { success: true, items: playlists, total: playlists.length, hasMore: false } });
      }
      if (url.includes('/api/playlists') && method === 'POST' && !url.includes('/songs')) {
        const body = route.request().postDataJSON();
        const created = { id: `pl_new_${Date.now()}`, name: body.name, description: body.description, songs: [] };
        playlists.push(created);
        return route.fulfill({ status: 201, json: { success: true, playlist: created } });
      }
      if (url.includes('/songs/bulk') && method === 'POST') {
        const body = route.request().postDataJSON();
        const count = Array.isArray(body?.songs) ? body.songs.length : 0;
        return route.fulfill({ status: 201, json: { success: true, added: count, skipped: 0 } });
      }
      if (url.includes('/songs') && method === 'POST') {
        return route.fulfill({ status: 201, json: { success: true, item: { id: 'ps_new' } } });
      }
      if (url.includes('/api/favorites/ids')) {
        return route.fulfill({ json: { success: true, ids: ['s1', 's2'] } });
      }
      if (url.includes('/api/favorites')) {
        return route.fulfill({ json: { success: true, items: favorites, total: 2, hasMore: false } });
      }
      if (url.includes('/api/history')) {
        return route.fulfill({ json: { success: true, items: favorites, total: 2, hasMore: false } });
      }
      if (url.includes('/api/import/match')) {
        return route.fulfill({
          json: {
            success: true,
            results: [
              {
                row: { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
                status: 'matched',
                confidence: 0.96,
                best: { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', albumDisplay: null, groupKey: 'munbe vaa@@shreya ghoshal' },
                alternatives: [],
              },
            ],
          },
        });
      }
      return route.fulfill({ json: { success: true, items: [], total: 0 } });
    });

    await page.addInitScript(() => {
      localStorage.setItem('tamiltunes_token', 'audit_token');
      localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 't@example.com' }));
    });

    await page.goto(`${appUrl}/library`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="library-page"]').waitFor({ timeout: 5000 });
    check(`[${tag}] Library page loads with Playlists tab`, await page.locator('[data-testid="library-tab-playlists"]').isVisible());

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`[${tag}] No horizontal overflow on Library`, !overflow);

    await page.screenshot({ path: path.join(OUT_DIR, `library_playlists_${tag}.png`) });

    await page.locator('[data-testid="library-tab-liked"]').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, `library_liked_${tag}.png`) });
    check(`[${tag}] Liked Songs tab renders`, (await page.locator('text=Munbe Vaa').count()) > 0);

    await page.locator('[data-testid="library-tab-history"]').click();
    await page.waitForTimeout(200);
    check(`[${tag}] History tab renders`, (await page.locator('text=Vaseegara').count()) > 0);

    await page.locator('[data-testid="library-tab-imported"]').click();
    await page.locator('[data-testid="import-textarea"]').waitFor({ timeout: 5000 });
    await page.locator('[data-testid="import-textarea"]').fill('Munbe Vaa - Shreya Ghoshal');
    await page.locator('[data-testid="import-match-btn"]').click();
    await page.locator('[data-testid="import-review-row"]').waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(OUT_DIR, `library_import_review_${tag}.png`) });
    check(`[${tag}] Import review shows matched row`, (await page.locator('[data-testid="import-review-row"]').count()) === 1);

    await page.locator('[data-testid="import-accept-all"]').click();
    await page.locator('[data-testid="import-continue-save"]').click();
    await page.locator('[data-testid="import-save-btn"]').click();
    await page.locator('[data-testid="import-save-success"]').waitFor({ timeout: 5000 });
    check(`[${tag}] Import saves playlist via existing endpoints`, await page.locator('[data-testid="import-save-success"]').isVisible());

    await ctx.close();
  }
} finally {
  await browser.close();
  staticServer.close();
}

console.log(`\n${passed}/${passed + failed} library & import checks passed`);
if (failed > 0) process.exit(1);
