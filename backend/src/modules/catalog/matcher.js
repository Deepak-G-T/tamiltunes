/**
 * TamilTune 2.0 Phase 1 — Canonical Entity Matcher & Duplicate Detector.
 * Priority:
 *   1. Exact (sourceId, externalId) provider mapping
 *   2. Verified exact ISRC mapping (unambiguous single song)
 *   3. Exact normalized title + artist overlap + compatible movie + duration (±2s)
 *   4. Verified alias match + artist overlap + compatible movie + duration (±2s)
 *
 * Safety invariants:
 *   - Collapsing Tanglish transliteration (e.g. th/dh -> d) can NEVER independently
 *     establish canonical song identity; it only surfaces candidates for review.
 *   - Ambiguous matches (multiple distinct non-compilation albums, conflicting movies,
 *     or duplicate ISRC mappings) are NEVER auto-merged.
 */
import { normalizeEntityName, collapseTransliteration, classifyAlbumMembership, TRUST_SCORES } from './normalizer.js';
import { isCompilationAlbumName } from '../../services/music/songMetadata.js';

function artistSet(input) {
  const raw = [input?.artist, ...(Array.isArray(input?.singers) ? input.singers : [input?.singers])]
    .filter(Boolean)
    .join(',');
  return new Set(
    raw
      .split(/[,&/;]+|\bfeat\.?\b|\bft\.?\b/i)
      .map((a) => normalizeEntityName(a))
      .filter((a) => a.length >= 2 && a !== 'various artists' && a !== 'unknown' && a !== 'tamil artist')
  );
}

function hasArtistOverlap(a, b) {
  const sa = artistSet(a);
  const sb = artistSet(b);
  if (sa.size === 0 || sb.size === 0) return false;
  for (const x of sa) {
    if (sb.has(x)) return true;
  }
  return false;
}

function durationClose(a, b, toleranceSec = 2) {
  const da = Number(a?.duration || 0);
  const db = Number(b?.duration || 0);
  if (da <= 0 || db <= 0) return null; // unknown — do not assume match
  return Math.abs(da - db) <= toleranceSec;
}

function hasMovieConflict(a, b) {
  const ma = normalizeEntityName(a?.movie || '');
  const mb = normalizeEntityName(b?.movie || '');
  if (!ma || !mb) return false;
  return ma !== mb;
}

function hasNonCompilationAlbumConflict(a, b) {
  const aa = normalizeEntityName(a?.album || '');
  const ab = normalizeEntityName(b?.album || '');
  if (!aa || !ab) return false;
  if (isCompilationAlbumName(a?.album) || isCompilationAlbumName(b?.album)) return false;
  return aa !== ab;
}

function distinctNonCompilationAlbums(hits) {
  const names = new Set();
  for (const h of hits) {
    const raw = h?.song?.album || '';
    if (!raw || isCompilationAlbumName(raw)) continue;
    const norm = normalizeEntityName(raw);
    if (norm) names.add(norm);
  }
  return names;
}

function sortHits(list) {
  return [...list].sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    const ac = isCompilationAlbumName(a.song.album) ? 1 : 0;
    const bc = isCompilationAlbumName(b.song.album) ? 1 : 0;
    return ac - bc;
  });
}

function resolveHitGroup(hits, { exactReason }) {
  const sorted = sortHits(hits);
  const nonComp = sorted.filter((h) => !isCompilationAlbumName(h.song.album));
  const pool = nonComp.length > 0 ? nonComp : sorted;

  // Multiple distinct non-compilation albums matching the same query -> ambiguous, never auto-merge.
  const albumSet = distinctNonCompilationAlbums(pool);
  if (albumSet.size > 1) {
    return {
      matchedSong: null,
      reason: 'ambiguous_album_match',
      confidence: 0,
      candidates: pool.map((h) => h.song),
    };
  }

  // Multiple distinct songs with identical score/confidence and no non-compilation tiebreak -> ambiguous.
  const distinctSongIds = new Set(pool.map((h) => h.song.id));
  if (distinctSongIds.size > 1) {
    const top = pool[0];
    const second = pool.find((h) => h.song.id !== top.song.id);
    if (second && second.confidence === top.confidence) {
      return {
        matchedSong: null,
        reason: 'ambiguous_match',
        confidence: 0,
        candidates: pool.map((h) => h.song),
      };
    }
  }

  const best = pool[0];
  return { matchedSong: best.song, reason: best.reason || exactReason, confidence: best.confidence };
}

/**
 * Matches an incoming track candidate against existing canonical songs + provider mappings.
 * Returns { matchedSong, reason, confidence, candidates? }.
 */
export function matchCanonicalSong(incoming, { songs = [], mappings = [], aliases = [] } = {}) {
  if (!incoming || !incoming.title) return { matchedSong: null, reason: 'invalid_input', confidence: 0 };
  const byId = new Map(songs.map((s) => [s.id, s]));

  // 1. Exact provider external ID mapping (highest priority)
  if (incoming.sourceId && incoming.externalId) {
    const providerHits = mappings.filter(
      (x) => x.sourceId === incoming.sourceId && x.externalId === incoming.externalId && byId.has(x.songId)
    );
    const songIds = [...new Set(providerHits.map((x) => x.songId))];
    if (songIds.length === 1) {
      return { matchedSong: byId.get(songIds[0]), reason: 'exact_provider_id', confidence: 1.0 };
    }
    if (songIds.length > 1) {
      return {
        matchedSong: null,
        reason: 'ambiguous_provider_id',
        confidence: 0,
        candidates: songIds.map((id) => byId.get(id)),
      };
    }
  }

  // 2. Verified exact ISRC match (unverified ISRC cannot auto-establish identity)
  const isrc = typeof incoming.isrc === 'string' && incoming.isrc.trim() ? incoming.isrc.trim().toUpperCase() : null;
  if (isrc) {
    const verifiedIsrcHits = mappings.filter(
      (x) =>
        x.isVerified === true &&
        x.isrc &&
        String(x.isrc).trim().toUpperCase() === isrc &&
        byId.has(x.songId)
    );
    const songIds = [...new Set(verifiedIsrcHits.map((x) => x.songId))];
    if (songIds.length === 1) {
      return { matchedSong: byId.get(songIds[0]), reason: 'exact_isrc', confidence: 0.99 };
    }
    if (songIds.length > 1) {
      return {
        matchedSong: null,
        reason: 'ambiguous_isrc',
        confidence: 0,
        candidates: songIds.map((id) => byId.get(id)),
      };
    }
  }

  // 3. Exact normalized title + artist overlap + compatible movie/album + duration (when known)
  const inNorm = normalizeEntityName(incoming.title);
  const inTrans = collapseTransliteration(incoming.title);
  const exactHits = [];
  const aliasHits = [];
  const translitCandidates = [];

  for (const s of songs) {
    const sNorm = normalizeEntityName(s.title);
    if (!hasArtistOverlap(incoming, s)) continue;
    if (hasMovieConflict(incoming, s)) continue;

    const durMatch = durationClose(incoming, s);
    if (durMatch === false) continue; // duration conflict rules out false merge

    // Conflicting non-compilation album names prevent automatic merge even with same title/artist.
    const albumConflict = hasNonCompilationAlbumConflict(incoming, s);
    const isExact = Boolean(inNorm && inNorm === sNorm);
    const isAlias = aliases.some((a) => a.songId === s.id && a.normalizedAlias === inNorm);
    const isTransMatch = Boolean(!isExact && !isAlias && inTrans && inTrans === collapseTransliteration(s.title));

    if (isExact) {
      if (albumConflict) {
        translitCandidates.push({ song: s, confidence: 0, reason: 'album_conflict' });
      } else {
        exactHits.push({ song: s, confidence: durMatch === true ? 0.95 : 0.85, reason: 'exact_title_artist' });
      }
    } else if (isAlias) {
      if (albumConflict) {
        translitCandidates.push({ song: s, confidence: 0, reason: 'album_conflict' });
      } else {
        aliasHits.push({ song: s, confidence: durMatch === true ? 0.88 : 0.78, reason: 'alias_match' });
      }
    } else if (isTransMatch) {
      // Transliteration collapse (e.g. th/dh -> d) NEVER independently establishes identity.
      translitCandidates.push({ song: s, confidence: 0, reason: 'ambiguous_transliteration' });
    }
  }

  if (exactHits.length > 0) {
    return resolveHitGroup(exactHits, { exactReason: 'exact_title_artist' });
  }
  if (aliasHits.length > 0) {
    return resolveHitGroup(aliasHits, { exactReason: 'alias_match' });
  }
  if (translitCandidates.length > 0) {
    const hasAlbumConflict = translitCandidates.some((c) => c.reason === 'album_conflict');
    return {
      matchedSong: null,
      reason: hasAlbumConflict ? 'ambiguous_album_match' : 'ambiguous_transliteration',
      confidence: 0,
      candidates: translitCandidates.map((c) => c.song),
    };
  }

  return { matchedSong: null, reason: 'no_match', confidence: 0 };
}

/**
 * Decides whether a new metadata claim can overwrite an existing one (provenance-first).
 * Editorial always wins; higher trust_score * confidence wins otherwise.
 */
export function shouldPreferMetadata(existing = {}, incoming = {}) {
  if (!existing || !existing.sourceId) return true;
  if (existing.isVerified && existing.sourceId === 'editorial' && incoming.sourceId !== 'editorial') return false;
  if (incoming.sourceId === 'editorial') return true;
  const exScore = (TRUST_SCORES[existing.sourceId] ?? 0.5) * (existing.confidence ?? 0.5);
  const inScore = (TRUST_SCORES[incoming.sourceId] ?? 0.5) * (incoming.confidence ?? 0.5);
  return inScore > exScore;
}

/**
 * Safe album membership classification (ensures compilations are never marked primary movie albums).
 */
export function buildAlbumTrackRelation({ albumId, albumName, songId, sourceId = null, trackNumber = null, confidence = 0.5 }) {
  const membershipType = classifyAlbumMembership(albumName);
  return {
    albumId,
    songId,
    sourceId,
    trackNumber,
    membershipType,
    isPrimary: membershipType !== 'compilation' && confidence >= 0.8,
    confidence,
  };
}
