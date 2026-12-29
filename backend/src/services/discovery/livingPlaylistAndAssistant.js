/**
 * Living Playlist & TamilTune Conversational AI Discovery Assistant.
 * - Uses local Ollama Qwen (when available) + deterministic Tamil/English/Tanglish fallback.
 * - Never fabricates songs, IDs, actors, composers, singers, movies, lyrics, or stream URLs.
 * - All music results come from verified TamilTune catalogue & provider responses.
 */
import { getPersonalizedRecommendations } from './discoveryEngine.js';
import { filterFullLengthTracks, filterStrictTamilTracks, resolveMood, scoreTrackForMood } from './moodUniverse.js';
import { analyzeMusicMemory, buildTimeMachine } from './memoryAndTimeMachine.js';
import { isValidSongArtworkUrl } from '../music/songMetadata.js';
import { parseIntentWithOllama } from './ollamaClient.js';
import { parseIntentWithAiProviders } from './providers/aiProviderRouter.js';

export const ACTOR_FILMOGRAPHY = {
  vijay: [
    'ghilli', 'pokkiri', 'thuppakki', 'kaththi', 'master', 'leo', 'beast', 'mersal',
    'theri', 'sarkar', 'bigil', 'nanban', 'sachien', 'kushi', 'kavalan', 'velayudham',
    'bairavaa', 'varisu', 'goat', 'the greatest of all time', 'kuruvi', 'thirupaachi', 'sivakasi', 'azhagiya tamil magan',
    'villu', 'sura', 'jilla', 'puli', 'friends', 'priyamanavale',
  ],
  trisha: [
    'ghilli', 'vinnaithaandi varuvaayaa', '96', 'leo', 'ponniyin selvan', 'kuruvi',
    'aaru', 'thirupaachi', 'mankatha', 'yennai arindhaal', 'saamy', 'lesa lesa',
    'unnakkum enakkum', 'abhium naanum', 'kodi', 'petta',
  ],
  ajith: [
    'mankatha', 'billa', 'veeram', 'vedalam', 'viswasam', 'yennai arindhaal', 'vaali',
    'mugavaree', 'thunivu', 'kandukondain kandukondain', 'amaravathi', 'dheena', 'varalaru',
    'valimai', 'vivegam', 'nkp', 'nerkonda paarvai',
  ],
  suriya: [
    'vaaranam aayiram', 'ghajini', 'soorarai pottru', 'jai bhim', 'singam', 'ayan',
    'kaakha kaakha', 'sillunu oru kaadhal', '24', 'maattrraan', '7aum arivu', 'etha',
    'pithamagan', 'mounam pesiyadhe',
  ],
  dhanush: [
    '3', 'vip', 'velaiilla pattadhaari', 'asuran', 'maryan', 'aadukalam',
    'thiruchitrambalam', 'maari', 'pudhu pettai', 'polladhavan', 'yaaradi nee mohini',
    'mayakkam enna', 'vada chennai', 'karnan', 'raayan',
  ],
  rajinikanth: [
    'enthiran', 'sivaji', 'padayappa', 'baasha', 'kabali', 'petta', 'jailer',
    'chandramukhi', 'thalapathi', 'muthu', 'arunachalam', 'annamalai', 'ejaman', 'darbar', 'kaala',
  ],
  'kamal haasan': [
    'vikram', 'nayakan', 'thevar magan', 'indian', 'virumaandi', 'anbe sivam',
    'panchathanthiram', 'vettaiyaadu vilaiyaadu', 'vasool raja', 'guna', 'moondram pirai',
    'hey ram', 'vishwaroopam', 'papanasam',
  ],
  vikram: [
    'anniyan', 'sethu', 'saamy', 'i', 'ponniyin selvan', 'raavanan', 'deiva thirumagal',
    'dhool', 'gemini', 'kandhasamy', 'mahaan', 'thangalaan',
  ],
  sivakarthikeyan: [
    'doctor', 'don', 'amaran', 'remo', 'velaikkaran', 'maan karate', 'ethir neechal',
    'varuthapadatha valibar sangam', 'rajini murugan', 'maaveeran', 'ayalaan',
  ],
  nayanthara: [
    'raja rani', 'naanum rowdy dhaan', 'viswasam', 'billa', 'aramm',
    'bigil', 'imaikkaa nodigal', 'yaaradi nee mohini',
  ],
  samantha: [
    'theri', 'kaththi', 'mersal', 'neethaane en ponvasantham', '24', 'kaathuvaakula rendu kaadhal',
    'naan e', '10 endrathukulla', 'super deluxe',
  ],
};

const ACTOR_ALIASES = [
  ['kamal haasan', ['kamal haasan', 'kamal']],
  ['rajinikanth', ['rajinikanth', 'rajini', 'superstar']],
  ['sivakarthikeyan', ['sivakarthikeyan']],
  ['nayanthara', ['nayanthara']],
  ['samantha', ['samantha']],
  ['dhanush', ['dhanush']],
  ['suriya', ['suriya', 'surya']],
  ['vikram', ['chiyaan vikram', 'vikram']],
  ['ajith', ['ajith kumar', 'ajith']],
  ['trisha', ['trisha krishnan', 'trisha']],
  ['vijay', ['thalapathy vijay', 'vijay']],
];

const KNOWN_COMPOSERS = [
  ['a. r. rahman', ['a. r. rahman', 'a.r. rahman', 'ar rahman', 'rahman']],
  ['ilaiyaraaja', ['ilaiyaraaja', 'ilayaraja', 'raja']],
  ['anirudh ravichander', ['anirudh ravichander', 'anirudh']],
  ['yuvan shankar raja', ['yuvan shankar raja', 'yuvan', 'u1']],
  ['harris jayaraj', ['harris jayaraj', 'harris']],
  ['g. v. prakash', ['g. v. prakash', 'gv prakash', 'g v prakash']],
  ['santhosh narayanan', ['santhosh narayanan', 'sana']],
  ['d. imman', ['d. imman', 'imman']],
  ['vidyasagar', ['vidyasagar']],
  ['deva', ['deva']],
  ['hiphop tamizha', ['hiphop tamizha', 'hip hop tamizha']],
  ['sean roldan', ['sean roldan']],
  ['govind vasantha', ['govind vasantha']],
];

const KNOWN_SINGERS = [
  ['sid sriram', ['sid sriram']],
  ['shreya ghoshal', ['shreya ghoshal']],
  ['chinmayi', ['chinmayi']],
  ['s. p. balasubrahmanyam', ['s. p. balasubrahmanyam', 'sp balasubrahmanyam', 'spb']],
  ['hariharan', ['hariharan']],
  ['karthik', ['karthik']],
  ['pradeep kumar', ['pradeep kumar']],
  ['haricharan', ['haricharan']],
  ['vijay yesudas', ['vijay yesudas']],
  ['vijay prakash', ['vijay prakash']],
  ['k. s. chithra', ['k. s. chithra', 'chithra']],
  ['s. janaki', ['s. janaki', 'janaki']],
  ['jonita gandhi', ['jonita gandhi', 'jonita']],
  ['shakthisree gopalan', ['shakthisree gopalan']],
  ['anirudh ravichander', ['anirudh ravichander', 'anirudh']],
  ['yuvan shankar raja', ['yuvan shankar raja', 'yuvan']],
  ['dhanush', ['dhanush']],
];

const MOOD_SYNONYMS = [
  ['love failure', 'heartbreak'],
  ['heartbreak', 'heartbreak'],
  ['sad', 'heartbreak'],
  ['breakup', 'heartbreak'],
  ['pirivu', 'heartbreak'],
  ['kanneer', 'heartbreak'],
  ['rainy night', 'rainy-night'],
  ['rainy', 'rainy-night'],
  ['mazhai', 'rainy-night'],
  ['peaceful morning', 'peaceful-morning'],
  ['peaceful', 'peaceful-morning'],
  ['late night', 'late-night'],
  ['night time', 'late-night'],
  ['night', 'late-night'],
  ['romantic', 'romantic'],
  ['melody', 'romantic'],
  ['love', 'love'],
  ['kadhal', 'love'],
  ['energetic', 'motivation'],
  ['motivation', 'motivation'],
  ['happy', 'celebration'],
  ['celebration', 'celebration'],
  ['kuthu', 'celebration'],
  ['travel', 'travel'],
  ['relaxation', 'relaxation'],
  ['relax', 'relaxation'],
  ['loneliness', 'loneliness'],
  ['alone', 'loneliness'],
  ['nostalgia', 'nostalgia'],
];

const NUMBER_WORDS = {
  one: 1, first: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

const MAX_SESSIONS = 200;
const MAX_HISTORY_PER_SESSION = 12;
const MAX_PROVIDER_CALLS = 4;
export const ASSISTANT_RESULT_LIMIT = 50;
const assistantSessions = new Map();

export function resetAllAssistantSessionsForTests() {
  assistantSessions.clear();
}

export function getAssistantSession(sessionKey) {
  if (!sessionKey) return null;
  const existing = assistantSessions.get(sessionKey);
  if (!existing) return null;
  assistantSessions.delete(sessionKey);
  assistantSessions.set(sessionKey, existing);
  return existing;
}

export function resetAssistantSession(sessionKey) {
  if (!sessionKey) return false;
  return assistantSessions.delete(sessionKey);
}

function saveAssistantSession(sessionKey, state) {
  if (!sessionKey) return;
  if (assistantSessions.has(sessionKey)) assistantSessions.delete(sessionKey);
  else if (assistantSessions.size >= MAX_SESSIONS) {
    const oldest = assistantSessions.keys().next().value;
    if (oldest) assistantSessions.delete(oldest);
  }
  assistantSessions.set(sessionKey, state);
}

function hasWord(text, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

function matchFromList(lower, entries) {
  for (const [canonical, aliases] of entries) {
    if (aliases.some((a) => hasWord(lower, a))) return canonical;
  }
  return null;
}

function parseCount(lower) {
  const numMatch =
    lower.match(/\b(?:first|top|add|queue)\s+(\d{1,2})\b/) ||
    lower.match(/\b(\d{1,2})\s+(?:[a-z]+\s+){0,3}(?:songs?|tracks?)\b/);
  if (numMatch) return Math.min(ASSISTANT_RESULT_LIMIT, Math.max(1, Number(numMatch[1])));
  const wordMatch =
    lower.match(/\b(?:first|top|add|queue)\s+(one|two|three|four|five|six|seven|eight|nine|ten)\b/) ||
    lower.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z]+\s+){0,3}(?:songs?|tracks?)\b/);
  if (wordMatch) return NUMBER_WORDS[wordMatch[1]] || null;
  return null;
}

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

function isInspectStateMessage(lower) {
  return (
    /\b(?:show|list|display|view|tell)\s+(?:me\s+)?(?:my\s+|the\s+)?(?:current\s+)?(?:active\s+)?(?:filters|search\s+conditions|constraints)\b/i.test(lower) ||
    /\bwhat\s+filters\s+(?:are|were)\s+(?:currently\s+)?(?:applied|active|set)\b/i.test(lower) ||
    /\bwhat\s+did\s+you\s+understand\b/i.test(lower) ||
    /\bsummarize\s+(?:my\s+)?(?:current\s+)?(?:search|filters|context|request)\b/i.test(lower) ||
    /\bwhat\s+was\s+my\s+(?:previous|last)\s+(?:request|query|search)\b/i.test(lower) ||
    /\b(?:enna|yenna)\s+filters?\s+(?:active|apply)\b/i.test(lower) ||
    /\bcurrent\s+filters?\s+sollu\b/i.test(lower) ||
    /\bsearch-?a\s+change\s+pannama\b.*\bfilters?\b/i.test(lower)
  );
}

export function parseAssistantIntent(message) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase().replace(/[.?!]+$/, '').trim();

  if (!text) {
    return { intent: 'empty', operation: 'search_songs', query: '' };
  }

  if (isInspectStateMessage(lower)) {
    return {
      intent: 'inspect_state',
      operation: 'inspect_state',
      query: text,
      followUp: false,
      actors: [],
      composer: null,
      singer: null,
      movie: null,
      mood: null,
      moodLabel: null,
      yearFrom: null,
      yearTo: null,
      decade: null,
      clarification: null,
    };
  }

  const isQueueRequest = /\b(?:add|queue)\b.*\b(?:to\s+(?:my\s+)?queue|queue)\b/.test(lower);
  const queueCount = isQueueRequest ? (parseCount(lower) || 5) : null;
  if (/\bplay\s+(?:the\s+)?(?:first|second|third|1st|2nd|3rd|top)\s+(?:song|track)\b/.test(lower)) {
    let idx = 0;
    if (/\b(?:second|2nd)\b/.test(lower)) idx = 1;
    else if (/\b(?:third|3rd)\b/.test(lower)) idx = 2;
    return {
      intent: 'play_track',
      operation: 'play_track',
      targetIndex: idx,
      followUp: true,
      query: text,
      actors: [],
      composer: null,
      singer: null,
      movie: null,
      mood: null,
      moodLabel: null,
      yearFrom: null,
      yearTo: null,
      decade: null,
      clarification: null,
    };
  }

  if (/forgotten|rediscover|used to|not played/.test(lower)) {
    return { intent: 'forgotten', operation: 'search_songs', query: text };
  }

  // Detect explicit REMOVE / REPLACE / ADD filter operations and strip negated clauses before extracting positive filters
  let filterOp = 'add';
  const removeFields = new Set();
  let positiveLower = lower;

  const forgetMatches = lower.match(/\b(?:forget|ignore)\s+([a-z0-9.\s]+?)(?:[.,;]|$|\bshow\b|\bplay\b)/gi) || [];
  if (forgetMatches.length || /\b(?:instead|switch to|change\s+(?:actor|singer|composer|mood|movie)\s+to)\b/i.test(lower)) {
    filterOp = 'replace';
    positiveLower = positiveLower
      .replace(/\b(?:forget|ignore)\s+[^.,;]+/gi, ' ')
      .replace(/\b(?:instead|switch to)\b/gi, ' ')
      .trim();
  }

  const removeClauses = lower.match(/\b(?:not just|remove|without|exclude|drop)\s+[^.,;]+/gi) || [];
  for (const clause of removeClauses) {
    filterOp = filterOp === 'replace' ? 'replace' : 'remove';
    if (/\b(?:mood|romantic|sad|love|kuthu|melody|devotional|nostalgia|rainy|travel|motivation|celebration|relaxation|loneliness)\b/i.test(clause)) {
      removeFields.add('mood');
    }
    if (/\bsinger\b/i.test(clause) || matchFromList(clause, KNOWN_SINGERS)) removeFields.add('singer');
    if (/\bcomposer\b/i.test(clause) || matchFromList(clause, KNOWN_COMPOSERS)) removeFields.add('composer');
    if (/\bactor\b/i.test(clause) || matchFromList(clause, ACTOR_ALIASES)) removeFields.add('actors');
    if (/\byear\b|\b(?:19|20)\d{2}\b/i.test(clause)) removeFields.add('year');
    if (/\bmovie\b|\bfilm\b/i.test(clause)) removeFields.add('movie');
    positiveLower = positiveLower.replace(clause, ' ').trim();
  }

  // "show all Vijay songs" implies removing mood/singer/year narrowing while keeping actor
  if (/\bshow\s+all\b/i.test(positiveLower) && !/\b(?:all\s+languages?)\b/i.test(positiveLower)) {
    if (filterOp !== 'replace') filterOp = 'remove';
    removeFields.add('mood');
    removeFields.add('singer');
    removeFields.add('year');
  }

  const decadeMatch = positiveLower.match(/\b(1990s|90s|2000s|2010s|2020s)\b/);
  const decade = decadeMatch ? (decadeMatch[1] === '90s' ? '1990s' : decadeMatch[1]) : null;

  let yearFrom = null;
  let yearTo = null;
  const onwardsMatch = positiveLower.match(/\b(?:from|since|after)\s+(19\d{2}|20\d{2})(?:\s+onwards?)?\b/);
  if (onwardsMatch) yearFrom = Number(onwardsMatch[1]);
  const rangeMatch = positiveLower.match(/\b(19\d{2}|20\d{2})\s*(?:to|-)\s*(19\d{2}|20\d{2})\b/);
  if (rangeMatch) {
    yearFrom = Number(rangeMatch[1]);
    yearTo = Number(rangeMatch[2]);
  }

  let mood = null;
  let moodLabel = null;
  for (const [kw, moodId] of MOOD_SYNONYMS) {
    if (hasWord(positiveLower, kw)) {
      const m = resolveMood(moodId);
      if (m) {
        mood = m.id;
        moodLabel = m.label;
        break;
      }
    }
  }

  // Explicit role extraction (English + Tanglish cues like "paadina")
  let singer = null;
  let composer = null;
  const singerCue = positiveLower.match(/(?:sung by|singer|vocals by)\s+([a-z0-9.\s]+?)(?:\s+(?:from|in|and|songs?|tracks?)|$)/i);
  if (singerCue?.[1]) {
    singer = matchFromList(singerCue[1].toLowerCase(), KNOWN_SINGERS) || singerCue[1].trim();
  }
  if (!singer) {
    const tanglishSinger = positiveLower.match(/([a-z0-9.\s]+?)\s+paadina\b/i);
    if (tanglishSinger?.[1]) {
      singer = matchFromList(tanglishSinger[1].toLowerCase(), KNOWN_SINGERS) || tanglishSinger[1].trim();
    }
  }

  const composerCue = positiveLower.match(/(?:composed by|composer|music by)\s+([a-z0-9.\s]+?)(?:\s+(?:from|in|and|songs?|tracks?)|$)/i);
  if (composerCue?.[1]) {
    composer = matchFromList(composerCue[1].toLowerCase(), KNOWN_COMPOSERS) || composerCue[1].trim();
  }

  let movie = null;
  const fromMatch = positiveLower.match(/\bfrom\s+(?:the\s+)?(?:movie\s+)?([a-z0-9\s'-]+?)(?:\s+(?:movie|film|songs?|tracks?)|$)/i);
  if (fromMatch?.[1]) {
    const candidate = fromMatch[1].trim().replace(/\s+movies?$/, '').trim();
    const isYearPhrase = /^(?:19\d{2}|20\d{2}|90s|1990s|2000s|2010s|2020s)(?:\s*(?:to|-)\s*(?:19\d{2}|20\d{2})|\s+onwards?)?$/.test(candidate);
    const isActorMoviesPhrase = /\bmovies?\b/i.test(fromMatch[0]) && Boolean(matchFromList(candidate, ACTOR_ALIASES));
    if (candidate && !isYearPhrase && !isActorMoviesPhrase && candidate !== 'my' && candidate !== 'your') {
      movie = candidate;
    }
  }

  const actors = [];
  for (const [canonical, aliases] of ACTOR_ALIASES) {
    if (aliases.some((a) => hasWord(positiveLower, a))) {
      if (canonical === 'vijay' && (/\bvijay\s+(?:yesudas|prakash|antony)\b/i.test(positiveLower) || /\b(?:sung by|singer|paadina)\s+vijay\b/i.test(positiveLower) || /\bvijay\s+paadina\b/i.test(positiveLower))) {
        continue;
      }
      if (canonical === 'dhanush' && /\b(?:sung by|singer)\s+dhanush\b/i.test(positiveLower)) {
        continue;
      }
      actors.push(canonical);
    }
  }

  if (!composer) {
    const matchedComp = matchFromList(positiveLower, KNOWN_COMPOSERS);
    if (matchedComp && !actors.includes(matchedComp) && matchedComp !== singer) {
      // If user explicitly asked "Anirudh songs" without "composed by" or "sung by", keep composer + note ambiguity
      composer = matchedComp;
    }
  }
  if (!singer) {
    const matchedSinger = matchFromList(positiveLower, KNOWN_SINGERS);
    if (matchedSinger && matchedSinger !== composer && !actors.includes(matchedSinger)) {
      singer = matchedSinger;
    }
  }

  let followUp = Boolean(
    filterOp === 'remove' ||
    /^\s*(?:only|just|now|filter|also|and\s+only|from\s+(?:19|20)\d{2})/i.test(positiveLower) ||
    (yearFrom && !actors.length && !composer && !singer && !movie && !mood) ||
    (singer && !actors.length && !composer && !movie && /\bonly\b/i.test(positiveLower))
  );
  if (filterOp === 'replace') followUp = false;

  let intent = 'search_discover';
  let operation = 'search_songs';
  if (actors.length > 0 && (movie || mood || actors.length > 1 || composer || singer || yearFrom)) {
    intent = 'combined';
    operation = 'search_songs';
  } else if (actors.length > 0) {
    intent = 'actor';
    operation = 'search_by_actor';
  } else if (movie) {
    intent = 'movie';
    operation = 'search_by_movie';
  } else if (composer) {
    intent = 'composer';
    operation = 'search_by_composer';
  } else if (singer) {
    intent = 'singer';
    operation = 'search_by_singer';
  } else if (mood) {
    intent = 'mood';
    operation = 'search_by_mood';
  } else if (yearFrom || decade) {
    intent = decade ? 'time_machine' : 'year';
    operation = 'search_by_year';
  } else if (/similar to|like this|related/.test(lower)) {
    intent = 'similar';
    operation = 'get_similar_songs';
  }

  let clarification = null;
  if (actors.includes('vijay') && !/\b(?:movie|movies|film|films|actor|featuring|trisha|ghilli|leo|master|kaththi|theri|mersal|pokkiri|thuppakki|romantic)\b/i.test(lower)) {
    clarification = 'Showing songs from actor Vijay’s movies. If you meant singer Vijay Yesudas or Vijay Prakash, try "Songs sung by Vijay Prakash".';
  } else if (composer === 'anirudh ravichander' && !/\b(?:composed|composer|music|sung|singer|vocals)\b/i.test(lower)) {
    clarification = 'Showing Anirudh Ravichander tracks (composer & singer). Specify "composed by Anirudh" or "sung by Anirudh" to narrow.';
  }

  if (isQueueRequest) {
    intent = 'queue_tracks';
    operation = 'queue_tracks';
    const hasExplicitFilter = Boolean(actors.length || composer || singer || movie || mood || yearFrom || yearTo || decade);
    followUp = !hasExplicitFilter;
  }

  return {
    intent,
    operation,
    count: queueCount,
    filterOp,
    removeFields: [...removeFields],
    query: text,
    actors,
    composer,
    singer,
    movie,
    mood,
    moodLabel,
    yearFrom,
    yearTo,
    decade,
    language: 'tamil',
    followUp,
    clarification,
  };
}

function norm(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9\u0b80-\u0bff]+/g, ' ').trim();
}

function stripAlbumNoise(v) {
  return String(v || '')
    .replace(/\((?:tamil|original motion picture soundtrack|ost|soundtrack|from [^)]+)\)/gi, ' ')
    .replace(/\boriginal motion picture soundtrack\b/gi, ' ')
    .trim();
}

function extractMovieFromTitle(title) {
  const m = String(title || '').match(/\(\s*from\s+["']?([^"')]+)["']?\s*\)/i);
  return m?.[1] ? norm(stripAlbumNoise(m[1])) : '';
}

function trackMatchesMovie(track, movieName) {
  const m = norm(stripAlbumNoise(movieName));
  if (!m) return false;
  const fromTitle = extractMovieFromTitle(track.title);
  const candidates = [
    norm(stripAlbumNoise(track.movie)),
    norm(stripAlbumNoise(track.album)),
    fromTitle,
  ].filter(Boolean);
  if (!candidates.length) return false;
  return candidates.some((c) => c === m);
}

function trackMatchesActor(track, actorName) {
  const a = norm(actorName);
  if (!a) return false;
  const explicitActors = Array.isArray(track.actors)
    ? track.actors.map(norm).join(' ')
    : norm(track.actor);
  if (explicitActors && explicitActors.includes(a)) return true;
  const films = ACTOR_FILMOGRAPHY[actorName.toLowerCase()] || [];
  return films.some((film) => trackMatchesMovie(track, film));
}

function trackMatchesComposer(track, composerName) {
  const c = norm(composerName);
  if (!c) return false;
  return norm(track.composer).includes(c);
}

function trackMatchesSinger(track, singerName) {
  const s = norm(singerName);
  if (!s) return false;
  const singersText = Array.isArray(track.singers) ? track.singers.map(norm).join(' ') : norm(track.singers);
  return singersText.includes(s) || norm(track.artist).includes(s);
}

function isSafeVerifiedUrl(url) {
  if (typeof url !== 'string') return false;
  const u = url.trim();
  if (!u || /example\.invalid|placeholder|fake|localhost\/fake/i.test(u)) return false;
  return /^https?:\/\/[^/\s]+\.[^/\s]+/i.test(u) || u.startsWith('/api/music/stream');
}

/**
 * Reject fabricated tracks/IDs/URLs and handle conflicting metadata without guessing.
 */
export function verifyAndSanitizeTrack(track) {
  if (!track || typeof track !== 'object') return null;
  const id = String(track.id || '').trim();
  const title = String(track.title || '').trim();
  if (!id || !title || /^(?:fake|llm|hallucinated|mock_fake)_/i.test(id)) return null;

  const hasValidStream = isSafeVerifiedUrl(track.streamUrl);
  if (track.streamUrl && !hasValidStream) return null;

  // Conflicting metadata check: do not invent a winner; mark uncertain fields unavailable
  const sanitized = { ...track };
  if (sanitized.image && !isValidSongArtworkUrl(sanitized.image)) {
    sanitized.image = null;
  }
  if (sanitized._conflictingFields && Array.isArray(sanitized._conflictingFields)) {
    for (const f of sanitized._conflictingFields) {
      delete sanitized[f];
    }
  }
  if (sanitized.composer && sanitized.conflictingComposer && norm(sanitized.composer) !== norm(sanitized.conflictingComposer)) {
    delete sanitized.composer;
  }
  return sanitized;
}

function attachVerifiedActorIfMatched(track, actors = []) {
  if (!actors.length) return track;
  const matchedActors = [];
  for (const actor of actors) {
    if (trackMatchesActor(track, actor)) {
      matchedActors.push(actor.replace(/\b\w/g, (c) => c.toUpperCase()));
    }
  }
  if (!matchedActors.length || track.actor || (Array.isArray(track.actors) && track.actors.length)) {
    return track;
  }
  return { ...track, actor: matchedActors.join(', ') };
}

function filterByStructuredEntities(tracks, filters, { targetCount = 0 } = {}) {
  const entityMatched = tracks.filter((t) => {
    if (filters.actors?.length) {
      for (const a of filters.actors) {
        if (!trackMatchesActor(t, a)) return false;
      }
    }
    if (filters.movie && !trackMatchesMovie(t, filters.movie)) return false;
    if (filters.composer && !trackMatchesComposer(t, filters.composer)) return false;
    if (filters.singer && !trackMatchesSinger(t, filters.singer)) return false;
    if (filters.yearFrom && (!Number(t.year) || Number(t.year) < filters.yearFrom)) return false;
    if (filters.yearTo && (!Number(t.year) || Number(t.year) > filters.yearTo)) return false;
    return true;
  });

  if (!filters.mood) return { tracks: entityMatched, moodUncertain: false };

  const mDef = resolveMood(filters.mood);
  if (!mDef) return { tracks: entityMatched, moodUncertain: false };

  const scored = entityMatched.map((t) => ({
    track: t,
    score: scoreTrackForMood(t, mDef, 0.7),
  }));
  const moodMatched = scored
    .filter((x) => x.score >= 0.15)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.track);

  if (moodMatched.length > 0) {
    if (targetCount > moodMatched.length) {
      const moodMatchedIds = new Set(moodMatched.map((t) => t.id));
      const additionalUnknownMood = entityMatched.filter(
        (t) => !moodMatchedIds.has(t.id) && !t.mood
      );
      return {
        tracks: [...moodMatched, ...additionalUnknownMood],
        moodUncertain: false,
      };
    }
    return { tracks: moodMatched, moodUncertain: false };
  }

  // When explicit mood metadata is absent across verified entity matches, keep tracks without conflicting mood tags
  const unknownMoodTracks = entityMatched.filter(
    (t) => !t.mood || String(t.mood).toLowerCase() === filters.mood
  );
  return { tracks: unknownMoodTracks, moodUncertain: unknownMoodTracks.length > 0 };
}

const ACTOR_ROMANTIC_FILMS = {
  vijay: ['kushi', 'sachien', 'mersal', 'theri', 'kaththi', 'nanban'],
  trisha: ['vinnaithaandi varuvaayaa', '96', 'ghilli'],
  suriya: ['vaaranam aayiram', 'sillunu oru kaadhal', 'kaakha kaakha'],
  dhanush: ['3', 'thiruchitrambalam', 'maryan'],
  vikram: ['saamy', 'deiva thirumagal'],
};

function buildProviderQueries(filters, maxCalls = MAX_PROVIDER_CALLS) {
  const queries = [];
  if (filters.singer) {
    queries.push(`${filters.singer} Tamil songs`);
    if (filters.actors?.length) queries.push(`${filters.singer} ${filters.actors[0]} Tamil songs`);
    if (filters.yearFrom) queries.push(`${filters.singer} Tamil songs ${filters.yearFrom}`);
  }
  if (filters.movie) {
    queries.push(`${filters.movie} Tamil songs`);
  } else if (filters.actors?.length >= 2) {
    const sharedFilms = (ACTOR_FILMOGRAPHY[filters.actors[0]] || []).filter((f) =>
      (ACTOR_FILMOGRAPHY[filters.actors[1]] || []).includes(f)
    );
    if (sharedFilms.length) {
      for (const f of sharedFilms.slice(0, maxCalls)) queries.push(`${f} Tamil songs`);
    } else {
      queries.push(`${filters.actors.join(' ')} Tamil songs`);
    }
  } else if (filters.actors?.length === 1) {
    const actor = filters.actors[0];
    const films = ACTOR_FILMOGRAPHY[actor] || [];
    if (filters.mood) {
      queries.push(`${actor} Tamil ${filters.mood} songs`);
      const moodFilms = filters.mood === 'romantic' ? (ACTOR_ROMANTIC_FILMS[actor] || []) : [];
      for (const f of moodFilms) queries.push(`${f} Tamil songs`);
      for (const f of films) {
        if (!moodFilms.includes(f)) queries.push(`${f} Tamil songs`);
      }
    } else if (filters.yearFrom) {
      if (actor === 'vijay' && filters.yearFrom >= 2010) {
        for (const f of ['mersal', 'theri', 'kaththi', 'master', 'leo']) queries.push(`${f} Tamil songs`);
      } else {
        queries.push(`${actor} Tamil songs ${filters.yearFrom}`);
        for (const f of films) queries.push(`${f} Tamil songs`);
      }
    } else if (films.length) {
      for (const f of films) queries.push(`${f} Tamil songs`);
    } else {
      queries.push(`${actor} Tamil movie songs`);
    }
  } else if (filters.composer) {
    queries.push(`${filters.composer} Tamil hits`);
    if (filters.mood) queries.push(`${filters.composer} Tamil ${filters.mood} songs`);
    queries.push(`${filters.composer} Tamil songs`);
    queries.push(`${filters.composer} Tamil melodies`);
  } else if (filters.mood) {
    const mDef = resolveMood(filters.mood);
    if (mDef?.query) queries.push(mDef.query);
    queries.push(`Tamil ${filters.mood} songs`);
    queries.push(`Tamil ${filters.mood} hits`);
  } else if (filters.yearFrom) {
    queries.push(`Tamil hits ${filters.yearFrom}`);
    queries.push(`Tamil songs ${filters.yearFrom}`);
    if (filters.yearTo && filters.yearTo >= 2020) queries.push('Latest Tamil hits 2024 2025');
  }
  return [...new Set(queries)].slice(0, maxCalls);
}

function buildBroadenOptions(filters = {}) {
  const opts = [];
  if (filters.singer) opts.push({ field: 'singer', label: `Remove singer: ${filters.singer}` });
  if (filters.yearFrom || filters.yearTo) opts.push({ field: 'year', label: `Remove year filter` });
  if (filters.mood) opts.push({ field: 'mood', label: `Remove mood: ${filters.moodLabel || filters.mood}` });
  if (filters.actors?.length) opts.push({ field: 'actors', label: `Remove actor: ${filters.actors.join(' & ')}` });
  if (filters.composer) opts.push({ field: 'composer', label: `Remove composer: ${filters.composer}` });
  if (filters.movie) opts.push({ field: 'movie', label: `Remove movie: ${filters.movie}` });
  return opts;
}

function applyFilterRemoval(filters = {}, field) {
  const next = { ...filters };
  if (field === 'mood') {
    next.mood = null;
    next.moodLabel = null;
  } else if (field === 'actors') {
    next.actors = [];
  } else if (field === 'singer') {
    next.singer = null;
  } else if (field === 'composer') {
    next.composer = null;
  } else if (field === 'movie') {
    next.movie = null;
  } else if (field === 'year') {
    next.yearFrom = null;
    next.yearTo = null;
    next.decade = null;
  }
  return next;
}

function mergeFollowUpFilters(prevFilters = {}, nextParsed = {}, filterPatch = null) {
  if (filterPatch?.clearAll) {
    return {
      actors: [],
      composer: null,
      singer: null,
      movie: null,
      mood: null,
      moodLabel: null,
      yearFrom: null,
      yearTo: null,
      decade: null,
      language: 'tamil',
    };
  }
  if (filterPatch?.removeField) {
    return applyFilterRemoval(prevFilters, filterPatch.removeField);
  }
  if (nextParsed.filterOp === 'replace' || !nextParsed.followUp) {
    return {
      actors: nextParsed.actors || [],
      composer: nextParsed.composer || null,
      singer: nextParsed.singer || null,
      movie: nextParsed.movie || null,
      mood: nextParsed.mood || null,
      moodLabel: nextParsed.moodLabel || null,
      yearFrom: nextParsed.yearFrom || null,
      yearTo: nextParsed.yearTo || null,
      decade: nextParsed.decade || null,
      language: nextParsed.language || 'tamil',
    };
  }
  let base = { ...prevFilters };
  if (Array.isArray(nextParsed.removeFields)) {
    for (const f of nextParsed.removeFields) {
      base = applyFilterRemoval(base, f);
    }
  }
  return {
    actors: nextParsed.actors?.length ? nextParsed.actors : (base.actors || []),
    composer: nextParsed.composer || base.composer || null,
    singer: nextParsed.singer || base.singer || null,
    movie: nextParsed.movie || base.movie || null,
    mood: nextParsed.mood || base.mood || null,
    moodLabel: nextParsed.moodLabel || base.moodLabel || null,
    yearFrom: nextParsed.yearFrom ?? base.yearFrom ?? null,
    yearTo: nextParsed.yearTo ?? base.yearTo ?? null,
    decade: nextParsed.decade || base.decade || null,
    language: nextParsed.language || base.language || 'tamil',
  };
}

export async function runDiscoveryAssistant({
  userId,
  sessionId = null,
  reset = false,
  filterPatch = null,
  message,
  catalog = [],
  currentTrack = null,
  history = [],
  playEvents = [],
  favorites = [],
  songsById = {},
  searchTracksFn = null,
  ollamaParseFn = null,
  aiParseFn = parseIntentWithAiProviders,
}) {
  const sessionKey = userId ? `user:${userId}` : sessionId ? `anon:${String(sessionId).slice(0, 80)}` : null;
  if (reset && sessionKey) {
    resetAssistantSession(sessionKey);
  }

  const prevSession = sessionKey ? getAssistantSession(sessionKey) : null;
  const detParsed = parseAssistantIntent(message);

  if (detParsed.intent === 'empty') {
    return {
      intent: 'empty',
      operation: 'search_songs',
      reply: 'Ask me to play Tamil songs by actor, composer, singer, movie, or mood.',
      clarification: 'Try "Play Vijay songs", "Play songs composed by A. R. Rahman", or "Play songs from Ghilli".',
      tracks: [],
      modelUsed: 'deterministic',
    };
  }

  // Ask Gemini (primary) -> Groq (fallback) -> optional custom parser -> deterministic fallback
  let modelUsed = 'deterministic';
  let effectiveParsed = detParsed;
  const activeParseFn = typeof ollamaParseFn === 'function' ? ollamaParseFn : aiParseFn;
  if (
    typeof activeParseFn === 'function' &&
    detParsed.operation !== 'queue_tracks' &&
    detParsed.operation !== 'play_track' &&
    detParsed.operation !== 'inspect_state'
  ) {
    const llmRaw = await activeParseFn(message, {
      activeFilters: prevSession?.activeFilters || null,
      hasPreviousTracks: Boolean(prevSession?.lastVerifiedTracks?.length),
    }).catch(() => null);
    const llmPlan = llmRaw?.plan || (llmRaw && llmRaw.operation ? llmRaw : null);
    if (llmPlan) {
      modelUsed = llmRaw?.modelUsed || llmRaw?.providerUsed || (typeof ollamaParseFn === 'function' ? 'ollama-qwen' : 'ai-provider');
      if (llmPlan.reset && sessionKey) resetAssistantSession(sessionKey);
      const resolvedMood = llmPlan.mood ? resolveMood(llmPlan.mood) : null;
      const lowerMsg = String(message || '').toLowerCase();
      // Preserve deterministic actor-vs-singer safety and prevent LLM from hallucinating unmentioned actors/movies
      const groundedLlmActors = (llmPlan.actors || []).filter(
        (a) => detParsed.actors.includes(a) || hasWord(lowerMsg, a) || (llmPlan.followUp && prevSession?.activeFilters?.actors?.includes(a))
      );
      const actors = groundedLlmActors.length ? groundedLlmActors : detParsed.actors;
      const singer = detParsed.singer || (actors.includes('vijay') && !/\bvijay\s+(?:yesudas|prakash)\b/i.test(message) ? null : llmPlan.singer);
      const isDecadeOrYearMovie = (m) => /^(?:19\d{2}|20\d{2}|90s|1990s|2000s|2010s|2020s)$/i.test(String(m || '').trim());
      const groundedMovie = llmPlan.movie && !isDecadeOrYearMovie(llmPlan.movie) && (detParsed.movie === llmPlan.movie || hasWord(lowerMsg, llmPlan.movie))
        ? llmPlan.movie
        : detParsed.movie;
      effectiveParsed = {
        ...detParsed,
        operation: llmPlan.operation || detParsed.operation,
        actors,
        composer: llmPlan.composer || detParsed.composer,
        singer,
        movie: groundedMovie,
        mood: resolvedMood ? resolvedMood.id : detParsed.mood,
        moodLabel: resolvedMood ? resolvedMood.label : detParsed.moodLabel,
        yearFrom: llmPlan.yearFrom ?? detParsed.yearFrom,
        yearTo: llmPlan.yearTo ?? detParsed.yearTo,
        decade: llmPlan.decade || detParsed.decade,
        count: llmPlan.count ?? detParsed.count,
        targetIndex: llmPlan.targetIndex ?? detParsed.targetIndex,
        followUp: llmPlan.followUp || detParsed.followUp,
        clarification: detParsed.clarification || null,
      };
    }
  }

function dedupeByCanonicalAndExclude(tracks = [], { excludeId = null } = {}) {
  const seenIds = new Set();
  const seenCanonical = new Set();
  const out = [];
  for (const t of tracks) {
    if (!t?.id) continue;
    if (excludeId && t.id === excludeId) continue;
    const canon = t.canonicalId || t.id;
    if (seenIds.has(t.id) || seenCanonical.has(canon)) continue;
    seenIds.add(t.id);
    seenCanonical.add(canon);
    out.push(t);
  }
  return out;
}

  if (effectiveParsed.operation === 'inspect_state') {
    const currentFilters = prevSession?.activeFilters || {
      actors: [],
      composer: null,
      singer: null,
      movie: null,
      mood: null,
      moodLabel: null,
      yearFrom: null,
      yearTo: null,
      decade: null,
      language: 'tamil',
    };
    const constraints = [];
    if (currentFilters.actors?.length) constraints.push(`Actor: ${currentFilters.actors.join(' & ')}`);
    if (currentFilters.singer) constraints.push(`Singer: ${currentFilters.singer}`);
    if (currentFilters.composer) constraints.push(`Composer: ${currentFilters.composer}`);
    if (currentFilters.movie) constraints.push(`Movie: ${currentFilters.movie}`);
    if (currentFilters.mood) constraints.push(`Mood: ${currentFilters.moodLabel || currentFilters.mood}`);
    const yearRange = currentFilters.yearFrom
      ? `${currentFilters.yearFrom}${currentFilters.yearTo ? `-${currentFilters.yearTo}` : '+'}`
      : currentFilters.decade || null;
    if (yearRange) constraints.push(`Year: ${yearRange}`);
    constraints.push(`Language: ${currentFilters.language || 'tamil'}`);

    const previousRequest =
      prevSession?.lastSearchRequest ||
      [...(prevSession?.history || [])].reverse().find((h) => h.role === 'user')?.text ||
      null;
    const resultCount = Array.isArray(prevSession?.lastVerifiedTracks) ? prevSession.lastVerifiedTracks.length : 0;

    const stateSummary = {
      actor: currentFilters.actors?.length ? currentFilters.actors : null,
      singer: currentFilters.singer || null,
      composer: currentFilters.composer || null,
      movie: currentFilters.movie || null,
      mood: currentFilters.moodLabel || currentFilters.mood || null,
      yearRange,
      language: currentFilters.language || 'tamil',
      constraints,
      previousRequest,
      resultCount,
    };

    const hasNarrowFilters = Boolean(
      currentFilters.actors?.length ||
      currentFilters.singer ||
      currentFilters.composer ||
      currentFilters.movie ||
      currentFilters.mood ||
      yearRange
    );
    const reply = hasNarrowFilters
      ? `Current search constraints: ${constraints.join(' · ')}.${previousRequest ? ` Previous search: "${previousRequest}".` : ''} Preserved results: ${resultCount} verified ${resultCount === 1 ? 'track' : 'tracks'}.`
      : `No active filters are currently set (Language: ${currentFilters.language || 'tamil'}).${previousRequest ? ` Previous search: "${previousRequest}".` : ''}`;

    return {
      intent: 'inspect_state',
      operation: 'inspect_state',
      activeFilters: currentFilters,
      stateSummary,
      reply,
      tracks: [],
      modelUsed: 'deterministic',
    };
  }

  // Handle verified queue / play actions using verified tracks + bounded refill when needed
  const isQueueOp = effectiveParsed.operation === 'queue_tracks';
  const requestedQueueCount = isQueueOp ? (effectiveParsed.count || 5) : 0;
  const includeCurrentSong = /\b(?:current|this)\s+(?:song|track)\b/i.test(String(message || ''));
  const excludeCurrentId = includeCurrentSong ? null : (currentTrack?.id || null);

  if (isQueueOp && effectiveParsed.followUp) {
    const prevTracks = prevSession?.lastVerifiedTracks || [];
    const existingCandidates = dedupeByCanonicalAndExclude(prevTracks, { excludeId: excludeCurrentId });
    if (!prevSession?.activeFilters && !existingCandidates.length) {
      return {
        intent: 'queue_tracks',
        operation: 'queue_tracks',
        reply: 'No verified search results are available in this session yet. Search for songs first.',
        tracks: [],
        modelUsed,
      };
    }
    if (existingCandidates.length > 0) {
      const toQueue = existingCandidates.slice(0, requestedQueueCount);
      return {
        intent: 'queue_tracks',
        operation: 'queue_tracks',
        reply: `Queued ${toQueue.length} verified Tamil ${toQueue.length === 1 ? 'track' : 'tracks'} from your current results.`,
        tracks: toQueue,
        clientAction: { type: 'queue_tracks', tracks: toQueue, requestedCount: requestedQueueCount },
        activeFilters: prevSession?.activeFilters || null,
        modelUsed,
      };
    }
  }

  if (effectiveParsed.operation === 'play_track') {
    const prevTracks = prevSession?.lastVerifiedTracks || [];
    const idx = effectiveParsed.targetIndex ?? 0;
    const target = prevTracks[idx] || null;
    if (!target) {
      return {
        intent: 'play_track',
        operation: 'play_track',
        reply: 'Could not find that track in your verified results. Search for songs first.',
        tracks: [],
        modelUsed,
      };
    }
    return {
      intent: 'play_track',
      operation: 'play_track',
      reply: `Starting "${target.title}" via TamilTune player.`,
      tracks: prevTracks,
      clientAction: { type: 'play_track', track: target, list: prevTracks },
      activeFilters: prevSession?.activeFilters || null,
      modelUsed,
    };
  }

  if (detParsed.intent === 'forgotten') {
    const mem = analyzeMusicMemory({ history, playEvents, favorites, songsById });
    const fullForgotten = filterStrictTamilTracks(filterFullLengthTracks(mem.forgottenSongs))
      .map(verifyAndSanitizeTrack)
      .filter(Boolean);
    return {
      intent: detParsed.intent,
      operation: 'search_songs',
      reply: fullForgotten.length
        ? `Found ${fullForgotten.length} verified Tamil forgotten tracks you used to replay.`
        : 'No verified Tamil forgotten tracks found in your listening history yet.',
      tracks: fullForgotten,
      modelUsed,
    };
  }

  const activeFilters = mergeFollowUpFilters(prevSession?.activeFilters || {}, effectiveParsed, filterPatch);

  if (activeFilters.decade && !activeFilters.actors.length && !activeFilters.composer && !activeFilters.singer && !activeFilters.movie) {
    const verifiedPool = filterStrictTamilTracks(filterFullLengthTracks(catalog)).map(verifyAndSanitizeTrack).filter(Boolean);
    const tm = buildTimeMachine({ catalog: verifiedPool, decade: activeFilters.decade });
    return {
      intent: 'time_machine',
      operation: 'search_by_year',
      activeFilters,
      reply: tm.tracks.length
        ? `Here are ${tm.tracks.length} verified ${activeFilters.decade} Tamil discoveries from your catalogue.`
        : `No ${activeFilters.decade} tracks matched in the loaded catalogue.`,
      tracks: tm.tracks,
      modelUsed,
    };
  }

  // Verify every track in pool (strict Tamil-only + full-length + valid ID/provider)
  const tamilCatalog = filterStrictTamilTracks(catalog, { strictTamilOnly: true });
  let pool = filterFullLengthTracks(tamilCatalog)
    .map(verifyAndSanitizeTrack)
    .filter(Boolean);

  const hasStructuredFilters = Boolean(
    activeFilters.actors?.length ||
    activeFilters.movie ||
    activeFilters.composer ||
    activeFilters.singer ||
    activeFilters.yearFrom ||
    activeFilters.yearTo
  );

  const refillTarget = isQueueOp && !effectiveParsed.followUp ? requestedQueueCount : 0;
  let structuredResult = hasStructuredFilters
    ? filterByStructuredEntities(pool, activeFilters, { targetCount: refillTarget })
    : { tracks: pool, moodUncertain: false };
  let matched = structuredResult.tracks;
  let moodUncertain = structuredResult.moodUncertain;

  const executedQueries = [];
  let providerFetchedCount = 0;
  const targetMatchCount = isQueueOp ? requestedQueueCount : ASSISTANT_RESULT_LIMIT;
  const maxProviderQueries = isQueueOp ? 5 : MAX_PROVIDER_CALLS;

  const currentUniqueCount = () =>
    dedupeByCanonicalAndExclude(matched, { excludeId: isQueueOp ? excludeCurrentId : null }).length;

  if ((currentUniqueCount() < targetMatchCount || (activeFilters.mood && moodUncertain)) && typeof searchTracksFn === 'function' && (hasStructuredFilters || activeFilters.mood)) {
    const queries = buildProviderQueries(activeFilters, maxProviderQueries);
    const seen = new Set(pool.map((t) => t?.id).filter(Boolean));
    for (const q of queries) {
      if (currentUniqueCount() >= targetMatchCount && !(activeFilters.mood && moodUncertain)) break;
      executedQueries.push(q);
      try {
        const extra = await searchTracksFn(q);
        providerFetchedCount += Array.isArray(extra) ? extra.length : 0;
        const eligibleExtra = filterStrictTamilTracks(filterFullLengthTracks(extra || []), { strictTamilOnly: true })
          .map(verifyAndSanitizeTrack)
          .filter(Boolean);
        for (const item of eligibleExtra) {
          if (item?.id && !seen.has(item.id)) {
            seen.add(item.id);
            pool.push(item);
          }
        }
        structuredResult = hasStructuredFilters
          ? filterByStructuredEntities(pool, activeFilters, { targetCount: refillTarget })
          : { tracks: pool, moodUncertain: false };
        matched = structuredResult.tracks;
        moodUncertain = structuredResult.moodUncertain;
      } catch {
        // Provider search failure falls back to existing verified catalog matches
      }
    }
  }

  let finalTracks = [];
  let reply = '';
  let clarification = effectiveParsed.clarification || null;

  if (hasStructuredFilters) {
    const mDef = activeFilters.mood ? resolveMood(activeFilters.mood) : null;
    finalTracks = dedupeByCanonicalAndExclude(
      matched
        .map((t) => attachVerifiedActorIfMatched(t, activeFilters.actors))
        .map((t) => {
          if (!activeFilters.mood) return t;
          const verifiedMood = t.mood && String(t.mood).toLowerCase() === activeFilters.mood;
          const inferredMood = !verifiedMood && mDef && scoreTrackForMood(t, mDef, 0.7) >= 0.15;
          return { ...t, moodProvenance: verifiedMood ? 'verified' : inferredMood ? 'inferred' : 'unknown' };
        })
    ).slice(0, ASSISTANT_RESULT_LIMIT);

    const parts = [];
    if (activeFilters.moodLabel) parts.push(`${activeFilters.moodLabel.toLowerCase()} mood`);
    if (activeFilters.actors?.length) parts.push(`actor ${activeFilters.actors.map((a) => a.replace(/\b\w/g, (c) => c.toUpperCase())).join(' & ')}`);
    if (activeFilters.movie) parts.push(`movie "${activeFilters.movie}"`);
    if (activeFilters.composer) parts.push(`composer ${activeFilters.composer}`);
    if (activeFilters.singer) parts.push(`singer ${activeFilters.singer}`);
    if (activeFilters.yearFrom) parts.push(`from ${activeFilters.yearFrom}${activeFilters.yearTo ? ` to ${activeFilters.yearTo}` : ' onwards'}`);
    const desc = parts.join(' · ');

    if (finalTracks.length && moodUncertain) {
      reply = `Found ${finalTracks.length} verified Tamil ${finalTracks.length === 1 ? 'track' : 'tracks'} for ${desc.replace(`${activeFilters.moodLabel.toLowerCase()} mood · `, '')}. Mood metadata is unavailable from the provider, so mood is marked unknown.`;
      clarification = clarification || 'Some tracks have unknown mood metadata from the music provider; showing verified Tamil matches.';
    } else if (finalTracks.length) {
      reply = `Found ${finalTracks.length} verified Tamil ${finalTracks.length === 1 ? 'track' : 'tracks'} matching ${desc}.`;
    } else {
      reply = `No verified Tamil tracks found matching ${desc}.`;
      clarification = clarification || 'Your active filters are narrow. Remove a filter below to broaden the search without losing your other selections.';
    }
  } else if (activeFilters.mood) {
    const rec = await getPersonalizedRecommendations({
      userId,
      catalog: pool,
      seedTracks: currentTrack ? [currentTrack] : [],
      targetMood: activeFilters.mood,
      limit: ASSISTANT_RESULT_LIMIT,
    });
    finalTracks = dedupeByCanonicalAndExclude(rec.items).map((t) => ({
      ...t,
      moodProvenance: t.mood && String(t.mood).toLowerCase() === activeFilters.mood ? 'verified' : 'inferred',
    })).slice(0, ASSISTANT_RESULT_LIMIT);
    reply = finalTracks.length
      ? `Curated ${finalTracks.length} verified Tamil tracks for "${activeFilters.moodLabel}".`
      : rec.notice || `No verified Tamil tracks matched "${activeFilters.moodLabel}" closely enough.`;
  } else {
    const seed = currentTrack ? [currentTrack] : [];
    const rec = await getPersonalizedRecommendations({ userId, catalog: pool, seedTracks: seed, limit: ASSISTANT_RESULT_LIMIT });
    finalTracks = dedupeByCanonicalAndExclude(rec.items).slice(0, ASSISTANT_RESULT_LIMIT);
    reply = finalTracks.length
      ? `Here are ${finalTracks.length} verified Tamil recommendations based on your request.`
      : 'No verified Tamil tracks matched your request.';
  }

  if (isQueueOp) {
    const toQueue = dedupeByCanonicalAndExclude(finalTracks, { excludeId: excludeCurrentId }).slice(0, requestedQueueCount);
    finalTracks = toQueue;
    if (toQueue.length === requestedQueueCount) {
      reply = `Queued ${toQueue.length} verified Tamil ${toQueue.length === 1 ? 'track' : 'tracks'} to your queue.`;
    } else if (toQueue.length > 0) {
      reply = `Queued ${toQueue.length} of ${requestedQueueCount} requested verified Tamil ${toQueue.length === 1 ? 'track' : 'tracks'} (only ${toQueue.length} verified ${toQueue.length === 1 ? 'match was' : 'matches were'} available).`;
    } else {
      reply = `No verified Tamil tracks were available to queue out of ${requestedQueueCount} requested.`;
    }
  }

  if (sessionKey) {
    const nextHistory = [
      ...(prevSession?.history || []),
      { role: 'user', text: message },
      { role: 'assistant', text: reply },
    ].slice(-MAX_HISTORY_PER_SESSION);
    saveAssistantSession(sessionKey, {
      activeFilters,
      lastVerifiedTracks: finalTracks.slice(0, 20),
      lastSearchRequest: isQueueOp && effectiveParsed.followUp ? (prevSession?.lastSearchRequest || message) : message,
      history: nextHistory,
    });
  }

  const broadenOptions = finalTracks.length === 0 ? buildBroadenOptions(activeFilters) : [];
  const includeDiagnostics = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
  return {
    intent: effectiveParsed.intent,
    operation: effectiveParsed.operation,
    activeFilters,
    broadenOptions,
    clarification,
    reply,
    tracks: finalTracks,
    ...(isQueueOp && finalTracks.length
      ? { clientAction: { type: 'queue_tracks', tracks: finalTracks, requestedCount: requestedQueueCount } }
      : {}),
    modelUsed,
    ...(includeDiagnostics
      ? {
          diagnostics: {
            queries: executedQueries,
            counts: {
              catalogInput: catalog.length,
              providerFetched: providerFetchedCount,
              afterTamilAndVerify: pool.length,
              afterEntityAndMoodFilter: matched.length,
              finalVerified: finalTracks.length,
            },
          },
        }
      : {}),
  };
}
