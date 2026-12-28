/**
 * Mood Universe — 12 user-controlled Tamil music moods, intensities,
 * atmospheric color tokens, and multi-step mood journeys.
 */

export const MOOD_UNIVERSE = [
  { id: 'heartbreak', label: 'Heartbreak', query: 'Tamil sad breakup songs', keywords: ['sad', 'pain', 'breakup', 'pirivu', 'kanneer', 'missing', 'melancholy', 'cry', 'broken', 'vazhkai', 'pirindha', 'po'], antiKeywords: ['kuthu', 'party', 'dj', 'dappankuthu', 'celebration'], composers: ['yuvan shankar raja', 'g. v. prakash'], singers: ['yuvan shankar raja', 'sid sriram', 'pradeep kumar'], accent: '#e11d48', bg: '#1a0b12', energy: 0.28, tempoRange: [60, 92] },
  { id: 'love', label: 'Love', query: 'Tamil love hits songs', keywords: ['love', 'kadhal', 'anbe', 'uyire', 'romance', 'sweet', 'heart', 'nesam', 'unakkaga', 'kaadhal'], antiKeywords: ['kuthu', 'breakup', 'pirivu'], composers: ['a. r. rahman', 'harris jayaraj', 'anirudh ravichander'], singers: ['karthik', 'shreya ghoshal', 'naresh iyer'], accent: '#f43f5e', bg: '#1f0c14', energy: 0.55, tempoRange: [85, 115] },
  { id: 'romantic', label: 'Romantic', query: 'Tamil romantic duet melody', keywords: ['romantic', 'melody', 'duet', 'munbe', 'vaseegara', 'poove', 'ennavale', 'snegithane', 'kaathalae'], antiKeywords: ['kuthu', 'party', 'workout'], composers: ['a. r. rahman', 'harris jayaraj', 'govind vasantha'], singers: ['shreya ghoshal', 'chinmayi', 'bombay jayashri', 'haricharan'], accent: '#fb7185', bg: '#200f18', energy: 0.45, tempoRange: [75, 108] },
  { id: 'rainy-night', label: 'Rainy Night', query: 'Tamil rain melody songs', keywords: ['rain', 'mazhai', 'night', 'iravu', 'breeze', 'chill', 'megam', 'thuli', 'saral', 'monsoon'], antiKeywords: ['kuthu', 'party', 'workout'], composers: ['a. r. rahman', 'yuvan shankar raja', 'santhosh narayanan'], singers: ['shreya ghoshal', 'pradeep kumar', 'shakthisree gopalan'], accent: '#38bdf8', bg: '#0c1520', energy: 0.35, tempoRange: [68, 98] },
  { id: 'peaceful-morning', label: 'Peaceful Morning', query: 'Tamil morning melody', keywords: ['morning', 'kaalai', 'peace', 'calm', 'suprabatham', 'flute', 'acoustic', 'thendral', 'pournami', 'devotional'], antiKeywords: ['kuthu', 'party', 'dj', 'sad'], composers: ['ilaiyaraaja', 'a. r. rahman', 'sean roldan'], singers: ['unnikrishnan', 'hariharan', 'bombay jayashri', 'k. s. chithra'], accent: '#34d399', bg: '#0b1a16', energy: 0.30, tempoRange: [65, 95] },
  { id: 'motivation', label: 'Motivation', query: 'Tamil mass motivation workout songs', keywords: ['mass', 'motivation', 'energetic', 'victory', 'fire', 'hero', 'workout', 'vetri', 'power', 'beast', 'vaathi', 'leo'], antiKeywords: ['sad', 'lullaby', 'kanneer'], composers: ['anirudh ravichander', 'santhosh narayanan', 'thaman'], singers: ['anirudh ravichander', 's. p. balasubrahmanyam', 'arivu'], accent: '#f59e0b', bg: '#1f150a', energy: 0.88, tempoRange: [115, 155] },
  { id: 'travel', label: 'Travel', query: 'Tamil travel melody songs', keywords: ['travel', 'road', 'journey', 'payanam', 'highway', 'breeze', 'oru', 'oor', 'trip', 'drive'], antiKeywords: ['kanneer', 'pirivu'], composers: ['yuvan shankar raja', 'hiphop tamizha', 'g. v. prakash'], singers: ['benny dayal', 'vijay prakash', 'karthik'], accent: '#2dd4bf', bg: '#0b1a1b', energy: 0.65, tempoRange: [95, 128] },
  { id: 'celebration', label: 'Celebration', query: 'Tamil kuthu party dance songs', keywords: ['kuthu', 'dance', 'party', 'celebration', 'festival', 'folk', 'beat', 'rowdy', 'gaana', 'dj', 'dappankuthu'], antiKeywords: ['sad', 'melancholy', 'alone'], composers: ['anirudh ravichander', 'yuvan shankar raja', 'deva', 'devi sri prasad'], singers: ['dhanush', 'dhee', 'vijay', 'anirudh ravichander'], accent: '#fb923c', bg: '#21120a', energy: 0.92, tempoRange: [118, 160] },
  { id: 'relaxation', label: 'Relaxation', query: 'Tamil chill acoustic melody', keywords: ['relax', 'lofi', 'soft', 'unplugged', 'instrumental', 'soothing', 'chill', 'breeze', 'piano'], antiKeywords: ['kuthu', 'party', 'mass'], composers: ['govind vasantha', 'sean roldan', 'pradeep kumar'], singers: ['pradeep kumar', 'shakthisree gopalan', 'chinmayi'], accent: '#a78bfa', bg: '#141022', energy: 0.25, tempoRange: [60, 90] },
  { id: 'loneliness', label: 'Loneliness', query: 'Tamil sad melody songs', keywords: ['alone', 'thani', 'thanimai', 'silence', 'longing', 'soulful', 'yaarum', 'solitude'], antiKeywords: ['party', 'kuthu', 'festival'], composers: ['yuvan shankar raja', 'ilaiyaraaja', 'santhosh narayanan'], singers: ['yuvan shankar raja', 'pradeep kumar', 'sid sriram'], accent: '#818cf8', bg: '#101224', energy: 0.22, tempoRange: [58, 88] },
  { id: 'nostalgia', label: 'Nostalgia', query: '90s 2000s Tamil classic hits', keywords: ['90s', '2000s', 'classic', 'retro', 'golden', 'ilaiyaraaja', 'ilayaraja', 'rahman', 'spb', 'janaki', 'evergreen'], antiKeywords: ['dj', 'trap'], composers: ['ilaiyaraaja', 'a. r. rahman', 'deva', 'vidyasagar'], singers: ['s. p. balasubrahmanyam', 's. janaki', 'k. j. yesudas', 'mano'], maxYear: 2011, accent: '#fbbf24', bg: '#1c170b', energy: 0.48, tempoRange: [75, 112] },
  { id: 'late-night', label: 'Late Night', query: 'Tamil night slow melody', keywords: ['midnight', 'night', 'ambient', 'slow', 'dream', 'moon', 'nila', 'kanavu', 'iravu'], antiKeywords: ['kuthu', 'workout', 'festival'], composers: ['a. r. rahman', 'pradeep kumar', 'yuvan shankar raja'], singers: ['pradeep kumar', 'shreya ghoshal', 'haricharan'], accent: '#c084fc', bg: '#160e21', energy: 0.32, tempoRange: [62, 94] },
];

const NON_TAMIL_LANGS = new Set(['hindi', 'telugu', 'malayalam', 'kannada', 'english', 'punjabi', 'bengali', 'marathi', 'gujarati', 'bhojpuri', 'korean', 'spanish']);
const TAMIL_SCRIPT_RE = /[\u0b80-\u0bff]/;
const OTHER_INDIC_SCRIPT_RE = /[\u0900-\u097f\u0c00-\u0c7f\u0c80-\u0cff\u0d00-\u0d7f\u0a00-\u0a7f]/;
const TAMIL_CREATOR_RE = /\b(ilaiyaraaja|ilayaraja|a\.?\s*r\.?\s*rahman|anirudh|yuvan\s*shankar|harris\s*jayaraj|g\.?\s*v\.?\s*prakash|santhosh\s*narayanan|govind\s*vasantha|sean\s*roldan|vidyasagar|deva|s\.?\s*p\.?\s*balasubrahmanyam|sid\s*sriram|chinmayi|pradeep\s*kumar|haricharan|dhanush|dhee|sai\s*abhyankkar|bombay\s*jayashri|unnikrishnan|karthik|shakthisree)\b/i;
const TAMIL_WORD_RE = /\b(tamil|tamizh|kollywood|kadhal|kaadhal|mazhai|thendral|iravu|kaalai|thanimai|kanneer|pirivu|payanam|uyire|anbe|munbe|poove|kuthu|nila|kanavu|ennavale|vaseegara|kaathalae)\b/i;
const NON_TAMIL_CUE_RE = /\b(arijit\s*singh|jubin\s*nautiyal|pritam|vishal[\s-]shekhar|shankar[\s-]ehsaan[\s-]loy|badshah|diljit\s*dosanjh|ap\s*dhillon|kali\s*uchis|taylor\s*swift|justin\s*bieber|kabira|kaise\s*hua|tum\s*se\s*hi|sahiba|husn|dil\s*nu|bollywood|punjabi|hindi)\b/i;

/**
 * Confidence-based Tamil language classifier.
 * Never classifies missing language metadata as non-Tamil automatically.
 * Returns { status: 'tamil' | 'non_tamil' | 'unknown', confidence: number, reason: string }.
 */
export function classifyTamilTrack(song) {
  if (!song) return { status: 'unknown', confidence: 0.0, reason: 'missing_track' };
  const lang = String(song.language || '').trim().toLowerCase();
  if (lang === 'tamil' || lang === 'tam') {
    return { status: 'tamil', confidence: 0.95, reason: 'explicit_language_tamil' };
  }
  if (lang && NON_TAMIL_LANGS.has(lang)) {
    return { status: 'non_tamil', confidence: 0.95, reason: `explicit_language_${lang}` };
  }

  const singersText = Array.isArray(song.singers) ? song.singers.join(' ') : String(song.singers || '');
  const text = `${song.title || ''} ${song.movie || ''} ${song.album || ''} ${song.artist || ''} ${song.composer || ''} ${singersText}`;
  if (TAMIL_SCRIPT_RE.test(text)) {
    return { status: 'tamil', confidence: 0.98, reason: 'tamil_unicode_script' };
  }
  if (OTHER_INDIC_SCRIPT_RE.test(text)) {
    return { status: 'non_tamil', confidence: 0.95, reason: 'non_tamil_indic_script' };
  }
  if (TAMIL_CREATOR_RE.test(text) || TAMIL_WORD_RE.test(text)) {
    return { status: 'tamil', confidence: 0.85, reason: 'tamil_creator_or_lyric_cue' };
  }
  if (NON_TAMIL_CUE_RE.test(text)) {
    return { status: 'non_tamil', confidence: 0.85, reason: 'non_tamil_artist_or_title_cue' };
  }

  return { status: 'unknown', confidence: 0.45, reason: 'missing_or_ambiguous_language_metadata' };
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

export function scoreTrackForMood(song, moodDef, intensity = 0.7) {
  if (!song || !moodDef) return 0;
  const clampedIntensity = Math.max(0.1, Math.min(1.0, Number(intensity) || 0.7));
  const singersText = Array.isArray(song.singers) ? song.singers.join(' ') : String(song.singers || '');
  const hay = `${song.title || ''} ${song.album || ''} ${song.movie || ''} ${song.genre || ''} ${song.mood || ''} ${song.artist || ''} ${song.composer || ''} ${singersText} ${(song.tags || []).join(' ')}`.toLowerCase();

  let score = 0;

  // 1. Explicit mood tag / TrackFeature.mood match
  const trackMood = String(song.mood || song.trackFeature?.mood || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (trackMood && trackMood === moodDef.id) {
    score += 0.55;
  }

  // 2. Energy proximity (TrackFeature.energy or song.energy)
  const rawEnergy = song.energy ?? song.trackFeature?.energy;
  if (rawEnergy !== undefined && rawEnergy !== null && Number.isFinite(Number(rawEnergy))) {
    const targetEnergy = Math.max(0.1, Math.min(1.0, moodDef.energy * (0.75 + 0.35 * clampedIntensity)));
    const diff = Math.abs(Number(rawEnergy) - targetEnergy);
    score += Math.max(0, 0.25 * (1 - diff / 0.8));
  }

  // 3. Tempo proximity (TrackFeature.tempo or song.tempo)
  const rawTempo = song.tempo ?? song.trackFeature?.tempo;
  if (rawTempo !== undefined && rawTempo !== null && Number.isFinite(Number(rawTempo)) && Array.isArray(moodDef.tempoRange)) {
    const [minT, maxT] = moodDef.tempoRange;
    const t = Number(rawTempo);
    if (t >= minT && t <= maxT) {
      score += 0.18;
    } else {
      const dist = t < minT ? minT - t : t - maxT;
      score += Math.max(0, 0.18 * (1 - dist / 45));
    }
  }

  // 4. Keyword, composer, singer & era affinity
  let hits = 0;
  for (const kw of moodDef.keywords) {
    if (hay.includes(kw)) hits += 1;
  }
  const composerLow = String(song.composer || '').trim().toLowerCase();
  if (composerLow && Array.isArray(moodDef.composers) && moodDef.composers.some((c) => composerLow.includes(c))) {
    hits += 0.75;
  }
  const singersLow = `${song.artist || ''} ${(song.singers || []).join(' ')}`.toLowerCase();
  if (Array.isArray(moodDef.singers) && moodDef.singers.some((s) => singersLow.includes(s))) {
    hits += 0.6;
  }
  const year = Number(song.year) || 0;
  if (moodDef.maxYear && year > 0 && year <= moodDef.maxYear) {
    hits += 1.5;
  }
  score += Math.min(0.6, hits * 0.22);

  // 5. Anti-keyword penalty so opposite moods don't bleed in
  if (Array.isArray(moodDef.antiKeywords) && moodDef.antiKeywords.some((ak) => hay.includes(ak))) {
    score = Math.max(0, score - 0.35);
  }

  // 6. Provider mood-query match (fetched specifically for this mood)
  if (song._moodQueryMatch === moodDef.id) {
    score += 0.28;
  }

  const bounded = Math.min(1, score);
  return Number((bounded * (0.7 + 0.3 * clampedIntensity)).toFixed(4));
}

export function buildMoodJourney(steps = ['heartbreak', 'peaceful-morning', 'motivation'], catalog = [], { limitPerStep = 4 } = {}) {
  const resolved = steps.map(resolveMood).filter(Boolean);
  const used = new Set();
  return resolved.map((mood, idx) => {
    const intensity = Number((0.4 + (idx / Math.max(1, resolved.length - 1)) * 0.5).toFixed(2));
    const ranked = catalog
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
