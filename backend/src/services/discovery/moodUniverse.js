/**
 * Mood Universe — 12 user-controlled Tamil music moods, intensities,
 * atmospheric color tokens, and multi-step mood journeys.
 */

export const MOOD_UNIVERSE = [
  { id: 'heartbreak', label: 'Heartbreak', keywords: ['sad', 'pain', 'breakup', 'pirivu', 'kanneer', 'missing', 'melancholy'], accent: '#e11d48', bg: '#1a0b12', energy: 0.28 },
  { id: 'love', label: 'Love', keywords: ['love', 'kadhal', 'anbe', 'uyire', 'romance', 'sweet'], accent: '#f43f5e', bg: '#1f0c14', energy: 0.55 },
  { id: 'romantic', label: 'Romantic', keywords: ['romantic', 'melody', 'duet', 'munbe', 'vaseegara', 'poove'], accent: '#fb7185', bg: '#200f18', energy: 0.45 },
  { id: 'rainy-night', label: 'Rainy Night', keywords: ['rain', 'mazhai', 'night', 'iravu', 'breeze', 'chill'], accent: '#38bdf8', bg: '#0c1520', energy: 0.35 },
  { id: 'peaceful-morning', label: 'Peaceful Morning', keywords: ['morning', 'kaalai', 'peace', 'calm', 'suprabatham', 'flute', 'acoustic'], accent: '#34d399', bg: '#0b1a16', energy: 0.30 },
  { id: 'motivation', label: 'Motivation', keywords: ['mass', 'motivation', 'energetic', 'victory', 'fire', 'hero', 'workout'], accent: '#f59e0b', bg: '#1f150a', energy: 0.88 },
  { id: 'travel', label: 'Travel', keywords: ['travel', 'road', 'journey', 'payanam', 'highway', 'breeze'], accent: '#2dd4bf', bg: '#0b1a1b', energy: 0.65 },
  { id: 'celebration', label: 'Celebration', keywords: ['kuthu', 'dance', 'party', 'celebration', 'festival', 'folk', 'beat'], accent: '#fb923c', bg: '#21120a', energy: 0.92 },
  { id: 'relaxation', label: 'Relaxation', keywords: ['relax', 'lofi', 'soft', 'unplugged', 'instrumental', 'soothing'], accent: '#a78bfa', bg: '#141022', energy: 0.25 },
  { id: 'loneliness', label: 'Loneliness', keywords: ['alone', 'thani', 'silence', 'longing', 'soulful'], accent: '#818cf8', bg: '#101224', energy: 0.22 },
  { id: 'nostalgia', label: 'Nostalgia', keywords: ['90s', '2000s', 'classic', 'retro', 'golden', 'ilayaraja', 'rahman'], accent: '#fbbf24', bg: '#1c170b', energy: 0.48 },
  { id: 'late-night', label: 'Late Night', keywords: ['midnight', 'night', 'ambient', 'slow', 'dream', 'moon'], accent: '#c084fc', bg: '#160e21', energy: 0.32 },
];

const BY_ID = new Map(MOOD_UNIVERSE.map((m) => [m.id, m]));

export function resolveMood(moodInput) {
  const key = String(moodInput || '').trim().toLowerCase().replace(/\s+/g, '-');
  return BY_ID.get(key) || MOOD_UNIVERSE.find((m) => m.label.toLowerCase() === String(moodInput || '').trim().toLowerCase()) || null;
}

export function scoreTrackForMood(song, moodDef, intensity = 0.7) {
  if (!song || !moodDef) return 0;
  const hay = `${song.title || ''} ${song.album || ''} ${song.movie || ''} ${song.artist || ''} ${song.composer || ''} ${(song.singers || []).join(' ')}`.toLowerCase();
  let hits = 0;
  for (const kw of moodDef.keywords) {
    if (hay.includes(kw)) hits += 1;
  }
  const year = Number(song.year) || 0;
  if (moodDef.id === 'nostalgia' && year > 0 && year < 2012) hits += 2;
  const base = Math.min(1, hits * 0.32 + 0.12);
  const clampedIntensity = Math.max(0.1, Math.min(1.0, Number(intensity) || 0.7));
  return Number((base * (0.65 + 0.35 * clampedIntensity)).toFixed(4));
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
