/**
 * Node.js AI Discovery Engine:
 * - Bridges to optional Python FastAPI ML service (ML_SERVICE_URL) with strict timeout
 * - Provides deterministic content + co-occurrence + popularity fallback when ML service is offline
 * - Computes leak-free offline evaluation metrics vs popularity baseline
 */
import { db } from '../../prisma/client.js';
import {
  resolveMood,
  scoreTrackForMood,
  deduplicateMoodCatalog,
  classifyTamilTrack,
  filterFullLengthTracks,
  filterStrictTamilTracks,
  fullLengthPreferenceBonus,
  getConfiguredMinDurationSec,
} from './moodUniverse.js';

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || '';
const ML_INTERNAL_KEY = process.env.ML_INTERNAL_KEY || '';
const ML_TIMEOUT_MS = 2500;

function trackTokens(song) {
  const raw = [
    song?.composer,
    ...(Array.isArray(song?.singers) ? song.singers : []),
    song?.artist,
    song?.movie,
    song?.album,
    song?.genre,
    song?.language || 'tamil',
    song?.year ? String(Math.floor(Number(song.year) / 10) * 10) : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return new Set(raw.split(/[^a-z0-9\u0b80-\u0bff]+/).filter((t) => t.length >= 2));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

export async function callPythonMlRecommend(payload) {
  const mlUrl = process.env.ML_SERVICE_URL || ML_SERVICE_URL;
  const mlKey = process.env.ML_INTERNAL_KEY || ML_INTERNAL_KEY;
  if (!mlUrl) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ML_TIMEOUT_MS);
  try {
    const res = await fetch(`${mlUrl.replace(/\/+$/, '')}/recommend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(mlKey ? { 'X-Internal-Key': mlKey } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.items) ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function learnUserTasteSignals({
  pref = null,
  taste = null,
  feedback = [],
  history = [],
  playEvents = [],
  songsById = {},
  now = Date.now(),
}) {
  const artistWeights = {};
  const composerWeights = {};
  const genreWeights = {};
  const recentTrackIds = new Set();
  const playCounts = new Map();

  const addWeight = (map, key, delta) => {
    const k = String(key || '').trim().toLowerCase();
    if (!k) return;
    map[k] = Number(Math.max(-1, Math.min(3, (map[k] || 0) + delta)).toFixed(4));
  };

  for (const a of pref?.preferredArtists || []) addWeight(artistWeights, a, 1.2);
  for (const a of taste?.artists || []) addWeight(artistWeights, a, 0.8);
  for (const c of taste?.composers || []) addWeight(composerWeights, c, 1.0);
  for (const g of pref?.preferredGenres || []) addWeight(genreWeights, g, 1.0);

  for (const h of [...history, ...playEvents]) {
    if (!h?.songId) continue;
    playCounts.set(h.songId, (playCounts.get(h.songId) || 0) + 1);
    const playedMs = h.playedAt || h.createdAt ? new Date(h.playedAt || h.createdAt).getTime() : now;
    const ageDays = Math.max(0, (now - playedMs) / 86400000);
    if (ageDays <= 1.5) recentTrackIds.add(h.songId);
    const recencyWeight = Math.exp(-ageDays / 14);
    const song = songsById[h.songId];
    if (!song) continue;
    if (song.composer) addWeight(composerWeights, song.composer, 0.45 * recencyWeight);
    for (const s of Array.isArray(song.singers) && song.singers.length ? song.singers : [song.artist]) {
      addWeight(artistWeights, s, 0.4 * recencyWeight);
    }
    if (song.genre) addWeight(genreWeights, song.genre, 0.35 * recencyWeight);
  }
  for (const [sid, count] of playCounts.entries()) {
    if (count >= 3) recentTrackIds.add(sid);
  }

  for (const fb of feedback) {
    const song = songsById[fb?.trackId];
    if (!song) continue;
    const sign = fb.feedbackType === 'like' || fb.feedbackType === 'replay' ? 0.85 : fb.feedbackType === 'skip' ? -0.35 : 0;
    if (!sign) continue;
    if (song.composer) addWeight(composerWeights, song.composer, sign);
    for (const s of Array.isArray(song.singers) && song.singers.length ? song.singers : [song.artist]) {
      addWeight(artistWeights, s, sign * 0.8);
    }
    if (song.genre) addWeight(genreWeights, song.genre, sign * 0.7);
  }

  return { artistWeights, composerWeights, genreWeights, recentTrackIds };
}

export const MIN_MOOD_RELEVANCE_SCORE = 0.20;

export function rankInNode({
  candidates = [],
  seedTracks = [],
  likedIds = new Set(),
  replayedIds = new Set(),
  skippedIds = new Set(),
  blockedIds = new Set(),
  excludeIds = new Set(),
  recentTrackIds = new Set(),
  preferredArtists = [],
  preferredComposers = [],
  preferredGenres = [],
  preferredMoods = [],
  artistWeights = {},
  composerWeights = {},
  genreWeights = {},
  targetMood = null,
  intensity = 0.7,
  minDurationSec = getConfiguredMinDurationSec(),
  strictTamilOnly = true,
  limit = 20,
}) {
  const prefArt = new Set(preferredArtists.map((a) => String(a).trim().toLowerCase()).filter(Boolean));
  const prefComp = new Set(preferredComposers.map((c) => String(c).trim().toLowerCase()).filter(Boolean));
  const prefGenres = new Set(preferredGenres.map((g) => String(g).trim().toLowerCase()).filter(Boolean));
  const prefMoods = new Set(preferredMoods.map((m) => String(m).trim().toLowerCase()).filter(Boolean));
  const seedTokens = seedTracks.map(trackTokens);
  const moodDef = targetMood ? resolveMood(targetMood) : null;
  const deduped = filterStrictTamilTracks(filterFullLengthTracks(deduplicateMoodCatalog(candidates), minDurationSec), { strictTamilOnly });

  const scored = [];
  for (const c of deduped) {
    if (!c?.id || blockedIds.has(c.id)) continue;
    const cTokens = trackTokens(c);
    const contentSim = seedTokens.length
      ? Math.max(...seedTokens.map((st) => jaccard(st, cTokens)))
      : 0;
    const moodScore = moodDef ? scoreTrackForMood(c, moodDef, intensity) : 0;
    if (moodDef && moodScore < MIN_MOOD_RELEVANCE_SCORE) continue;
    const composer = String(c.composer || '').trim();
    const singers = Array.isArray(c.singers) ? c.singers : [];
    const genre = String(c.genre || '').trim().toLowerCase();
    const compMatch = composer && prefComp.has(composer.toLowerCase());
    const artMatch = singers.some((s) => prefArt.has(String(s).trim().toLowerCase())) || prefArt.has(String(c.artist || '').trim().toLowerCase());
    const learnedComp = composer ? Math.min(0.25, Math.max(-0.1, (composerWeights[composer.toLowerCase()] || 0) * 0.12)) : 0;
    const learnedArt = Math.min(0.22, Math.max(-0.1, Math.max(0, ...[...singers, c.artist].map((s) => (artistWeights[String(s || '').trim().toLowerCase()] || 0) * 0.1))));
    const learnedGenre = genre ? Math.min(0.15, (genreWeights[genre] || 0) * 0.1 + (prefGenres.has(genre) ? 0.12 : 0)) : 0;
    const prefMoodBoost = c.mood && prefMoods.has(String(c.mood).toLowerCase()) ? 0.1 : 0;
    const likeBoost = likedIds.has(c.id) ? 0.15 : 0;
    const replayBoost = replayedIds.has(c.id) ? 0.14 : 0;
    const skipPenalty = skippedIds.has(c.id) ? 0.85 : 0;
    const refreshPenalty = excludeIds.has(c.id) ? 0.65 : 0;
    const repetitionPenalty = recentTrackIds.has(c.id) ? 0.30 : 0;
    const langClass = classifyTamilTrack(c);
    const tamilBoost = langClass.status === 'tamil' ? 0.08 : 0;
    const popScore = Math.min(1, Math.log1p(Number(c.playCount) || 0) / 6);
    const coldStartRichness = !seedTokens.length && c.composer && c.year ? 0.05 : 0;
    const durationBonus = fullLengthPreferenceBonus(c);

    const score = Math.max(
      0,
      Number(
        (moodDef
          ? 0.54 * moodScore + 0.18 * contentSim + 0.08 * popScore + durationBonus + likeBoost + replayBoost + tamilBoost + learnedComp + learnedArt + learnedGenre + prefMoodBoost + (compMatch ? 0.12 : 0) + (artMatch ? 0.12 : 0) - skipPenalty - refreshPenalty - repetitionPenalty
          : 0.45 * contentSim + 0.15 * popScore + coldStartRichness + durationBonus + likeBoost + replayBoost + tamilBoost + learnedComp + learnedArt + learnedGenre + prefMoodBoost + (compMatch ? 0.18 : 0) + (artMatch ? 0.16 : 0) - skipPenalty - refreshPenalty - repetitionPenalty
        ).toFixed(4)
      )
    );

    let explanation = 'Recommended Tamil discovery';
    if (moodDef && moodScore >= MIN_MOOD_RELEVANCE_SCORE && (compMatch || artMatch || learnedComp >= 0.12)) {
      explanation = `Matches ${moodDef.label} mood · ${compMatch || learnedComp >= 0.12 ? `Composer: ${composer}` : `Artist: ${singers[0] || c.artist}`}`;
    } else if (moodDef && moodScore >= MIN_MOOD_RELEVANCE_SCORE) {
      explanation = moodDef.id === 'nostalgia' && Number(c.year) > 0 && Number(c.year) <= 2011
        ? `Matches ${moodDef.label} mood (${c.year} classic)`
        : `Matches ${moodDef.label} mood`;
    } else if (compMatch || learnedComp >= 0.12) explanation = `Matches your favourite composer: ${composer}`;
    else if (artMatch || learnedArt >= 0.1) explanation = `Artist you enjoy: ${singers[0] || c.artist}`;
    else if (contentSim >= 0.25) explanation = 'Inspired by your recent listens';
    else if (c.movie || c.album) explanation = `From ${c.movie || c.album}`;

    scored.push({
      ...c,
      score,
      explanation,
      algorithmVersion: 'node-hybrid-fallback-v4',
    });
  }

  scored.sort((a, b) => b.score - a.score);
  // Partition fresh (non-excluded) items ahead of excluded items so Refresh Mix avoids repeats whenever possible
  const freshItems = excludeIds.size ? scored.filter((item) => !excludeIds.has(item.id)) : scored;
  const excludedItems = excludeIds.size ? scored.filter((item) => excludeIds.has(item.id)) : [];
  const ordered = [...freshItems, ...excludedItems];

  // Artist & composer diversity cap
  const counts = new Map();
  const compCounts = new Map();
  const out = [];
  const deferred = [];
  for (const item of ordered) {
    const key = String((item.singers?.[0] || item.artist || '')).trim().toLowerCase();
    const compKey = String(item.composer || '').trim().toLowerCase();
    const n = counts.get(key) || 0;
    const cn = compCounts.get(compKey) || 0;
    if ((key && n >= 2) || (compKey && ordered.length >= 6 && cn >= 3)) {
      deferred.push(item);
      continue;
    }
    if (key) counts.set(key, n + 1);
    if (compKey) compCounts.set(compKey, cn + 1);
    out.push(item);
    if (out.length >= limit) break;
  }
  if (out.length < limit) out.push(...deferred.slice(0, limit - out.length));
  return out.slice(0, limit);
}

export async function getPersonalizedRecommendations({
  userId,
  catalog = [],
  seedTracks = [],
  targetMood = null,
  intensity = 0.7,
  excludeIds = [],
  minDurationSec = getConfiguredMinDurationSec(),
  strictTamilOnly = true,
  limit = 20,
}) {
  const [pref, taste] = userId
    ? await Promise.all([
        db.userMusicPreference?.findUnique?.({ where: { userId } }).catch(() => null),
        db.userTaste?.findUnique?.({ where: { userId } }).catch(() => null),
      ])
    : [null, null];
  const consent = pref ? pref.personalizationConsent !== false : true;

  const [feedback, history, playEvents] = consent && userId
    ? await Promise.all([
        db.discoveryFeedback?.findMany?.({ where: { userId }, take: 200 }).catch(() => []),
        db.listeningHistory?.findMany?.({ where: { userId }, take: 150 }).catch(() => []),
        db.playEvent?.findMany?.({ where: { userId }, take: 250 }).catch(() => []),
      ])
    : [[], [], []];

  const likedIds = new Set(feedback.filter((f) => f.feedbackType === 'like').map((f) => f.trackId));
  const replayedIds = new Set(feedback.filter((f) => f.feedbackType === 'replay').map((f) => f.trackId));
  const skippedIds = new Set(feedback.filter((f) => f.feedbackType === 'skip').map((f) => f.trackId));
  const blockedIds = new Set(feedback.filter((f) => f.feedbackType === 'hide').map((f) => f.trackId));
  const excludeSet = new Set(Array.isArray(excludeIds) ? excludeIds.filter(Boolean) : []);

  const preferredArtists = consent ? [...new Set([...(pref?.preferredArtists || []), ...(taste?.artists || [])])] : [];
  const preferredComposers = consent ? [...new Set([...(taste?.composers || [])])] : [];
  const preferredGenres = consent ? [...new Set([...(pref?.preferredGenres || [])])] : [];
  const preferredMoods = consent ? [...new Set([...(pref?.preferredMoods || [])])] : [];
  const effectiveSeeds = consent ? seedTracks : [];

  const rawDeduped = deduplicateMoodCatalog(catalog);
  const fullLengthCatalog = filterFullLengthTracks(rawDeduped, minDurationSec);
  const filteredShortCount = rawDeduped.length - fullLengthCatalog.length;
  const tamilEligibleCatalog = filterStrictTamilTracks(fullLengthCatalog, { strictTamilOnly });
  const filteredNonTamilCount = fullLengthCatalog.length - tamilEligibleCatalog.length;
  const songsById = Object.fromEntries(tamilEligibleCatalog.map((s) => [s.id, s]));
  const learned = consent
    ? learnUserTasteSignals({ pref, taste, feedback, history, playEvents, songsById })
    : { artistWeights: {}, composerWeights: {}, genreWeights: {}, recentTrackIds: new Set() };

  const mlCandidates = tamilEligibleCatalog.slice(0, 200).map((c) => ({
    ...c,
    mood: c.mood || c.trackFeature?.mood || undefined,
    energy: c.energy ?? c.trackFeature?.energy ?? undefined,
    tempo: c.tempo ?? c.trackFeature?.tempo ?? undefined,
    genre: c.genre || c.trackFeature?.featureVector?.genre || undefined,
    moodQueryMatch: c._moodQueryMatch || undefined,
  }));

  const mlResult = await callPythonMlRecommend({
    candidates: mlCandidates,
    seedTracks: effectiveSeeds,
    userTrackIds: effectiveSeeds.map((s) => s.id),
    likedIds: [...likedIds],
    replayedIds: [...replayedIds],
    skippedIds: [...skippedIds],
    blockedIds: [...blockedIds],
    excludeIds: [...excludeSet],
    recentTrackIds: [...learned.recentTrackIds],
    preferredArtists,
    preferredComposers,
    preferredGenres,
    preferredMoods,
    artistWeights: learned.artistWeights,
    composerWeights: learned.composerWeights,
    genreWeights: learned.genreWeights,
    targetMood,
    intensity,
    minDurationSec,
    strictTamilOnly,
    limit,
  });

  const items = mlResult?.items || rankInNode({
    candidates: tamilEligibleCatalog,
    seedTracks: effectiveSeeds,
    likedIds,
    replayedIds,
    skippedIds,
    blockedIds,
    excludeIds: excludeSet,
    recentTrackIds: learned.recentTrackIds,
    preferredArtists,
    preferredComposers,
    preferredGenres,
    preferredMoods,
    artistWeights: learned.artistWeights,
    composerWeights: learned.composerWeights,
    genreWeights: learned.genreWeights,
    targetMood,
    intensity,
    minDurationSec,
    strictTamilOnly,
    limit,
  });

  const moodDef = targetMood ? resolveMood(targetMood) : null;
  let notice = null;
  if (moodDef && items.length < Math.min(limit, 5)) {
    const excludedWeak = Math.max(0, tamilEligibleCatalog.length - items.length);
    const reasons = [];
    if (filteredNonTamilCount > 0) reasons.push(`${filteredNonTamilCount} non-Tamil or unknown-language tracks excluded`);
    if (excludedWeak > 0) reasons.push(`${excludedWeak} unrelated or low-metadata tracks excluded`);
    const reasonSuffix = reasons.length ? ` (${reasons.join('; ')})` : '';
    if (items.length === 0) {
      notice = `No verified Tamil tracks currently match ${moodDef.label} mood closely enough${reasonSuffix}.`;
    } else {
      notice = `Showing ${items.length} verified Tamil tracks matching ${moodDef.label} mood${reasonSuffix}.`;
    }
  } else if (filteredNonTamilCount > 0 && items.length < 5) {
    notice = items.length === 0
      ? `No verified Tamil tracks available (${filteredNonTamilCount} non-Tamil or unknown-language tracks excluded).`
      : `Showing ${items.length} verified Tamil tracks (${filteredNonTamilCount} non-Tamil or unknown-language tracks excluded).`;
  }

  return {
    items,
    filteredNonTamilCount,
    filteredShortCount,
    notice,
    algorithmVersion: mlResult?.algorithmVersion || 'node-hybrid-fallback-v4',
    mlServiceUsed: Boolean(mlResult),
    personalizationConsent: consent,
  };
}

export function evaluateOfflineBaseline(cases = [], catalogSize = 100, k = 10) {
  if (!cases.length) return { k, usersEvaluated: 0, hybrid: {}, popularityBaseline: {} };
  const metric = (field) => {
    let pSum = 0;
    let rSum = 0;
    let nSum = 0;
    const seen = new Set();
    const artists = new Set();
    let count = 0;
    for (const c of cases) {
      const rel = new Set(c.relevantIds || []);
      const recs = (c[field] || []).slice(0, k);
      const ids = recs.map((r) => (typeof r === 'string' ? r : r.id));
      const hits = ids.filter((id) => rel.has(id)).length;
      pSum += k > 0 ? hits / k : 0;
      rSum += rel.size > 0 ? hits / rel.size : 0;
      let dcg = 0;
      ids.forEach((id, idx) => { if (rel.has(id)) dcg += 1 / Math.log2(idx + 2); });
      let idcg = 0;
      for (let i = 0; i < Math.min(rel.size, k); i++) idcg += 1 / Math.log2(i + 2);
      nSum += idcg > 0 ? dcg / idcg : 0;
      ids.forEach((id) => seen.add(id));
      recs.forEach((r) => { count += 1; if (r?.artist) artists.add(String(r.artist).toLowerCase()); });
    }
    const n = cases.length;
    return {
      precisionAtK: Number((pSum / n).toFixed(4)),
      recallAtK: Number((rSum / n).toFixed(4)),
      ndcgAtK: Number((nSum / n).toFixed(4)),
      coverage: Number((seen.size / Math.max(1, catalogSize)).toFixed(4)),
      diversity: Number((artists.size / Math.max(1, count)).toFixed(4)),
    };
  };
  return {
    k,
    usersEvaluated: cases.length,
    hybrid: metric('hybridRecs'),
    popularityBaseline: metric('baselineRecs'),
  };
}
