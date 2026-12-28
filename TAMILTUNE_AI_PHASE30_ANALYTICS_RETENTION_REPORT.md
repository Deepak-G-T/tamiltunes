# TamilTune AI Discovery — Phase 30 Analytics & Retention Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Date:** 2026-12-28  

---

## 1. Privacy-Conscious Telemetry (`backend/src/services/discovery/discoveryAnalytics.js`)

- **Impressions & Algorithm Attribution:** `RecommendationLog` records `trackId`, `algorithmVersion` (`hybrid-v4` / `node-hybrid-fallback-v4`), `score`, and `explanation`.
- **CTR & Skip Analytics:** `computeDiscoveryTelemetry()` aggregates impressions, `like`, `replay`, `skip`, `hide`, `ctr = (likes + replays) / impressions`, `skipRate = skips / impressions`, and `MoodSession` counts per mood with **zero PII**.
- **Consent & User Isolation:** All user feedback, history, and play queries are strictly scoped to `req.user.id` and gated by `personalizationConsent !== false`.

---

## 2. Documented 90-Day Retention Policy

- **`DISCOVERY_RETENTION_POLICY`:** `recommendationLogsDays: 90`, `moodSessionsDays: 90`, `maxDeleteBatch: 5000`.
- **Safe Pruning Helper:** `pruneExpiredDiscoveryData({ dbClient, retentionDays: 90, dryRun: true })` defaults to `dryRun: true` and never deletes any records without explicit approval and `dryRun: false`.
- **Tests:** Verified in `backend/test/discovery-analytics.test.js`.
