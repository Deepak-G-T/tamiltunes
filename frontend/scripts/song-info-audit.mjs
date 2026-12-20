// Song Info & Unified Metadata audit at desktop (1366x768) and mobile (390x844).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4183;
const BASE = `http://127.0.0.1:${PORT}`;

const SONGS = [
  {
    id: 'saavn_meta1',
    provider: 'jiosaavn',
    providerId: 'meta1',
    title: 'Naa Ready',
    canonicalTitle: 'Naa Ready',
    primaryArtist: 'Anirudh Ravichander',
    featuredArtists: ['Vijay'],
    artist: 'Anirudh Ravichander, Vijay, Anirudh Ravichander',
    singers: 'Anirudh Ravichander, Vijay, Anirudh Ravichander',
    composer: 'Anirudh Ravichander',
    lyricist: 'Vishnu Edavan',
    album: 'Leo',
    movie: 'Leo',
    year: 2023,
    duration: 240,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/meta1_320.mp4',
    source: 'audio',
  },
  {
    id: 'saavn_meta2',
    provider: 'jiosaavn',
    providerId: 'meta2',
    title: 'Missing Credits Track',
    artist: 'K. J. Yesudas',
    singers: 'K. J. Yesudas',
    composer: null,
    lyricist: null,
    album: null,
    movie: null,
    year: null,
    duration: 210,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/meta2_320.mp4',
    source: 'audio',
  },
];

let pass = 0;
let fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name}${detail ? `  -> ${detail}` : ''}`);
  }
};

const startServer = () =>
  new Promise((resolve, reject) => {
    const p = spawn(
      process.execPath,
      [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' }
    );
    let done = false;
    p.stdout.on('data', (d) => {
      if (!done && /127\.0\.0\.1:4183|Local/.test(String(d))) {
        done = true;
        resolve(p);
      }
    });
    p.on('exit', (c) => {
      if (!done) reject(new Error(`vite preview exited ${c}`));
    });
    setTimeout(() => {
      if (!done) reject(new Error('vite preview start timeout'));
    }, 30000);
  });

async function openSearch(browser, { width, height }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 768,
    hasTouch: width < 768,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('tamiltunes_token', 'audit_token');
    localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
  });
  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (/\/auth\/me/.test(u)) {
      return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
    }
    if (/\/music\/search/.test(u)) {
      return r.fulfill({ json: { success: true, data: { songs: SONGS, albums: [], artists: [], playlists: [] } } });
    }
    if (/\/music\/home/.test(u)) {
      return r.fulfill({ json: { success: true, data: { trending: SONGS, latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [], popularAlbums: [], popularArtists: [], albums: [], artists: [] } } });
    }
    return r.fulfill({ json: { success: true } });
  });
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto(`${BASE}/search?q=Leo`);
  await page.waitForSelector('text=Naa Ready');
  return { ctx, page };
}

async function run() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    for (const vp of [
      { name: '1366x768', width: 1366, height: 768 },
      { name: '390x844', width: 390, height: 844 },
    ]) {
      const { ctx, page } = await openSearch(browser, vp);

      // Deduplicated artist string in search card
      const cardText = await page.locator('text=Anirudh Ravichander, Vijay').first().innerText();
      check(`[${vp.name}] search card deduplicates repeated artists`, cardText === 'Anirudh Ravichander, Vijay', cardText);

      // Open "..." menu for Naa Ready -> Song info
      await page.locator('[aria-label="More actions for Naa Ready"]').first().click();
      await page.getByRole('menuitem', { name: 'Song info' }).click();
      await page.waitForSelector('[data-testid="song-info-sheet"]');

      const title = await page.getByTestId('song-info-title').innerText();
      const lyricist = await page.getByTestId('song-info-lyricist').innerText();
      const album = await page.getByTestId('song-info-album').innerText();
      const year = await page.getByTestId('song-info-year').innerText();
      check(`[${vp.name}] Song Info shows title, lyricist, movie/album, and year`, title === 'Naa Ready' && lyricist === 'Vishnu Edavan' && album === 'Leo' && year === '2023');

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check(`[${vp.name}] Song Info has no horizontal overflow`, !overflow);

      // Click music director -> navigates to search
      await page.getByRole('button', { name: 'Search composer Anirudh Ravichander' }).click();
      await page.waitForFunction(() => window.location.search.includes('q=Anirudh%20Ravichander'));
      check(`[${vp.name}] clicking music director navigates to search`, page.url().includes('q=Anirudh%20Ravichander'), page.url());

      // Open "..." menu for Missing Credits Track -> verify graceful Not available (no fabricated 2024)
      await page.locator('[aria-label="More actions for Missing Credits Track"]').first().click();
      await page.getByRole('menuitem', { name: 'Song info' }).click();
      await page.waitForSelector('[data-testid="song-info-sheet"]');
      const missingYear = await page.getByTestId('song-info-year').innerText();
      const missingLyricist = await page.getByTestId('song-info-lyricist').innerText();
      check(`[${vp.name}] missing year & lyricist show Not available (never 2024)`, missingYear === 'Not available' && missingLyricist === 'Not available', `${missingYear}/${missingLyricist}`);

      await ctx.close();
    }
  } finally {
    await browser.close();
    try {
      process.platform === 'win32'
        ? spawn('taskkill', ['/pid', String(server.pid), '/f', '/t'])
        : process.kill(-server.pid);
    } catch {
      /* ignore */
    }
  }

  console.log(`\n${pass}/${pass + fail} song info checks passed`);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
