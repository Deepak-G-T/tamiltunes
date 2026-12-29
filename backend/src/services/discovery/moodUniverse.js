/**
 * Mood Universe — 12 user-controlled Tamil music moods, intensities,
 * atmospheric color tokens, and multi-step mood journeys.
 */

export const MOOD_UNIVERSE = [
  { id: 'heartbreak', label: 'Heartbreak', query: 'Tamil sad breakup songs', keywords: ['sad', 'pain', 'breakup', 'pirivu', 'kanneer', 'missing', 'melancholy', 'cry', 'broken', 'pirindha', 'azhugai', 'throgam', 'marakka', 'vazhkai', 'வலி', 'கண்ணீர்', 'பிரிவு', 'அழுகை'], siblingId: 'loneliness', siblingExclusive: ['thanimai', 'solitude', 'yaarum illai', 'oruvarum', 'silence', 'தனிமை'], antiKeywords: ['kuthu', 'party', 'dj', 'dappankuthu', 'celebration', 'kalyanam'], composers: ['yuvan shankar raja', 'g. v. prakash'], singers: ['yuvan shankar raja', 'sid sriram', 'pradeep kumar'], accent: '#e11d48', bg: '#1a0b12', energy: 0.28, tempoRange: [60, 92] },
  { id: 'love', label: 'Love', query: 'Tamil love hits songs', keywords: ['love', 'kadhal', 'anbe', 'uyire', 'sweet', 'heart', 'nesam', 'unakkaga', 'kaadhal', 'ennavane', 'priyam', 'காதல்', 'அன்பே', 'உயிரே', 'நேசம்'], siblingId: 'romantic', siblingExclusive: ['duet', 'vaseegara', 'snegithane', 'mutham', 'konjam', 'candlelight'], antiKeywords: ['kuthu', 'breakup', 'pirivu', 'kanneer'], composers: ['a. r. rahman', 'harris jayaraj', 'anirudh ravichander'], singers: ['karthik', 'shreya ghoshal', 'naresh iyer'], accent: '#f43f5e', bg: '#1f0c14', energy: 0.55, tempoRange: [85, 115] },
  { id: 'romantic', label: 'Romantic', query: 'Tamil romantic duet melody', keywords: ['romantic', 'melody', 'duet', 'munbe', 'vaseegara', 'poove', 'ennavale', 'snegithane', 'kaathalae', 'mutham', 'aasa', 'konjam', 'ரொமான்டிக்', 'முன்பே', 'பூவே', 'சிநேகிதனே'], siblingId: 'love', siblingExclusive: ['unakkaga', 'nesam', 'crush', 'propose'], antiKeywords: ['kuthu', 'party', 'workout', 'breakup'], composers: ['a. r. rahman', 'harris jayaraj', 'govind vasantha'], singers: ['shreya ghoshal', 'chinmayi', 'bombay jayashri', 'haricharan'], accent: '#fb7185', bg: '#200f18', energy: 0.45, tempoRange: [75, 108] },
  { id: 'rainy-night', label: 'Rainy Night', query: 'Tamil rain melody songs', keywords: ['rain', 'mazhai', 'monsoon', 'megam', 'thuli', 'saral', 'idi', 'eera', 'puyal', 'மழை', 'துளி', 'மேகம்', 'சாரல்'], siblingId: 'late-night', siblingExclusive: ['midnight', 'nadunisi', 'insomnia', '3am', 'moonlight'], antiKeywords: ['kuthu', 'party', 'workout'], composers: ['a. r. rahman', 'yuvan shankar raja', 'santhosh narayanan'], singers: ['shreya ghoshal', 'pradeep kumar', 'shakthisree gopalan'], accent: '#38bdf8', bg: '#0c1520', energy: 0.35, tempoRange: [68, 98] },
  { id: 'peaceful-morning', label: 'Peaceful Morning', query: 'Tamil morning melody', keywords: ['morning', 'kaalai', 'suprabatham', 'vidiyal', 'sooriyan', 'flute', 'thendral', 'pournami', 'devotional', 'kovil', 'peace', 'காலை', 'விடியல்', 'தென்றல்', 'அமைதி'], siblingId: 'relaxation', siblingExclusive: ['lofi', 'chill', 'unplugged', 'ambient', 'piano', 'study'], antiKeywords: ['kuthu', 'party', 'dj', 'sad', 'breakup'], composers: ['ilaiyaraaja', 'a. r. rahman', 'sean roldan'], singers: ['unnikrishnan', 'hariharan', 'bombay jayashri', 'k. s. chithra'], accent: '#34d399', bg: '#0b1a16', energy: 0.30, tempoRange: [65, 95] },
  { id: 'motivation', label: 'Motivation', query: 'Tamil mass motivation workout songs', keywords: ['motivation', 'energetic', 'victory', 'fire', 'hero', 'workout', 'vetri', 'power', 'beast', 'vaathi', 'leo', 'porattam', 'uyarvu', 'rise', 'mass', 'வெற்றி', 'வீரம்', 'எழுச்சி'], siblingId: 'celebration', siblingExclusive: ['kalyanam', 'thiruvizha', 'wedding', 'dappankuthu', 'festival', 'dance'], antiKeywords: ['sad', 'lullaby', 'kanneer', 'breakup'], composers: ['anirudh ravichander', 'santhosh narayanan', 'thaman'], singers: ['anirudh ravichander', 's. p. balasubrahmanyam', 'arivu'], accent: '#f59e0b', bg: '#1f150a', energy: 0.88, tempoRange: [115, 155] },
  { id: 'travel', label: 'Travel', query: 'Tamil travel melody songs', keywords: ['travel', 'road', 'journey', 'payanam', 'highway', 'trip', 'drive', 'vazhi', 'train', 'bus', 'miles', 'breeze', 'பயணம்', 'வழி', 'சாலை'], siblingId: 'nostalgia', siblingExclusive: ['90s', '80s', 'retro', 'childhood', 'pazhaya', 'ninaivu', 'memories'], antiKeywords: ['kanneer', 'pirivu', 'breakup'], composers: ['yuvan shankar raja', 'hiphop tamizha', 'g. v. prakash'], singers: ['benny dayal', 'vijay prakash', 'karthik'], accent: '#2dd4bf', bg: '#0b1a1b', energy: 0.65, tempoRange: [95, 128] },
  { id: 'celebration', label: 'Celebration', query: 'Tamil kuthu party dance songs', keywords: ['kuthu', 'dance', 'party', 'celebration', 'festival', 'folk', 'beat', 'rowdy', 'gaana', 'dj', 'dappankuthu', 'thiruvizha', 'kalyanam', 'aattam', 'குத்து', 'திருவிழா', 'ஆட்டம்', 'கொண்டாட்டம்'], siblingId: 'motivation', siblingExclusive: ['workout', 'gym', 'porattam', 'victory', 'vetri'], antiKeywords: ['sad', 'melancholy', 'alone', 'thanimai'], composers: ['anirudh ravichander', 'yuvan shankar raja', 'deva', 'devi sri prasad'], singers: ['dhanush', 'dhee', 'vijay', 'anirudh ravichander'], accent: '#fb923c', bg: '#21120a', energy: 0.92, tempoRange: [118, 160] },
  { id: 'relaxation', label: 'Relaxation', query: 'Tamil chill acoustic melody', keywords: ['relax', 'lofi', 'soft', 'unplugged', 'instrumental', 'soothing', 'chill', 'piano', 'acoustic', 'calm', 'ambient', 'இளைப்பாறுதல்', 'மென்மை'], siblingId: 'peaceful-morning', siblingExclusive: ['morning', 'kaalai', 'suprabatham', 'vidiyal', 'kovil', 'devotional'], antiKeywords: ['kuthu', 'party', 'mass', 'workout'], composers: ['govind vasantha', 'sean roldan', 'pradeep kumar'], singers: ['pradeep kumar', 'shakthisree gopalan', 'chinmayi'], accent: '#a78bfa', bg: '#141022', energy: 0.25, tempoRange: [60, 90] },
  { id: 'loneliness', label: 'Loneliness', query: 'Tamil sad melody songs', keywords: ['alone', 'thani', 'thanimai', 'silence', 'longing', 'soulful', 'yaarum', 'solitude', 'oruvarum', 'verumai', 'தனிமை', 'மௌனம்', 'தனி'], siblingId: 'heartbreak', siblingExclusive: ['breakup', 'pirivu', 'throgam', 'kanneer', 'azhugai'], antiKeywords: ['party', 'kuthu', 'festival', 'dance'], composers: ['yuvan shankar raja', 'ilaiyaraaja', 'santhosh narayanan'], singers: ['yuvan shankar raja', 'pradeep kumar', 'sid sriram'], accent: '#818cf8', bg: '#101224', energy: 0.22, tempoRange: [58, 88] },
  { id: 'nostalgia', label: 'Nostalgia', query: '90s 2000s Tamil classic hits', keywords: ['90s', '2000s', '80s', 'classic', 'retro', 'golden', 'evergreen', 'ninaivu', 'memories', 'pazhaya', 'childhood', 'ilaiyaraaja', 'ilayaraja', 'spb', 'janaki', 'நினைவு', 'பழைய'], siblingId: 'travel', siblingExclusive: ['highway', 'road trip', 'drive', 'payanam'], antiKeywords: ['dj', 'trap', 'edm'], composers: ['ilaiyaraaja', 'a. r. rahman', 'deva', 'vidyasagar'], singers: ['s. p. balasubrahmanyam', 's. janaki', 'k. j. yesudas', 'mano'], maxYear: 2011, accent: '#fbbf24', bg: '#1c170b', energy: 0.48, tempoRange: [75, 112] },
  { id: 'late-night', label: 'Late Night', query: 'Tamil night slow melody', keywords: ['midnight', 'night', 'nadunisi', 'slow', 'dream', 'moon', 'nila', 'kanavu', 'iravu', 'moonlight', 'sleep', 'இரவு', 'நிலா', 'கனவு', 'நடுநிசி'], siblingId: 'rainy-night', siblingExclusive: ['rain', 'mazhai', 'monsoon', 'thuli', 'saral', 'thunder'], antiKeywords: ['kuthu', 'workout', 'festival', 'morning'], composers: ['a. r. rahman', 'pradeep kumar', 'yuvan shankar raja'], singers: ['pradeep kumar', 'shreya ghoshal', 'haricharan'], accent: '#c084fc', bg: '#160e21', energy: 0.32, tempoRange: [62, 94] },
];

const NON_TAMIL_LANGS = new Set(['hindi', 'telugu', 'malayalam', 'kannada', 'english', 'punjabi', 'bengali', 'marathi', 'gujarati', 'bhojpuri', 'korean', 'spanish']);
const TAMIL_SCRIPT_RE = /[\u0b80-\u0bff]/;
const OTHER_INDIC_SCRIPT_RE = /[\u0900-\u097f\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f\u0a00-\u0a7f]/;
const NON_TAMIL_CUE_RE = /\b(arijit\s*singh|jubin\s*nautiyal|pritam|vishal[\s-]shekhar|shankar[\s-]ehsaan[\s-]loy|badshah|diljit\s*dosanjh|ap\s*dhillon|kali\s*uchis|taylor\s*swift|justin\s*bieber|kabira|kaise\s*hua|tum\s*se\s*hi|sahiba|husn|dil\s*nu|bollywood|punjabi|hindi|telugu|malayalam|kannada)\b/i;
const SHORT_PROMO_RE = /\b(teaser|trailer|promo|promotional|glimpse|snippet|ringtone|preview\s*clip|short\s*edit)\b/i;

export const DEFAULT_MIN_DURATION_SEC = 120;

export function getConfiguredMinDurationSec(overrideMin = null) {
  if (overrideMin !== null && overrideMin !== undefined && Number.isFinite(Number(overrideMin)) && Number(overrideMin) >= 0) {
    return Number(overrideMin);
  }
  const envVal = Number(process.env.DISCOVERY_MIN_DURATION_SEC);
  if (Number.isFinite(envVal) && envVal >= 0) return envVal;
  return DEFAULT_MIN_DURATION_SEC;
}

/**
 * Full-length song eligibility check:
 * - Excludes previewOnly clips, teasers/trailers/promos/ringtones, and tracks with genuine duration < minDurationSec (default 120s).
 * - Preserves legitimate long tracks (> 10 min) and handles missing/0 duration safely without inventing values.
 */
export function isFullLengthEligible(song, minDurationSec = getConfiguredMinDurationSec()) {
  if (!song) return false;
  if (song.previewOnly === true) return false;
  const title = String(song.title || '');
  if (SHORT_PROMO_RE.test(title)) return false;
  const dur = Number(song.duration);
  if (!Number.isFinite(dur) || dur <= 0) return true; // Missing duration handled safely
  return dur >= minDurationSec;
}

export function filterFullLengthTracks(songs = [], minDurationSec = getConfiguredMinDurationSec()) {
  return (Array.isArray(songs) ? songs : []).filter((s) => isFullLengthEligible(s, minDurationSec));
}

export function fullLengthPreferenceBonus(song) {
  const dur = Number(song?.duration);
  if (!Number.isFinite(dur) || dur <= 0) return 0;
  if (dur >= 120 && dur <= 600) return 0.06; // Prefer complete 2-10 min original songs
  if (dur > 600) return 0.02; // Accept legitimate long classical/full-length tracks
  return 0;
}

/**
 * Strict confidence-based Tamil language classifier.
 * Never classifies a song as Tamil solely because of singer, composer, or album association.
 * Never classifies missing language metadata as Tamil automatically (returns 'unknown').
 * Returns { status: 'tamil' | 'non_tamil' | 'unknown', confidence: number, reason: string }.
 */
export function classifyTamilTrack(song) {
  if (!song) return { status: 'unknown', confidence: 0.0, reason: 'missing_track' };
  const lang = String(song.language || '').trim().toLowerCase();
  if (lang === 'tamil' || lang === 'tam') {
    return { status: 'tamil', confidence: 0.98, reason: 'explicit_language_tamil' };
  }
  if (lang && lang !== 'unknown' && (NON_TAMIL_LANGS.has(lang) || lang !== 'all')) {
    return { status: 'non_tamil', confidence: 0.98, reason: `explicit_language_${lang}` };
  }

  const text = `${song.title || ''} ${song.lyrics || ''} ${song.lyricSnippet || ''} ${song.movie || ''} ${song.album || ''}`;
  if (TAMIL_SCRIPT_RE.test(text)) {
    return { status: 'tamil', confidence: 0.98, reason: 'tamil_unicode_script' };
  }
  if (OTHER_INDIC_SCRIPT_RE.test(text)) {
    return { status: 'non_tamil', confidence: 0.95, reason: 'non_tamil_indic_script' };
  }
  if (NON_TAMIL_CUE_RE.test(`${text} ${song.artist || ''} ${song.composer || ''}`)) {
    return { status: 'non_tamil', confidence: 0.85, reason: 'non_tamil_metadata_cue' };
  }

  return { status: 'unknown', confidence: 0.45, reason: 'missing_or_ambiguous_language_metadata' };
}

export function filterStrictTamilTracks(songs = [], { strictTamilOnly = true } = {}) {
  const list = Array.isArray(songs) ? songs : [];
  if (strictTamilOnly) {
    return list.filter((s) => classifyTamilTrack(s).status === 'tamil');
  }
  return list.filter((s) => classifyTamilTrack(s).status !== 'non_tamil');
}

export function canonicalTrackKey(song) {
  const rawTitle = String(song?.title || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(from|feat\.?|ft\.?|remix|unplugged|live|lofi|slowed|reverb|version)\b/gi, ' ')
    .replace(/[^a-z0-9\u0b80-\u0bff]+/g, ' ')
    .trim();
  const primaryArtist = String((Array.isArray(song?.singers) && song.singers[0]) || song?.artist || '')
    .toLowerCase()
    .split(/,|&/)[0]
    .replace(/[^a-z0-9\u0b80-\u0bff]+/g, ' ')
    .trim();
  return `${rawTitle}::${primaryArtist}`;
}

export function deduplicateMoodCatalog(songs = []) {
  const seen = new Set();
  const out = [];
  for (const s of songs) {
    if (!s?.id) continue;
    const key = canonicalTrackKey(s);
    if (key !== '::' && seen.has(key)) continue;
    if (key !== '::') seen.add(key);
    out.push(s);
  }
  return out;
}

const BY_ID = new Map(MOOD_UNIVERSE.map((m) => [m.id, m]));

export function resolveMood(moodInput) {
  const key = String(moodInput || '').trim().toLowerCase().replace(/\s+/g, '-');
  return BY_ID.get(key) || MOOD_UNIVERSE.find((m) => m.label.toLowerCase() === String(moodInput || '').trim().toLowerCase()) || null;
}

function hasKeywordMatch(text, kw) {
  if (!text || !kw) return false;
  if (/[\u0b80-\u0bff]/.test(kw) || kw.includes(' ')) return text.includes(kw);
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

export function scoreTrackForMood(song, moodDef, intensity = 0.7) {
  if (!song || !moodDef) return 0;
  const clampedIntensity = Math.max(0.1, Math.min(1.0, Number(intensity) || 0.7));
  const singersText = Array.isArray(song.singers) ? song.singers.join(' ') : String(song.singers || '');
  const lyricsAndTitle = `${song.lyrics || ''} ${song.lyricSnippet || ''} ${song.title || ''}`.toLowerCase();
  const contextText = `${song.album || ''} ${song.movie || ''} ${song.genre || ''} ${song.mood || ''} ${(song.tags || []).join(' ')}`.toLowerCase();
  const hay = `${lyricsAndTitle} ${contextText} ${song.artist || ''} ${song.composer || ''} ${singersText}`.toLowerCase();

  let score = 0;

  // 1. Explicit mood tag / TrackFeature.mood match
  const trackMood = String(song.mood || song.trackFeature?.mood || '').trim().toLowerCase().replace(/\s+/g, '-');
  const hasExplicitMoodMatch = Boolean(trackMood && trackMood === moodDef.id);
  const hasConflictingMood = Boolean(trackMood && trackMood !== moodDef.id && trackMood !== moodDef.siblingId);
  if (hasExplicitMoodMatch) {
    score += 0.55;
  }

  // 2. Lyrics & title emotional meaning (highest priority over creator popularity)
  let lyricTitleHits = 0;
  let contextHits = 0;
  for (const kw of moodDef.keywords) {
    if (hasKeywordMatch(lyricsAndTitle, kw)) lyricTitleHits += 1;
    else if (hasKeywordMatch(contextText, kw)) contextHits += 1;
  }
  score += Math.min(0.75, lyricTitleHits * 0.30 + contextHits * 0.16);

  // 3. Available audio features (TrackFeature.energy / tempo — never fabricated)
  const rawEnergy = song.energy ?? song.trackFeature?.energy;
  if (rawEnergy !== undefined && rawEnergy !== null && Number.isFinite(Number(rawEnergy))) {
    const targetEnergy = Math.max(0.1, Math.min(1.0, moodDef.energy * (0.75 + 0.35 * clampedIntensity)));
    const diff = Math.abs(Number(rawEnergy) - targetEnergy);
    score += Math.max(0, 0.20 * (1 - diff / 0.8));
  }

  const rawTempo = song.tempo ?? song.trackFeature?.tempo;
  if (rawTempo !== undefined && rawTempo !== null && Number.isFinite(Number(rawTempo)) && Array.isArray(moodDef.tempoRange)) {
    const [minT, maxT] = moodDef.tempoRange;
    const t = Number(rawTempo);
    if (t >= minT && t <= maxT) {
      score += 0.15;
    } else {
      const dist = t < minT ? minT - t : t - maxT;
      score += Math.max(0, 0.15 * (1 - dist / 45));
    }
  }

  // 4. Era (Nostalgia maxYear)
  const year = Number(song.year) || 0;
  if (moodDef.maxYear && year > 0 && year <= moodDef.maxYear) {
    score += 0.28;
  }

  // 5. Composer / singer soft prior (strictly capped at 0.08 so popularity never overrides lyrics/meaning)
  let creatorPrior = 0;
  const composerLow = String(song.composer || '').trim().toLowerCase();
  if (composerLow && Array.isArray(moodDef.composers) && moodDef.composers.some((c) => composerLow.includes(c))) {
    creatorPrior += 0.05;
  }
  const singersLow = `${song.artist || ''} ${singersText}`.toLowerCase();
  if (Array.isArray(moodDef.singers) && moodDef.singers.some((s) => singersLow.includes(s))) {
    creatorPrior += 0.03;
  }
  score += Math.min(0.08, creatorPrior);

  // 6. Sibling-pair disambiguation & anti-keyword penalty
  if (Array.isArray(moodDef.siblingExclusive) && lyricTitleHits === 0) {
    const siblingCueHit = moodDef.siblingExclusive.some((sk) => hasKeywordMatch(hay, sk));
    if (siblingCueHit) score = Math.max(0, score - 0.14);
  }
  if (Array.isArray(moodDef.antiKeywords) && moodDef.antiKeywords.some((ak) => hasKeywordMatch(hay, ak))) {
    score = Math.max(0, score - 0.35);
  }

  // 7. Provider mood-query match: boost only when intrinsic mood signals exist (never promote unrelated tracks alone)
  if (song._moodQueryMatch === moodDef.id) {
    score += score > 0 ? 0.14 : 0.08;
  }

  // Apply conflicting explicit mood penalty after audio/context scoring
  if (hasConflictingMood && lyricTitleHits === 0) {
    score = Math.max(0, score - 0.25);
  }
  // Audio features or creator priors alone (without mood tag, keywords, or era match) must not qualify as a confident mood match
  const hasDirectMoodEvidence = hasExplicitMoodMatch || lyricTitleHits > 0 || contextHits > 0 || Boolean(moodDef.maxYear && year > 0 && year <= moodDef.maxYear);
  if (!hasDirectMoodEvidence) {
    score = Math.min(0.15, score);
  }

  const bounded = Math.min(1, score);
  return Number((bounded * (0.7 + 0.3 * clampedIntensity)).toFixed(4));
}

/**
 * Multi-label Tamil mood classifier with confidence scores and low-confidence detection.
 * Never fabricates mood when metadata/lyrics are insufficient.
 */
export function classifyTrackMoods(song, { minConfidence = 0.28, maxLabels = 3 } = {}) {
  if (!song) {
    return {
      primaryMood: null,
      primaryConfidence: 0,
      labels: [],
      isLowConfidence: true,
      isInsufficientMetadata: true,
      reason: 'missing_track',
    };
  }

  const scored = MOOD_UNIVERSE
    .map((m) => ({
      mood: m.id,
      label: m.label,
      confidence: scoreTrackForMood(song, m, 1.0),
    }))
    .filter((x) => x.confidence >= minConfidence)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, maxLabels);

  const primary = scored[0] || null;
  const isInsufficientMetadata = !primary;
  const isLowConfidence = !primary || primary.confidence < 0.45;

  return {
    primaryMood: primary ? primary.mood : null,
    primaryConfidence: primary ? primary.confidence : 0,
    labels: scored,
    isLowConfidence,
    isInsufficientMetadata,
    reason: isInsufficientMetadata
      ? 'insufficient_emotional_metadata'
      : isLowConfidence
        ? 'low_confidence_mood_inference'
        : 'confident_mood_match',
  };
}

export function buildMoodJourney(steps = ['heartbreak', 'peaceful-morning', 'motivation'], catalog = [], { limitPerStep = 4, minDurationSec = getConfiguredMinDurationSec(), strictTamilOnly = true } = {}) {
  const resolved = steps.map(resolveMood).filter(Boolean);
  const eligibleCatalog = filterStrictTamilTracks(filterFullLengthTracks(catalog, minDurationSec), { strictTamilOnly });
  const used = new Set();
  return resolved.map((mood, idx) => {
    const intensity = Number((0.4 + (idx / Math.max(1, resolved.length - 1)) * 0.5).toFixed(2));
    const ranked = eligibleCatalog
      .filter((s) => s?.id && !used.has(s.id))
      .map((s) => ({ song: s, moodScore: scoreTrackForMood(s, mood, intensity) }))
      .sort((a, b) => b.moodScore - a.moodScore)
      .slice(0, limitPerStep);
    ranked.forEach((r) => used.add(r.song.id));
    return {
      step: idx + 1,
      mood: mood.id,
      label: mood.label,
      accent: mood.accent,
      bg: mood.bg,
      intensity,
      tracks: ranked.map((r) => ({
        ...r.song,
        score: r.moodScore,
        explanation: `Fits "${mood.label}" stage (${Math.round(intensity * 100)}% intensity)`,
      })),
    };
  });
}
