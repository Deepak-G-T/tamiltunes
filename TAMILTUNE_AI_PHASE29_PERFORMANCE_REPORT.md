# TamilTune AI Discovery — Phase 29 Performance & Reliability Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Date:** 2026-12-28  

---

## 1. Prisma Query & Index Optimizations

1. **Parallelized DB Queries:**
   - `loadCatalogAndUserContext()` (`backend/src/controllers/discoveryController.js`) now executes `trackFeature.findMany()`, `listeningHistory.findMany()`, `playEvent.findMany()`, and `favorite.findMany()` concurrently via `Promise.all(...)` with minimal `trackFeature` `select` projection (`trackId`, `mood`, `tempo`, `energy`, `featureVector`).
   - `getPersonalizedRecommendations()` (`backend/src/services/discovery/discoveryEngine.js`) now fetches `userMusicPreference` + `userTaste` in parallel and `discoveryFeedback` + `listeningHistory` + `playEvent` in parallel.
2. **Existing Indexes Verified (`backend/prisma/schema.prisma`):**
   - `TrackFeature`: `@unique` on `track_id`, `@@index([mood])`.
   - `RecommendationLog`: `@@index([user_id, created_at(sort: Desc)])`, `@@index([track_id])`.
   - `DiscoveryFeedback`: `@@index([user_id, created_at(sort: Desc)])`, `@@index([track_id])`.
   - `MoodSession`: `@@index([user_id, created_at(sort: Desc)])`.

---

## 2. Resilience, Timeouts & Caching

- **ML Service Timeout & Fallback:** `ML_TIMEOUT_MS = 2500` with `AbortController` in `callPythonMlRecommend()`. Any timeout (such as Render Free cold starts), non-2xx status, or malformed JSON automatically falls back to `node-hybrid-fallback-v4`.
- **Provider Outages & Caching:** `JioSaavnProvider` uses `ProviderCircuitBreaker` + `withExponentialBackoff` + 15-min/3-min caches; `itunesProvider` uses 900s cache + inflight deduplication + 5s `AbortController`.
- **Rate Limits:** `/api` uses `apiLimiter` (`300 req/15m`), preventing abuse on Render Free.
