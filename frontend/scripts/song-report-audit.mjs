// Song Problem Reporting audit in Chromium against vite preview at 390x844 and 1366x768.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4185;
const BASE = `http://127.0.0.1:${PORT}`;

const SONG = {
  id: 'saavn_rep_ui_1',
  title: 'Reportable Track',
  artist: 'Anirudh Ravichander',
  album: 'Leo',
  duration: 180,
  image: '',
  streamUrl: 'https://aac.saavncdn.com/rep_320.mp4',
  source: 'audio',
};

const wav = (() => {
  const n = 8000 * 5, b = Buffer.alloc(44 + n, 0x80);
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
    p.stdout.on('data', (d) => { if (!done && /127\.0\.0\.1:4185|Local/.test(String(d))) { done = true; resolve(p); } });
    p.on('exit', (c) => { if (!done) reject(new Error(`vite preview exited ${c}`)); });
    setTimeout(() => { if (!done) reject(new Error('vite preview start timeout')); }, 30000);
  });

async function run() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    for (const vp of [
      { name: '390x844', width: 390, height: 844 },
      { name: '1366x768', width: 1366, height: 768 },
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.width < 768,
        hasTouch: vp.width < 768,
        serviceWorkers: 'block',
      });
      const page = await ctx.newPage();
      let reportPayload = null;
      let failNext = false;

      await page.addInitScript(() => {
        localStorage.setItem('tamiltunes_token', 'audit_token');
        localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
      });
      await page.route('**/api/**', async (r) => {
        const u = r.request().url();
        if (/\/auth\/me/.test(u)) return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
        if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: { trending: [SONG], latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [], popularAlbums: [], popularArtists: [], albums: [], artists: [] } } });
        if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: [SONG] }] } });
        if (/\/songs\/[^/]+\/report/.test(u)) {
          if (failNext) {
            return r.fulfill({ status: 500, json: { success: false, message: 'Server error while saving report.' } });
          }
          reportPayload = r.request().postDataJSON();
          return r.fulfill({ status: 201, json: { success: true, report: { id: 'r1', songId: SONG.id, reason: reportPayload.reason, status: 'pending' } } });
        }
        return r.fulfill({ json: { success: true, items: [], data: { items: [], total: 0 } } });
      });
      await page.route('https://aac.saavncdn.com/**', (r) => r.fulfill({ status: 200, contentType: 'audio/wav', body: wav, headers: { 'Accept-Ranges': 'bytes' } }));
      await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));

      await page.goto(`${BASE}/`);
      await page.waitForSelector('text=Reportable Track');
      await page.getByText('Reportable Track').first().click();
      await page.waitForTimeout(300);

      // Open "..." -> Report a problem
      await page.locator('[aria-label="More actions for Reportable Track"]').first().click();
      await page.getByRole('menuitem', { name: 'Report a problem' }).click();
      await page.waitForSelector('[data-testid="song-report-dialog"]');

      // All 4 reasons selectable
      for (const rId of ['wrong_song', 'wrong_title_or_artist', 'bad_quality', 'wont_play']) {
        await page.getByTestId(`report-reason-${rId}`).click();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check(`[${vp.name}] Report dialog has no horizontal overflow`, !overflow);

      // Submit success
      await page.getByTestId('song-report-submit').click();
      await page.waitForSelector('[data-testid="song-report-success"]');
      check(`[${vp.name}] report submitted with reason wont_play`, reportPayload?.reason === 'wont_play');
      await page.getByTestId('song-report-done').click();

      // Duplicate submission prevention (same song + reason)
      await page.locator('[aria-label="More actions for Reportable Track"]').first().click();
      await page.getByRole('menuitem', { name: 'Report a problem' }).click();
      await page.getByTestId('report-reason-wont_play').click();
      await page.getByTestId('song-report-submit').click();
      const dupErr = await page.getByTestId('song-report-error').innerText();
      check(`[${vp.name}] duplicate submission prevented`, /already reported/i.test(dupErr), dupErr);

      // Error handling on another reason
      failNext = true;
      await page.getByTestId('report-reason-bad_quality').click();
      await page.getByTestId('song-report-submit').click();
      const srvErr = await page.getByTestId('song-report-error').innerText();
      check(`[${vp.name}] server error displays friendly message`, /Server error/i.test(srvErr), srvErr);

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

  console.log(`\n${pass}/${pass + fail} song report checks passed`);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
