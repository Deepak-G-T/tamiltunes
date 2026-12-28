# TamilTune AI Discovery — Phase 3 Staging Readiness Report

**Worktree:** `F:\project\project-home-recs` (branch `release/v1.0.77`)  
**Production Repo:** `F:\project\project` (untouched)  
**Date:** 2026-12-28

---

## Task 1 — PostgreSQL Migration & Rollback Readiness

| Check | Status | Details |
|---|---|---|
| Schema validation (`prisma validate`) | **PASS** | Validated 6 additive models (`UserMusicPreference`, `TrackFeature`, `TrackRelationship`, `RecommendationLog`, `DiscoveryFeedback`, `MoodSession`) and relations to `User`. |
| Migration SQL inspection (`20261228000000_ai_discovery/migration.sql`) | **PASS** | Uses `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` only; zero destructive `DROP`/`ALTER` statements on `users`, `songs`, `playlists`, `playlist_songs`, `favorites`, `listening_history`, or `play_events`. |
| Disposable PostgreSQL migration execution | **NOT TESTED** | Neither `psql`, `pg_ctl`, `initdb`, `docker`, nor a local PostgreSQL Windows service is installed in this environment. Production Neon was not touched. |
| Rollback / recovery strategy | **DOCUMENTED** | Because all 6 tables are isolated and additive, rollback on staging/prod is non-destructive to existing data: `DROP TABLE IF EXISTS "mood_sessions", "discovery_feedback", "recommendation_logs", "track_relationships", "track_features", "user_music_preferences";` followed by `npx prisma migrate resolve --rolled-back 20261228000000_ai_discovery`. |

---

## Task 2 — Python ML Deployment Preparation

- **Dockerfile Validation (`ml-service/Dockerfile`):** Validated `FROM python:3.11-slim`, `pip install --no-cache-dir -r requirements.txt`, `EXPOSE 8001`, `CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]`.
- **Docker Container Build:** **NOT TESTED** (`docker` is not installed in this environment).
- **Integration Bug Found & Fixed:**
  - `backend/src/services/discovery/discoveryEngine.js` previously sent header `X-Internal-ML-Key`, whereas `ml-service/app/main.py` expected `X-Internal-Key` (`Header(default=None)`). Updated `discoveryEngine.js` to send `X-Internal-Key` and read `ML_SERVICE_URL` / `ML_INTERNAL_KEY` dynamically at request time; updated `ml-service/app/main.py` `_check_auth` to read `os.getenv("ML_INTERNAL_KEY", INTERNAL_KEY)`.
- **Health, Auth, Timeout & Fallback:**
  - `GET /health` -> `200 {"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`.
  - `POST /recommend` with `ML_INTERNAL_KEY` configured: `401` without key or with wrong key; `200` with matching `X-Internal-Key`.
  - `ML_TIMEOUT_MS = 2500` in `discoveryEngine.js`; when `ML_SERVICE_URL` is unreachable, automatically falls back to `node-hybrid-fallback-v1`.
- **Required Environment Variable Names (no secret values):**
  - Backend: `ML_SERVICE_URL`, `ML_INTERNAL_KEY`, `DATABASE_URL`, `JWT_SECRET`
  - ML Service: `ML_INTERNAL_KEY`, `PORT` (defaults to `8001` in Dockerfile)
- **ML Pytest Suite:** **6 passed, 0 failed** (`1.44s`).

---

## Task 3 — Real Catalogue Validation

- **Integration Bug Found & Fixed:**
  - `backend/src/controllers/discoveryController.js` previously called non-existent `musicService.searchSongs(...)` and `musicService.getSongById(...)`, which silently failed into `catch` whenever `db.song` was empty. Fixed to `musicService.searchTracks('Tamil hits', { limit: 30 })` and `musicService.getSong(seedTrackId)`.
- **Live Provider Probe (`musicService.searchTracks('Tamil hits', { limit: 30 })`):**
  - Active provider: **`jiosaavn`** (`11` live tracks returned, e.g. `saavn_jlBMldVu` *"Veezha Veera (From \"O.M: Operation Mole\")"*, `saavn_3xoxFPY_` *"FA FA FA"*, `saavn_h6u1E1_R` *"Aeroplane"*).
  - Track existence check: **100%** of tracks returned by `hybrid-v1` existed in the catalogue (`0` hallucinated IDs).
  - Missing metadata audit across the `11` live JioSaavn tracks:
    - `missingComposer`: `0 / 11`
    - `missingYear`: `0 / 11`
    - `missingMovieOrAlbum`: `0 / 11`
    - `missingSingers`: `11 / 11` (JioSaavn `searchTracks` populates `artist` string rather than a `singers` array; `discoveryEngine.js` falls back to `artist`).
- **Diversity & Relevance vs Popularity Baseline (`k=5`, `11` live tracks):**
  - `hybrid-v1`: `precisionAtK = 0.2`, `recallAtK = 0.5`, `ndcgAtK = 0.6131`, `coverage = 0.4545`, `diversity = 1.0`, `uniqueArtists = 3`
  - Popularity Baseline: `precisionAtK = 0.2`, `recallAtK = 0.5`, `ndcgAtK = 0.3066`, `coverage = 0.4545`, `diversity = 1.0`

---

## Task 4 — Security Verification

- **Cross-User Isolation:** Verified with User A and User B tokens:
  - User B `GET /api/discovery/preferences` returned `[]` (did not leak User A's `['A. R. Rahman']`).
  - User B `GET /api/discovery/memories` returned `0` items (did not leak User A's listening history).
  - User B `DELETE /api/discovery/history` left User A's listening history intact (`memA.mostReplayed >= 1`).
- **Authentication:** Unauthenticated `POST /feedback`, `GET /memories`, `GET /preferences`, `PUT /preferences`, `DELETE /history` all returned `401`.
- **Preference Reset:** `PUT /api/discovery/preferences` with empty arrays reset User A's `preferredArtists` to `[]`.
- **ML Service Access Restriction:** Confirmed `401` on `POST /recommend` without valid `X-Internal-Key` when `ML_INTERNAL_KEY` is set.
- **API Rate Limits:** Confirmed global `apiLimiter` (`RateLimit-Limit: 300` per 15-minute window) is active on `/api/discovery/*`.
- **Backend Discovery Tests (`node backend/test/discovery.test.js`):** **PASS**.

---

## Task 5 — Performance & Resilience

Measured over 5 iterations against Express (`127.0.0.1`) + live FastAPI (`127.0.0.1:18092`) with `11` live JioSaavn tracks:

| Endpoint / Operation | Average Latency | Notes |
|---|---|---|
| `GET /api/discovery/home` | `9.8 ms` | Includes `loadCatalogAndUserContext`, ML call, and memory analysis |
| `GET /api/discovery/recommendations?limit=10` | `9.4 ms` | Includes ML ranking + `recommendationLog` writes |
| `GET /api/discovery/song-dna/:trackId` | `3.0 ms` | In-process Song DNA graph construction |
| `POST /recommend` (direct FastAPI) | `6.0 ms` | TF-IDF + cosine similarity + diversity re-ranking |
| ML unavailable fallback (`node-hybrid-fallback-v1`) | `3.0 ms` | Immediate fallback on connection refusal; `2500 ms` abort cap on hangs |

- **Query / Caching / Pagination Notes:**
  - `loadCatalogAndUserContext` bounds DB reads (`song`: `take: 150`, `listeningHistory`: `take: 100`, `playEvent`: `take: 200`, `favorite`: `take: 100`) and all new tables have composite `(user_id, created_at DESC)` indexes.
  - `musicService.searchTracks` caches results (`180s` TTL) and deduplicates in-flight searches.
  - `limit` on `/recommendations` is clamped to `1..50` (ML `/recommend` clamped to `1..100`).

---

## Remaining Approvals Required Before Production

1. **Staging/Production PostgreSQL Migration Approval:** Run `npx prisma migrate deploy` on a live staging PostgreSQL instance first (since no local Postgres/Docker is installed here), verify all 6 tables/indexes, and then approve production Neon migration.
2. **Container & Hosting Deployment Approval:** Approve building/deploying `ml-service` (Docker), setting `ML_SERVICE_URL` + `ML_INTERNAL_KEY` in staging/Render, and deploying backend/frontend changes.
3. **Android Validation Approval (if desired):** Only using `com.tamiltunes.app`, once a release build is explicitly approved.
