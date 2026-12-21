import { parseVideoConfig } from '../../config/env.js';
import { parseLabelDescriptionCredits } from './labelCreditParser.js';

const POSITIVE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const ISRC_RE = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i;

const enrichmentCache = new Map();

export function resetCreditEnricherCache() {
  enrichmentCache.clear();
}

function buildCacheKey(song) {
  const titleKey = String(song?.title || '').toLowerCase().trim();
  const videoId = String(song?.videoId || '').trim();
  const isrc = String(song?.isrc || '').trim().toUpperCase();
  return `credit_enrich:${song?.id || ''}:${titleKey}:${videoId}:${isrc}`;
}

function setCached(key, value, ttlMs) {
  if (enrichmentCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = enrichmentCache.keys().next().value;
    if (firstKey !== undefined) enrichmentCache.delete(firstKey);
  }
  enrichmentCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function buildBaseCreditMeta(song) {
  const meta = { ...(song?.creditMeta || {}) };
  if (song?.singers && !meta.singers) {
    meta.singers = { value: song.singers, source: 'jiosaavn', status: 'verified_provider' };
  }
  if (song?.composer && !meta.composer) {
    meta.composer = { value: song.composer, source: 'jiosaavn', status: 'verified_provider' };
  }
  if (song?.lyricist && !meta.lyricist) {
    meta.lyricist = { value: song.lyricist, source: 'jiosaavn', status: 'verified_provider' };
  }
  if ((song?.movie || song?.album) && !meta.movie) {
    meta.movie = { value: song.movie || song.album, source: 'jiosaavn', status: 'verified_provider' };
  }
  if (song?.year && !meta.year) {
    meta.year = { value: song.year, source: 'jiosaavn', status: 'verified_provider' };
  }
  return meta;
}

async function fetchAllowlistedYouTubeSnippet(videoId, { fetchImpl, videoConfig }) {
  const allowlist = new Set((videoConfig?.videoChannelAllowlist || []).map((c) => c.trim()).filter(Boolean));
  if (!videoId || !videoConfig?.youtubeApiKey || allowlist.size === 0) return null;

  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('id', videoId);
  url.searchParams.set('key', videoConfig.youtubeApiKey);

  const res = await fetchImpl(url.toString(), { signal: AbortSignal.timeout(3500) });
  if (!res.ok) return null;
  const json = await res.json();
  const item = json?.items?.[0];
  const snippet = item?.snippet;
  if (!snippet || !allowlist.has(String(snippet.channelId || '').trim())) {
    // Fail-closed: never trust descriptions from non-allowlisted channels
    return null;
  }
  return snippet;
}

async function fetchMusicBrainzCreditsByIsrc(isrc, { fetchImpl }) {
  if (!isrc || !ISRC_RE.test(isrc)) return null;
  const url = `https://musicbrainz.org/ws/2/isrc/${encodeURIComponent(isrc.toUpperCase())}?inc=artist-rels+work-rels&fmt=json`;
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent': 'TamilTunes/1.0 (https://github.com/Deepak-G-T/tamiltunes)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return null;
  const json = await res.json();
  const recording = Array.isArray(json?.recordings) ? json.recordings[0] : null;
  if (!recording) return null;

  const rels = [
    ...(Array.isArray(recording.relations) ? recording.relations : []),
    ...((Array.isArray(recording.works) ? recording.works : []).flatMap((w) => w.relations || [])),
  ];

  const lyricists = [];
  const composers = [];
  for (const rel of rels) {
    const type = String(rel?.type || '').toLowerCase();
    const name = rel?.artist?.name ? String(rel.artist.name).trim() : '';
    if (!name) continue;
    if (type === 'lyricist' && !lyricists.includes(name)) lyricists.push(name);
    if (type === 'composer' && !composers.includes(name)) composers.push(name);
  }

  return {
    lyricist: lyricists.length ? lyricists.join(', ') : null,
    composer: composers.length ? composers.join(', ') : null,
  };
}

/**
 * Lazily enrich missing song credits (lyricist, composer, year, movie, singers) using:
 * 1. Allowlisted official music-label YouTube video descriptions (verified_official_label)
 * 2. Optional MusicBrainz ISRC catalog lookup (unverified_open_catalog)
 * Never overwrites existing reliable JioSaavn credits and never fabricates missing fields.
 */
export async function enrichSongCredits(song, deps = {}) {
  if (!song || !song.id) return song;

  const baseMeta = buildBaseCreditMeta(song);
  const needsEnrichment = !song.lyricist || !song.composer || !song.year || (!song.movie && !song.album) || !song.singers;
  if (!needsEnrichment) {
    return { ...song, creditMeta: baseMeta };
  }

  const cacheKey = buildCacheKey(song);
  const cached = enrichmentCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return mergeEnrichment(song, baseMeta, cached.value);
  }

  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const videoConfig = deps.videoConfig || parseVideoConfig();
  const patch = { fields: {}, meta: {} };

  // 1. Secondary preferred source: Official label YouTube video description
  if (song.videoId && typeof fetchImpl === 'function') {
    try {
      const snippet = await fetchAllowlistedYouTubeSnippet(song.videoId, { fetchImpl, videoConfig });
      if (snippet?.description) {
        const parsed = parseLabelDescriptionCredits(snippet.description);
        for (const field of ['lyricist', 'composer', 'singers', 'movie', 'year']) {
          if (!song[field] && parsed[field] != null) {
            patch.fields[field] = parsed[field];
            patch.meta[field] = {
              value: parsed[field],
              source: 'youtube_official_label',
              label: snippet.channelTitle || 'Official Label',
              videoId: song.videoId,
              status: 'verified_official_label',
            };
          }
        }
      }
    } catch {
      // Non-fatal: continue with existing credits
    }
  }

  // 2. Optional tertiary source: MusicBrainz ISRC lookup (never marked verified automatically)
  const stillMissingComposerOrLyricist =
    (!song.lyricist && !patch.fields.lyricist) ||
    (!song.composer && !patch.fields.composer);

  if (
    stillMissingComposerOrLyricist &&
    song.isrc &&
    process.env.MUSICBRAINZ_ENRICHMENT !== 'false' &&
    typeof fetchImpl === 'function'
  ) {
    try {
      const mb = await fetchMusicBrainzCreditsByIsrc(song.isrc, { fetchImpl });
      if (mb) {
        for (const field of ['lyricist', 'composer']) {
          if (!song[field] && !patch.fields[field] && mb[field]) {
            patch.fields[field] = mb[field];
            patch.meta[field] = {
              value: mb[field],
              source: 'musicbrainz_isrc',
              status: 'unverified_open_catalog',
            };
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const foundAny = Object.keys(patch.fields).length > 0;
  setCached(cacheKey, patch, foundAny ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS);

  return mergeEnrichment(song, baseMeta, patch);
}

function mergeEnrichment(song, baseMeta, patch) {
  if (!patch || !patch.fields) return { ...song, creditMeta: baseMeta };
  const next = { ...song };
  const nextMeta = { ...baseMeta };
  for (const [field, val] of Object.entries(patch.fields)) {
    // Never overwrite an existing reliable credit
    if (next[field] == null || next[field] === '') {
      next[field] = val;
      if (patch.meta?.[field]) nextMeta[field] = patch.meta[field];
    }
  }
  next.creditMeta = nextMeta;
  return next;
}
