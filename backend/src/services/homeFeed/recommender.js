/**
 * Original TamilTune recommendation, trending, new-release, and smart-rotation engine.
 * Pure scoring & ranking functions (no network calls, deterministic under seeded RNG).
 */
import { RECOMMENDATION_WEIGHTS, TRENDING_ANTI_SPAM } from './config.js';
import { istTimeOfDaySlot } from './seed.js';
import { collapseDuplicates } from '../related/identity.js';
import { canonMovie } from './normalize.js';

const DAY_MS = 86400e3;
const HOUR_MS = 3600e3;

const splitNames = (raw) =>
  String(raw || '')
    .split(/[,&]|\band\b/i)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x.length >= 2);

const yearNum = (s) => {
  const y = Number.parseInt(s?.year, 10);
  return Number.isFinite(y) && y >= 1950 && y <= 2100 ? y : null;
};

const releaseTimestamp = (s, now = Date.now()) => {
  if (s?.releaseDate) {
    const t = Date.parse(s.releaseDate);
    if (Number.isFinite(t)) return t;
  }
  const y = yearNum(s);
  if (y) return Date.UTC(y, 6, 1);
  return now - 5 * 365 * DAY_MS;
};

const inferMood = (s) => {
  const text = `${s?.title || ''} ${s?.album || ''} ${s?.genre || ''} ${s?.language || ''}`.toLowerCase();
  if (/\b(gaana|gana|kuthu|mass|dappankuthu|dance)\b/.test(text)) return 'gana';
  if (/\b(love|romantic|kadhal|kaadhal|melody|melodies|unplugged)\b/.test(text)) return 'melody';
  if (/\b(sad|pain|breakup|soul|bgm|instrumental)\b/.test(text)) return 'soul';
  return 'general';
};

/**
 * Computes real trending scores using unique listeners, meaningful plays, recent growth,
 * favourites, playlist additions, completion rates, and exponential time decay.
 * Caps per-user contributions to prevent artificial repeat plays from dominating.
 */
export function scoreTrending(candidates, events = [], { favoritesCount = new Map(), playlistAddsCount = new Map(), now = Date.now() } = {}) {
  const stats = new Map(); // songId -> { users: Map<userId, count>, recentPlays, priorPlays, completions, totalPlays, lastPlayedMs }
  const growthCutoff = now - TRENDING_ANTI_SPAM.recentGrowthWindowHours * HOUR_MS;

  for (const e of events || []) {
    if (!e?.songId) continue;
    const meaningful = e.completed || (e.listenedSec ?? 0) >= 30;
    if (!meaningful) continue;
    const ts = new Date(e.playedAt).getTime();
    if (!Number.isFinite(ts) || ts > now) continue;

    let st = stats.get(e.songId);
    if (!st) {
      st = { users: new Map(), recentPlays: 0, priorPlays: 0, completions: 0, totalPlays: 0, lastPlayedMs: 0 };
      stats.set(e.songId, st);
    }
    const uid = e.userId || 'anon';
    const userPlays = st.users.get(uid) || 0;
    if (userPlays < TRENDING_ANTI_SPAM.maxPlaysPerUser) {
      st.users.set(uid, userPlays + 1);
      if (ts >= growthCutoff) st.recentPlays += 1;
      else st.priorPlays += 1;
      if (e.completed) st.completions += 1;
      st.totalPlays += 1;
    }
    if (ts > st.lastPlayedMs) st.lastPlayedMs = ts;
  }

  const uniqueDeduped = collapseDuplicates((candidates || []).filter((s) => s?.id));
  return uniqueDeduped
    .map((song, idx) => {
      const st = stats.get(song.id);
      const uniqueListeners = st ? st.users.size : 0;
      const favs = favoritesCount.get(song.id) || 0;
      const plAdds = playlistAddsCount.get(song.id) || 0;
      const completionRate = st && st.totalPlays > 0 ? st.completions / st.totalPlays : 0;
      const ageHours = st && st.lastPlayedMs ? Math.max(0, (now - st.lastPlayedMs) / HOUR_MS) : TRENDING_ANTI_SPAM.halfLifeHours;
      const decay = Math.pow(0.5, ageHours / TRENDING_ANTI_SPAM.halfLifeHours);
      const growthRatio = st ? (st.recentPlays + 1) / (st.priorPlays + 1) : 1;

      const activityScore =
        uniqueListeners * 3.0 +
        (st?.totalPlays || 0) * 1.2 +
        Math.min(3, growthRatio) * 1.5 +
        favs * 2.5 +
        plAdds * 2.0 +
        completionRate * 2.0;

      const providerRankPrior = Math.max(0, 1 - idx / Math.max(uniqueDeduped.length, 1));
      const hasRealActivity = activityScore > 0;
      const totalScore = hasRealActivity ? activityScore * decay + providerRankPrior * 0.5 : providerRankPrior;

      return {
        song: { ...song, trendSource: hasRealActivity ? 'listener-activity' : 'provider-popular' },
        score: totalScore,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.song);
}

/**
 * Ranks verified new releases: prioritizes recent Tamil music, sorts newest first,
 * rejects clearly old tracks, and deduplicates re-releases/compilations.
 */
export function rankNewReleases(candidates, now = Date.now()) {
  const currentYear = new Date(now).getUTCFullYear();
  const minYear = currentYear - 1;
  const deduped = collapseDuplicates((candidates || []).filter((s) => s?.id));
  const recentOnly = deduped.filter((s) => {
    const y = yearNum(s);
    if (!y) return false;
    if (y < minYear || y > currentYear + 1) return false;
    // Avoid compilation albums masquerading as new releases when movie/album says hits/best of/collection
    const alb = String(s.album || '').toLowerCase();
    if (/\b(best of|greatest hits|evergreen|nonstop|collection|top \d+)\b/.test(alb)) return false;
    return true;
  });
  return recentOnly.sort((a, b) => releaseTimestamp(b, now) - releaseTimestamp(a, now));
}

/**
 * Builds a normalized user preference profile from listening history, favorites,
 * play events (completion + skips + time-of-day), playlists, and onboarding taste.
 */
export function buildUserProfile({ history = [], favorites = [], playEvents = [], playlists = [], taste = null, now = Date.now() } = {}) {
  const artistWeights = new Map();
  const composerWeights = new Map();
  const genreWeights = new Map();
  const languageWeights = new Map();
  const yearCounts = [];
  const timeSlotMoods = new Map();
  const completionBySong = new Map();
  const playCountBySong = new Map();
  const skippedSongIds = new Set();
  const favoriteSongIds = new Set();
  const playlistSongIds = new Set();
  const lastPlayedAtBySong = new Map();

  const bump = (map, key, val) => {
    const k = String(key || '').trim().toLowerCase();
    if (k) map.set(k, (map.get(k) || 0) + val);
  };

  for (const l of taste?.languages || []) bump(languageWeights, l, 4);
  for (const a of taste?.artists || []) bump(artistWeights, a, 3);
  for (const c of taste?.composers || []) bump(composerWeights, c, 3);

  for (const fav of favorites || []) {
    const s = fav?.song || fav;
    if (!s?.id) continue;
    favoriteSongIds.add(s.id);
    for (const a of splitNames(s.singers || s.artist)) bump(artistWeights, a, 3);
    if (s.composer || s.music) bump(composerWeights, s.composer || s.music, 2.5);
    bump(genreWeights, inferMood(s), 2);
    if (s.language) bump(languageWeights, s.language, 2);
    const y = yearNum(s);
    if (y) yearCounts.push(y);
  }

  for (const pl of playlists || []) {
    for (const item of pl?.songs || []) {
      const s = item?.song || item;
      if (!s?.id) continue;
      playlistSongIds.add(s.id);
      for (const a of splitNames(s.singers || s.artist)) bump(artistWeights, a, 2);
      if (s.composer || s.music) bump(composerWeights, s.composer || s.music, 1.5);
    }
  }

  for (const ev of playEvents || []) {
    const s = ev?.song;
    const sid = ev?.songId || s?.id;
    if (!sid) continue;
    const ts = new Date(ev.playedAt || now).getTime();
    if (Number.isFinite(ts)) {
      const prev = lastPlayedAtBySong.get(sid) || 0;
      if (ts > prev) lastPlayedAtBySong.set(sid, ts);
    }
    const dur = Number(s?.duration) || 180;
    const listened = Number(ev.listenedSec) || 0;
    const ratio = ev.completed ? 1 : Math.min(1, Math.max(0, listened / dur));
    completionBySong.set(sid, Math.max(completionBySong.get(sid) || 0, ratio));

    if (!ev.completed && listened > 0 && listened < 20 && ts >= now - 14 * DAY_MS) {
      skippedSongIds.add(sid);
    } else if (ev.completed || listened >= 30) {
      playCountBySong.set(sid, (playCountBySong.get(sid) || 0) + 1);
      if (s) {
        for (const a of splitNames(s.singers || s.artist)) bump(artistWeights, a, 1 + ratio);
        if (s.composer || s.music) bump(composerWeights, s.composer || s.music, 1 + ratio);
        const mood = inferMood(s);
        bump(genreWeights, mood, 1 + ratio);
        const slot = istTimeOfDaySlot(ts || now);
        if (!timeSlotMoods.has(slot)) timeSlotMoods.set(slot, new Map());
        bump(timeSlotMoods.get(slot), mood, 1);
        const y = yearNum(s);
        if (y) yearCounts.push(y);
      }
    }
  }

  for (const h of history || []) {
    const s = h?.song || h;
    if (!s?.id) continue;
    const ts = new Date(h.playedAt || now).getTime();
    if (Number.isFinite(ts)) {
      const prev = lastPlayedAtBySong.get(s.id) || 0;
      if (ts > prev) lastPlayedAtBySong.set(s.id, ts);
    }
    if (!playCountBySong.has(s.id)) playCountBySong.set(s.id, 1);
    for (const a of splitNames(s.singers || s.artist)) bump(artistWeights, a, 1);
  }

  const preferredYear = yearCounts.length
    ? Math.round(yearCounts.reduce((a, b) => a + b, 0) / yearCounts.length)
    : null;

  const hasSignals = artistWeights.size > 0 || composerWeights.size > 0 || favoriteSongIds.size > 0 || playCountBySong.size > 0;
  return {
    hasSignals,
    artistWeights,
    composerWeights,
    genreWeights,
    languageWeights,
    preferredYear,
    currentSlot: istTimeOfDaySlot(now),
    timeSlotMoods,
    completionBySong,
    playCountBySong,
    skippedSongIds,
    favoriteSongIds,
    playlistSongIds,
    lastPlayedAtBySong,
  };
}

const maxMapVal = (m) => {
  let max = 0;
  for (const v of m.values()) if (v > max) max = v;
  return max || 1;
};

/**
 * Scores a single candidate song using configurable recommendation weights:
 * 40% listening preferences, 20% related artists & composers, 15% trending,
 * 15% new releases, 10% discovery/hidden gems.
 */
export function scorePersonalized(song, profile, { trendingSet = new Set(), newReleaseSet = new Set(), weights = RECOMMENDATION_WEIGHTS, now = Date.now() } = {}) {
  if (!song?.id) return 0;
  const maxArtist = maxMapVal(profile.artistWeights);
  const maxComposer = maxMapVal(profile.composerWeights);
  const maxGenre = maxMapVal(profile.genreWeights);

  const artists = splitNames(song.singers || song.artist);
  let artistScore = 0;
  for (const a of artists) artistScore = Math.max(artistScore, (profile.artistWeights.get(a) || 0) / maxArtist);

  const composer = String(song.composer || song.music || '').trim().toLowerCase();
  const composerScore = composer ? (profile.composerWeights.get(composer) || 0) / maxComposer : 0;

  const mood = inferMood(song);
  const genreScore = (profile.genreWeights.get(mood) || 0) / maxGenre;
  const slotMap = profile.timeSlotMoods.get(profile.currentSlot);
  const slotScore = slotMap ? Math.min(1, (slotMap.get(mood) || 0) / maxMapVal(slotMap)) : 0;

  const y = yearNum(song);
  const yearScore = profile.preferredYear && y ? Math.max(0, 1 - Math.abs(y - profile.preferredYear) / 25) : 0.4;

  const prefScore = artistScore * 0.45 + genreScore * 0.25 + slotScore * 0.15 + yearScore * 0.15;
  const relatedScore = Math.max(artistScore * 0.5, composerScore * 0.9);
  const trendScore = trendingSet.has(song.id) ? 1 : 0.15;
  const newScore = newReleaseSet.has(song.id) ? 1 : 0.1;

  const plays = profile.playCountBySong.get(song.id) || 0;
  const isUnplayed = plays === 0;
  const discoveryScore = isUnplayed ? 1 : 0.2;

  let total =
    prefScore * weights.listeningPreferences +
    relatedScore * weights.relatedArtistsComposers +
    trendScore * weights.trendingMusic +
    newScore * weights.newReleases +
    discoveryScore * weights.discoveryHiddenGems;

  // Boost repeated favorites that haven't been played recently (controlled rediscovery)
  const lastPlayed = profile.lastPlayedAtBySong.get(song.id) || 0;
  if (profile.favoriteSongIds.has(song.id) && lastPlayed > 0 && now - lastPlayed > 21 * DAY_MS) {
    total *= 1.35;
  }
  // Reduce exposure for recently skipped songs
  if (profile.skippedSongIds.has(song.id)) {
    total *= 0.2;
  }
  return total;
}

export function rankPersonalized(candidates, profile, context = {}) {
  const deduped = collapseDuplicates((candidates || []).filter((s) => s?.id));
  return deduped
    .map((song) => ({ song, score: scorePersonalized(song, profile, context) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.song);
}

/** Older favourites (> 14 days since last play, or liked and not in recent 24h) for "Rediscover Old Favourites". */
export function pickRediscoverFavourites(favorites = [], profile, now = Date.now()) {
  const cutoff = now - 14 * DAY_MS;
  return collapseDuplicates(
    (favorites || [])
      .map((f) => f?.song || f)
      .filter((s) => s?.id && !profile.skippedSongIds.has(s.id) && (profile.lastPlayedAtBySong.get(s.id) || 0) < cutoff)
  );
}

/** Lesser-repeated, non-skipped quality tracks for "Hidden Gems". */
export function pickHiddenGems(candidates, profile, trendingSet = new Set()) {
  return collapseDuplicates(
    (candidates || []).filter((s) => {
      if (!s?.id || profile.skippedSongIds.has(s.id)) return false;
      if ((profile.playCountBySong.get(s.id) || 0) > 1) return false;
      return !trendingSet.has(s.id);
    })
  );
}

/** Builds "Because You Listened To <Artist/Song>" seed and matching pool. */
export function pickBecauseYouListenedTo(recentHistory = [], candidates = []) {
  const anchor = (recentHistory || []).find((s) => s?.id && (s.artist || s.singers));
  if (!anchor) return { title: 'Because you listened to Tamil hits', pool: [] };
  const anchorArtists = splitNames(anchor.singers || anchor.artist);
  const anchorMovie = canonMovie(anchor);
  const pool = (candidates || []).filter((s) => {
    if (!s?.id || s.id === anchor.id) return false;
    const sArtists = splitNames(s.singers || s.artist);
    return sArtists.some((a) => anchorArtists.includes(a)) || (anchorMovie && canonMovie(s) === anchorMovie);
  });
  const displayArtist = String(anchor.singers || anchor.artist).split(/[,&]/)[0].trim();
  return {
    title: displayArtist ? `Because you listened to ${displayArtist}` : `Because you listened to ${anchor.title}`,
    pool,
  };
}
