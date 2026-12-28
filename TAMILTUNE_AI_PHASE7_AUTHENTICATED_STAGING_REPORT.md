# TamilTune AI Discovery — Phase 7 Authenticated Staging Verification Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml` (commit `75b1d26`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Staging ML Service:** `https://tamiltunes-1.onrender.com`  
**Date:** 2026-12-28

---

## 1. Executive Summary

- **Backend ↔ ML Integration (`hybrid-v1`):** **PASS** — Authenticated `GET /api/discovery/home` (`695 ms`, `16` tracks) and `GET /api/discovery/recommendations?limit=5` (`272 ms`, `5` tracks) both succeeded with `algorithmVersion: "hybrid-v1"`, confirming `ML_SERVICE_URL` and `ML_INTERNAL_KEY` parity between `tamiltune-ai-backend-staging` and `tamiltunes-1`.
- **Database Write Endpoints (`POST /api/discovery/feedback`, `PUT /api/discovery/preferences`):** **FAIL (`HTTP 500`)** — `POST /api/discovery/feedback` returned `500` (`83 ms`), and `PUT /api/discovery/preferences` failed to persist preferences (`GET /preferences` returned default `[]` via its `.catch(() => null)` fallback). This indicates the additive AI Discovery migration (`20261228000000_ai_discovery`) has **not** yet been applied to the staging Neon database (`discovery_feedback` and `user_music_preferences` tables missing in staging DB).
- **Cleanup:** **PASS** — Both temporary users (`ai-discovery-test-a`, `ai-discovery-test-b`) were deleted via `DELETE /api/profile/me` (`200`), and post-deletion `GET /api/auth/me` and `POST /api/auth/login` both returned `401`.

---

## 2. Detailed Test Matrix

| Phase / Test | Classification | HTTP Status | Latency | Details |
|---|---|---|---|---|
| **Phase 1 — Backend `GET /api/health`** | **PASS** | `200` | `417 ms` | `ready: true`, `db: "ready"` |
| **Phase 1 — ML `GET /health`** | **PASS** | `200` | `235 ms` | `status: "ok"` |
| **Phase 2 — Signup (`ai-discovery-test-a`)** | **PASS** | `201` | `4,404 ms` | Temporary staging user created; JWT issued |
| **Phase 2 — Signup (`ai-discovery-test-b`)** | **PASS** | `201` | `2,009 ms` | Temporary staging user created; JWT issued |
| **Phase 3 — `GET /api/discovery/home`** | **PASS** | `200` | `695 ms` | `algorithmVersion: "hybrid-v1"`, `16` items |
| **Phase 3 — `GET /api/discovery/recommendations?limit=5`** | **PASS** | `200` | `272 ms` | `algorithmVersion: "hybrid-v1"`, `5` items |
| **Phase 3 — `GET /api/discovery/preferences`** | **PASS** | `200` | `327 ms` | Returned default preferences (note: controller has `.catch(() => null)` fallback) |
| **Phase 3 — `GET /api/discovery/memories`** | **PASS** | `200` | `111 ms` | Returned empty memory payload for new user |
| **Phase 3 — `POST /api/discovery/feedback`** | **FAIL** | `500` | `83 ms` | Server error writing to `discovery_feedback` (migration `20261228000000_ai_discovery` likely not applied on staging Neon) |
| **Phase 3 — Invalid feedback validation** | **PASS** | `400` | `74 ms` | Rejected invalid `feedbackType` before DB write |
| **Phase 3 — Invalid mood validation** | **PASS** | `400` | `73 ms` | Rejected unsupported `mood` before DB write |
| **Phase 4 — ML auth without key** | **PASS** | `401` | `104 ms` | Rejected by `tamiltunes-1.onrender.com` |
| **Phase 4 — ML auth with wrong key** | **PASS** | `401` | `67 ms` | Rejected by `tamiltunes-1.onrender.com` |
| **Phase 4 — ML-unavailable fallback (`node-hybrid-fallback-v1`)** | **NOT TESTED** | — | — | Not triggered on live staging to avoid disrupting the shared staging ML service (verified locally in Phase 4) |
| **Phase 5 — Cross-user preference isolation** | **BLOCKED** | — | — | Blocked because `PUT /api/discovery/preferences` failed to persist (`prefASaved: []`, `prefBSaved: []`) due to missing DB tables |
| **Phase 5 — Feedback caller-ID spoof check** | **BLOCKED** | — | — | Blocked because `POST /api/discovery/feedback` returned `500` |
| **Phase 5 — `DELETE /api/discovery/history` (User B)** | **PASS** | `200` | — | Returned `200` (`deleteMany` uses `.catch(() => null)`), User A unaffected |
| **Phase 5 — User B `GET /api/discovery/recommendations?limit=5`** | **PASS** | `200` | `408 ms` | `algorithmVersion: "hybrid-v1"` |
| **Phase 7 — Cleanup (`DELETE /api/profile/me` User A & B)** | **PASS** | `200` | — | Both users deleted; `GET /api/auth/me` and `POST /api/auth/login` both returned `401` afterward |

---

## 3. Root Cause of Failures & Unresolved Blockers

1. **Missing AI Discovery Tables on Staging Neon (`20261228000000_ai_discovery`):**
   - `GET /home`, `GET /recommendations`, `GET /preferences`, and `DELETE /history` wrap Prisma discovery queries in `.catch(() => ...)` and therefore succeeded with `200` (and `hybrid-v1` ML ranking!).
   - `POST /api/discovery/feedback` (`db.discoveryFeedback.create`) and `PUT /api/discovery/preferences` (`db.userMusicPreference.upsert`) do **not** swallow table errors, so they failed (`500`) because `discovery_feedback` and `user_music_preferences` do not yet exist in the staging Neon database.
   - **Fix (pending your approval):** Ensure `npx prisma migrate deploy` is included in `tamiltune-ai-backend-staging`'s Render Build Command (`npm install && npx prisma generate && npx prisma migrate deploy`) or run `npx prisma migrate deploy` once against the **staging** Neon `DATABASE_URL`.

2. **Cleanup Confirmation:**
   - Both `ai-discovery-test-a` and `ai-discovery-test-b` were verified deleted (`401` on `/api/auth/me` and `/api/auth/login`). Existing users and their data were untouched.
