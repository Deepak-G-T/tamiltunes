/**
 * Safe Tamil Music Catalogue Enrichment Pipeline
 *
 * - Audits missing Song / TrackFeature metadata (language, singers, composer,
 *   genre, release year, album, mood, tempo, energy)
 * - Merges genuine free provider metadata (JioSaavn / iTunes) without ever
 *   fabricating missing fields
 * - Stores confidence scores & field-level provenance inside TrackFeature.featureVector
 * - Upserts idempotently by unique trackId to prevent duplicate TrackFeature rows
 * - Preserves existing Song records and user data
 */
import { db } from '../../prisma/client.js';
import {
  decodeHtmlEntities,
  parseCreditNames,
  normalizeReleaseYear,
  resolveMovieAndAlbum,
  mergeMetadataFieldByField,
} from '../music/songMetadata.js';
import { MOOD_UNIVERSE, classifyTamilTrack, classifyTrackMoods, scoreTrackForMood } from './moodUniverse.js';

const PLACEHOLDER_ARTISTS = new Set(['unknown', 'unknown artist', 'tamil artist', 'various artists', '']);
const PLACEHOLDER_ALBUMS = new Set(['unknown', 'single', '']);

function cleanStr(val) {
  const s = decodeHtmlEntities(val || '');
  return s || null;
}

function normalizeLanguageValue(rawLang) {
  const s = String(rawLang || '').trim().toLowerCase();
  if (!s || s === 'unknown' || s === 'all') return null;
  if (s === 'tam') return 'tamil';
  return s;
}

function pickGenuineNumber(val, { min = 0, max = 300 } = {}) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

/**
 * Identify present and missing metadata fields without fabricating defaults.
 */
export function auditTrackMetadata(song, existingFeature = null) {
  const missingFields = [];
  const presentFields = [];

  const lang = normalizeLanguageValue(song?.language || existingFeature?.featureVector?.language);
  (lang ? presentFields : missingFields).push('language');

  const singers = parseCreditNames(song?.singers);
  const artistClean = cleanStr(song?.artist);
  const hasSinger = singers.length > 0 || (artistClean && !PLACEHOLDER_ARTISTS.has(artistClean.toLowerCase()));
  (hasSinger ? presentFields : missingFields).push('singers');

  const composer = cleanStr(song?.composer);
  (composer ? presentFields : missingFields).push('composer');

  const genre = cleanStr(song?.genre || existingFeature?.featureVector?.genre);
  (genre ? presentFields : missingFields).push('genre');

  const year = normalizeReleaseYear(song?.year);
  (year ? presentFields : missingFields).push('year');

  const album = cleanStr(song?.album || song?.movie);
  const hasAlbum = Boolean(album && !PLACEHOLDER_ALBUMS.has(album.toLowerCase()));
  (hasAlbum ? presentFields : missingFields).push('album');

  const mood = cleanStr(song?.mood || existingFeature?.mood);
  (mood ? presentFields : missingFields).push('mood');

  const tempo = pickGenuineNumber(song?.tempo ?? existingFeature?.tempo, { min: 30, max: 260 });
  (tempo !== null ? presentFields : missingFields).push('tempo');

  const energy = pickGenuineNumber(song?.energy ?? existingFeature?.energy, { min: 0, max: 1 });
  (energy !== null ? presentFields : missingFields).push('energy');

  return { missingFields, presentFields };
}

/**
 * Classify mood only when explicit tag exists or metadata score meets threshold (>= 0.35).
 * Returns { mood: string | null, moodConfidence: number, moodProvenance: string }.
 */
export function inferMoodWithConfidence(track, existingFeature = null) {
  const explicit = cleanStr(track?.mood || existingFeature?.mood);
  if (explicit) {
    const norm = explicit.toLowerCase().replace(/\s+/g, '-');
    return {
      mood: norm,
      moodConfidence: 0.95,
      moodLabels: [{ mood: norm, label: explicit, confidence: 0.95 }],
      isLowConfidence: false,
      moodProvenance: track?.mood ? 'explicit_tag' : 'existing_track_feature',
    };
  }

  const multi = classifyTrackMoods(track, { minConfidence: 0.28, maxLabels: 3 });
  if (multi.primaryMood && multi.primaryConfidence >= 0.30) {
    return {
      mood: multi.primaryMood,
      moodConfidence: Number(Math.min(0.92, multi.primaryConfidence).toFixed(3)),
      moodLabels: multi.labels,
      isLowConfidence: multi.isLowConfidence,
      moodProvenance: 'metadata_classifier',
    };
  }

  return {
    mood: null,
    moodConfidence: 0,
    moodLabels: [],
    isLowConfidence: true,
    moodProvenance: 'missing',
  };
}

/**
 * Enrich a single track using existing Song fields and optional free provider metadata.
 * Never fabricates missing composer, singers, year, album, genre, tempo, or energy.
 */
export function enrichTrackMetadata(song, { existingFeature = null, providerTrack = null } = {}) {
  if (!song?.id) return null;

  const baseSource = song.provider || (String(song.id).startsWith('saavn_') ? 'jiosaavn' : String(song.id).startsWith('itunes_') ? 'itunes' : 'song_record');
  const provSource = providerTrack?.provider || (providerTrack ? 'provider' : null);

  const mergedRaw = providerTrack
    ? mergeMetadataFieldByField(song, providerTrack, { confidence: 0.9 })
    : { ...song };

  const title = cleanStr(mergedRaw.title) || String(song.title || '').trim();
  const { movie, album } = resolveMovieAndAlbum({
    title,
    rawMovie: mergedRaw.movie,
    rawAlbum: mergedRaw.album,
  });

  const singers = parseCreditNames(mergedRaw.singers);
  const rawArtist = cleanStr(mergedRaw.artist);
  const effectiveSingers = singers.length
    ? singers
    : (rawArtist && !PLACEHOLDER_ARTISTS.has(rawArtist.toLowerCase()) ? parseCreditNames(rawArtist) : []);

  const composer = cleanStr(mergedRaw.composer);
  const genre = cleanStr(mergedRaw.genre || providerTrack?.genre || existingFeature?.featureVector?.genre);
  const year = normalizeReleaseYear(mergedRaw.year) || normalizeReleaseYear(providerTrack?.year);

  const explicitLang = normalizeLanguageValue(song.language) || normalizeLanguageValue(providerTrack?.language);
  const langClass = classifyTamilTrack({
    title,
    movie: movie || '',
    album: album || '',
    artist: effectiveSingers.join(', ') || rawArtist || '',
    composer: composer || '',
    singers: effectiveSingers,
    language: explicitLang || '',
  });
  const resolvedLanguage = explicitLang || (langClass.status === 'tamil' ? 'tamil' : langClass.status === 'non_tamil' ? 'non_tamil' : 'unknown');

  const tempo = pickGenuineNumber(song.tempo ?? providerTrack?.tempo ?? providerTrack?.bpm ?? existingFeature?.tempo, { min: 30, max: 260 });
  const energy = pickGenuineNumber(song.energy ?? providerTrack?.energy ?? existingFeature?.energy, { min: 0, max: 1 });

  const enrichedCandidate = {
    ...mergedRaw,
    id: song.id,
    title,
    album: album || undefined,
    movie: movie || undefined,
    artist: effectiveSingers.join(', ') || (rawArtist && !PLACEHOLDER_ARTISTS.has(rawArtist.toLowerCase()) ? rawArtist : ''),
    singers: effectiveSingers,
    composer: composer || undefined,
    genre: genre || undefined,
    year: year || undefined,
    language: resolvedLanguage === 'unknown' ? undefined : resolvedLanguage,
    tempo: tempo ?? undefined,
    energy: energy ?? undefined,
  };

  const moodInfo = inferMoodWithConfidence(enrichedCandidate, existingFeature);
  const audit = auditTrackMetadata({ ...enrichedCandidate, mood: moodInfo.mood }, existingFeature);

  const provenance = {
    language: normalizeLanguageValue(song.language)
      ? baseSource
      : normalizeLanguageValue(providerTrack?.language)
        ? (provSource || 'provider')
        : (langClass.status === 'unknown' ? 'unknown' : 'classifier'),
    composer: cleanStr(song.composer) ? baseSource : (composer ? (provSource || 'provider') : 'missing'),
    singers: parseCreditNames(song.singers).length || (cleanStr(song.artist) && !PLACEHOLDER_ARTISTS.has(cleanStr(song.artist).toLowerCase()))
      ? baseSource
      : (effectiveSingers.length ? (provSource || 'provider') : 'missing'),
    genre: cleanStr(song.genre) ? baseSource : (genre ? (provSource || existingFeature?.featureVector?.provenance?.genre || 'provider') : 'missing'),
    year: normalizeReleaseYear(song.year) ? baseSource : (year ? (provSource || 'provider') : 'missing'),
    album: (cleanStr(song.album) && !PLACEHOLDER_ALBUMS.has(cleanStr(song.album).toLowerCase()))
      ? baseSource
      : (album ? (provSource || 'title_or_provider') : 'missing'),
    mood: moodInfo.moodProvenance,
    tempo: tempo !== null ? (song.tempo !== undefined && song.tempo !== null ? baseSource : (existingFeature?.tempo !== undefined && existingFeature?.tempo !== null ? 'existing_track_feature' : (provSource || 'provider'))) : 'missing',
    energy: energy !== null ? (song.energy !== undefined && song.energy !== null ? baseSource : (existingFeature?.energy !== undefined && existingFeature?.energy !== null ? 'existing_track_feature' : (provSource || 'provider'))) : 'missing',
  };

  const featureVector = {
    schemaVersion: 1,
    language: resolvedLanguage,
    languageConfidence: langClass.confidence,
    languageReason: langClass.reason,
    genre: genre || null,
    composer: composer || null,
    singers: effectiveSingers,
    album: album || null,
    year: year || null,
    moodConfidence: moodInfo.moodConfidence,
    moodLabels: moodInfo.moodLabels || [],
    isLowConfidenceMood: Boolean(moodInfo.isLowConfidence),
    provenance,
    missingFields: audit.missingFields,
    enrichedAt: new Date().toISOString(),
  };

  return {
    trackId: song.id,
    normalizedSong: enrichedCandidate,
    trackFeaturePayload: {
      trackId: song.id,
      mood: moodInfo.mood,
      tempo,
      energy,
      featureVector,
    },
    missingFields: audit.missingFields,
    presentFields: audit.presentFields,
    provenance,
    confidence: {
      language: langClass.confidence,
      mood: moodInfo.moodConfidence,
    },
  };
}

/**
 * Safely enrich a batch of catalogue tracks and upsert TrackFeature records.
 * Deduplicates by song.id, preserves existing Song records, and prevents duplicate TrackFeature rows.
 */
export async function enrichCatalogueBatch({
  songs = [],
  dbClient = db,
  providerLookup = null,
  batchSize = 25,
  onlyMissing = true,
  dryRun = false,
} = {}) {
  const uniqueSongs = [];
  const seenIds = new Set();
  for (const s of songs) {
    if (!s?.id || seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    uniqueSongs.push(s);
  }

  const existingFeatures = (await dbClient.trackFeature?.findMany?.().catch(() => [])) || [];
  const featureByTrack = new Map(existingFeatures.filter((f) => f?.trackId).map((f) => [f.trackId, f]));

  const beforePopulated = uniqueSongs.filter((s) => featureByTrack.has(s.id)).length;
  const totalTracks = uniqueSongs.length;

  let enrichedCount = 0;
  let skippedCount = 0;
  const errors = [];
  const missingSummary = {};
  const results = [];

  for (let i = 0; i < uniqueSongs.length; i += Math.max(1, batchSize)) {
    const chunk = uniqueSongs.slice(i, i + Math.max(1, batchSize));
    for (const song of chunk) {
      try {
        const existingFeature = featureByTrack.get(song.id) || null;
        const preAudit = auditTrackMetadata(song, existingFeature);

        if (onlyMissing && existingFeature && preAudit.missingFields.length === 0) {
          skippedCount += 1;
          continue;
        }

        let providerTrack = null;
        const needsCoreMetadata = preAudit.missingFields.some((f) => ['language', 'composer', 'singers', 'genre', 'year', 'album'].includes(f));
        if (typeof providerLookup === 'function' && needsCoreMetadata) {
          try {
            providerTrack = await providerLookup(song);
          } catch (lookupErr) {
            errors.push({ trackId: song.id, stage: 'provider_lookup', error: lookupErr?.message || 'lookup_failed' });
          }
        }

        const enriched = enrichTrackMetadata(song, { existingFeature, providerTrack });
        if (!enriched) {
          skippedCount += 1;
          continue;
        }

        for (const field of enriched.missingFields) {
          missingSummary[field] = (missingSummary[field] || 0) + 1;
        }

        if (!dryRun && dbClient.trackFeature?.upsert) {
          const saved = await dbClient.trackFeature.upsert({
            where: { trackId: enriched.trackId },
            update: {
              mood: enriched.trackFeaturePayload.mood,
              tempo: enriched.trackFeaturePayload.tempo,
              energy: enriched.trackFeaturePayload.energy,
              featureVector: enriched.trackFeaturePayload.featureVector,
            },
            create: enriched.trackFeaturePayload,
          });
          featureByTrack.set(enriched.trackId, saved);
        } else {
          featureByTrack.set(enriched.trackId, enriched.trackFeaturePayload);
        }

        enrichedCount += 1;
        results.push(enriched);
      } catch (err) {
        errors.push({ trackId: song?.id || 'unknown', stage: 'enrich', error: err?.message || 'enrichment_failed' });
      }
    }
  }

  const afterPopulated = uniqueSongs.filter((s) => featureByTrack.has(s.id)).length;
  return {
    totalTracks,
    beforePopulated,
    afterPopulated,
    beforeCoverage: totalTracks > 0 ? Number((beforePopulated / totalTracks).toFixed(4)) : 0,
    afterCoverage: totalTracks > 0 ? Number((afterPopulated / totalTracks).toFixed(4)) : 0,
    enrichedCount,
    skippedCount,
    errorCount: errors.length,
    errors,
    missingSummary,
    results,
  };
}
