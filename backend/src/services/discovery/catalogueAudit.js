/**
 * Staging-Only Catalogue Audit Service (Read-Only Aggregate Diagnostics)
 *
 * - Strictly gated to staging environments (never enabled in production)
 * - Uses read-only aggregate/projection queries (zero writes, zero user data)
 */
import { db } from '../../prisma/client.js';
import { auditTrackMetadata } from './catalogueEnrichment.js';
import { canonicalTrackKey, classifyTamilTrack } from './moodUniverse.js';

const FIELDS = ['language', 'singers', 'composer', 'genre', 'year', 'album', 'mood', 'tempo', 'energy'];

export function isStagingDiagnosticsEnabled(env = process.env) {
  const appEnv = String(env.APP_ENV || '').trim().toLowerCase();
  const renderService = String(env.RENDER_SERVICE_NAME || '').trim().toLowerCase();
  const renderHost = String(env.RENDER_EXTERNAL_HOSTNAME || '').trim().toLowerCase();
  const explicitFlag = String(env.ENABLE_STAGING_CATALOGUE_AUDIT || '').trim().toLowerCase() === 'true';

  const isExplicitProd =
    appEnv === 'production' ||
    renderService === 'tamiltunes-backend' ||
    renderHost === 'tamiltunes-backend.onrender.com';

  if (isExplicitProd) return false;

  return (
    appEnv === 'staging' ||
    renderService.includes('staging') ||
    renderHost.includes('staging') ||
    explicitFlag
  );
}

export async function buildCatalogueAuditReport(dbClient = db) {
  const [totalSongs, visibleSongs, totalTrackFeatures, songs, features] = await Promise.all([
    dbClient.song.count(),
    dbClient.song.count({ where: { isHidden: false } }),
    dbClient.trackFeature.count(),
    dbClient.song.findMany({
      where: { isHidden: false },
      select: {
        id: true,
        title: true,
        artist: true,
        album: true,
        movie: true,
        composer: true,
        singers: true,
        year: true,
        language: true,
      },
    }),
    dbClient.trackFeature.findMany({
      select: {
        trackId: true,
        mood: true,
        tempo: true,
        energy: true,
        featureVector: true,
      },
    }),
  ]);

  const featureByTrack = new Map();
  const featureIdCounts = new Map();
  for (const tf of features) {
    if (!tf?.trackId) continue;
    featureIdCounts.set(tf.trackId, (featureIdCounts.get(tf.trackId) || 0) + 1);
    if (!featureByTrack.has(tf.trackId)) {
      featureByTrack.set(tf.trackId, tf);
    }
  }

  let duplicateFeatureRecords = 0;
  for (const count of featureIdCounts.values()) {
    if (count > 1) duplicateFeatureRecords += count - 1;
  }

  const fieldStats = Object.fromEntries(
    FIELDS.map((f) => [f, { present: 0, missing: 0, coverageRate: 0 }])
  );
  const languageCounts = { tamil: 0, non_tamil: 0, unknown: 0 };
  const canonicalGroups = new Map();
  let matchedTrackFeatures = 0;

  for (const s of songs) {
    const tf = featureByTrack.get(s.id) || null;
    if (tf) matchedTrackFeatures += 1;

    const audit = auditTrackMetadata(s, tf);
    for (const f of audit.presentFields) {
      if (fieldStats[f]) fieldStats[f].present += 1;
    }
    for (const f of audit.missingFields) {
      if (fieldStats[f]) fieldStats[f].missing += 1;
    }

    const fv = tf?.featureVector && typeof tf.featureVector === 'object' ? tf.featureVector : {};
    const mergedForLang = {
      ...s,
      language: s.language || (fv.language && fv.language !== 'unknown' ? fv.language : undefined),
      composer: s.composer || fv.composer || undefined,
      album: s.album || fv.album || undefined,
    };
    const langClass = classifyTamilTrack(mergedForLang);
    languageCounts[langClass.status] = (languageCounts[langClass.status] || 0) + 1;

    const key = canonicalTrackKey(s);
    if (key && key !== '::') {
      canonicalGroups.set(key, (canonicalGroups.get(key) || 0) + 1);
    }
  }

  const denom = songs.length || 1;
  for (const f of FIELDS) {
    fieldStats[f].coverageRate = songs.length > 0 ? Number((fieldStats[f].present / denom).toFixed(4)) : 0;
  }

  let duplicateCanonicalGroups = 0;
  let duplicateCanonicalTracks = 0;
  for (const count of canonicalGroups.values()) {
    if (count > 1) {
      duplicateCanonicalGroups += 1;
      duplicateCanonicalTracks += count - 1;
    }
  }

  return {
    environment: 'staging',
    counts: {
      totalSongs,
      visibleSongs,
      hiddenSongs: Math.max(0, totalSongs - visibleSongs),
      totalTrackFeatures,
      matchedTrackFeatures,
      unmatchedSongs: Math.max(0, visibleSongs - matchedTrackFeatures),
      trackFeatureCoverageRate: visibleSongs > 0 ? Number((matchedTrackFeatures / visibleSongs).toFixed(4)) : 0,
    },
    languageCounts,
    duplicates: {
      duplicateFeatureRecords,
      duplicateCanonicalGroups,
      duplicateCanonicalTracks,
    },
    metadataCoverageByField: fieldStats,
    generatedAt: new Date().toISOString(),
  };
}
