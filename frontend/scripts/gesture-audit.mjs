// Phase 5 Faster Player Gestures audit in Chromium against vite preview
// Tests mobile (390x844) and desktop (1366x768):
// - Seek-bar hover preview bubble (position & hide on leave)
// - Double-tap right (+10s) and left (-10s) on artwork, single tap ignored
// - Long-press Next opens queue without skipping track
// - Normal Next tap advances to next track
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4187;
const BASE = `http://127.0.0.1:${PORT}`;

const SONGS = [
  {
    id: 'saavn_gest_1',
    title: 'Gesture Song 1',
    artist: 'Anirudh Ravichander',
    album: 'Master',
    duration: 200,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/gest1_160.mp4',
    source: 'audio',
  },
  {
    id: 'saavn_gest_2',
    title: 'Gesture Song 2',
    artist: 'A.R. Rahman',
    album: 'Vikram',
    duration: 210,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/gest2_160.mp4',
    source: 'audio',
  },
];

// 30-second silent WAV so HTML5 audio has a real duration & seekable timeline
const wav = (() => {
  const n = 8000 * 30, b = Buffer.alloc(44 + n, 0x80);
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
    p.stdout.on('data', (d) => { if (!done && /127\.0\.0\.1:4187|Local/.test(String(d))) { done = true; resolve(p); } });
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
        if (/\/music\/home/.test(u)) return r.fulfill({ json: { success: true, data: { trending: SONGS, latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [], popularAlbums: [], popularArtists: [], albums: [], artists: [] } } });
        if (/\/api\/home/.test(u)) return r.fulfill({ json: { success: true, seed: 't', hero: null, sections: [{ id: 'trending', title: 'Trending now', kind: 'songs', items: SONGS }] } });
        if (/\/favorites|\/playlists|\/history/.test(u)) return r.fulfill({ json: { success: true, items: [], playlists: [], favorites: [] } });
        return r.fulfill({ json: { success: true } });
      });
      await page.route('https://aac.saavncdn.com/**', (r) => r.fulfill({ status: 200, contentType: 'audio/wav', body: wav, headers: { 'Accept-Ranges': 'bytes' } }));
      await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));

      await page.goto(`${BASE}/`);
      await page.waitForSelector('text=Gesture Song 1');
      await page.getByText('Gesture Song 1').first().click();
      await page.waitForTimeout(300);

      if (vp.isMobile) {
        await page.locator('[data-testid="mini-player-card"] [role="button"]').first().click();
      } else {
        await page.getByRole('button', { name: 'Full screen view' }).click();
      }
      await page.getByTestId('fs-play').waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(450);

      // 1. Seek-bar time preview on hover/move + hide on leave
      const seekInput = page.locator('[data-testid="fs-bottom"] input[aria-label="Seek playback"]');
      const seekBox = await seekInput.boundingBox();
      await page.mouse.move(seekBox.x + seekBox.width * 0.5, seekBox.y + seekBox.height / 2);
      await page.waitForTimeout(120);
      const bubbleVisible = await page.locator('[data-testid="fs-bottom"] [data-testid="scrub-time"]').isVisible();
      const bubbleBox = bubbleVisible ? await page.locator('[data-testid="fs-bottom"] [data-testid="scrub-time"]').boundingBox() : null;
      const bubbleInBounds = Boolean(bubbleBox && bubbleBox.x >= 0 && bubbleBox.x + bubbleBox.width <= vp.width);
      check(`[${vp.name}] seek bar shows time preview bubble inside bounds`, bubbleVisible && bubbleInBounds, `vis=${bubbleVisible} box=${JSON.stringify(bubbleBox)}`);

      await page.mouse.move(5, 5);
      await page.waitForTimeout(100);
      const bubbleHidden = !(await page.locator('[data-testid="fs-bottom"] [data-testid="scrub-time"]').isVisible());
      check(`[${vp.name}] seek preview bubble hides when pointer leaves`, bubbleHidden);

      // 2. Single tap on artwork does not trigger seek feedback
      const zone = page.getByTestId('fs-artwork-gesture-zone');
      const zBox = await zone.boundingBox();
      const rightX = zBox.x + zBox.width * 0.78;
      const leftX = zBox.x + zBox.width * 0.22;
      const midY = zBox.y + zBox.height * 0.5;

      await page.mouse.click(rightX, midY);
      await page.waitForTimeout(380);
      const singleTapNoFeedback = !(await page.getByTestId('seek-gesture-feedback').isVisible());
      check(`[${vp.name}] single tap on artwork does not seek`, singleTapNoFeedback);

      // 3. Double-tap right side seeks forward +10s
      await page.mouse.click(rightX, midY);
      await page.waitForTimeout(80);
      await page.mouse.click(rightX, midY);
      await page.getByTestId('seek-gesture-feedback').waitFor({ state: 'visible', timeout: 2000 });
      const rightLabel = await page.getByTestId('seek-gesture-feedback').innerText();
      check(`[${vp.name}] double-tap right shows +10s feedback`, rightLabel.includes('+10s'), rightLabel);
      await page.waitForTimeout(750);

      // 4. Double-tap left side seeks backward -10s
      await page.mouse.click(leftX, midY);
      await page.waitForTimeout(80);
      await page.mouse.click(leftX, midY);
      await page.getByTestId('seek-gesture-feedback').waitFor({ state: 'visible', timeout: 2000 });
      const leftLabel = await page.getByTestId('seek-gesture-feedback').innerText();
      check(`[${vp.name}] double-tap left shows -10s feedback`, leftLabel.includes('-10s'), leftLabel);

      // 5. Long-press Next opens queue without skipping track
      const nextBtn = page.locator('[data-testid="fs-root"] [aria-label="Next track"]');
      const nBox = await nextBtn.boundingBox();
      await page.mouse.move(nBox.x + nBox.width / 2, nBox.y + nBox.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(560);
      await page.mouse.up();
      await page.getByTestId('fs-queue').waitFor({ state: 'visible', timeout: 3000 });
      const queueOpened = await page.getByTestId('fs-queue').isVisible();
      const stillSong1 = (await page.locator('[data-testid="fs-root"]').innerText()).includes('Gesture Song 1');
      check(`[${vp.name}] long-press Next opens queue without skipping track`, queueOpened && stillSong1);

      // Close queue and verify normal Next tap advances to Gesture Song 2
      await page.getByRole('button', { name: 'Show now playing' }).click();
      await page.waitForTimeout(150);
      await nextBtn.click();
      await page.waitForTimeout(300);
      const advancedToSong2 = (await page.locator('[data-testid="fs-root"]').innerText()).includes('Gesture Song 2');
      check(`[${vp.name}] normal Next tap advances to next song`, advancedToSong2);

      await ctx.close();
    }
  } finally {
    await browser.close();
    if (process.platform !== 'win32') try { process.kill(-server.pid, 'SIGKILL'); } catch {}
    else try { server.kill('SIGKILL'); } catch {}
  }

  console.log(`\n${pass}/${pass + fail} gesture checks passed`);
  if (fail > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
