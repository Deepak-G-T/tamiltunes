import { preview } from 'vite';
import { chromium } from 'playwright';

const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
];

const MOCK_SONGS = Array.from({ length: 6 }, (_, i) => ({
  id: `t${i + 1}`,
  title: `Touch Song ${i + 1}`,
  artist: 'Test Artist',
  singers: 'Test Artist',
  album: 'Test Album',
  duration: 210,
  image: '',
  streamUrl: `https://aac.saavncdn.com/t${i + 1}.mp4`,
  isPlayable: true,
  language: i % 2 === 0 ? 'tamil' : 'hindi',
}));

const server = await preview({ preview: { port: 4179, strictPort: true } });
const BASE = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ` -> ${detail}` : ''}`);
  if (!ok) failures += 1;
};

try {
  for (const { width, height } of VIEWPORTS) {
    const tag = `[${width}x${height} @130%]`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();

    await page.addInitScript(() => {
      localStorage.setItem('tamiltunes_require_login', 'false');
      localStorage.setItem('tamiltunes_onboarding_done', '1');
      localStorage.setItem('tamiltunes_taste', JSON.stringify({ artists: [], composers: [], eras: [], languages: ['tamil'] }));
    });
    await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }));
    await page.route('**/api/home**', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        hero: null,
        sections: [{ id: 'trending', kind: 'songs', title: 'Trending now', items: MOCK_SONGS }],
      }),
    }));
    await page.route('**/api/music/home**', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { trending: MOCK_SONGS } }),
    }));
    await page.route('**/api/music/search**', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { songs: MOCK_SONGS, albums: [], artists: [], playlists: [], videos: [] } }),
    }));
    await page.route('**/api/songs/*/related**', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, items: MOCK_SONGS.slice(1) }),
    }));

    await page.goto(`${BASE}/`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
    await page.waitForSelector('button[aria-label="More actions for Touch Song 1"]');

    // 1. SongCard action buttons >= 44px
    const cardBoxes = await page.evaluate(() => {
      const more = document.querySelector('button[aria-label="More actions for Touch Song 1"]')?.getBoundingClientRect();
      const play = document.querySelector('button[aria-label="Play Touch Song 1"]')?.getBoundingClientRect();
      return { more, play, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
    });
    check(`${tag} SongCard More button >= 44px`, cardBoxes.more && cardBoxes.more.width >= 44 && cardBoxes.more.height >= 44, JSON.stringify(cardBoxes.more));
    check(`${tag} Home no horizontal overflow at 130% font`, !cardBoxes.overflow);

    // 2. FullScreenPlayer quick actions & VolumeSlider >= 44px
    await page.locator('button[aria-label="Play Touch Song 1"]').first().tap();
    await page.waitForSelector('[aria-label="Open now playing full screen"]');
    await page.locator('[aria-label="Open now playing full screen"]').click({ position: { x: 20, y: 10 } });
    await page.waitForSelector('[data-testid="fs-play"]');

    const fsBoxes = await page.evaluate(() => {
      const box = (sel) => {
        const els = [...document.querySelectorAll(sel)];
        const visible = els.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        return (visible || els[0])?.getBoundingClientRect() || null;
      };
      return {
        sleep: box('[data-testid="open-sleep"]'),
        mute: box('[data-testid="volume-slider"] button'),
        sliderWrap: box('[data-testid="volume-slider"] input[type="range"]'),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    check(`${tag} FullScreenPlayer Sleep button >= 44px`, fsBoxes.sleep && fsBoxes.sleep.width >= 44 && fsBoxes.sleep.height >= 44, JSON.stringify(fsBoxes.sleep));
    check(`${tag} VolumeSlider mute button >= 44px`, fsBoxes.mute && fsBoxes.mute.width >= 44 && fsBoxes.mute.height >= 44, JSON.stringify(fsBoxes.mute));
    check(`${tag} VolumeSlider range touch target >= 44px tall`, fsBoxes.sliderWrap && fsBoxes.sliderWrap.height >= 44, JSON.stringify(fsBoxes.sliderWrap));
    check(`${tag} FullScreenPlayer no horizontal overflow at 130% font`, !fsBoxes.overflow);

    await page.locator('[aria-label="Close now playing"]').tap();

    // 3. Search chips & clear button >= 44px
    await page.goto(`${BASE}/search?q=kaavaalaa`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
    await page.waitForSelector('[data-testid="lang-chip-tamil"]');
    const searchBoxes = await page.evaluate(() => {
      const box = (sel) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect() : null; };
      return {
        typeTab: box('[aria-label="Filter by type"] button'),
        langChip: box('[data-testid="lang-chip-tamil"]'),
        clearBtn: box('button[aria-label="Clear search"]'),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    check(`${tag} Search type tab >= 44px tall`, searchBoxes.typeTab && searchBoxes.typeTab.height >= 44, JSON.stringify(searchBoxes.typeTab));
    check(`${tag} Search language chip >= 44px tall`, searchBoxes.langChip && searchBoxes.langChip.height >= 44, JSON.stringify(searchBoxes.langChip));
    check(`${tag} Search clear button >= 44px`, searchBoxes.clearBtn && searchBoxes.clearBtn.width >= 44 && searchBoxes.clearBtn.height >= 44, JSON.stringify(searchBoxes.clearBtn));
    check(`${tag} Search no horizontal overflow at 130% font`, !searchBoxes.overflow);

    await ctx.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (failures > 0) {
  console.error(`\n${failures} touch-target check(s) failed.`);
  process.exit(1);
}
console.log('\nAll touch-target checks passed at 360x640, 390x844, 412x915 @ 130% font.');
