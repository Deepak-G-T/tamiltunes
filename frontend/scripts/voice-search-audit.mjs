// Voice Search audit: runs the built app (vite preview) in Chromium with mocked SpeechRecognition and /api/music/search.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const PORT = 4182;
const BASE = `http://127.0.0.1:${PORT}`;

const SONGS = [
  {
    id: 'v1',
    title: 'Why This Kolaveri Di',
    artist: 'Dhanush, Anirudh',
    album: '3',
    duration: 240,
    image: '',
    streamUrl: 'https://aac.saavncdn.com/v1_320.mp4',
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
      if (!done && /127\.0\.0\.1:4182|Local/.test(String(d))) {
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

async function openSearch(browser, { width, height, withSpeech = true }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 768,
    hasTouch: width < 768,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const searchQueries = [];

  await page.addInitScript((enableSpeech) => {
    localStorage.setItem('tamiltunes_token', 'audit_token');
    localStorage.setItem('tamiltunes_user', JSON.stringify({ id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' }));
    if (!enableSpeech) {
      delete window.SpeechRecognition;
      delete window.webkitSpeechRecognition;
      return;
    }
    window.__mockRecInstances = [];
    window.SpeechRecognition = class MockSpeechRecognition {
      constructor() {
        this.lang = '';
        this.interimResults = false;
        this.continuous = false;
        this.maxAlternatives = 1;
        this.started = false;
        this.aborted = false;
        this.stopped = false;
        this.onresult = null;
        this.onerror = null;
        this.onend = null;
        window.__mockRecInstances.push(this);
      }
      start() {
        this.started = true;
      }
      stop() {
        this.stopped = true;
        this.onend?.();
      }
      abort() {
        this.aborted = true;
      }
    };
  }, withSpeech);

  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (/\/auth\/me/.test(u)) {
      return r.fulfill({ json: { success: true, user: { id: 'u1', name: 'Tester', email: 'tester@example.com', role: 'user' } } });
    }
    if (/\/music\/search/.test(u)) {
      searchQueries.push(new URL(u).searchParams.get('query'));
      return r.fulfill({ json: { success: true, data: { songs: SONGS, albums: [], artists: [], playlists: [] } } });
    }
    if (/\/music\/home/.test(u)) {
      return r.fulfill({ json: { success: true, data: { trending: SONGS, latest: [], gana: [], nineties: [], twoThousands: [], melodies: [], love: [], sad: [], folk: [], instrumental: [], popularAlbums: [], popularArtists: [], albums: [], artists: [] } } });
    }
    return r.fulfill({ json: { success: true } });
  });
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));

  await page.goto(`${BASE}/search`);
  await page.waitForSelector('input[aria-label="Search"]');
  return { ctx, page, searchQueries };
}

async function run() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    // 1. Mobile (390x844): Tamil speech recognition, interim update, final search, layout & touch target
    {
      const { ctx, page, searchQueries } = await openSearch(browser, { width: 390, height: 844 });
      const micBtn = page.getByTestId('voice-search-trigger');
      const box = await micBtn.boundingBox();
      check('[390x844] mic button is >= 44x44 touch target', box && box.width >= 43.5 && box.height >= 43.5, JSON.stringify(box));

      await micBtn.click();
      await page.waitForSelector('[data-testid="voice-search-panel"]');
      await page.waitForSelector('[data-testid="voice-waveform"]');

      // Repeated mic clicks must not create duplicate sessions
      await micBtn.click();
      await micBtn.click();
      const count = await page.evaluate(() => window.__mockRecInstances.length);
      check('[390x844] repeated mic clicks keep single session', count === 1, `count=${count}`);

      const initLang = await page.evaluate(() => window.__mockRecInstances[0].lang);
      check('[390x844] default voice language is ta-IN', initLang === 'ta-IN', initLang);

      // Interim result updates search input live
      await page.evaluate(() => {
        window.__mockRecInstances[0].onresult({
          results: [{ isFinal: false, 0: { transcript: 'Kolaveri' } }],
        });
      });
      await page.waitForFunction(
        () => document.querySelector('input[aria-label="Search"]')?.value === 'Kolaveri',
        { timeout: 1000 }
      ).catch(() => {});
      const interimVal = await page.locator('input[aria-label="Search"]').inputValue();
      check('[390x844] interim transcript populates search input live', interimVal === 'Kolaveri', interimVal);

      // Final result triggers existing search and shows result card
      await page.evaluate(() => {
        const r = window.__mockRecInstances[0];
        r.onresult({ results: [{ isFinal: true, 0: { transcript: 'Why This Kolaveri Di' } }] });
        r.onend();
      });
      await page.waitForSelector('text=Why This Kolaveri Di');
      check('[390x844] final transcript triggers /api/music/search', searchQueries.includes('Why This Kolaveri Di'));

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check('[390x844] no horizontal overflow', !overflow);
      await ctx.close();
    }

    // 2. Desktop (1366x768): English switch (en-IN), edit recognized text, and Search button
    {
      const { ctx, page, searchQueries } = await openSearch(browser, { width: 1366, height: 768 });
      await page.getByTestId('voice-search-trigger').click();
      await page.waitForSelector('[data-testid="voice-search-panel"]');

      await page.getByTestId('voice-lang-en-IN').click();
      await page.waitForTimeout(50);
      const switchedLang = await page.evaluate(() => {
        const arr = window.__mockRecInstances;
        return arr[arr.length - 1]?.lang;
      });
      check('[1366x768] switching to English uses en-IN', switchedLang === 'en-IN', switchedLang);

      await page.evaluate(() => {
        const arr = window.__mockRecInstances;
        arr[arr.length - 1].onresult({
          results: [{ isFinal: false, 0: { transcript: 'Anirudh' } }],
        });
      });
      await page.getByTestId('voice-transcript-input').fill('Anirudh Live');
      await page.getByTestId('voice-search-submit').click();
      await page.waitForSelector('text=Why This Kolaveri Di');
      check('[1366x768] edited voice text triggers search', searchQueries.includes('Anirudh Live'));

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      check('[1366x768] no horizontal overflow', !overflow);
      await ctx.close();
    }

    // 3. Permission denied, empty speech, cancel, and unsupported browser fallback
    {
      const { ctx, page, searchQueries } = await openSearch(browser, { width: 1366, height: 768 });
      await page.getByTestId('voice-search-trigger').click();
      await page.evaluate(() => window.__mockRecInstances[0].onerror({ error: 'not-allowed' }));
      const deniedMsg = await page.getByTestId('voice-error').innerText();
      check('permission denied shows friendly message', /permission was denied/i.test(deniedMsg), deniedMsg);

      await page.getByTestId('voice-retry-button').click();
      await page.evaluate(() => window.__mockRecInstances[1].onend());
      const emptyMsg = await page.getByTestId('voice-error').innerText();
      check('empty speech shows no-speech message', /no speech/i.test(emptyMsg), emptyMsg);

      await page.getByTestId('voice-retry-button').click();
      await page.getByTestId('voice-cancel-button').click();
      const aborted = await page.evaluate(() => window.__mockRecInstances[2].aborted);
      const panelGone = (await page.getByTestId('voice-search-panel').count()) === 0;
      check('cancel aborts recognition and closes panel', aborted && panelGone && searchQueries.length === 0);
      await ctx.close();
    }

    {
      const { ctx, page, searchQueries } = await openSearch(browser, { width: 390, height: 844, withSpeech: false });
      await page.getByTestId('voice-search-trigger').click();
      const unsupportedMsg = await page.getByTestId('voice-error').innerText();
      check('unsupported browser shows friendly fallback message', /not supported/i.test(unsupportedMsg), unsupportedMsg);

      await page.locator('input[aria-label="Search"]').fill('Leo');
      await page.locator('input[aria-label="Search"]').press('Enter');
      await page.waitForSelector('text=Why This Kolaveri Di');
      check('normal text search still works when voice is unsupported', searchQueries.includes('Leo'));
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

  console.log(`\n${pass}/${pass + fail} voice search checks passed`);
  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
