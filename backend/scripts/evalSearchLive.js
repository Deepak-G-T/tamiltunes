/**
 * Run backend/test/fixtures/search_cases.json against the LIVE configured music provider
 * so real top-1 / top-3 accuracy can be measured once expected songs are confirmed by the owner.
 *
 * Usage:
 *   node backend/scripts/evalSearchLive.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { musicService } from '../src/services/music/providerManager.js';
import { isConfirmedCase } from './evalSearch.js';
import { normalizeQuery, collapseTransliteration } from '../src/services/search/matcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_PATH = path.resolve(__dirname, '../test/fixtures/search_cases.json');

function matchesExpected(song, expected) {
  if (!song || !expected) return false;
  const titleMatch = collapseTransliteration(song.title).includes(collapseTransliteration(expected.title))
    || normalizeQuery(song.title).includes(normalizeQuery(expected.title));
  const artistText = `${song.artist || ''} ${song.singers || ''}`;
  const artistMatch = !expected.artist
    || collapseTransliteration(artistText).includes(collapseTransliteration(expected.artist));
  return titleMatch && artistMatch;
}

const cases = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8'));
let counted = 0;
let skipped = 0;
let top1 = 0;
let top3 = 0;

console.log(`Running live search eval with provider="${musicService.getProviderName()}"`);
for (const entry of cases) {
  if (!isConfirmedCase(entry)) {
    skipped++;
    console.log(`SKIP  "${entry.query}" (to be confirmed by owner)`);
    continue;
  }
  counted++;
  const found = await musicService.searchTracks(entry.query, { type: 'songs' });
  const songs = Array.isArray(found?.songs) ? found.songs : [];
  const hit1 = matchesExpected(songs[0], entry.expected);
  const hit3 = songs.slice(0, 3).some((s) => matchesExpected(s, entry.expected));
  if (hit1) top1++;
  if (hit3) top3++;
  const topLabel = songs[0] ? `"${songs[0].title}" — ${songs[0].artist}` : '(no results)';
  console.log(`${hit1 ? 'TOP1 ' : hit3 ? 'TOP3 ' : 'MISS '} "${entry.query}" -> ${topLabel}${found?.didYouMean ? ` [didYouMean: ${found.didYouMean}]` : ''}`);
}

console.log(`\nLive search eval summary: total=${cases.length}, counted=${counted}, skipped=${skipped}`);
console.log(`Accuracy: top1=${top1}/${counted}, top3=${top3}/${counted}`);
