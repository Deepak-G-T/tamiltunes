/**
 * Safe, incremental metadata repair utility for persisted Song rows.
 * Supports dry-run mode, preserves song IDs and user relations, and only applies
 * high-confidence improvements while invalidating only affected cache keys.
 */
import { isCompilationAlbumName, mergeMetadataFieldByField } from './songMetadata.js';
import { isSameSong, pickBest, releaseRank } from '../related/identity.js';
import { cleanImportTitle, scoreCandidate } from '../playlistImport/matcher.js';

export function needsMetadataRepair(song) {
  if (!song || !song.id) return false;
  const title = String(song.title || '').trim().toLowerCase();
  const album = String(song.album || '').trim();
  if (!album) return true;
  if (isCompilationAlbumName(album)) return true;
  if (title && album.toLowerCase() === title) return true;
  if (!song.artist || song.artist === 'Tamil Artist') return true;
  return false;
}

/**
 * Resolves verified original release metadata for a persisted song needing repair.
 * 1. Checks fresh provider lookup by song.id.
 * 2. If missing or compilation-only, searches authorized audio catalog for the original soundtrack/album.
 * Never lowers confidence thresholds to force weak matches.
 */
export async function resolveOriginalMetadataForRepair(song, { getSongFn, searchFn } = {}) {
  const fresh = getSongFn ? await getSongFn(song.id).catch(() => null) : null;
  const freshIsOriginal = Boolean(
    fresh &&
    fresh.album &&
    !isCompilationAlbumName(fresh.album) &&
    releaseRank(fresh) === 0 &&
    fresh.artist &&
    fresh.artist !== 'Tamil Artist'
  );

  if (freshIsOriginal) {
    return {
      ...fresh,
      confidence: 0.92,
      rejectionReason: null,
    };
  }

  // Fallback search for original release when song.id is a compilation or missing
  if (searchFn) {
    const cleanTitle = cleanImportTitle(song.title) || String(song.title || '').trim();
    const cleanArtist = song.artist && song.artist !== 'Tamil Artist'
      ? String(song.artist).split(/[,;&/|]+/)[0].trim()
      : '';
    const query = [cleanTitle, cleanArtist].filter(Boolean).join(' ').trim();
    if (query) {
      const searchRes = await searchFn(query).catch(() => null);
      const candidates = Array.isArray(searchRes) ? searchRes : (searchRes?.songs || []);
      const originals = candidates.filter(
        (c) => c && c.title && releaseRank(c) === 0 && (!c.album || !isCompilationAlbumName(c.album))
      );

      if (originals.length > 0) {
        const queryItem = {
          title: song.title,
          artist: song.artist && song.artist !== 'Tamil Artist' ? song.artist : (fresh?.artist || ''),
          album: fresh?.movie || (song.album && !isCompilationAlbumName(song.album) ? song.album : ''),
          composer: fresh?.composer || song.composer || '',
          duration: Number(song.duration || fresh?.duration || 0),
        };
        const scored = originals
          .map((c) => ({
            candidate: c,
            score: isSameSong(song, c) ? Math.max(0.90, scoreCandidate(queryItem, c)) : scoreCandidate(queryItem, c),
          }))
          .sort((a, b) => b.score - a.score);

        const top = scored[0];
        if (top) {
          return {
            ...top.candidate,
            confidence: top.score,
            rejectionReason: top.score < 0.85 ? 'low_confidence' : null,
          };
        }
      }
    }
  }

  if (fresh) {
    const reason = isCompilationAlbumName(fresh.album)
      ? 'compilation_only'
      : !fresh.album
        ? 'missing_album'
        : 'low_confidence';
    return {
      ...fresh,
      confidence: 0.60,
      rejectionReason: reason,
    };
  }

  return {
    confidence: 0,
    rejectionReason: 'no_match',
  };
}

export async function repairSongMetadataBatch({
  songs = [],
  resolveFn,
  db,
  cache,
  dryRun = true,
  minConfidence = 0.85,
  providerName = 'jiosaavn',
} = {}) {
  const summary = {
    scanned: 0,
    candidates: 0,
    updated: 0,
    skippedLowConfidence: 0,
    unchanged: 0,
    dryRun: Boolean(dryRun),
    changes: [],
    rejected: [],
  };

  for (const existing of songs) {
    summary.scanned += 1;
    if (!needsMetadataRepair(existing)) {
      summary.unchanged += 1;
      continue;
    }

    summary.candidates += 1;
    const resolved = await resolveFn(existing).catch(() => null);
    const confidence = resolved?.confidence ?? 0;

    if (!resolved || confidence < minConfidence) {
      summary.skippedLowConfidence += 1;
      summary.rejected.push({
        id: existing.id,
        title: existing.title,
        current: { album: existing.album ?? null, artist: existing.artist ?? null, image: existing.image ?? null },
        proposed: resolved?.album || resolved?.artist ? {
          album: resolved.album ?? null,
          artist: resolved.artist ?? null,
          image: resolved.image ?? null,
        } : null,
        confidence,
        reason: resolved?.rejectionReason || 'low_confidence',
      });
      continue;
    }

    const merged = mergeMetadataFieldByField(existing, resolved, { confidence });
    const nextAlbum = merged.album || existing.album;
    const nextArtist = merged.artist || existing.artist;
    const nextImage = merged.image || existing.image;

    const changed = nextAlbum !== existing.album || nextArtist !== existing.artist || nextImage !== existing.image;
    if (!changed) {
      summary.unchanged += 1;
      continue;
    }

    summary.changes.push({
      id: existing.id,
      title: existing.title,
      before: { album: existing.album, artist: existing.artist, image: existing.image },
      after: { album: nextAlbum, artist: nextArtist, image: nextImage },
      singers: resolved.singers ?? null,
      composer: resolved.composer ?? null,
      confidence,
    });

    if (!dryRun && db?.song?.update) {
      await db.song.update({
        where: { id: existing.id },
        data: {
          album: nextAlbum,
          artist: nextArtist,
          image: nextImage,
        },
      });
      if (cache?.delete) {
        cache.delete(`song_${providerName}_${existing.id}`);
      }
      summary.updated += 1;
    }
  }

  return summary;
}
