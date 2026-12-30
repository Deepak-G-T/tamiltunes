/**
 * Stage 1: Smart Queue Retrieval
 * Gathers up to 200 Tamil-only, version-deduped candidates from DB songs, cached feeds,
 * and at most 3 upstream provider calls per request (falling back to cached pool on error).
 */
import { applyCachedEnrichment, measureMetadataCoverage, schedulePoolEnrichment } from './enrich.js';
import { isSpamTrack } from '../music/providerManager.js';
import { areSameSongGroup, collapseSongGroups } from '../dedupe/songGroups.js';

export const MAX_CANDIDATES = 200;
export const MAX_POOL_SIZE = 500;
export const MAX_UPSTREAM_CALLS = 3;
export const POOL_CACHE_TTL_MS = 10 * 60 * 1000;

const NON_TAMIL_LANGS = new Set([
  'hindi', 'telugu', 'kannada', 'malayalam', 'punjabi', 'english',
  'bhojpuri', 'marathi', 'bengali', 'gujarati', 'urdu', 'oriya', 'odia',
]);

const NON_TAMIL_TAG_RE = /\[(?:hindi|telugu|kannada|malayalam|punjabi|english|dubbed)\]|-\s*(?:hindi|telugu|kannada|malayalam)\b/i;
const VERSION_SUFFIX_RE = /\s*(?:\((?:[^)]*(?:remix|lo-?fi|slowed|reverb|unplugged|acoustic|karaoke|instrumental|8d|mashup|cover|reprise|live|version|from\s+[^)]+)[^)]*)\)|\[(?:[^\]]*(?:remix|lo-?fi|slowed|reverb|unplugged|acoustic|karaoke|instrumental|8d|mashup|cover|reprise|live|version)[^\]]*)\])\s*/gi;

export function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(VERSION_SUFFIX_RE, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitPeople(raw) {
  return String(raw || '')
    .split(/[,&/;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isTamilTrack(song) {
  if (!song) return false;
  const lang = String(song.language || '').trim().toLowerCase();
  if (lang && NON_TAMIL_LANGS.has(lang)) return false;
  const text = `${song.title || ''} ${song.album || ''}`;
  if (NON_TAMIL_TAG_RE.test(text)) return false;
  if (isSpamTrack(song)) return false;
  return true;
}

export function extractYear(song) {
  const y = Number(song?.year);
  if (Number.isInteger(y) && y >= 1940 && y <= 2100) return y;
  return null;
}

export function metadataTokens(song) {
  const tokens = [];
  for (const c of splitPeople(song?.composer)) tokens.push(`comp:${c}`);
  for (const s of splitPeople(song?.singers || song?.artist)) tokens.push(`art:${s}`);
  const album = String(song?.album || '').trim().toLowerCase();
  if (album && album !== 'tamil single') tokens.push(`alb:${album}`);
  const y = extractYear(song);
  if (y) tokens.push(`era:${Math.floor(y / 10) * 10}s`);
  for (const g of splitPeople(song?.genreTags)) tokens.push(`gen:${g}`);
  if (song?.moodTag) tokens.push(`mood:${String(song.moodTag).trim().toLowerCase()}`);
  return tokens;
}

/** Compute TF-IDF cosine similarity between seed and every pool song. */
export function computeTfIdfSimilarities(seed, pool) {
  const docs = [seed, ...pool];
  const df = new Map();
  const docTokens = docs.map((s) => {
    const t = metadataTokens(s);
    for (const tok of new Set(t)) df.set(tok, (df.get(tok) || 0) + 1);
    return t;
  });

  const N = docs.length;
  const vectorize = (tokens) => {
    const tf = new Map();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) || 0) + 1);
    const vec = new Map();
    let normSq = 0;
    for (const [tok, count] of tf.entries()) {
      const idf = Math.log((N + 1) / ((df.get(tok) || 0) + 1)) + 1;
      const w = (count / Math.max(1, tokens.length)) * idf;
      vec.set(tok, w);
      normSq += w * w;
    }
    return { vec, norm: Math.sqrt(normSq) || 1 };
  };

  const seedVec = vectorize(docTokens[0]);
  const sims = new Map();
  for (let i = 0; i < pool.length; i += 1) {
    const cand = pool[i];
    const candVec = vectorize(docTokens[i + 1]);
    let dot = 0;
    for (const [tok, w] of seedVec.vec.entries()) {
      const cw = candVec.vec.get(tok);
      if (cw) dot += w * cw;
    }
    sims.set(cand.id, dot / (seedVec.norm * candVec.norm));
  }
  return sims;
}

// Module-level pool cache (survives transient upstream failures)
let poolCache = { songs: [], fetchedAt: 0 };

export function resetPoolCacheForTests() {
  poolCache = { songs: [], fetchedAt: 0 };
}

export function getCachedPoolSnapshot() {
  return [...poolCache.songs];
}

function addSongToMap(map, song, { maxPoolSize = MAX_POOL_SIZE, protectedIds = new Set(), onEvict = null } = {}) {
  if (!song || !song.id || !isTamilTrack(song)) return;
  const existing = map.get(song.id);
  if (!existing) {
    if (map.size >= maxPoolSize) {
      let evictKey;
      for (const k of map.keys()) {
        if (!protectedIds.has(k)) {
          evictKey = k;
          break;
        }
      }
      if (evictKey !== undefined) {
        map.delete(evictKey);
        onEvict?.();
      }
    }
    map.set(song.id, { ...song });
  } else {
    map.set(song.id, {
      ...existing,
      ...song,
      composer: song.composer || existing.composer,
      singers: song.singers || existing.singers,
      year: song.year || existing.year,
      genreTags: song.genreTags || existing.genreTags,
      moodTag: song.moodTag || existing.moodTag,
    });
  }
}

export function creditedArtistsSet(song) {
  return new Set([...splitPeople(song?.artist), ...splitPeople(song?.singers)]);
}

export function artistsOverlap(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return true;
  for (const a of setA) {
    if (setB.has(a)) return true;
  }
  return false;
}

export function isSameSongTitleAndArtist(a, b) {
  const t1 = normalizeTitle(a?.title);
  const t2 = normalizeTitle(b?.title);
  if (!t1 || !t2 || t1 !== t2) return false;
  return artistsOverlap(creditedArtistsSet(a), creditedArtistsSet(b));
}

export function dedupeIdentityKey(song) {
  const title = normalizeTitle(song?.title);
  if (!title) return '';
  const artists = [...creditedArtistsSet(song)].sort().join(',');
  return `${title}::${artists}`;
}

/**
 * Build/refresh the retrieval pool from DB songs, cached feed/search results,
 * and at most 3 upstream provider calls per request.
 */
export async function buildRetrievalPool({
  seed,
  db,
  provider,
  now = Date.now(),
  extraPool = [],
  maxPoolSize = MAX_POOL_SIZE,
  protectedIds = new Set(),
} = {}) {
  const byId = new Map();
  let evictedCount = 0;
  const protectedSet = new Set(protectedIds);
  if (seed?.id) protectedSet.add(seed.id);
  const addOpts = {
    maxPoolSize,
    protectedIds: protectedSet,
    onEvict: () => { evictedCount += 1; },
  };

  // 1. Seed from existing DB songs
  if (db?.song?.findMany) {
    try {
      const dbSongs = await db.song.findMany({ take: maxPoolSize });
      for (const s of dbSongs || []) addSongToMap(byId, s, addOpts);
    } catch { /* non-fatal */ }
  }

  // 2. Seed from caller-supplied cached/fixture pool & in-memory cache
  for (const s of extraPool || []) addSongToMap(byId, s, addOpts);
  for (const s of poolCache.songs) addSongToMap(byId, s, addOpts);

  // 3. Up to MAX_UPSTREAM_CALLS (3) provider calls when cache is cold or seed needs neighbors
  let upstreamCalls = 0;
  let upstreamFailed = false;
  const cacheFresh = poolCache.songs.length > 0 && (now - poolCache.fetchedAt) < POOL_CACHE_TTL_MS;

  const tryCall = async (fn) => {
    if (upstreamCalls >= MAX_UPSTREAM_CALLS || typeof fn !== 'function') return null;
    upstreamCalls += 1;
    try {
      return await fn();
    } catch {
      upstreamFailed = true;
      return null;
    }
  };

  if (provider && (!cacheFresh || byId.size < 40)) {
    const feed = await tryCall(() => provider.getHomeFeed?.());
    if (feed && typeof feed === 'object') {
      for (const val of Object.values(feed)) {
        if (Array.isArray(val)) {
          for (const s of val) addSongToMap(byId, s, addOpts);
        }
      }
    }
  }

  if (provider && seed && upstreamCalls < MAX_UPSTREAM_CALLS) {
    const creatorQuery = splitPeople(seed.composer || seed.artist)[0];
    if (creatorQuery) {
      const res = await tryCall(() => provider.search?.(creatorQuery, 'songs'));
      for (const s of res?.songs || []) addSongToMap(byId, s, addOpts);
    }
  }

  if (provider && seed && upstreamCalls < MAX_UPSTREAM_CALLS) {
    const albumQuery = String(seed.album || '').trim();
    if (albumQuery && albumQuery.toLowerCase() !== 'tamil single') {
      const res = await tryCall(() => provider.search?.(albumQuery, 'songs'));
      for (const s of res?.songs || []) addSongToMap(byId, s, addOpts);
    }
  }

  const songs = Array.from(byId.values());
  applyCachedEnrichment(songs, { now });
  if (songs.length > 0) {
    poolCache = { songs, fetchedAt: now };
  }

  const untaggedMoodCount = songs.filter((s) => !s.moodTag).length;
  return {
    songs,
    stats: {
      poolSize: songs.length,
      untaggedMoodCount,
      upstreamCalls,
      evictedCount,
      usedCachedFallback: upstreamFailed && poolCache.songs.length > 0,
      metadataCoverage: measureMetadataCoverage(songs),
    },
  };
}

/** Compute co-occurrence counts with seedId across playlists and favorites. */
async function computeCoOccurrence(seedId, db) {
  const counts = new Map();
  if (!seedId || !db) return counts;

  try {
    if (db.playlist?.findMany) {
      const pls = await db.playlist.findMany({ include: { songs: true }, take: 200 });
      for (const pl of pls || []) {
        const ids = (pl.songs || []).map((ps) => ps.songId).filter(Boolean);
        if (!ids.includes(seedId)) continue;
        for (const id of ids) {
          if (id !== seedId) counts.set(id, (counts.get(id) || 0) + 1);
        }
      }
    }
  } catch { /* non-fatal */ }

  try {
    if (db.favorite?.findMany) {
      const favs = await db.favorite.findMany({ take: 500 });
      const byUser = new Map();
      for (const f of favs || []) {
        if (!f.userId || !f.songId) continue;
        if (!byUser.has(f.userId)) byUser.set(f.userId, new Set());
        byUser.get(f.userId).add(f.songId);
      }
      for (const set of byUser.values()) {
        if (!set.has(seedId)) continue;
        for (const id of set) {
          if (id !== seedId) counts.set(id, (counts.get(id) || 0) + 1);
        }
      }
    }
  } catch { /* non-fatal */ }

  return counts;
}

/**
 * Retrieve up to 200 deduped Tamil candidates with retrieval metadata.
 */
export async function retrieveCandidates({
  seed,
  userId = null,
  db = null,
  provider = null,
  extraPool = [],
  excludeSongs = [],
  limit = MAX_CANDIDATES,
  now = Date.now(),
} = {}) {
  if (!seed || !seed.id) return { candidates: [], stats: { poolSize: 0, untaggedMoodCount: 0, upstreamCalls: 0 } };

  const { songs: pool, stats } = await buildRetrievalPool({ seed, db, provider, extraPool, now });
  // Fire-and-forget enrichment: never blocks the queue response
  if (provider && typeof provider.getSong === 'function') {
    schedulePoolEnrichment({
      pool: poolCache.songs.length ? poolCache.songs : pool,
      provider,
      now,
    });
  }
  const seedNormTitle = normalizeTitle(seed.title);
  const seedAlbum = String(seed.album || '').trim().toLowerCase();
  const seedCreators = new Set([...splitPeople(seed.composer), ...splitPeople(seed.singers), ...splitPeople(seed.artist)]);
  const seedYear = extractYear(seed);

  const coOcc = await computeCoOccurrence(seed.id, db);

  // User favorites & history songs if authenticated
  const userFavIds = new Set();
  const userHistoryIds = new Set();
  if (userId && db) {
    try {
      const favs = await db.favorite?.findMany?.({ where: { userId }, take: 100 });
      for (const f of favs || []) if (f.songId) userFavIds.add(f.songId);
      const hist = await db.listeningHistory?.findMany?.({ where: { userId }, take: 100 });
      for (const h of hist || []) if (h.songId) userHistoryIds.add(h.songId);
    } catch { /* non-fatal */ }
  }

  const filteredPool = pool.filter((s) => s.id !== seed.id && isTamilTrack(s));
  const tfidf = computeTfIdfSimilarities(seed, filteredPool);

  const enriched = filteredPool.map((song) => {
    const sources = [];
    const candAlbum = String(song.album || '').trim().toLowerCase();
    const sameAlbum = Boolean(seedAlbum && candAlbum && candAlbum === seedAlbum && seedAlbum !== 'tamil single');
    if (sameAlbum) sources.push('same_album');

    const candCreators = [...splitPeople(song.composer), ...splitPeople(song.singers), ...splitPeople(song.artist)];
    const sameCreator = candCreators.some((c) => seedCreators.has(c));
    if (sameCreator) sources.push('same_creator');

    const candYear = extractYear(song);
    const yearDiff = seedYear && candYear ? Math.abs(seedYear - candYear) : null;
    if (yearDiff !== null && yearDiff <= 3) sources.push('year_near');

    const tfidfScore = tfidf.get(song.id) || 0;
    if (tfidfScore > 0.05) sources.push('tfidf');

    const coCount = coOcc.get(song.id) || 0;
    if (coCount > 0) sources.push('co_occurrence');

    if (userFavIds.has(song.id) || userHistoryIds.has(song.id)) sources.push('user_library');
    if ((song.playCount || 0) > 0 || sources.length === 0) sources.push('trending');

    const retrievalPriority =
      (sameAlbum ? 3 : 0) +
      (sameCreator ? 2.5 : 0) +
      (yearDiff !== null && yearDiff <= 3 ? 1.5 : 0) +
      tfidfScore * 3 +
      Math.min(2, coCount * 0.5) +
      (userFavIds.has(song.id) ? 1 : 0);

    return {
      ...song,
      _retrieval: {
        sources,
        sameAlbum,
        sameCreator,
        yearDiff,
        tfidfScore,
        coOccurrenceCount: coCount,
        retrievalPriority,
      },
    };
  });

  // Sort by retrieval priority before deduping & capping at 200
  enriched.sort((a, b) => b._retrieval.retrievalPriority - a._retrieval.retrievalPriority);

  // Dedupe versions and cross-ID-family duplicates using transitive songGroups (normalized title + artist-set overlap)
  // AND strip queue-only version suffixes like (Slowed)/(Lo-Fi) via isSameSongTitleAndArtist.
  // Exclude seed, current song, recent played (last 50), existing queue items, and any member of same song group.
  const excluded = [seed, ...(Array.isArray(excludeSongs) ? excludeSongs.filter(Boolean) : [])];
  const groups = collapseSongGroups(enriched);
  const deduped = [];
  for (const g of groups) {
    if (g.members.some((m) => excluded.some((k) => areSameSongGroup(k, m) || isSameSongTitleAndArtist(k, m)))) continue;
    // Pick the highest-priority member from this group (enriched is already sorted by priority desc)
    const topRanked = g.members.reduce((best, cur) =>
      ((cur._retrieval?.retrievalPriority || 0) > (best._retrieval?.retrievalPriority || 0) ? cur : best)
    );
    if (deduped.some((kept) => isSameSongTitleAndArtist(kept, topRanked))) continue;
    deduped.push(topRanked);
    if (deduped.length >= limit) break;
  }

  return { candidates: deduped, stats };
}
