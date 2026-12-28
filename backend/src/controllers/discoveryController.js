/**
 * Discovery Controller — serves TamilTune's AI Discovery endpoints
 * (Home, Recommendations, Similar, Song DNA, Feedback, Mood Universe,
 * Music Memory, Time Machine, Assistant, Living Playlist, and Privacy Controls).
 */
import { db } from '../prisma/client.js';
import { musicService } from '../services/music/providerManager.js';
import { getPersonalizedRecommendations } from '../services/discovery/discoveryEngine.js';
import { MOOD_UNIVERSE, buildMoodJourney, resolveMood } from '../services/discovery/moodUniverse.js';
import { buildSongDna } from '../services/discovery/songDna.js';
import { analyzeMusicMemory, buildTimeMachine } from '../services/discovery/memoryAndTimeMachine.js';
import { generateLivingPlaylist, runDiscoveryAssistant } from '../services/discovery/livingPlaylistAndAssistant.js';

const VALID_FEEDBACK = new Set(['like', 'skip', 'hide', 'replay', 'queue']);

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
  return {
    ...song,
    artist,
    singers,
    composer,
  };
}

async function loadCatalogAndUserContext(userId, seedTrackId = null) {
  let songs = await db.song.findMany({ where: { isHidden: false }, take: 150 }).catch(() => []);
  if (!songs.length) {
    try {
      const res = await musicService.searchTracks('Tamil hits', { limit: 30 });
      songs = res?.results || res?.songs || [];
    } catch {
      songs = [];
    }
  }
  songs = songs.map(normalizeDiscoveryTrack).filter((s) => s?.id);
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

  let history = [];
  let playEvents = [];
  let favorites = [];
  if (userId) {
    history = await db.listeningHistory?.findMany?.({ where: { userId }, take: 100 }).catch(() => []) || [];
    playEvents = await db.playEvent?.findMany?.({ where: { userId }, take: 200 }).catch(() => []) || [];
    favorites = await db.favorite?.findMany?.({ where: { userId }, take: 100 }).catch(() => []) || [];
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
    res.json({
      success: true,
      data: {
        recommendedForYou: rec.items,
        algorithmVersion: rec.algorithmVersion,
        personalizationConsent: rec.personalizationConsent,
        moods: MOOD_UNIVERSE,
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
    const { songs, seedTracks } = await loadCatalogAndUserContext(userId);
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
    const dna = buildSongDna(seedTrack, songs);
    res.json({ success: true, data: dna });
  } catch (err) {
    next(err);
  }
};

export const postDiscoveryFeedback = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const { trackId, feedbackType } = req.body || {};
    if (!trackId || typeof trackId !== 'string') {
      return res.status(400).json({ success: false, message: 'trackId is required' });
    }
    if (!VALID_FEEDBACK.has(feedbackType)) {
      return res.status(400).json({ success: false, message: 'Invalid feedbackType' });
    }
    const created = await db.discoveryFeedback.create({
      data: { userId, trackId: trackId.slice(0, 128), feedbackType },
    });
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
};

export const postMoodSession = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const { mood, intensity = 0.7, journeySteps } = req.body || {};
    const moodDef = resolveMood(mood);
    if (!moodDef) {
      return res.status(400).json({ success: false, message: 'Unsupported mood' });
    }
    const clampedIntensity = Math.max(0.1, Math.min(1.0, Number(intensity) || 0.7));
    if (userId && db.moodSession?.create) {
      await db.moodSession.create({ data: { userId, mood: moodDef.id, intensity: clampedIntensity } }).catch(() => null);
    }
    const { songs, seedTracks } = await loadCatalogAndUserContext(userId);
    const rec = await getPersonalizedRecommendations({
      userId,
      catalog: songs,
      seedTracks,
      targetMood: moodDef.id,
      intensity: clampedIntensity,
      limit: 20,
    });
    const journey = Array.isArray(journeySteps) && journeySteps.length >= 2
      ? buildMoodJourney(journeySteps, songs)
      : buildMoodJourney([moodDef.id, 'peaceful-morning', 'motivation'], songs);
    res.json({
      success: true,
      data: {
        mood: moodDef,
        intensity: clampedIntensity,
        tracks: rec.items,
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
    const data = buildTimeMachine({ catalog: songs, decade, composer, singer, movie });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const postDiscoveryAssistant = async (req, res, next) => {
  try {
    const userId = req.user?.id || null;
    const message = String(req.body?.message || '').trim();
    if (!message || message.length > 300) {
      return res.status(400).json({ success: false, message: 'Message must be 1-300 characters' });
    }
    const currentTrackId = req.body?.currentTrackId ? String(req.body.currentTrackId) : null;
    const { songs, songsById, seedTrack, history, playEvents, favorites } = await loadCatalogAndUserContext(userId, currentTrackId);
    const data = await runDiscoveryAssistant({
      userId,
      message,
      catalog: songs,
      currentTrack: seedTrack,
      history,
      playEvents,
      favorites,
      songsById,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getLivingPlaylist = async (req, res, next) => {
  try {
    const userId = req.user?.id || null;
    const mood = req.query.mood ? String(req.query.mood) : null;
    const { songs, seedTracks } = await loadCatalogAndUserContext(userId);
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
