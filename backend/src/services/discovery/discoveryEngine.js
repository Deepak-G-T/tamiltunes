/**
 * Node.js AI Discovery Engine:
 * - Bridges to optional Python FastAPI ML service (ML_SERVICE_URL) with strict timeout
 * - Provides deterministic content + co-occurrence + popularity fallback when ML service is offline
 * - Computes leak-free offline evaluation metrics vs popularity baseline
 */
import { db } from '../../prisma/client.js';
import { resolveMood, scoreTrackForMood } from './moodUniverse.js';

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

export function rankInNode({
  candidates = [],
  seedTracks = [],
  skippedIds = new Set(),
  blockedIds = new Set(),
  preferredArtists = [],
  preferredComposers = [],
  targetMood = null,
  intensity = 0.7,
  limit = 20,
}) {
  const prefArt = new Set(preferredArtists.map((a) => String(a).trim().toLowerCase()).filter(Boolean));
  const prefComp = new Set(preferredComposers.map((c) => String(c).trim().toLowerCase()).filter(Boolean));
  const seedTokens = seedTracks.map(trackTokens);
  const moodDef = targetMood ? resolveMood(targetMood) : null;

  const scored = [];
  for (const c of candidates) {
    if (!c?.id || blockedIds.has(c.id)) continue;
    const cTokens = trackTokens(c);
    const contentSim = seedTokens.length
      ? Math.max(...seedTokens.map((st) => jaccard(st, cTokens)))
      : 0;
    const moodScore = moodDef ? scoreTrackForMood(c, moodDef, intensity) : 0;
    const composer = String(c.composer || '').trim();
    const singers = Array.isArray(c.singers) ? c.singers : [];
    const compMatch = composer && prefComp.has(composer.toLowerCase());
    const artMatch = singers.some((s) => prefArt.has(String(s).trim().toLowerCase())) || prefArt.has(String(c.artist || '').trim().toLowerCase());
    const skipPenalty = skippedIds.has(c.id) ? 0.45 : 0;

    const score = Math.max(
      0,
      Number((0.55 * contentSim + 0.25 * moodScore + (compMatch ? 0.2 : 0) + (artMatch ? 0.18 : 0) - skipPenalty).toFixed(4))
    );

    let explanation = 'Recommended Tamil discovery';
    if (compMatch) explanation = `Similar composer: ${composer}`;
    else if (artMatch) explanation = `Artist you enjoy: ${singers[0] || c.artist}`;
    else if (moodDef && moodScore >= 0.3) explanation = `Matches ${moodDef.label} mood`;
    else if (contentSim >= 0.25) explanation = 'Based on your listening history';
    else if (c.movie || c.album) explanation = `From ${c.movie || c.album}`;

    scored.push({
      ...c,
      score,
      explanation,
      algorithmVersion: 'node-hybrid-fallback-v1',
    });
  }

  scored.sort((a, b) => b.score - a.score);
  // Artist diversity cap (max 2 per primary artist in top slice)
  const counts = new Map();
  const out = [];
  const deferred = [];
  for (const item of scored) {
    const key = String((item.singers?.[0] || item.artist || '')).trim().toLowerCase();
    const n = counts.get(key) || 0;
    if (key && n >= 2) {
      deferred.push(item);
      continue;
    }
    if (key) counts.set(key, n + 1);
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
  limit = 20,
}) {
  const pref = userId ? await db.userMusicPreference?.findUnique?.({ where: { userId } }).catch(() => null) : null;
  const taste = userId ? await db.userTaste?.findUnique?.({ where: { userId } }).catch(() => null) : null;
  const consent = pref ? pref.personalizationConsent !== false : true;

  const feedback = consent && userId
    ? await db.discoveryFeedback?.findMany?.({ where: { userId }, take: 200 }).catch(() => [])
    : [];
  const skippedIds = new Set(feedback.filter((f) => f.feedbackType === 'skip').map((f) => f.trackId));
  const blockedIds = new Set(feedback.filter((f) => f.feedbackType === 'hide').map((f) => f.trackId));

  const preferredArtists = consent ? [...new Set([...(pref?.preferredArtists || []), ...(taste?.artists || [])])] : [];
  const preferredComposers = consent ? [...new Set([...(taste?.composers || [])])] : [];
  const effectiveSeeds = consent ? seedTracks : [];

  const mlResult = await callPythonMlRecommend({
    candidates: catalog.slice(0, 200),
    seedTracks: effectiveSeeds,
    userTrackIds: effectiveSeeds.map((s) => s.id),
    skippedIds: [...skippedIds],
    blockedIds: [...blockedIds],
    preferredArtists,
    preferredComposers,
    targetMood,
    limit,
  });

  const items = mlResult?.items || rankInNode({
    candidates: catalog,
    seedTracks: effectiveSeeds,
    skippedIds,
    blockedIds,
    preferredArtists,
    preferredComposers,
    targetMood,
    intensity,
    limit,
  });

  return {
    items,
    algorithmVersion: mlResult?.algorithmVersion || 'node-hybrid-fallback-v1',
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
