/**
 * Stage 2: Smart Queue Ranker
 * Scores retrieved candidates using seed similarity, time-decayed session & long-term user signals,
 * popularity, freshness, exploration bonus, and negative penalties.
 */
import { splitPeople, normalizeTitle } from './retrieval.js';

/**
 * Single centralized configuration object for all ranking weights, penalties, and decay half-lives.
 */
export const RANKER_CONFIG = {
  weights: {
    seedSimilarity: 0.35,    // metadata + TF-IDF cosine match to seed song
    sessionAffinity: 0.25,   // match to artists/composers in last 5 session plays (decayed)
    longTermAffinity: 0.20,  // match to liked / completed songs (decayed)
    popularity: 0.10,        // normalized playCount / co-occurrence
    freshness: 0.05,         // newer release year or recent addition
    explorationBonus: 0.15,  // bonus for unseen songs (never played/liked/skipped by user)
  },
  penalties: {
    playedLast50: 0.65,      // strong penalty if played in last 50 events
    skippedEarly: 0.55,      // negative penalty for skips under 30s
    duplicateVersion: 0.80,  // penalty if normalized title matches seed or an already-played song
  },
  decayHalfLifeHours: {
    session: 4,              // recent session affinity decays with 4-hour half-life
    longTerm: 168,           // long-term likes/completions decay with 7-day (168h) half-life
  },
  skipNegativeThresholdSec: 30, // skips < 30s are negative; skips >= 30s are neutral
};

export function timeDecay(ageHours, halfLifeHours) {
  if (!Number.isFinite(ageHours) || ageHours <= 0) return 1;
  if (!Number.isFinite(halfLifeHours) || halfLifeHours <= 0) return 1;
  return Math.pow(0.5, ageHours / halfLifeHours);
}

function creatorKeys(song) {
  return [...splitPeople(song?.composer), ...splitPeople(song?.singers), ...splitPeople(song?.artist)];
}

/**
 * Build user affinity & penalty maps from QueueEvent / favorite / history records.
 */
export function buildUserSignals(events = [], { now = Date.now(), songsById = {}, cfg = RANKER_CONFIG } = {}) {
  const sessionArtistAffinity = new Map();
  const longTermArtistAffinity = new Map();
  const playedLast50 = new Set();
  const skippedEarly = new Set();
  const seenIds = new Set();
  const seenNormTitles = new Set();

  const sorted = [...(events || [])].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  let playCount = 0;
  for (const ev of sorted) {
    if (!ev?.songId) continue;
    const song = songsById[ev.songId] || ev.song;
    const ageHours = Math.max(0, (now - new Date(ev.createdAt || now).getTime()) / 3600000);
    const type = String(ev.type || '').toLowerCase();

    if (type === 'play' || type === 'complete') {
      seenIds.add(ev.songId);
      if (song?.title) seenNormTitles.add(normalizeTitle(song.title));
      if (playedLast50.size < 50) playedLast50.add(ev.songId);

      // Last 5 plays contribute to session affinity
      if (playCount < 5 && song) {
        playCount += 1;
        const w = timeDecay(ageHours, cfg.decayHalfLifeHours.session);
        for (const c of creatorKeys(song)) {
          sessionArtistAffinity.set(c, (sessionArtistAffinity.get(c) || 0) + w);
        }
      }
    }

    if (type === 'complete' || type === 'like') {
      seenIds.add(ev.songId);
      if (song) {
        const base = type === 'like' ? 1.2 : 0.8;
        const w = base * timeDecay(ageHours, cfg.decayHalfLifeHours.longTerm);
        for (const c of creatorKeys(song)) {
          longTermArtistAffinity.set(c, (longTermArtistAffinity.get(c) || 0) + w);
        }
      }
    } else if (type === 'unlike') {
      if (song) {
        const w = 0.8 * timeDecay(ageHours, cfg.decayHalfLifeHours.longTerm);
        for (const c of creatorKeys(song)) {
          longTermArtistAffinity.set(c, Math.max(0, (longTermArtistAffinity.get(c) || 0) - w));
        }
      }
    } else if (type === 'skip') {
      seenIds.add(ev.songId);
      const sec = Number(ev.playedSeconds) || 0;
      // Only skips under 30s are negative; >= 30s are neutral
      if (sec < cfg.skipNegativeThresholdSec) {
        const w = timeDecay(ageHours, cfg.decayHalfLifeHours.longTerm);
        if (w >= 0.1) skippedEarly.add(ev.songId);
      }
    }
  }

  return {
    sessionArtistAffinity,
    longTermArtistAffinity,
    playedLast50,
    skippedEarly,
    seenIds,
    seenNormTitles,
  };
}

/**
 * Score and sort candidates. Attaches `_score`, `_isExploration`, and `reasons`.
 */
export function rankCandidates(candidates, {
  seed,
  events = [],
  songsById = {},
  now = Date.now(),
  cfg = RANKER_CONFIG,
} = {}) {
  const allSongsMap = { ...songsById };
  if (seed?.id) allSongsMap[seed.id] = seed;
  for (const c of candidates) if (c?.id) allSongsMap[c.id] = c;

  const user = buildUserSignals(events, { now, songsById: allSongsMap, cfg });
  const seedNorm = normalizeTitle(seed?.title);
  const currentYear = new Date(now).getUTCFullYear();
  const maxPop = Math.max(1, ...candidates.map((c) => Number(c.playCount) || 0));

  const scored = candidates.map((cand) => {
    const ret = cand._retrieval || {};
    const creators = creatorKeys(cand);
    const reasons = [];

    // 1. Seed similarity (0..1)
    const simBase = Math.min(
      1,
      (ret.sameAlbum ? 0.45 : 0) +
      (ret.sameCreator ? 0.35 : 0) +
      (ret.yearDiff !== null && ret.yearDiff <= 3 ? 0.15 : 0) +
      (ret.tfidfScore || 0) * 0.5 +
      Math.min(0.25, (ret.coOccurrenceCount || 0) * 0.1)
    );
    const simScore = simBase * cfg.weights.seedSimilarity;
    if (ret.sameAlbum) reasons.push('same album/film');
    if (ret.sameCreator) reasons.push('same composer/artist');
    if ((ret.tfidfScore || 0) > 0.15) reasons.push(`metadata similarity (${ret.tfidfScore.toFixed(2)})`);
    if ((ret.coOccurrenceCount || 0) > 0) reasons.push('co-occurs in playlists/favorites');

    // 2. Session affinity (last 5 plays, decayed)
    const rawSession = creators.reduce((acc, c) => acc + (user.sessionArtistAffinity.get(c) || 0), 0);
    const sessionNorm = Math.min(1, rawSession / 2);
    const sessionScore = sessionNorm * cfg.weights.sessionAffinity;
    if (sessionScore > 0.02) reasons.push(`session affinity (+${sessionScore.toFixed(2)})`);

    // 3. Long-term affinity (likes/completions, decayed)
    const rawLong = creators.reduce((acc, c) => acc + (user.longTermArtistAffinity.get(c) || 0), 0);
    const longNorm = Math.min(1, rawLong / 3);
    const longScore = longNorm * cfg.weights.longTermAffinity;
    if (longScore > 0.02) reasons.push(`liked/completed taste (+${longScore.toFixed(2)})`);

    // 4. Popularity
    const popNorm = Math.min(1, (Number(cand.playCount) || 0) / maxPop);
    const popScore = popNorm * cfg.weights.popularity;

    // 5. Freshness
    const y = Number(cand.year);
    const freshNorm = Number.isInteger(y) ? Math.max(0, 1 - Math.max(0, currentYear - y) / 25) : 0.3;
    const freshScore = freshNorm * cfg.weights.freshness;

    // 6. Exploration bonus for unseen songs
    const isUnseen = !user.seenIds.has(cand.id);
    const expScore = isUnseen ? cfg.weights.explorationBonus : 0;
    if (isUnseen) reasons.push(`unseen exploration (+${expScore.toFixed(2)})`);

    // Penalties
    let penalty = 0;
    if (user.playedLast50.has(cand.id)) {
      penalty += cfg.penalties.playedLast50;
      reasons.push(`played recently (-${cfg.penalties.playedLast50.toFixed(2)})`);
    }
    if (user.skippedEarly.has(cand.id)) {
      penalty += cfg.penalties.skippedEarly;
      reasons.push(`skipped <30s penalty (-${cfg.penalties.skippedEarly.toFixed(2)})`);
    }
    const candNorm = normalizeTitle(cand.title);
    if (candNorm && (candNorm === seedNorm || user.seenNormTitles.has(candNorm))) {
      penalty += cfg.penalties.duplicateVersion;
      reasons.push(`duplicate version penalty (-${cfg.penalties.duplicateVersion.toFixed(2)})`);
    }

    const totalScore = simScore + sessionScore + longScore + popScore + freshScore + expScore - penalty;
    if (!reasons.length) reasons.push('Tamil catalogue match');

    return {
      ...cand,
      _score: Number(totalScore.toFixed(4)),
      _isUnseen: isUnseen,
      reasons,
    };
  });

  scored.sort((a, b) => b._score - a._score);
  return scored;
}
