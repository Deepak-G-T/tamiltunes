/**
 * Living Playlist & TamilTune Conversational AI Discovery Assistant.
 * Uses deterministic structured intent parsing and verified catalog tracks (no paid LLM required).
 */
import { getPersonalizedRecommendations } from './discoveryEngine.js';
import { filterFullLengthTracks, filterStrictTamilTracks, resolveMood } from './moodUniverse.js';
import { analyzeMusicMemory, buildTimeMachine } from './memoryAndTimeMachine.js';

export async function generateLivingPlaylist({ userId, catalog = [], seedTracks = [], mood = null, limit = 20 }) {
  const rec = await getPersonalizedRecommendations({
    userId,
    catalog,
    seedTracks,
    targetMood: mood,
    limit,
  });
  return {
    name: mood ? `Living ${mood} Mix` : 'TamilTune Living Mix',
    description: 'Adapts automatically from your likes, replays, skips, and selected mood.',
    algorithmVersion: rec.algorithmVersion,
    notice: rec.notice || null,
    tracks: rec.items,
  };
}

export function parseAssistantIntent(message) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();

  if (/forgotten|rediscover|used to|not played/.test(lower)) {
    return { intent: 'forgotten', query: text };
  }
  const decadeMatch = lower.match(/\b(1990s|90s|2000s|2010s|2020s)\b/);
  if (decadeMatch) {
    const norm = decadeMatch[1] === '90s' ? '1990s' : decadeMatch[1];
    return { intent: 'time_machine', decade: norm, query: text };
  }
  const moodKeywords = ['heartbreak', 'love', 'romantic', 'rainy night', 'rainy', 'peaceful morning', 'peaceful', 'motivation', 'travel', 'celebration', 'relaxation', 'relax', 'loneliness', 'nostalgia', 'late night'];
  for (const kw of moodKeywords) {
    if (lower.includes(kw)) {
      const m = resolveMood(kw === 'rainy' ? 'rainy-night' : kw === 'peaceful' ? 'peaceful-morning' : kw === 'relax' ? 'relaxation' : kw);
      if (m) return { intent: 'mood', mood: m.id, moodLabel: m.label, query: text };
    }
  }
  if (/composer|composed by|music by/.test(lower)) {
    const after = text.split(/(?:composer|composed by|music by)/i)[1]?.trim() || '';
    return { intent: 'composer', composer: after.replace(/[.?!]+$/, ''), query: text };
  }
  if (/similar to|like this|related/.test(lower)) {
    return { intent: 'similar', query: text };
  }
  return { intent: 'search_discover', query: text };
}

export async function runDiscoveryAssistant({
  userId,
  message,
  catalog = [],
  currentTrack = null,
  history = [],
  playEvents = [],
  favorites = [],
  songsById = {},
}) {
  const parsed = parseAssistantIntent(message);

  if (parsed.intent === 'forgotten') {
    const mem = analyzeMusicMemory({ history, playEvents, favorites, songsById });
    const fullForgotten = filterStrictTamilTracks(filterFullLengthTracks(mem.forgottenSongs));
    return {
      intent: parsed.intent,
      reply: fullForgotten.length
        ? `Found ${fullForgotten.length} verified Tamil forgotten tracks you used to replay.`
        : 'No verified Tamil forgotten tracks found in your listening history yet.',
      tracks: fullForgotten,
    };
  }

  if (parsed.intent === 'time_machine') {
    const tm = buildTimeMachine({ catalog: filterStrictTamilTracks(filterFullLengthTracks(catalog)), decade: parsed.decade });
    return {
      intent: parsed.intent,
      reply: tm.tracks.length
        ? `Here are ${tm.tracks.length} verified ${parsed.decade} Tamil discoveries from your catalogue.`
        : `No ${parsed.decade} tracks matched in the loaded catalogue.`,
      tracks: tm.tracks,
    };
  }

  if (parsed.intent === 'mood') {
    const rec = await getPersonalizedRecommendations({
      userId,
      catalog,
      seedTracks: currentTrack ? [currentTrack] : [],
      targetMood: parsed.mood,
      limit: 15,
    });
    return {
      intent: parsed.intent,
      reply: `Curated ${rec.items.length} tracks for "${parsed.moodLabel}".`,
      mood: parsed.mood,
      tracks: rec.items,
    };
  }

  if (parsed.intent === 'composer') {
    const comp = parsed.composer || currentTrack?.composer || '';
    const tm = buildTimeMachine({ catalog: filterStrictTamilTracks(filterFullLengthTracks(catalog)), decade: 'all', composer: comp });
    return {
      intent: parsed.intent,
      reply: comp
        ? `Found ${tm.tracks.length} tracks matching composer "${comp}".`
        : 'Specify a composer name (e.g., A. R. Rahman, Anirudh, Ilaiyaraaja).',
      tracks: tm.tracks,
    };
  }

  const seed = currentTrack ? [currentTrack] : [];
  const rec = await getPersonalizedRecommendations({ userId, catalog, seedTracks: seed, limit: 15 });
  return {
    intent: parsed.intent,
    reply: `Here are ${rec.items.length} personalised Tamil recommendations based on your request.`,
    tracks: rec.items,
  };
}
