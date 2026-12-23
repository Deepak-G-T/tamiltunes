// Run from frontend with node scripts/direct-import-audit.mjs
import { chromium } from 'playwright';
import { createServer } from 'vite';
import assert from 'node:assert/strict';

const vite = await createServer({
  server: { host: '127.0.0.1', port: 4188, open: false },
  plugins: [
    {
      name: 'import-modal-fixture',
      configureServer(server) {
        server.middlewares.use('/fixture', async (req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(
            await server.transformIndexHtml(
              '/index.html',
              `
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <div id="root"></div><script type="module">
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {MemoryRouter} from 'react-router-dom'
 import Modal from '/src/components/modals/PlaylistImportModal.jsx'
 import '/src/index.css'
 createRoot(document.getElementById('root')).render(React.createElement(MemoryRouter,null,React.createElement(Modal,{isOpen:true})))
 </script>`
            )
          );
        });
      },
    },
  ],
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  page.setDefaultTimeout(7000);
  page.on('pageerror', (e) => console.error(e.message));
  let commits = 0,
    lookups = 0,
    csvRows = 0;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let json = { items: [{ id: 'selected', name: 'Favorites' }] };
    if (url.pathname.endsWith('/match')) {
      const { items } = route.request().postDataJSON();
      csvRows += items.length;
      return route.fulfill({
        json: {
          results: items.map((query) => ({
            query,
            status: 'not_found',
            candidates: [],
          })),
        },
      });
    }
    const destination = url.pathname.endsWith('/destination');
    if (url.pathname.endsWith('/playlists/import/url') || destination) {
      const body = route.request().postDataJSON();
      if (destination)
        assert.deepEqual(body, { previewId: 'review', playlistId: 'selected' });
      else {
        lookups++;
        assert.equal(body.playlistId, undefined);
        if (body.url.includes('spotify.com'))
          return route.fulfill({
            status: 403,
            json: {
              message: 'Spotify denied playlist access.',
              playlist: { provider: 'spotify', title: 'Saved source' },
            },
          });
        if (body.url.includes('quota'))
          return route.fulfill({
            status: 429,
            json: { message: 'Quota exhausted.' },
          });
      }
      json = {
        title: 'Road trip',
        truncated: true,
        previewId: destination ? 'selected-review' : 'review',
        destination: destination ? 'Favorites' : undefined,
        tracks: [
          'Matched',
          'Unmatched',
          destination ? 'Already added' : 'Duplicate',
          'Unavailable',
        ].map((status) => ({ status, title: status + ' track' })),
      };
    }
    if (url.pathname.endsWith('/confirm')) {
      commits++;
      assert.deepEqual(route.request().postDataJSON(), {
        previewId: 'selected-review',
      });
      json = {
        playlist: { id: 'selected', name: 'Favorites' },
        added: 2,
        matched: 1,
        unmatched: 1,
        duplicates: 1,
        unavailable: 1,
      };
    }
    return route.fulfill({ json });
  });
  await page.goto(vite.resolvedUrls.local[0] + 'fixture');
  await page.getByText('Paste Text', { exact: true }).click();
  await page.locator('textarea').waitFor();
  await page.getByText('CSV / JSON fallback', { exact: true }).click();
  await page.locator('input[type=file]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Playlist URL', exact: true }).click();
  const input = page.locator('#playlist-url');
  const spotify =
    'https://open.spotify.com/playlist/01234567890123456789ab?si=test';
  await page.evaluate(
    (value) =>
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: async () => value },
        configurable: true,
      }),
    spotify
  );
  await page.getByRole('button', { name: 'Paste', exact: true }).click();
  await page.getByText('Spotify', { exact: true }).waitFor();
  const start = page.getByRole('button', { name: 'Import', exact: true });
  await start.click();
  await page.getByText(/Nothing imported/).waitFor();
  await page.getByText('Use CSV fallback').click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'export.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Track Name,Artist,Album\nExample,Artist,Movie'),
  });
  await page.waitForFunction(
    () => document.querySelector('input[type=file]').files.length === 1
  );
  await page.getByRole('button', { name: 'Playlist URL', exact: true }).click();
  assert.equal(await input.inputValue(), spotify);
  await page.getByText('Saved source', { exact: true }).waitFor();
  await input.fill('https://music.youtube.com/playlist?list=PL_quota');
  await start.click();
  await page.getByText(/Quota exhausted/).waitFor();
  await page.getByText('Use CSV fallback').click();
  await page.getByText('Match Songs', { exact: true }).click();
  await page
    .getByText(/Example/)
    .first()
    .waitFor();
  assert.equal(csvRows, 1);
  assert.equal(commits, 0);
  await page.reload();
  await input.fill('https://www.youtube.com/playlist?list=PL_123');
  await page.getByText('YouTube Music', { exact: true }).waitFor();
  await start.click();
  await page.getByText('Unmatched track', { exact: true }).waitFor();
  await page.getByText(/Only the first 500/).waitFor();
  await page.locator('select').selectOption('selected');
  await page.getByText('Already added track', { exact: true }).waitFor();
  assert.equal(lookups, 3);
  assert.equal(commits, 0);
  await page
    .getByRole('button', { name: 'Import Playlist', exact: true })
    .click();
  await page.getByText(/2 imported/).waitFor();
  await page.getByText(/2 skipped/).waitFor();
  assert.equal(commits, 1);
  console.log('Mobile playlist import preview and confirmation passed');
} finally {
  await browser?.close();
  await vite.close();
}
