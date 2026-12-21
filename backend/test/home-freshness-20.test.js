import assert from 'node:assert/strict';
import { initDb } from '../src/prisma/client.js';
import { buildHome, clearHomeCache } from '../src/services/homeFeed/homeFeedService.js';
import { clusterSongs } from '../src/services/related/identity.js';
import { getSignalsStore } from '../src/services/related/signalsStore.js';
import { musicService } from '../src/services/music/providerManager.js';

await initDb();
clearHomeCache();

// Measure uncached buildHome latency
const tCold = Date.now();
const firstVisit = await buildHome({ userId: null, visit: 'v0', now: Date.now() });
const uncachedMs = Date.now() - tCold;

// 1. 20 consecutive homepage visits measuring unique canonical song IDs (not just positions)
const allSeenCanonical = new Set();
const perVisitCanonSets = [];
let avoid = [];
let maxWithinVisitDuplicates = 0;

for (let i = 1; i <= 20; i++) {
  const feed = await buildHome({
    userId: null,
    visit: `visit_${i}`,
    avoid,
    now: Date.now(),
  });
  const songs = [
    ...(feed.hero ? [feed.hero] : []),
    ...feed.sections.flatMap((s) => (s.kind === 'songs' ? s.items : [])),
  ];
  const { canonicalOf } = clusterSongs(songs);
  const canonIds = songs.map((s) => canonicalOf.get(s.id) || s.id);
  const uniqueCanon = new Set(canonIds);
  const dups = canonIds.length - uniqueCanon.size;
  if (dups > maxWithinVisitDuplicates) maxWithinVisitDuplicates = dups;

  perVisitCanonSets.push(uniqueCanon);
  for (const id of uniqueCanon) allSeenCanonical.add(id);
  avoid = [...new Set([...songs.map((s) => s.id), ...avoid])].slice(0, 80);
}

assert.equal(maxWithinVisitDuplicates, 0, 'every visit has 0 duplicate canonical songs across discovery sections');

// Measure genuine canonical freshness between consecutive visits (how many canonical IDs changed vs previous visit)
let totalChangedRatio = 0;
for (let i = 1; i < perVisitCanonSets.length; i++) {
  const prev = perVisitCanonSets[i - 1];
  const curr = perVisitCanonSets[i];
  const novel = [...curr].filter((id) => !prev.has(id)).length;
  totalChangedRatio += curr.size > 0 ? novel / curr.size : 0;
}
const avgCanonicalNoveltyPct = Math.round((totalChangedRatio / (perVisitCanonSets.length - 1)) * 1000) / 10;

// 2. Verify cache & personalized signal isolation between userA, userB, and guest
const signals = getSignalsStore();
const songs = musicService.curated?.songs || [];
if (songs.length >= 2) {
  await signals.recordPlay({ userId: 'iso_user_a', song: songs[0], playedSec: 120, durationSec: 200 });
}
const [feedA, feedB, feedGuest] = await Promise.all([
  buildHome({ userId: 'iso_user_a', visit: 'same_visit', now: Date.now() }),
  buildHome({ userId: 'iso_user_b', visit: 'same_visit', now: Date.now() }),
  buildHome({ userId: null, visit: 'same_visit', now: Date.now() }),
]);

const continueA = feedA.sections.find((s) => s.id === 'continue');
const continueB = feedB.sections.find((s) => s.id === 'continue');
const continueGuest = feedGuest.sections.find((s) => s.id === 'continue');
assert.ok(!continueB || continueB.items.length === 0, 'user B must not see user A continue listening');
assert.ok(!continueGuest || continueGuest.items.length === 0, 'guest must not see user A continue listening');
void continueA;

console.log(
  `✓ home-freshness-20: uncached=${uncachedMs}ms | 20 visits | uniqueCanonical=${allSeenCanonical.size} | avgNovelty=${avgCanonicalNoveltyPct}% | withinVisitDups=${maxWithinVisitDuplicates} | userIsolation=PASS`
);
process.exit(0);
