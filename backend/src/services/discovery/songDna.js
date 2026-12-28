/**
 * Song DNA — builds an interactive relationship graph around a track,
 * clearly separating factual metadata relationships from inferred similarities.
 */
import { rankInNode } from './discoveryEngine.js';

export function buildSongDna(track, catalog = []) {
  if (!track) return null;
  const singers = Array.isArray(track.singers) && track.singers.length
    ? track.singers
    : String(track.artist || '').split(',').map((s) => s.trim()).filter(Boolean);
  const composer = track.composer ? String(track.composer).trim() : null;
  const movie = track.movie || track.album || null;
  const lyricist = track.lyricist ? String(track.lyricist).trim() : null;

  const nodes = [
    { id: `track:${track.id}`, type: 'track', label: track.title, kind: 'factual', data: track },
    ...singers.map((s) => ({ id: `singer:${s}`, type: 'singer', label: s, kind: 'factual' })),
  ];
  const edges = singers.map((s) => ({
    source: `track:${track.id}`,
    target: `singer:${s}`,
    relationshipType: 'sung_by',
    label: 'Vocalist (verified metadata)',
    kind: 'factual',
    confidence: 1.0,
  }));

  if (composer) {
    nodes.push({ id: `composer:${composer}`, type: 'composer', label: composer, kind: 'factual' });
    edges.push({
      source: `track:${track.id}`,
      target: `composer:${composer}`,
      relationshipType: 'composed_by',
      label: 'Composer (verified metadata)',
      kind: 'factual',
      confidence: 1.0,
    });
  }
  if (movie) {
    nodes.push({ id: `movie:${movie}`, type: 'movie', label: movie, kind: 'factual' });
    edges.push({
      source: `track:${track.id}`,
      target: `movie:${movie}`,
      relationshipType: 'from_soundtrack',
      label: 'Movie / Album (verified metadata)',
      kind: 'factual',
      confidence: 1.0,
    });
  }
  if (lyricist) {
    nodes.push({ id: `lyricist:${lyricist}`, type: 'lyricist', label: lyricist, kind: 'factual' });
    edges.push({
      source: `track:${track.id}`,
      target: `lyricist:${lyricist}`,
      relationshipType: 'written_by',
      label: 'Lyricist (verified metadata)',
      kind: 'factual',
      confidence: 1.0,
    });
  }

  const others = catalog.filter((c) => c?.id && c.id !== track.id);
  const related = rankInNode({
    candidates: others,
    seedTracks: [track],
    limit: 12,
  });

  for (const rel of related) {
    const sameComp = composer && rel.composer && rel.composer.toLowerCase() === composer.toLowerCase();
    const sameMovie = movie && (rel.movie || rel.album) && String(rel.movie || rel.album).toLowerCase() === movie.toLowerCase();
    const relSingers = Array.isArray(rel.singers) ? rel.singers : [];
    const sharedSinger = singers.find((s) => relSingers.some((rs) => rs.toLowerCase() === s.toLowerCase()));
    const isFactual = Boolean(sameComp || sameMovie || sharedSinger);

    let reason = rel.explanation || 'Inferred musical similarity';
    let relationshipType = 'similar_style';
    if (sameMovie) { reason = `Same movie/album: ${movie}`; relationshipType = 'same_movie'; }
    else if (sameComp) { reason = `Same composer: ${composer}`; relationshipType = 'same_composer'; }
    else if (sharedSinger) { reason = `Same singer: ${sharedSinger}`; relationshipType = 'same_singer'; }

    nodes.push({ id: `track:${rel.id}`, type: 'related_track', label: rel.title, kind: isFactual ? 'factual' : 'inferred', data: rel });
    edges.push({
      source: `track:${track.id}`,
      target: `track:${rel.id}`,
      relationshipType,
      label: reason,
      kind: isFactual ? 'factual' : 'inferred',
      confidence: isFactual ? 0.95 : Math.max(0.35, Number(rel.score || 0.5)),
    });
  }

  return {
    track,
    factualMetadata: { singers, composer, lyricist, movie, year: track.year || null, language: track.language || 'tamil' },
    nodes,
    edges,
    relatedTracks: related,
  };
}
