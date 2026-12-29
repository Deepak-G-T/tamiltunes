/**
 * Discovery Controller — serves TamilTune's AI Discovery endpoints
 * (Home, Recommendations, Similar, Song DNA, Feedback, Mood Universe,
 * Music Memory, Time Machine, Assistant, Living Playlist, and Privacy Controls).
 */
import { db } from '../prisma/client.js';
import { musicService } from '../services/music/providerManager.js';
import { isCompilationAlbumName, isValidSongArtworkUrl, mergeMetadataFieldByField } from '../services/music/songMetadata.js';
import { CURATED_TAMIL_SONGS } from '../services/music/localAudioProvider.js';
import { isSameSong, releaseRank } from '../services/related/identity.js';
import { getPersonalizedRecommendations } from '../services/discovery/discoveryEngine.js';
import { enrichTrackMetadata } from '../services/discovery/catalogueEnrichment.js';
import { buildCatalogueAuditReport, isStagingDiagnosticsEnabled } from '../services/discovery/catalogueAudit.js';
import { MOOD_UNIVERSE, buildMoodJourney, classifyTrackMoods, filterStrictTamilTracks, resolveMood } from '../services/discovery/moodUniverse.js';
import { buildSongDna } from '../services/discovery/songDna.js';
import { analyzeMusicMemory, buildTimeMachine } from '../services/discovery/memoryAndTimeMachine.js';
import { generateLivingPlaylist, runDiscoveryAssistant, resetAssistantSession } from '../services/discovery/livingPlaylistAndAssistant.js';
import { getAiProviderHealth } from '../services/discovery/providers/aiProviderRouter.js';

const VALID_FEEDBACK = new Set(['like', 'unlike', 'skip', 'hide', 'replay', 'queue']);

function splitArtistNames(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return [...new Set(
    raw
      .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
  )];
}

export function normalizeDiscoveryTrack(song) {
  if (!song || !song.id) return song;
  const existingSingers = Array.isArray(song.singers)
    ? song.singers.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const singers = existingSingers.length ? existingSingers : splitArtistNames(song.artist);
  const artist = (song.artist && String(song.artist).trim()) || singers.join(', ');
  const composer = (song.composer && String(song.composer).trim()) || '';
  const rawYear = Number(song.year);
  const year = Number.isFinite(rawYear) && rawYear >= 1940 && rawYear <= 2035 ? rawYear : undefined;
  const language = song.language ? String(song.language).trim().toLowerCase() : undefined;
  let normalized = {
    ...song,
    artist,
    singers,
    composer,
    image: isValidSongArtworkUrl(song.image) ? song.image : null,
    ...(year !== undefined ? { year } : {}),
    ...(language ? { language } : {}),
  };
  if (isCompilationAlbumName(normalized.album) || !normalized.image) {
    const curatedOrig = CURATED_TAMIL_SONGS.find(
      (o) => o.id !== normalized.id && releaseRank(o) === 0 && isSameSong(normalized, o) && isValidSongArtworkUrl(o.image)
    );
    if (curatedOrig) {
      normalized = mergeMetadataFieldByField(normalized, curatedOrig, { confidence: 0.92 });
    } else if (isCompilationAlbumName(normalized.album)) {
      // Do not surface a compilation/collection cover as the song's album artwork
      normalized = { ...normalized, image: null };
    }
  }
  return normalized;
}

async function loadCatalogAndUserContext(userId, seedTrackId = null, { targetMood = null } = {}) {
  const moodDef = targetMood ? resolveMood(targetMood) : null;
  let songs = await db.song.findMany({ where: { isHidden: false }, take: 300 }).catch(() => []);
  if (!songs.length) {
    try {
      const res = await musicService.searchTracks('Tamil hits', { limit: 50 });
      songs = res?.results || res?.songs || [];
    } catch {
      songs = [];
    }
  }

  // Enrich with mood-specific provider tracks when a Mood Universe category is requested
  if (moodDef?.query) {
    try {
      const moodRes = await musicService.searchTracks(moodDef.query, { limit: 30 });
      const moodTracks = (moodRes?.results || moodRes?.songs || []).map((t) => ({
        ...t,
        _moodQueryMatch: moodDef.id,
      }));
      const seenIds = new Set(moodTracks.map((t) => t?.id).filter(Boolean));
      songs = [...moodTracks, ...songs.filter((s) => s?.id && !seenIds.has(s.id))];
    } catch {
      // Keep base catalog when mood provider search fails
    }
  }

  // Merge TrackFeature mood/tempo/energy metadata & user context in parallel
  const [featureRows, history, playEvents, favorites] = await Promise.all([
    db.trackFeature?.findMany?.({
      take: 300,
      select: { trackId: true, mood: true, tempo: true, energy: true, featureVector: true },
    }).catch(() => []) || [],
    userId ? (db.listeningHistory?.findMany?.({ where: { userId }, take: 100 }).catch(() => []) || []) : [],
    userId ? (db.playEvent?.findMany?.({ where: { userId }, take: 200 }).catch(() => []) || []) : [],
    userId ? (db.favorite?.findMany?.({ where: { userId }, take: 100 }).catch(() => []) || []) : [],
  ]);
  const featureByTrack = new Map(featureRows.filter((f) => f?.trackId).map((f) => [f.trackId, f]));

  songs = songs
    .map(normalizeDiscoveryTrack)
    .filter((s) => s?.id)
    .map((s) => {
      const tf = featureByTrack.get(s.id) || null;
      const fv = tf?.featureVector && typeof tf.featureVector === 'object' ? tf.featureVector : {};
      const merged = tf
        ? {
            ...s,
            mood: s.mood || tf.mood || undefined,
            energy: s.energy ?? tf.energy ?? undefined,
            tempo: s.tempo ?? tf.tempo ?? undefined,
            genre: s.genre || fv.genre || undefined,
            composer: s.composer || fv.composer || undefined,
            album: s.album || fv.album || undefined,
            year: s.year || fv.year || undefined,
            language: s.language || (fv.language && fv.language !== 'unknown' ? fv.language : undefined),
            trackFeature: tf,
          }
        : s;
      const enriched = enrichTrackMetadata(merged, { existingFeature: tf });
      return enriched ? { ...merged, ...enriched.normalizedSong, mood: merged.mood || enriched.trackFeaturePayload.mood || undefined, trackFeature: tf || enriched.trackFeaturePayload } : merged;
    });
  const songsById = Object.fromEntries(songs.map((s) => [s.id, s]));

  let seedTrack = seedTrackId ? songsById[seedTrackId] || null : null;
  if (seedTrackId && !seedTrack) {
    try {
      const rawSeed = await musicService.getSong(seedTrackId);
      seedTrack = rawSeed ? normalizeDiscoveryTrack(rawSeed) : null;
      if (seedTrack?.id) songsById[seedTrack.id] = seedTrack;
    } catch {
      seedTrack = null;
    }
  }

  const seedIds = [...new Set([...favorites.map((f) => f.songId), ...history.slice(0, 10).map((h) => h.songId)])];
  const seedTracks = seedIds.map((id) => songsById[id]).filter(Boolean);

  return { songs, songsById, seedTrack, seedTracks, history, playEvents, favorites };
}

export const getDiscoveryHome = async (req, res, next) => {
  try {
    const userId = req.user?.id || null;
    const { songs, songsById, seedTracks, history, playEvents, favorites } = await loadCatalogAndUserContext(userId);
    const rec = await getPersonalizedRecommendations({ userId, catalog: songs, seedTracks, limit: 16 });
    const memory = analyzeMusicMemory({ history, playEvents, favorites, songsById });
    let userFeedback = {};
    if (userId && db.discoveryFeedback?.findMany) {
      const fbRows = await db.discoveryFeedback.findMany({ where: { userId }, take: 500 }).catch(() => []);
      for (const row of [...fbRows].reverse()) {
        if (row?.trackId && (row.feedbackType === 'like' || row.feedbackType === 'skip')) {
          userFeedback[row.trackId] = row.feedbackType;
        }
      }
    }
    res.json({
      success: true,
      data: {
        recommendedForYou: rec.items,
        algorithmVersion: rec.algorithmVersion,
        personalizationConsent: rec.personalizationConsent,
        moods: MOOD_UNIVERSE,
        userFeedback,
        forgottenFavorites: memory.forgottenSongs.slice(0, 10),
        mostReplayed: memory.mostReplayed.slice(0, 10),
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getDiscoveryRecommendations = async (req, res, next) => {
  try {
    const userId = req.user?.id || null;
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const mood = req.query.mood ? String(req.query.mood) : null;
    const intensity = req.query.intensity ? Number(req.query.intensity) : 0.7;
    const { songs, seedTracks } = await loadCatalogAndUserContext(userId, null, { targetMood: mood });
    const rec = await getPersonalizedRecommendations({ userId, catalog: songs, seedTracks, targetMood: mood, intensity, limit });

    if (userId && rec.items.length && db.recommendationLog?.create) {
      Promise.all(
        rec.items.slice(0, 5).map((item) =>
          db.recommendationLog.create({
            data: {
              userId,
              trackId: item.id,
              algorithmVersion: rec.algorithmVersion,
              score: Number(item.score || 0),
              explanation: item.explanation || 'Recommended',
            },
          }).catch(() => null)
        )
      ).catch(() => {});
    }

    res.json({ success: true, data: rec });
  } catch (err) {
    next(err);
  }
};

export const getSimilarTracks = async (req, res, next) => {
  try {
    const { trackId } = req.params;
    const userId = req.user?.id || null;
    const { songs, seedTrack } = await loadCatalogAndUserContext(userId, trackId);
    if (!seedTrack) {
      return res.status(404).json({ success: false, message: 'Track not found' });
    }
    const rec = await getPersonalizedRecommendations({
      userId,
      catalog: songs.filter((s) => s.id !== seedTrack.id),
      seedTracks: [seedTrack],
      limit: Math.min(30, Math.max(1, Number(req.query.limit) || 15)),
    });
    res.json({ success: true, data: { sourceTrack: seedTrack, ...rec } });
  } catch (err) {
    next(err);
  }
};

export const getSongDna = async (req, res, next) => {
  try {
    const { trackId } = req.params;
    const { songs, seedTrack } = await loadCatalogAndUserContext(req.user?.id || null, trackId);
    if (!seedTrack) {
      return res.status(404).json({ success: false, message: 'Track not found' });
    }
    const tamilSongs = filterStrictTamilTracks(songs, { strictTamilOnly: true });
    const dna = buildSongDna(seedTrack, tamilSongs);
    res.json({ success: true, data: dna });
  } catch (err) {
    next(err);
  }
};

export const getDiscoveryFeedback = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const rows = await db.discoveryFeedback?.findMany?.({ where: { userId }, take: 500 }).catch(() => []) || [];
    const feedback = {};
    for (const row of [...rows].reverse()) {
      if (row?.trackId && (row.feedbackType === 'like' || row.feedbackType === 'skip')) {
        feedback[row.trackId] = row.feedbackType;
      }
    }
    res.json({ success: true, data: { feedback } });
  } catch (err) {
    next(err);
  }
};

export const postDiscoveryFeedback = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const { trackId, feedbackType } = req.body || {};
    if (!trackId || typeof trackId !== 'string' || !trackId.trim()) {
      return res.status(400).json({ success: false, message: 'trackId is required' });
    }
    if (!VALID_FEEDBACK.has(feedbackType)) {
      return res.status(400).json({ success: false, message: 'Invalid feedbackType' });
    }
    const cleanTrackId = trackId.trim().slice(0, 128);

    if (feedbackType === 'unlike') {
      await db.discoveryFeedback.deleteMany({
        where: { userId, trackId: cleanTrackId, feedbackType: 'like' },
      });
      return res.json({
        success: true,
        data: { trackId: cleanTrackId, feedbackType: null, removed: true },
      });
    }

    const existing = await db.discoveryFeedback.findMany({
      where: { userId, trackId: cleanTrackId },
      take: 20,
    }).catch(() => []);

    const sameExisting = existing.find((r) => r.feedbackType === feedbackType);
    if (sameExisting && (feedbackType === 'like' || feedbackType === 'skip')) {
      return res.json({ success: true, data: sameExisting, deduplicated: true });
    }

    // Keep Like and Skip mutually exclusive per (userId, trackId) without duplicate rows
    if (feedbackType === 'like' || feedbackType === 'skip') {
      await db.discoveryFeedback.deleteMany({
        where: { userId, trackId: cleanTrackId, feedbackType: feedbackType === 'like' ? 'skip' : 'like' },
      });
    }

    const created = await db.discoveryFeedback.create({
      data: { userId, trackId: cleanTrackId, feedbackType },
    });
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
};

export const postMoodSession = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const { mood, intensity = 0.7, journeySteps, excludeIds = [] } = req.body || {};
    const moodDef = resolveMood(mood);
    if (!moodDef) {
      return res.status(400).json({ success: false, message: 'Unsupported mood' });
    }
    const clampedIntensity = Math.max(0.1, Math.min(1.0, Number(intensity) || 0.7));
    if (userId && db.moodSession?.create) {
      await db.moodSession.create({ data: { userId, mood: moodDef.id, intensity: clampedIntensity } }).catch(() => null);
    }
    const { songs, seedTracks } = await loadCatalogAndUserContext(userId, null, { targetMood: moodDef.id });
    const rec = await getPersonalizedRecommendations({
      userId,
      catalog: songs,
      seedTracks,
      targetMood: moodDef.id,
      intensity: clampedIntensity,
      excludeIds: Array.isArray(excludeIds) ? excludeIds.slice(0, 100) : [],
      limit: 20,
    });
    const journey = Array.isArray(journeySteps) && journeySteps.length >= 2
      ? buildMoodJourney(journeySteps, songs)
      : buildMoodJourney([moodDef.id, 'peaceful-morning', 'motivation'], songs);
    const lowConfidenceCount = rec.items.slice(0, 5).filter((it) => classifyTrackMoods(it).isLowConfidence).length;
    const lowConfidenceNotice = !rec.notice && rec.items.length > 0 && lowConfidenceCount >= Math.ceil(Math.min(5, rec.items.length) * 0.6)
      ? 'Some matched tracks rely on partial mood signals; no unrelated filler tracks were added.'
      : null;
    res.json({
      success: true,
      data: {
        mood: moodDef,
        intensity: clampedIntensity,
        tracks: rec.items,
        notice: rec.notice || null,
        lowConfidenceNotice,
        journey,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getMusicMemories = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const query = String(req.query.q || '');
    const { songsById, history, playEvents, favorites } = await loadCatalogAndUserContext(userId);
    const data = analyzeMusicMemory({ history, playEvents, favorites, songsById, query });
    data.forgottenSongs = filterStrictTamilTracks(data.forgottenSongs, { strictTamilOnly: true });
    data.mostReplayed = filterStrictTamilTracks(data.mostReplayed, { strictTamilOnly: true });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getTimeMachine = async (req, res, next) => {
  try {
    const decade = String(req.query.decade || '2000s');
    const composer = String(req.query.composer || '');
    const singer = String(req.query.singer || '');
    const movie = String(req.query.movie || '');
    const { songs } = await loadCatalogAndUserContext(req.user?.id || null);
    const tamilSongs = filterStrictTamilTracks(songs, { strictTamilOnly: true });
    const data = buildTimeMachine({ catalog: tamilSongs, decade, composer, singer, movie });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const postDiscoveryAssistant = async (req, res, next) => {
  try {
    const userId = req.user?.id || null;
    const message = String(req.body?.message || '').trim();
    const reset = Boolean(req.body?.reset);
    const filterPatch = req.body?.filterPatch && typeof req.body.filterPatch === 'object' ? req.body.filterPatch : null;
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 80) : null;
    if (!message || message.length > 300) {
      return res.status(400).json({ success: false, message: 'Message must be 1-300 characters' });
    }
    const currentTrackId = req.body?.currentTrackId ? String(req.body.currentTrackId) : null;
    const { songs, songsById, seedTrack, history, playEvents, favorites } = await loadCatalogAndUserContext(userId, currentTrackId);
    const data = await runDiscoveryAssistant({
      userId,
      sessionId,
      reset,
      filterPatch,
      message,
      catalog: songs,
      currentTrack: seedTrack,
      history,
      playEvents,
      favorites,
      songsById,
      searchTracksFn: async (q) => {
        const res = await musicService.searchTracks(q, { limit: 50, lang: 'tamil' });
        const list = res?.results || res?.songs || [];
        return list.map(normalizeDiscoveryTrack).filter((s) => s?.id);
      },
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteAssistantSession = async (req, res) => {
  const userId = req.user?.id || null;
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 80) : null;
  const sessionKey = userId ? `user:${userId}` : sessionId ? `anon:${sessionId}` : null;
  if (sessionKey) resetAssistantSession(sessionKey);
  res.json({ success: true, message: 'Conversation reset.' });
};

export const getDiscoveryAiHealth = async (req, res) => {
  const health = getAiProviderHealth();
  res.json({
    success: true,
    activeProviderMode: health.mode,
    gemini: {
      configured: Boolean(health.gemini?.configured),
      status: !health.gemini?.configured ? 'unconfigured' : health.gemini.healthy ? 'operational' : 'degraded',
    },
    groq: {
      configured: Boolean(health.groq?.configured),
      status: !health.groq?.configured ? 'unconfigured' : health.groq.healthy ? 'operational' : 'degraded',
    },
  });
};

export const getLivingPlaylist = async (req, res, next) => {
  try {
    const userId = req.user?.id || null;
    const mood = req.query.mood ? String(req.query.mood) : null;
    const { songs, seedTracks } = await loadCatalogAndUserContext(userId, null, { targetMood: mood });
    const data = await generateLivingPlaylist({ userId, catalog: songs, seedTracks, mood, limit: 20 });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getPreferences = async (req, res, next) => {
  try {
    const pref = await db.userMusicPreference?.findUnique?.({ where: { userId: req.user.id } }).catch(() => null);
    res.json({
      success: true,
      data: pref || { preferredGenres: [], preferredArtists: [], preferredMoods: [], personalizationConsent: true },
    });
  } catch (err) {
    next(err);
  }
};

export const updatePreferences = async (req, res, next) => {
  try {
    const { preferredGenres, preferredArtists, preferredMoods, personalizationConsent } = req.body || {};
    const cleanArr = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 20) : []);
    const data = {
      preferredGenres: cleanArr(preferredGenres),
      preferredArtists: cleanArr(preferredArtists),
      preferredMoods: cleanArr(preferredMoods),
      personalizationConsent: personalizationConsent !== false,
    };
    const saved = await db.userMusicPreference.upsert({
      where: { userId: req.user.id },
      update: data,
      create: { userId: req.user.id, ...data },
    });
    res.json({ success: true, data: saved });
  } catch (err) {
    next(err);
  }
};

export const deleteDiscoveryHistory = async (req, res, next) => {
  try {
    const userId = req.user.id;
    await Promise.all([
      db.listeningHistory?.deleteMany?.({ where: { userId } }).catch(() => null),
      db.playEvent?.deleteMany?.({ where: { userId } }).catch(() => null),
      db.discoveryFeedback?.deleteMany?.({ where: { userId } }).catch(() => null),
      db.recommendationLog?.deleteMany?.({ where: { userId } }).catch(() => null),
      db.moodSession?.deleteMany?.({ where: { userId } }).catch(() => null),
    ]);
    res.json({ success: true, message: 'Listening history and discovery signals cleared.' });
  } catch (err) {
    next(err);
  }
};

export const getAdminCatalogueAudit = async (req, res, next) => {
  try {
    if (!isStagingDiagnosticsEnabled()) {
      return res.status(404).json({
        success: false,
        message: 'Catalogue audit diagnostic endpoint is enabled only on staging.',
      });
    }
    const report = await buildCatalogueAuditReport(db);
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
};
