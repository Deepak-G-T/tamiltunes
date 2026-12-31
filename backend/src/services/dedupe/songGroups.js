/**
 * Cross-provider song group deduplication (works across tt_, saavn_, and yt_ IDs).
 * - Strips (From "...") film cues from title, while KEEPING remix/version/reprise/live/unplugged/instrumental tags distinct.
 * - Requires credited-artist-set overlap for ANY merge (same title with different artists NEVER merges).
 */
// Self-contained compilation check (avoids pulling unshipped canonicalAlbum module/migration into master)
const COMPILATION_NAME_RE = /\b(best\s+of|greatest\s+hits|super\s*hits|top\s+hits|jukebox|collection|anthology|mashup|mixtape|essentials|bangers|non-?stop|hits\s+of)\b/i;
const isCompilationOrAnthology = ({ albumName = '' } = {}) => COMPILATION_NAME_RE.test(String(albumName || ''));

const FROM_CUE_RE = /\(\s*from\s+["']?[^)"']+["']?\s*\)|\[\s*from\s+["']?[^\]"']+["']?\s*\]|\s*-\s*from\s+["']?[^"']+["']?$/gi;
const VARIANT_TAG_RE = /\b(remix|reprise|instrumental|live|unplugged|acoustic|karaoke|lo-?fi|slowed|reverb(?:ed)?|mashup|cover|dubstep|club\s*mix|dj\s*mix)\b/i;

const OFFICIAL_LABELS = [
  'sony music', 'think music', 't-series', 'lahari music', 'saregama',
  'aditya music', 'sun pictures', 'wunderbar studios', 'muzik 247',
  'ayngaran', 'pyramid', 'echo', 'five star audio', 'star music', 'divo',
];

export const HOME_SHELF_PRIORITY = [
  'trending',
  'latest',
  'melodies',
  'love',
  'nineties',
  'twoThousands',
  'gana',
  'folk',
  'sad',
  'instrumental',
];

export function normalizeGroupTitle(rawTitle) {
  const withoutFrom = String(rawTitle || '')
    .replace(/&quot;|&#039;|&amp;/g, ' ')
    .replace(FROM_CUE_RE, ' ');
  const variantMatches = withoutFrom.toLowerCase().match(new RegExp(VARIANT_TAG_RE.source, 'gi')) || [];
  const uniqueVariants = [...new Set(variantMatches.map((v) => v.replace(/\s+/g, '')))].sort();
  const base = withoutFrom
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    base,
    variantKey: uniqueVariants.join('+'),
    fullKey: uniqueVariants.length > 0 ? `${base}::${uniqueVariants.join('+')}` : base,
  };
}

export function getCreditedArtistSet(song) {
  const raw = [song?.artist, song?.singers]
    .filter(Boolean)
    .join(',');
  return new Set(
    raw
      .toLowerCase()
      .split(/[,&/;]+|\bfeat\.?\b|\bft\.?\b/i)
      .map((a) => a.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((a) => a.length >= 2 && a !== 'various artists' && a !== 'unknown' && a !== 'unknown artist')
  );
}

export function artistsOverlap(setA, setB) {
  if (!(setA instanceof Set) || !(setB instanceof Set)) return false;
  if (setA.size === 0 || setB.size === 0) return false;
  for (const a of setA) {
    if (setB.has(a)) return true;
  }
  return false;
}

export function songGroupKey(song) {
  if (!song) return '';
  const t = normalizeGroupTitle(song.title);
  if (!t.base) return song.id ? `id:${song.id}` : '';
  const artists = [...getCreditedArtistSet(song)].sort().join('|');
  return `${t.fullKey}@@${artists}`;
}

export function areSameSongGroup(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  const ta = normalizeGroupTitle(a.title);
  const tb = normalizeGroupTitle(b.title);
  if (!ta.base || !tb.base) return false;
  if (ta.base !== tb.base) return false;
  if (ta.variantKey !== tb.variantKey) return false;
  return artistsOverlap(getCreditedArtistSet(a), getCreditedArtistSet(b));
}

function parseYear(v) {
  const m = String(v || '').match(/\b(19\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : 9999;
}

function hasOfficialLabel(song) {
  const lbl = String(song?.label || song?.more_info?.label || '').toLowerCase();
  if (!lbl) return false;
  return OFFICIAL_LABELS.some((o) => lbl.includes(o));
}

/**
 * Pick the best version from a song group:
 * Playable stream first (so search never hides a playable version behind an unplayable one),
 * then: verified film album -> earliest year -> not compilation -> official label -> has playable stream.
 */
export function pickBestVersion(group = []) {
  if (!Array.isArray(group) || group.length === 0) return null;
  if (group.length === 1) return group[0];

  const sorted = [...group].sort((a, b) => {
    const aPlay = a?.streamUrl ? 1 : 0;
    const bPlay = b?.streamUrl ? 1 : 0;
    if (bPlay !== aPlay) return bPlay - aPlay;

    const aVer = a?.albumStatus === 'verified' ? 1 : 0;
    const bVer = b?.albumStatus === 'verified' ? 1 : 0;
    if (bVer !== aVer) return bVer - aVer;

    const aYear = parseYear(a?.year);
    const bYear = parseYear(b?.year);
    if (aYear !== bYear) return aYear - bYear;

    const aComp = isCompilationOrAnthology({ albumName: a?.album || '', song: a }) ? 1 : 0;
    const bComp = isCompilationOrAnthology({ albumName: b?.album || '', song: b }) ? 1 : 0;
    if (aComp !== bComp) return aComp - bComp;

    const aOff = hasOfficialLabel(a) ? 1 : 0;
    const bOff = hasOfficialLabel(b) ? 1 : 0;
    if (bOff !== aOff) return bOff - aOff;

    return 0;
  });

  return sorted[0];
}

/**
 * Partition songs into song groups (requiring title match + artist-set overlap).
 * Merges transitively when a bridge track shares credited artists with multiple groups
 * (e.g. solo "Anirudh" + solo "Jonita" + duet "Anirudh, Jonita").
 * Returns [{ best, others, members }].
 */
export function collapseSongGroups(songs = []) {
  const groups = [];
  for (const song of Array.isArray(songs) ? songs : []) {
    if (!song || !song.title) continue;
    const matchIndices = [];
    for (let i = 0; i < groups.length; i += 1) {
      if (groups[i].some((m) => areSameSongGroup(m, song))) {
        matchIndices.push(i);
      }
    }
    if (matchIndices.length === 0) {
      groups.push([song]);
    } else {
      const target = groups[matchIndices[0]];
      target.push(song);
      for (let j = matchIndices.length - 1; j >= 1; j -= 1) {
        const idx = matchIndices[j];
        target.push(...groups[idx]);
        groups.splice(idx, 1);
      }
    }
  }
  return groups.map((members) => {
    const best = pickBestVersion(members);
    const others = members.filter((m) => m !== best);
    return { best, others, members };
  });
}

/**
 * Globally dedupe songs across ALL home feed shelves in priority order.
 * Backfills empty slots from the same shelf's next candidates without ever reintroducing
 * an already-used song group.
 */
export function dedupeHomeFeedGlobally(rawFeed = {}, shelfOrder = HOME_SHELF_PRIORITY, maxPerShelf = 10) {
  const usedGroups = [];
  const result = { ...rawFeed };
  let beforeCount = 0;
  let afterCount = 0;
  let duplicateGroupsFound = 0;

  const isUsed = (song) => usedGroups.some((rep) => areSameSongGroup(rep, song));

  for (const shelfKey of shelfOrder) {
    const candidates = Array.isArray(rawFeed[shelfKey]) ? rawFeed[shelfKey] : [];
    beforeCount += candidates.length;
    const grouped = collapseSongGroups(candidates);
    const shelfOut = [];

    for (const g of grouped) {
      if (g.members.length > 1) duplicateGroupsFound += 1;
      if (shelfOut.length >= maxPerShelf) break;
      if (!g.best || isUsed(g.best)) {
        if (g.best && isUsed(g.best)) duplicateGroupsFound += 1;
        continue;
      }
      usedGroups.push(g.best);
      shelfOut.push(g.best);
    }

    result[shelfKey] = shelfOut;
    afterCount += shelfOut.length;
  }

  return {
    feed: result,
    stats: {
      beforeCount,
      afterCount,
      removedCount: beforeCount - afterCount,
      duplicateGroupsFound,
    },
  };
}
