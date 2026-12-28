# TamilTune AI Discovery — Phase 6 Staging Integration Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml` (commit `75b1d26`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Staging ML Service:** `https://tamiltunes-1.onrender.com`  
**Date:** 2026-12-28

---

## 1. Executive Summary

- **Staging Backend (`/api/health`):** **PASS** — `200 OK` in `192 ms` (`{"status":"ok","uptime":207,"ready":true,"db":"ready"}`, `x-server-ready: 1`, `x-db-state: ready`, `ratelimit-limit: 300`).
- **Staging ML Service (`/health`):** **PASS** — Cold-start wake-up `200 OK` in `22,332 ms`; warm `200 OK` in `323 ms` (`{"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`).
- **ML `X-Internal-Key` Enforcement:** **PASS** — `POST /recommend` without a key (`263 ms`) and with a wrong `X-Internal-Key` (`261 ms`) both returned `401 {"detail":"Unauthorized ML service caller"}`.
- **Discovery API Auth Gate (`loginGate`):** **PASS** — All probed `/api/discovery/*` endpoints returned `401 {"success":false,"message":"Authentication token required"}` when unauthenticated (`123–277 ms`).
- **Authenticated End-to-End Backend → ML & Cross-User Isolation on Staging:** **NOT TESTED (Blocked by Auth & No-Test-User Rule)** — Per instructions (*"Do not create test users or modify persistent data without approval"*), no staging test user was registered, so authenticated `/api/discovery/home` / `/recommendations` / `/feedback` / `/memories` / `/preferences` / `DELETE /history` and live `ML_INTERNAL_KEY` parity (`hybrid-v1` vs `node-hybrid-fallback-v1`) could not be executed against the hosted staging backend.

---

## 2. Observed Live Staging Endpoint Results

| Check | Endpoint | Method | Status | Latency | Observed Response / Headers |
|---|---|---|---|---|---|
| Backend Health | `/api/health` | `GET` | `200` | `192 ms` | `{"status":"ok","uptime":207,"ready":true,"db":"ready"}`, `x-server-ready: 1`, `x-db-state: ready`, `ratelimit-limit: 300`, `ratelimit-remaining: 299` |
| ML Health (cold start) | `/health` | `GET` | `200` | `22,332 ms` | `{"status":"ok","service":"tamiltune-ml","version":"1.0.0"}` |
| ML Health (warm) | `/health` | `GET` | `200` | `323 ms` | `{"status":"ok","service":"tamiltune-ml","version":"1.0.0"}` |
| ML Auth (no key) | `/recommend` | `POST` | `401` | `263 ms` | `{"detail":"Unauthorized ML service caller"}` |
| ML Auth (wrong key) | `/recommend` | `POST` | `401` | `261 ms` | `{"detail":"Unauthorized ML service caller"}` |
| Discovery Home (unauth) | `/api/discovery/home` | `GET` | `401` | `123 ms` | `{"success":false,"message":"Authentication token required"}` |
| Discovery Recs (unauth) | `/api/discovery/recommendations?limit=3` | `GET` | `401` | `251 ms` | `{"success":false,"message":"Authentication token required"}` |
| Discovery Feedback (unauth) | `/api/discovery/feedback` | `POST` | `401` | `261 ms` | `{"success":false,"message":"Authentication token required"}` |
| Discovery Memories (unauth) | `/api/discovery/memories` | `GET` | `401` | `277 ms` | `{"success":false,"message":"Authentication token required"}` |
| Discovery Preferences (unauth) | `/api/discovery/preferences` | `GET` | `401` | `255 ms` | `{"success":false,"message":"Authentication token required"}` |
| Discovery History Delete (unauth) | `/api/discovery/history` | `DELETE` | `401` | `262 ms` | `{"success":false,"message":"Authentication token required"}` |

---

## 3. Task-by-Task Verification Status

1. **Backend `GET /api/health`:** **PASS** (`200 OK`, `db: "ready"`, `192 ms`).
2. **ML `GET /health`:** **PASS** (`200 OK`, `22.3s` cold / `323 ms` warm).
3. **`ML_INTERNAL_KEY` configuration:** **PARTIAL** — Confirmed enforced on `tamiltunes-1.onrender.com` (`401` on missing/wrong key). Parity with `tamiltune-ai-backend-staging` requires an authenticated `/api/discovery/home` or `/recommendations` call to observe `algorithmVersion: "hybrid-v1"`.
4. **Backend-to-ML authenticated communication:** **NOT TESTED ON LIVE STAGING** (blocked on staging user JWT; verified locally in Phase 4).
5. **ML timeout & Node fallback behavior:** **NOT TESTED ON LIVE STAGING** (blocked on staging user JWT; `ML_TIMEOUT_MS = 2500` -> `node-hybrid-fallback-v1` verified locally in Phase 4). Note that the observed `22,332 ms` ML cold start confirms that the first request after a 15-minute Render Free sleep will trigger `ML_TIMEOUT_MS` and fall back cleanly to `node-hybrid-fallback-v1` until ML wakes up.
6. **Staging DB migration state:** `tamiltune-ai-backend-staging` reports `db: "ready"` in `/api/health`, meaning Prisma connected at boot without fatal error; direct `npx prisma migrate status` was **NOT TESTED** from this workstation because `STAGING_DATABASE_URL` is not set in the local shell (and Render CLI token is expired).
7. **Discovery API auth & validation:** Auth (`401`) **PASS** across all 6 tested routes; `400` validation tests on `/feedback`, `/mood-session`, `/assistant` require an authenticated token (**NOT TESTED ON LIVE STAGING**).
8. **AI recommendations using staging data:** **NOT TESTED ON LIVE STAGING** (requires staging user JWT).
9. **User data isolation:** **NOT TESTED ON LIVE STAGING** (requires two staging user tokens; verified locally in Phase 3/4).

---

## 4. Next Step Requiring Approval

To complete tasks 3, 4, 7, 8, and 9 against live staging without touching production, approve **one** of:
1. Creating two disposable staging-only test accounts on `tamiltune-ai-backend-staging` (via `/api/auth/register` or `/api/auth/login` when `PASSWORD_AUTH=true`) to verify `algorithmVersion: "hybrid-v1"`, `400` validation, cross-user isolation, and `DELETE /api/discovery/history`, **or**
2. Supplying a staging JWT token for an existing staging test user.
