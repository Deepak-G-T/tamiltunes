// Phase 4 Accessibility audit in Chromium against vite preview
// Tests desktop (1366x768) & mobile (390x844), font scaling (100%, 130%, 150%),
// 44x44 touch targets, ARIA labels/states, keyboard navigation, focus visibility, and dialogs.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4186;
const BASE = `http://127.0.0.1:${PORT}`;

const SONG = {
  id: 'saavn_a11y_1',
  title: 'Munbe Vaa (From "Sillunu Oru Kaadhal")',
  artist: 'Shreya Ghoshal, Naresh Iyer',
  singers: 'Shreya Ghoshal, Naresh Iyer',
  composer: 'A.R. Rahman',
  album: 'Sillunu Oru Kaadhal',
  year: '2006',
  duration: 210,
  image: '',
  streamUrl: 'https://aac.saavncdn.com/a11y_160.mp4',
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
    p.stdout.on('data', (d) => { if (!done && /127\.0\.0\.1:4186|Local/.test(String(d))) { done = true; resolve(p); } });
    p.on('exit', (c) => { if (!done) reject(new Error(`vite preview exited ${c}`)); });
    setTimeout(() => { if (!done) reject(new Error('vite preview start timeout')); }, 30000);
  });

async function run() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    for (const vp of [
      { name: '390x844', width: 390, height: 844, isMobile: true },
      { name: '1366x768', width: 1366, height: 768, isMobile: false },
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.isMobile,
        serviceWorkers: 'block',
      });
      const page = await ctx.newPage();

      await page.addInitScript(() => {
        localStorage.setItem('tamiltunes_token', 'audit_token');
        localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
      });
      await page.route('**/api/**', async (r) => {
        const u = r.request().url();
        if (/\/auth\/me/.test(u)) return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
        if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: { trending: [SONG], latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [], popularAlbums: [], popularArtists: [], albums: [], artists: [] } } });
        if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: [SONG] }] } });
        if (/\/favorites|\/playlists|\/history/.test(u)) return r.fulfill({ json: { success: true, items: [], playlists: [], favorites: [] } });
        return r.fulfill({ json: { success: true } });
      });
      await page.route('https://aac.saavncdn.com/**', (r) => r.fulfill({ status: 200, contentType: 'audio/wav', body: wav, headers: { 'Accept-Ranges': 'bytes' } }));
      await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));

      await page.goto(`${BASE}/`);
      await page.waitForSelector('text=Munbe Vaa');
      await page.getByText('Munbe Vaa').first().click();
      await page.waitForTimeout(300);

      // Open FullScreenPlayer
      if (vp.isMobile) {
        await page.locator('[data-testid="mini-player-card"] [role="button"]').first().click();
      } else {
        await page.getByRole('button', { name: 'Full screen view' }).click();
      }
      await page.getByTestId('fs-play').waitFor({ state: 'visible', timeout: 8000 });

      // 1. Accessible labels & ARIA states on FullScreenPlayer
      const ariaStats = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('button')].filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const unlabeled = buttons.filter((b) => !b.getAttribute('aria-label') && !(b.textContent || '').trim() && !b.getAttribute('title'));
        const seek = document.querySelector('input[aria-label="Seek playback"]');
        const shuffle = document.querySelector('button[aria-label^="Shuffle"]');
        const repeat = document.querySelector('button[aria-label^="Repeat"]');
        const heart = document.querySelector('[data-testid="fs-heart"]');
        return {
          unlabeledCount: unlabeled.length,
          seekValueText: seek?.getAttribute('aria-valuetext') || '',
          shufflePressed: shuffle?.getAttribute('aria-pressed'),
          repeatPressed: repeat?.getAttribute('aria-pressed'),
          heartPressed: heart?.getAttribute('aria-pressed'),
        };
      });
      check(`[${vp.name}] all visible buttons have accessible names`, ariaStats.unlabeledCount === 0, `unlabeled=${ariaStats.unlabeledCount}`);
      check(`[${vp.name}] seek slider exposes aria-valuetext`, ariaStats.seekValueText.includes(' of '), ariaStats.seekValueText);
      check(`[${vp.name}] shuffle/repeat/heart expose aria-pressed`, ariaStats.shufflePressed !== null && ariaStats.repeatPressed !== null && ariaStats.heartPressed !== null);

      // 2. Touch targets >= 44x44 CSS px for primary player controls
      const smallControls = await page.evaluate(() => {
        const selectors = [
          'button[aria-label="Close now playing"]',
          'button[aria-label="More actions for this song"]',
          'button[aria-label="Open queue"], button[aria-label="Show now playing"]',
          '[data-testid="fs-heart"]',
          '[data-testid="fs-play"]',
          'button[aria-label="Previous track"]',
          'button[aria-label="Next track"]',
          'button[aria-label^="Shuffle"]',
          'button[aria-label^="Repeat"]',
        ];
        const bad = [];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.width < 43.5 || r.height < 43.5)) {
            bad.push(`${sel}:${Math.round(r.width)}x${Math.round(r.height)}`);
          }
        }
        return bad;
      });
      check(`[${vp.name}] primary player controls >= 44x44 px`, smallControls.length === 0, smallControls.join(', '));

      // 3. Font scaling (100%, 130%, 150%) without horizontal overflow
      for (const scale of [100, 130, 150]) {
        await page.evaluate((s) => {
          document.documentElement.style.fontSize = `${s}%`;
        }, scale);
        await page.waitForTimeout(80);
        const overflow = await page.evaluate(() => ({
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth,
        }));
        check(`[${vp.name}] font scale ${scale}% has no horizontal overflow`, overflow.scrollW <= overflow.clientW + 1, `${overflow.scrollW} > ${overflow.clientW}`);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '100%'; });

      // 4. Keyboard focus & visible focus ring
      await page.keyboard.press('Tab');
      const focusInfo = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return { tag: null, visible: false };
        const cs = getComputedStyle(el);
        return {
          tag: el.tagName,
          visible: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none',
        };
      });
      check(`[${vp.name}] Tab moves focus with visible focus indicator`, Boolean(focusInfo.tag) && focusInfo.visible, JSON.stringify(focusInfo));

      // 5. Dialog focus + Escape handling (Song Info & Song Report)
      const moreBtn = page.getByRole('button', { name: 'More actions for this song' });
      await moreBtn.click();
      await page.getByRole('menuitem', { name: 'Song info' }).click();
      await page.getByTestId('song-info-sheet').waitFor({ state: 'visible', timeout: 5000 });
      const infoDialogOpen = await page.getByTestId('song-info-sheet').isVisible();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      const infoDialogClosed = !(await page.getByTestId('song-info-sheet').isVisible());
      check(`[${vp.name}] SongInfoSheet opens & closes on Escape`, infoDialogOpen && infoDialogClosed);

      await moreBtn.click();
      await page.getByRole('menuitem', { name: 'Report a problem' }).click();
      await page.getByTestId('song-report-dialog').waitFor({ state: 'visible', timeout: 5000 });
      const reportDialogOpen = await page.getByTestId('song-report-dialog').isVisible();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      const reportDialogClosed = !(await page.getByTestId('song-report-dialog').isVisible());
      check(`[${vp.name}] SongReportDialog opens & closes on Escape`, reportDialogOpen && reportDialogClosed);

      await ctx.close();
    }
  } finally {
    await browser.close();
    if (process.platform !== 'win32') try { process.kill(-server.pid, 'SIGKILL'); } catch {}
    else try { server.kill('SIGKILL'); } catch {}
  }

  console.log(`\n${pass}/${pass + fail} accessibility checks passed`);
  if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
