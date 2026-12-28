# TamilTune Phase 4 — Real Staging Deployment Preparation Report

**Worktree:** `F:\project\project-home-recs` (branch `release/v1.0.77`)  
**Production Repo:** `F:\project\project` (untouched)  
**Date:** 2026-12-28

---

## Executive Summary

All application-level, ML-service, metadata-normalization, security, rate-limit, and fallback/recovery checks passed against local Express + live FastAPI (`uvicorn`) + live JioSaavn provider. Two external infrastructure steps remain **BLOCKED / NOT EXECUTED** in this workstation environment because no staging PostgreSQL (`STAGING_DATABASE_URL`) or container runtime (`docker` / `podman` / WSL distro) is available locally, and production Neon/Render/Vercel were intentionally left untouched.

---

## Phase A — PostgreSQL Staging

| Item | Status | Details |
|---|---|---|
| Staging DB availability | **BLOCKED (NOT CONFIGURED)** | Checked `STAGING_DATABASE_URL` (`false`), `backend/.env.staging` (`false`), `psql`/`pg_ctl`/`initdb` (not installed), `docker`/`podman` (not installed), and `wsl -l -q` (no distributions). Production Neon was NOT touched. |
| Schema & migration SQL validation | **PASS** | `prisma validate` passed; `20261228000000_ai_discovery/migration.sql` is 100% additive (`CREATE TABLE IF NOT EXISTS` for `user_music_preferences`, `track_features`, `track_relationships`, `recommendation_logs`, `discovery_feedback`, `mood_sessions`). |
| Live migration & rollback execution | **NOT TESTED** | Awaiting a disposable staging PostgreSQL connection string (`STAGING_DATABASE_URL`) to run `npx prisma migrate deploy` and verify live table creation/rollback. |
| Existing model compatibility & user isolation | **PASS (In-Memory)** | Verified `User`, `Song`, `ListeningHistory`, `Favorite`, `Playlist`, and cross-user isolation in `backend/test/discovery.test.js` and Phase 3/4 Express runs. |

---

## Phase B — ML Docker Service

- **Dockerfile Hardening (`ml-service/Dockerfile`):**
  - Updated to set `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUNBUFFERED=1`, `PORT=8001`.
  - Added non-root user `mluser`, `HEALTHCHECK` against `/health`, and dynamic `${PORT:-8001}` `uvicorn` startup.
- **Docker Container Build:** **NOT TESTED** (`docker` / `podman` / WSL not installed on this Windows host).
- **FastAPI Service Verification (via `ml-service/.venv` + `uvicorn`):**
  - `GET /health`: **PASS** (`200 {"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`).
  - `X-Internal-Key` authentication: **PASS** (`401` when missing or mismatched if `ML_INTERNAL_KEY` is set; `200` with matching key).
  - `/recommend` & `/evaluate` & `422` invalid input handling: **PASS** (`6 passed, 0 failed` in `pytest`).
- **Required Environment Variables (names only):**
  - Backend: `ML_SERVICE_URL`, `ML_INTERNAL_KEY`, `DATABASE_URL`, `JWT_SECRET`
  - ML Service: `ML_INTERNAL_KEY`, `PORT`

---

## Phase C — Backend Integration & Metadata Normalization

- **Live Backend ↔ Live ML Integration:** **PASS** — `GET /api/discovery/home` and `getPersonalizedRecommendations()` returned `algorithmVersion: "hybrid-v1"` with `X-Internal-Key` authentication.
- **Fallback & Recovery:** **PASS** — Verified live transition `hybrid-v1` -> `node-hybrid-fallback-v1` (when `ML_SERVICE_URL` unreachable) -> `hybrid-v1` (when ML service restored).
- **Provider Metadata Normalization Fix (`backend/src/controllers/discoveryController.js`):**
  - Added `normalizeDiscoveryTrack()` + `splitArtistNames()` so provider results that supply `artist` as a string without a `singers` array populate `singers` cleanly without fabricating missing fields.
  - Re-tested against `11` live `jiosaavn` tracks from `musicService.searchTracks('Tamil hits', { limit: 30 })`:
    - `missingSingers` dropped from `11 / 11` to **`0 / 11`**
    - `missingComposer`: **`0 / 11`**
    - `missingYear`: **`0 / 11`**
    - `missingArtist`: **`0 / 11`**
- **Staging PostgreSQL Endpoint Run:** **NOT TESTED** (pending `STAGING_DATABASE_URL`).

---

## Phase D — Performance & Security

- **Local Express + Live FastAPI Latency (observed earlier on 11 live tracks, 5-run avg):**
  - `GET /api/discovery/home`: `9.8 ms`
  - `GET /api/discovery/recommendations?limit=10`: `9.4 ms`
  - `GET /api/discovery/song-dna/:trackId`: `3.0 ms`
  - `POST /recommend` (direct FastAPI): `6.0 ms`
  - ML-unavailable fallback: `3.0 ms`
- **Real Hosted Latency:** **NOT TESTED** (staging services have not been deployed to Render/cloud yet).
- **API Rate Limits:** **PASS** — Verified `RateLimit-Limit: 300` (15-min window) and decrementing `RateLimit-Remaining` (`299` -> `298`) on `/api/discovery/*`.
- **Security & Isolation:** **PASS** — `401` on unauthenticated user-owned endpoints (`/feedback`, `/memories`, `/preferences`, `/history`), `401` on unauthenticated ML `/recommend`, cross-user isolation verified, `DELETE /history` scoped to authenticated `userId`.
- **Indexes & Query Bounds:** Confirmed composite `(user_id, created_at DESC)` indexes in `migration.sql` and bounded `take` limits (`100`–`200`) in `loadCatalogAndUserContext`.

---

## Phase E — Outstanding Issues & Approvals Required

1. **Provide Staging PostgreSQL (`STAGING_DATABASE_URL`):** Create/connect a disposable Neon staging branch or PostgreSQL instance and run `npx prisma migrate deploy` + `backend/test/discovery.test.js` against it.
2. **Build & Deploy `ml-service` Container in Staging:** Build `ml-service/Dockerfile` on a Docker host or Render/container platform, configure `ML_SERVICE_URL` and `ML_INTERNAL_KEY` in staging, and benchmark hosted latency.
3. **Production Deployment Approval:** Request separate explicit approval before applying `20261228000000_ai_discovery` to production Neon or deploying to production Render/Vercel.
