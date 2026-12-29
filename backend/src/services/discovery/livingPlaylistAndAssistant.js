/**
 * Living Playlist & TamilTune Conversational AI Discovery Assistant.
 * Uses deterministic structured intent parsing and verified catalog tracks (no paid LLM required).
 */
import { getPersonalizedRecommendations } from './discoveryEngine.js';
import { filterFullLengthTracks, filterStrictTamilTracks, resolveMood, scoreTrackForMood } from './moodUniverse.js';
import { analyzeMusicMemory, buildTimeMachine } from './memoryAndTimeMachine.js';

export const ACTOR_FILMOGRAPHY = {
  vijay: [
    'ghilli', 'pokkiri', 'thuppakki', 'kaththi', 'master', 'leo', 'beast', 'mersal',
    'theri', 'sarkar', 'bigil', 'nanban', 'sachien', 'kushi', 'kavalan', 'velayudham',
    'bairavaa', 'varisu', 'goat', 'kuruvi', 'thirupaachi', 'sivakasi', 'azhagiya tamil magan',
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
  const lower = text.toLowerCase().replace(/[.?!]+$/, '').trim();

  if (!text) {
    return { intent: 'empty', query: '' };
  }

  if (/forgotten|rediscover|used to|not played/.test(lower)) {
    return { intent: 'forgotten', query: text };
  }

  const decadeMatch = lower.match(/\b(1990s|90s|2000s|2010s|2020s)\b/);
  const decade = decadeMatch ? (decadeMatch[1] === '90s' ? '1990s' : decadeMatch[1]) : null;

  let mood = null;
  let moodLabel = null;
  const moodKeywords = [
    'heartbreak', 'love', 'romantic', 'rainy night', 'rainy',
    'peaceful morning', 'peaceful', 'motivation', 'travel',
    'celebration', 'relaxation', 'relax', 'loneliness', 'nostalgia', 'late night',
  ];
  for (const kw of moodKeywords) {
    if (hasWord(lower, kw)) {
      const m = resolveMood(
        kw === 'rainy' ? 'rainy-night' : kw === 'peaceful' ? 'peaceful-morning' : kw === 'relax' ? 'relaxation' : kw
      );
      if (m) {
        mood = m.id;
        moodLabel = m.label;
        break;
      }
    }
  }

  // Explicit role extraction
  let singer = null;
  let composer = null;
  const singerCue = lower.match(/(?:sung by|singer|vocals by)\s+([a-z0-9.\s]+?)(?:\s+(?:from|in|and|songs?)|$)/i);
  if (singerCue?.[1]) {
    singer = matchFromList(singerCue[1].toLowerCase(), KNOWN_SINGERS) || singerCue[1].trim();
  }

  const composerCue = lower.match(/(?:composed by|composer|music by)\s+([a-z0-9.\s]+?)(?:\s+(?:from|in|and|songs?)|$)/i);
  if (composerCue?.[1]) {
    composer = matchFromList(composerCue[1].toLowerCase(), KNOWN_COMPOSERS) || composerCue[1].trim();
  }

  // Explicit movie extraction ("songs from Ghilli", "from Leo movie") — avoid matching "from Vijay movies"
  let movie = null;
  const fromMatch = lower.match(/\bfrom\s+(?:the\s+)?(?:movie\s+)?([a-z0-9\s'-]+?)(?:\s+(?:movie|film|songs?|tracks?)|$)/i);
  if (fromMatch?.[1]) {
    const candidate = fromMatch[1].trim().replace(/\s+movies?$/, '').trim();
    const isActorMoviesPhrase = /\bmovies?\b/i.test(fromMatch[0]) && Boolean(matchFromList(candidate, ACTOR_ALIASES));
    if (candidate && !isActorMoviesPhrase && candidate !== 'my' && candidate !== 'your') {
      movie = candidate;
    }
  }

  // Actors (support multiple actors, e.g. "featuring both Vijay and Trisha")
  const actors = [];
  for (const [canonical, aliases] of ACTOR_ALIASES) {
    if (aliases.some((a) => hasWord(lower, a))) {
      // Do not treat "Vijay Yesudas" or "Vijay Prakash" or "sung by Vijay" as actor Vijay
      if (canonical === 'vijay' && (/\bvijay\s+(?:yesudas|prakash|antony)\b/i.test(lower) || /\b(?:sung by|singer)\s+vijay\b/i.test(lower))) {
        continue;
      }
      // Do not treat "Dhanush" as actor if explicitly "sung by Dhanush"
      if (canonical === 'dhanush' && /\b(?:sung by|singer)\s+dhanush\b/i.test(lower)) {
        continue;
      }
      actors.push(canonical);
    }
  }

  // Infer composer or singer when no explicit cue was given and not already matched as actor/movie
  if (!composer) {
    const matchedComp = matchFromList(lower, KNOWN_COMPOSERS);
    if (matchedComp && !actors.includes(matchedComp) && matchedComp !== singer) {
      composer = matchedComp;
    }
  }
  if (!singer) {
    const matchedSinger = matchFromList(lower, KNOWN_SINGERS);
    // Avoid overwriting composer (e.g. "Play Anirudh songs" without "sung by") or actor ("Vijay")
    if (matchedSinger && matchedSinger !== composer && !actors.includes(matchedSinger)) {
      singer = matchedSinger;
    }
  }

  const hasFilters = Boolean(actors.length || composer || singer || movie || mood || decade);
  let intent = 'search_discover';
  if (actors.length > 0 && (movie || mood || actors.length > 1 || composer || singer)) intent = 'combined';
  else if (actors.length > 0) intent = 'actor';
  else if (movie) intent = 'movie';
  else if (composer) intent = 'composer';
  else if (singer) intent = 'singer';
  else if (mood) intent = 'mood';
  else if (decade) intent = 'time_machine';
  else if (/similar to|like this|related/.test(lower)) intent = 'similar';

  // Ambiguity note when someone asks broadly for "Vijay" (defaulting to actor Vijay)
  let clarification = null;
  if (actors.includes('vijay') && !/\b(?:movie|movies|film|films|actor|featuring|trisha|ghilli|leo|master|kaththi|theri|mersal|pokkiri|thuppakki)\b/i.test(lower)) {
    clarification = 'Showing songs from actor Vijay’s movies. If you meant singer Vijay Yesudas or Vijay Prakash, try "Play songs sung by Vijay Yesudas".';
  } else if (!hasFilters && text.split(/\s+/).length <= 2 && text.length < 18 && intent === 'search_discover') {
    clarification = 'Try specifying an actor (e.g. Vijay), composer (A. R. Rahman), singer (Sid Sriram), movie (Ghilli), or mood (Romantic).';
  }

  return {
    intent,
    query: text,
    actors,
    composer,
    singer,
    movie,
    mood,
    moodLabel,
    decade,
    clarification,
  };
}

function norm(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9\u0b80-\u0bff]+/g, ' ').trim();
}

function trackMatchesMovie(track, movieName) {
  const m = norm(movieName);
  if (!m) return false;
  const candidates = [norm(track.movie), norm(track.album)].filter(Boolean);
  if (!candidates.length) return false;
  if (m.length <= 3) {
    return candidates.some((c) => c === m);
  }
  const escaped = m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\b`);
  return candidates.some((c) => re.test(c));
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

function filterByStructuredEntities(tracks, parsed) {
  return tracks.filter((t) => {
    if (parsed.actors?.length) {
      for (const a of parsed.actors) {
        if (!trackMatchesActor(t, a)) return false;
      }
    }
    if (parsed.movie && !trackMatchesMovie(t, parsed.movie)) return false;
    if (parsed.composer && !trackMatchesComposer(t, parsed.composer)) return false;
    if (parsed.singer && !trackMatchesSinger(t, parsed.singer)) return false;
    if (parsed.mood) {
      const mDef = resolveMood(parsed.mood);
      if (mDef && scoreTrackForMood(t, mDef, 0.7) < 0.15) return false;
    }
    return true;
  });
}

function buildProviderQueries(parsed) {
  const queries = [];
  if (parsed.movie) {
    queries.push(`${parsed.movie} Tamil songs`);
  } else if (parsed.actors?.length >= 2) {
    const sharedFilms = (ACTOR_FILMOGRAPHY[parsed.actors[0]] || []).filter((f) =>
      (ACTOR_FILMOGRAPHY[parsed.actors[1]] || []).includes(f)
    );
    if (sharedFilms.length) {
      queries.push(`${sharedFilms[0]} Tamil songs`);
      if (sharedFilms[1]) queries.push(`${sharedFilms[1]} Tamil songs`);
    } else {
      queries.push(`${parsed.actors.join(' ')} Tamil songs`);
    }
  } else if (parsed.actors?.length === 1) {
    const films = ACTOR_FILMOGRAPHY[parsed.actors[0]] || [];
    if (films.length) {
      queries.push(`${films[0]} Tamil songs`);
      if (films[1]) queries.push(`${films[1]} Tamil songs`);
    } else {
      queries.push(`${parsed.actors[0]} Tamil movie songs`);
    }
  } else if (parsed.composer) {
    queries.push(`${parsed.composer} Tamil hits`);
  } else if (parsed.singer) {
    queries.push(`${parsed.singer} Tamil songs`);
  } else if (parsed.query) {
    queries.push(parsed.query);
  }
  return queries.slice(0, 2);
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
  searchTracksFn = null,
}) {
  const parsed = parseAssistantIntent(message);

  if (parsed.intent === 'empty') {
    return {
      intent: 'empty',
      reply: 'Ask me to play Tamil songs by actor, composer, singer, movie, or mood.',
      clarification: 'Try "Play Vijay songs", "Play songs composed by A. R. Rahman", or "Play songs from Ghilli".',
      tracks: [],
    };
  }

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

  // Enrich candidate pool with authorized provider searches when structured filters find few catalog hits
  let pool = filterStrictTamilTracks(filterFullLengthTracks(catalog));
  let matched = filterByStructuredEntities(pool, parsed);

  if (matched.length < 5 && typeof searchTracksFn === 'function' && (parsed.actors?.length || parsed.movie || parsed.composer || parsed.singer)) {
    const queries = buildProviderQueries(parsed);
    const seen = new Set(pool.map((t) => t?.id).filter(Boolean));
    for (const q of queries) {
      try {
        const extra = await searchTracksFn(q);
        const eligibleExtra = filterStrictTamilTracks(filterFullLengthTracks(extra || []));
        for (const item of eligibleExtra) {
          if (item?.id && !seen.has(item.id)) {
            seen.add(item.id);
            pool.push(item);
          }
        }
      } catch {
        // Provider search failure falls back to existing catalog matches
      }
    }
    matched = filterByStructuredEntities(pool, parsed);
  }

  if (parsed.actors?.length || parsed.movie || parsed.composer || parsed.singer) {
    const annotated = matched
      .map((t) => attachVerifiedActorIfMatched(t, parsed.actors))
      .slice(0, 15);
    const parts = [];
    if (parsed.moodLabel) parts.push(`${parsed.moodLabel.toLowerCase()} mood`);
    if (parsed.actors?.length) parts.push(`actor ${parsed.actors.map((a) => a.replace(/\b\w/g, (c) => c.toUpperCase())).join(' & ')}`);
    if (parsed.movie) parts.push(`movie "${parsed.movie}"`);
    if (parsed.composer) parts.push(`composer ${parsed.composer}`);
    if (parsed.singer) parts.push(`singer ${parsed.singer}`);
    const desc = parts.join(' · ');

    return {
      intent: parsed.intent,
      entities: {
        actors: parsed.actors,
        composer: parsed.composer,
        singer: parsed.singer,
        movie: parsed.movie,
        mood: parsed.mood,
      },
      clarification: parsed.clarification || null,
      reply: annotated.length
        ? `Found ${annotated.length} verified Tamil ${annotated.length === 1 ? 'track' : 'tracks'} matching ${desc}.`
        : `No verified Tamil tracks found matching ${desc}.`,
      tracks: annotated,
    };
  }

  if (parsed.intent === 'mood') {
    const rec = await getPersonalizedRecommendations({
      userId,
      catalog: pool,
      seedTracks: currentTrack ? [currentTrack] : [],
      targetMood: parsed.mood,
      limit: 15,
    });
    return {
      intent: parsed.intent,
      reply: rec.items.length
        ? `Curated ${rec.items.length} verified Tamil tracks for "${parsed.moodLabel}".`
        : rec.notice || `No verified Tamil tracks matched "${parsed.moodLabel}" closely enough.`,
      mood: parsed.mood,
      tracks: rec.items,
    };
  }

  const seed = currentTrack ? [currentTrack] : [];
  const rec = await getPersonalizedRecommendations({ userId, catalog: pool, seedTracks: seed, limit: 15 });
  return {
    intent: parsed.intent,
    clarification: parsed.clarification || null,
    reply: `Here are ${rec.items.length} personalised Tamil recommendations based on your request.`,
    tracks: rec.items,
  };
}
