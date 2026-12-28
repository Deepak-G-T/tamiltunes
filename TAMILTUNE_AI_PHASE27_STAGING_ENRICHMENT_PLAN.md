# TamilTune AI Discovery — Phase 27 Real Staging Catalogue Enrichment Plan

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Date:** 2026-12-28  

---

## 1. Enrichment Pipeline Readiness

- **Implementation:** `backend/src/services/discovery/catalogueEnrichment.js` + `backend/scripts/enrich-catalogue.mjs`
- **Free Metadata Sources:** Existing `Song` fields, `JioSaavnProvider` (`composer`, `singers`, `movie`, `album`, `year`, `language`), and `itunesProvider` (`primaryGenreName` → `genre`, `year`, `album`, `language`).
- **Zero Fabrication Guarantee:** Missing `tempo`, `energy`, `composer`, `year`, `album`, and `genre` stay `null`; ambiguous `language` stays `'unknown'`; `mood` is inferred only when explicit tag exists or `scoreTrackForMood() >= 0.35`.
- **Provenance & Confidence:** Stored in `TrackFeature.featureVector` (`schemaVersion`, `languageConfidence`, `moodConfidence`, per-field `provenance`, `missingFields`, `enrichedAt`).
- **Duplicate Prevention:** `enrichCatalogueBatch()` deduplicates input `song.id` and uses idempotent `prisma.trackFeature.upsert({ where: { trackId } })`.

---

## 2. Dry-Run Baseline & Cost Estimate (From Phase 23)

- **Live Free-Provider Dry-Run (`120` tracks across 12 mood queries):**
  - `73` unique tracks (`47` cross-query duplicate IDs, `20` duplicate canonical groups).
  - `beforeCoverage: 0.0` → `afterDryRunCoverage: 1.0` (in-memory; `0` DB writes).
  - Provider latency: `1,305 ms` for `12` requests (`108.8 ms/req`); in-memory enrichment: `17 ms` (`~0.23 ms/track`).
  - Estimated full-batch cost with `1` free-provider lookup per missing-core track: `~11–55 s` for `100–500` tracks.

---

## 3. Execution Gate (Requires Explicit User Approval)

No staging `TrackFeature` writes have been performed. After Phase 26 staging diagnostics are reviewed and the user explicitly approves enrichment:
1. Run `node scripts/enrich-catalogue.mjs --dry-run --limit=2000` in the Render staging shell to inspect exact `tamiltunes_live` counts.
2. Run `node scripts/enrich-catalogue.mjs --limit=2000 --provider-lookup` in controlled batches (`batchSize = 25`), preserving all `Song` rows and logging before/after coverage and any failed lookups.
