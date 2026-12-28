import assert from 'node:assert/strict';
import { db } from '../src/prisma/client.js';
import {
  auditTrackMetadata,
  enrichTrackMetadata,
  enrichCatalogueBatch,
} from '../src/services/discovery/catalogueEnrichment.js';
import { MOOD_UNIVERSE } from '../src/services/discovery/moodUniverse.js';
import { getPersonalizedRecommendations } from '../src/services/discovery/discoveryEngine.js';

// 1. Audit missing fields & never fabricate missing metadata
{
  const sparseSong = {
    id: 'sparse_1',
    title: 'Untitled Demo Track',
    artist: 'Unknown Artist',
    album: 'Single',
  };
  const audit = auditTrackMetadata(sparseSong);
  for (const field of ['language', 'singers', 'composer', 'genre', 'year', 'album', 'mood', 'tempo', 'energy']) {
    assert(audit.missingFields.includes(field), `expected ${field} to be missing`);
  }

  const enriched = enrichTrackMetadata(sparseSong);
  assert.equal(enriched.trackFeaturePayload.mood, null, 'must not fabricate mood on sparse track');
  assert.equal(enriched.trackFeaturePayload.tempo, null, 'must not fabricate tempo');
  assert.equal(enriched.trackFeaturePayload.energy, null, 'must not fabricate energy');
  assert.equal(enriched.trackFeaturePayload.featureVector.language, 'unknown', 'missing language must remain unknown');
  assert.equal(enriched.trackFeaturePayload.featureVector.composer, null);
  assert.equal(enriched.trackFeaturePayload.featureVector.year, null);
  assert.equal(enriched.trackFeaturePayload.featureVector.provenance.tempo, 'missing');
  assert.equal(enriched.trackFeaturePayload.featureVector.provenance.energy, 'missing');
}

// 2. Language classification: Tamil, Hindi, English, and unknown
{
  const tamilTrack = enrichTrackMetadata({
    id: 't_1',
    title: 'Munbe Vaa (From "Sillunu Oru Kaadhal")',
    artist: 'Shreya Ghoshal, Naresh Iyer',
    composer: 'A. R. Rahman',
    year: 2006,
    language: 'tamil',
  });
  assert.equal(tamilTrack.trackFeaturePayload.featureVector.language, 'tamil');
  assert(tamilTrack.confidence.language >= 0.9);
  assert(['romantic', 'love', 'nostalgia'].includes(tamilTrack.trackFeaturePayload.mood));
  assert(tamilTrack.confidence.mood >= 0.35);
  assert.equal(tamilTrack.normalizedSong.movie, 'Sillunu Oru Kaadhal');

  const hindiTrack = enrichTrackMetadata({
    id: 'h_1',
    title: 'Tum Hi Ho',
    artist: 'Arijit Singh',
    language: 'hindi',
  });
  assert.equal(hindiTrack.trackFeaturePayload.featureVector.language, 'hindi');

  const englishTrack = enrichTrackMetadata({
    id: 'e_1',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    language: 'english',
  });
  assert.equal(englishTrack.trackFeaturePayload.featureVector.language, 'english');

  const unknownTrack = enrichTrackMetadata({
    id: 'u_1',
    title: 'Midnight Echo',
    artist: 'Indie Collective',
  });
  assert.equal(unknownTrack.trackFeaturePayload.featureVector.language, 'unknown');
}

// 3. Free provider enrichment, provenance, and genuine tempo/energy preservation
{
  const song = {
    id: 'saavn_real_1',
    title: 'Vaathi Coming',
    artist: 'Anirudh Ravichander',
    album: 'Master',
  };
  const providerTrack = {
    id: 'saavn_real_1',
    provider: 'jiosaavn',
    title: 'Vaathi Coming',
    artist: 'Anirudh Ravichander, Gana Balachander',
    singers: ['Anirudh Ravichander', 'Gana Balachander'],
    composer: 'Anirudh Ravichander',
    album: 'Master',
    year: 2020,
    language: 'tamil',
    genre: 'Kuthu',
  };
  const enriched = enrichTrackMetadata(song, { providerTrack });
  assert.equal(enriched.trackFeaturePayload.featureVector.composer, 'Anirudh Ravichander');
  assert.equal(enriched.trackFeaturePayload.featureVector.genre, 'Kuthu');
  assert.equal(enriched.trackFeaturePayload.featureVector.year, 2020);
  assert.equal(enriched.trackFeaturePayload.featureVector.provenance.composer, 'jiosaavn');
  assert.equal(enriched.trackFeaturePayload.featureVector.provenance.genre, 'jiosaavn');
  assert.equal(enriched.trackFeaturePayload.tempo, null, 'still null when provider omits BPM');
  assert.equal(enriched.trackFeaturePayload.energy, null, 'still null when provider omits energy');
}

// 4. Batch enrichment: duplicate TrackFeature prevention, coverage metrics, error resilience
{
  db._trackFeatures.clear();
  const sampleCatalog = [
    { id: 'cat_1', title: 'Aalaporaan Thamizhan', artist: 'A. R. Rahman, Kailash Kher', composer: 'A. R. Rahman', album: 'Mersal', year: 2017, language: 'tamil', genre: 'Anthem' },
    { id: 'cat_1', title: 'Aalaporaan Thamizhan (dup)', artist: 'A. R. Rahman' }, // duplicate ID
    { id: 'cat_2', title: 'Why This Kolaveri Di', artist: 'Dhanush', composer: 'Anirudh Ravichander', album: '3', year: 2011, language: 'tamil', mood: 'celebration' },
    { id: 'cat_3', title: 'Pookkalae Sattru Oyivedungal', artist: 'Haricharan, Shreya Ghoshal', composer: 'A. R. Rahman', album: 'I', year: 2014, language: 'tamil' },
    { id: 'cat_4', title: 'Unfinished Track', artist: 'Unknown Artist' },
  ];

  const batch1 = await enrichCatalogueBatch({
    songs: sampleCatalog,
    dbClient: db,
    providerLookup: async (s) => {
      if (s.id === 'cat_4') throw new Error('provider_timeout');
      return null;
    },
    batchSize: 2,
  });

  assert.equal(batch1.totalTracks, 4, 'deduplicates duplicate song IDs');
  assert.equal(batch1.beforePopulated, 0);
  assert.equal(batch1.afterPopulated, 4);
  assert.equal(batch1.beforeCoverage, 0);
  assert.equal(batch1.afterCoverage, 1);
  assert.equal(batch1.errorCount, 1, 'records provider lookup error without aborting batch');
  assert.equal(db._trackFeatures.size, 4, 'exactly 1 TrackFeature per unique trackId');

  // Re-run batch (idempotency check)
  const batch2 = await enrichCatalogueBatch({
    songs: sampleCatalog,
    dbClient: db,
    onlyMissing: false,
    batchSize: 2,
  });
  assert.equal(batch2.beforePopulated, 4);
  assert.equal(batch2.afterPopulated, 4);
  assert.equal(db._trackFeatures.size, 4, 're-running must not create duplicate TrackFeature rows');
}

// 5. Integration with hybrid-v3 across all 12 moods & personalized preferences
{
  const enrichedRows = await db.trackFeature.findMany();
  const byId = new Map(enrichedRows.map((r) => [r.trackId, r]));
  const baseCatalog = [
    { id: 'm1', title: 'Kanave Kanave', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', language: 'tamil', mood: 'heartbreak' },
    { id: 'm2', title: 'Kadhal Anukkal', artist: 'Vijay Prakash', composer: 'A. R. Rahman', language: 'tamil', mood: 'love' },
    { id: 'm3', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', mood: 'romantic' },
    { id: 'm4', title: 'Mazhai Kuruvi', artist: 'A. R. Rahman', composer: 'A. R. Rahman', language: 'tamil', mood: 'rainy-night' },
    { id: 'm5', title: 'Kaalai Thendral', artist: 'Unnikrishnan', composer: 'Ilaiyaraaja', language: 'tamil', mood: 'peaceful-morning', year: 1995 },
    { id: 'm6', title: 'Vaathi Coming', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', language: 'tamil', mood: 'motivation' },
    { id: 'm7', title: 'Orasaadha', artist: 'Vivek-Mervin', composer: 'Vivek-Mervin', language: 'tamil', mood: 'travel' },
    { id: 'm8', title: 'Appadi Podu', artist: 'KK, Anuradha Sriram', composer: 'Vidyasagar', language: 'tamil', mood: 'celebration' },
    { id: 'm9', title: 'Neethane', artist: 'Pradeep Kumar', composer: 'Govind Vasantha', language: 'tamil', mood: 'relaxation' },
    { id: 'm10', title: 'Thanimai', artist: 'Yuvan Shankar Raja', composer: 'Yuvan Shankar Raja', language: 'tamil', mood: 'loneliness' },
    { id: 'm11', title: 'Nilaave Vaa', artist: 'S. P. Balasubrahmanyam', composer: 'Ilaiyaraaja', language: 'tamil', mood: 'nostalgia', year: 1986 },
    { id: 'm12', title: 'Iravu Pagal', artist: 'Pradeep Kumar', composer: 'Santhosh Narayanan', language: 'tamil', mood: 'late-night' },
    { id: 'hindi_leak', title: 'Tum Hi Ho', artist: 'Arijit Singh', language: 'hindi' },
    { id: 'unk_1', title: 'Ambient Instrumental', artist: 'Studio Session' },
  ].map((s) => {
    const tf = byId.get(s.id);
    return tf ? { ...s, trackFeature: tf } : s;
  });

  await enrichCatalogueBatch({ songs: baseCatalog, dbClient: db });
  const refreshedFeatures = await db.trackFeature.findMany();
  const featureMap = new Map(refreshedFeatures.map((r) => [r.trackId, r]));
  const hybridCatalog = baseCatalog.map((s) => {
    const tf = featureMap.get(s.id);
    return tf ? { ...s, mood: s.mood || tf.mood, genre: tf.featureVector?.genre, trackFeature: tf } : s;
  });

  for (const mood of MOOD_UNIVERSE) {
    const rec = await getPersonalizedRecommendations({
      userId: null,
      catalog: hybridCatalog,
      targetMood: mood.id,
      limit: 5,
    });
    assert(rec.items.length > 0, `expected recommendations for mood ${mood.id}`);
    assert(!rec.items.some((i) => i.id === 'hindi_leak'), `non-Tamil track leaked into ${mood.id}`);
  }

  // Personalized user preference test
  await db.userMusicPreference.upsert({
    where: { userId: 'enrich_user_1' },
    update: { preferredArtists: ['A. R. Rahman'], personalizationConsent: true },
    create: { userId: 'enrich_user_1', preferredArtists: ['A. R. Rahman'], personalizationConsent: true },
  });
  const persRec = await getPersonalizedRecommendations({
    userId: 'enrich_user_1',
    catalog: hybridCatalog,
    limit: 5,
  });
  assert(persRec.items.length > 0);
  assert(persRec.personalizationConsent === true);
}

console.log('✓ catalogue-enrichment: audit, no-fabrication, language, provenance, dedup, 12-mood & hybrid-v3 integration verified');
