import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rerankSongs, normalizeQuery, collapseTransliteration } from '../src/services/search/matcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_PATH = path.resolve(__dirname, '../test/fixtures/search_cases.json');

export function isConfirmedCase(entry) {
  const exp = entry?.expected;
  if (!exp) return false;
  const serialized = JSON.stringify(exp).toLowerCase();
  return !serialized.includes('to be confirmed by owner');
}

function matchesExpected(song, expected) {
  if (!song || !expected) return false;
  const titleMatch = collapseTransliteration(song.title).includes(collapseTransliteration(expected.title))
    || normalizeQuery(song.title).includes(normalizeQuery(expected.title));
  const artistText = `${song.artist || ''} ${song.singers || ''}`;
  const artistMatch = !expected.artist
    || collapseTransliteration(artistText).includes(collapseTransliteration(expected.artist));
  return titleMatch && artistMatch;
}

export function evaluateSearchCases(cases, getCandidates) {
  let counted = 0;
  let skipped = 0;
  let beforeTop1 = 0;
  let beforeTop3 = 0;
  let afterTop1 = 0;
  let afterTop3 = 0;

  for (const entry of cases) {
    if (!isConfirmedCase(entry)) {
      skipped++;
      continue;
    }
    counted++;
    const rawCandidates = getCandidates(entry.query) || [];
    const reranked = rerankSongs(entry.query, rawCandidates).map((r) => r.song);

    if (matchesExpected(rawCandidates[0], entry.expected)) beforeTop1++;
    if (rawCandidates.slice(0, 3).some((s) => matchesExpected(s, entry.expected))) beforeTop3++;

    if (matchesExpected(reranked[0], entry.expected)) afterTop1++;
    if (reranked.slice(0, 3).some((s) => matchesExpected(s, entry.expected))) afterTop3++;
  }

  return {
    counted,
    skipped,
    before: { top1: beforeTop1, top3: beforeTop3 },
    after: { top1: afterTop1, top3: afterTop3 },
  };
}

if (process.argv[1] === __filename) {
  const cases = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8'));
  const summary = evaluateSearchCases(cases, () => []);
  console.log(`Search eval fixture: total=${cases.length}, counted=${summary.counted}, skipped=${summary.skipped} (marked "to be confirmed by owner")`);
  console.log(`Before: top1=${summary.before.top1}/${summary.counted}, top3=${summary.before.top3}/${summary.counted}`);
  console.log(`After:  top1=${summary.after.top1}/${summary.counted}, top3=${summary.after.top3}/${summary.counted}`);
  console.log('Note: live provider evaluation is UNTESTED in offline mode.');
}
