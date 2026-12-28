# TamilTune AI Phase 5 — Staging Backend Readiness Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml` (commit `75b1d26`)  
**Staging ML Service URL:** `https://tamiltunes-1.onrender.com` (verified live: `GET /health` → `200 {"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`)  
**Production Repo (`F:\project\project`) & Production `tamiltunes-backend`:** Untouched  
**Date:** 2026-12-28

---

## 1. Readiness Verdict

**READY FOR ISOLATED STAGING DEPLOYMENT** (with explicit staging-only environment variables).  
The Node.js backend can be deployed as a separate Render **Free** Web Service (`tamiltune-ai-backend-staging`) pointing to branch `staging/ai-discovery-ml`, connected exclusively to a disposable **Neon staging** database (`DATABASE_URL`) and the staging ML service (`ML_SERVICE_URL=https://tamiltunes-1.onrender.com`).

---

## 2. Verification Summary (Tasks 1–13)

| Area | Status | Verified Details |
|---|---|---|
| **Git branch & commit** | **PASS** | `staging/ai-discovery-ml` at `75b1d26` (`feat(ai): add TamilTune AI discovery staging foundation`). |
| **`backend/package.json` scripts** | **PASS** | `"start": "node src/index.js"`, `"build": "prisma generate"`, `"migrate": "prisma migrate deploy"`. Dependencies (`@prisma/client 6.19.3`, `express`, `cors`, `helmet`, `express-rate-limit`, `jsonwebtoken`, `bcryptjs`, `zod`) are self-contained in `backend/`. |
| **Prisma `validate` & `generate`** | **PASS** | Executed from `backend/` with dummy localhost `DATABASE_URL`: `prisma validate` passed; `prisma generate` generated Prisma Client `v6.19.3` in `187ms`. |
| **Environment & startup isolation (`env.js`, `startup.js`)** | **PASS** | Reads `DATABASE_URL`, `ML_SERVICE_URL`, `ML_INTERNAL_KEY`, `JWT_SECRET`, `VERCEL_TEAM_SLUG`, `CORS_ORIGIN`/`FRONTEND_URL`, `PASSWORD_AUTH`, `GOOGLE_CLIENT_IDS` strictly from env vars; zero hardcoded production URLs or DB credentials. |
| **ML integration & `X-Internal-Key`** | **PASS** | `backend/src/services/discovery/discoveryEngine.js` reads `ML_SERVICE_URL` and `ML_INTERNAL_KEY`, sends `X-Internal-Key` header, enforces `2500 ms` timeout, and falls back to `node-hybrid-fallback-v1` if ML is sleeping or unreachable. |
| **Live Staging ML `/health`** | **PASS** | Probed `https://tamiltunes-1.onrender.com/health` → `200 OK` (`{"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`). |
| **CORS, Auth, Health & Rate Limiting** | **PASS** | `app.js` mounts `/api/discovery` behind `loginGate`; user-owned endpoints enforce `requireAuth` (`401`); `/health` & `/api/health` are query-free (`startup.js` `createGatedServer`); global `apiLimiter` (`300 req / 15 min`) applies to `/api/*`. |
| **Render Free Tier Compatibility** | **PASS** | `render.yaml` already runs `tamiltunes-backend` on `plan: free`. `createGatedServer` opens the HTTP port immediately, answers `/health` & `OPTIONS` preflights right away, and waits up to `90s` for Neon wake-up. |

---

## 3. Exact Render Settings for Separate Staging Backend Service

Create a **new** Web Service on Render (do **not** modify `tamiltunes-backend`):

- **Name:** `tamiltune-ai-backend-staging` (or similar staging-only name)
- **Repository:** `Deepak-G-T/tamiltunes`
- **Branch:** `staging/ai-discovery-ml`
- **Runtime:** `Node`
- **Plan:** `Free`
- **Region:** `Singapore` (same region as Neon `ap-southeast-1` to minimize DB latency)
- **Root Directory:** `backend`
- **Build Command:** `npm install && npx prisma generate && npx prisma migrate deploy`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`

---

## 4. Required Staging Environment Variables (Names & Non-Secret Values Only)

### Required when `NODE_ENV=production` on Render
| Variable | Staging Value / Guidance | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Matches `render.yaml`; enforces strict security checks |
| `DATABASE_URL` | **Neon STAGING branch direct URI** (`postgresql://...?sslmode=require&connect_timeout=15&connection_limit=5`) | **NEVER** use production `DATABASE_URL` |
| `JWT_SECRET` | Generate a new staging-only random secret | Required in `NODE_ENV=production` (`env.js` throws if unset) |
| `VERCEL_TEAM_SLUG` | Your Vercel team slug (or staging slug) | **REQUIRED** in `NODE_ENV=production` (`env.js` throws if unset!) |
| `CORS_ORIGIN` | Staging frontend URL(s) (comma-separated, e.g. `http://localhost:5173` or staging preview URL) | `*` is NOT a wildcard |
| `ML_SERVICE_URL` | `https://tamiltunes-1.onrender.com` | Points to staging ML service only |
| `ML_INTERNAL_KEY` | **Same staging-only secret** configured on `tamiltunes-1.onrender.com` | Sent via `X-Internal-Key` |

### Recommended Staging Auth & Provider Variables
| Variable | Staging Value / Guidance | Notes |
|---|---|---|
| `PASSWORD_AUTH` | `true` | Allows staging email/password testing without production Google OAuth credentials |
| `GOOGLE_CLIENT_IDS` | Leave empty unless staging OAuth client IDs are configured | Avoids reusing production OAuth credentials unnecessarily |
| `ADMIN_EMAILS` | Staging admin email(s), comma-separated | Required if testing admin endpoints when `NODE_ENV=production` |
| `MUSIC_PROVIDER` | `jiosaavn` | Default authorized catalog provider |
| `ENABLE_EXTERNAL_STREAMS` | `false` | Matches `render.yaml` |

---

## 5. Risks & Remaining Blockers

1. **`VERCEL_TEAM_SLUG` Fatal Startup Guard:** In `backend/src/config/env.js`, when `NODE_ENV=production`, omitting `VERCEL_TEAM_SLUG` throws `FATAL SECURITY ERROR` on startup. It **must** be set in Render staging env vars.
2. **Cold Starts on Free Tier:** Both `tamiltunes-1` (ML) and `tamiltune-ai-backend-staging` on Render Free sleep after 15 minutes of inactivity. The first recommendation call after ML sleep may hit the `2500 ms` `ML_TIMEOUT_MS` and serve `node-hybrid-fallback-v1` until ML finishes waking up.
3. **Neon Staging `DATABASE_URL` Still Needed:** `prisma migrate deploy` (`20261228000000_ai_discovery`) will execute during the staging Render build once a Neon staging branch `DATABASE_URL` is configured.
4. **Remaining Blockers Before Staging Live Verification:**
   - Provision/confirm the Neon staging branch `DATABASE_URL` (separate from production Neon).
   - Create `tamiltune-ai-backend-staging` on Render with the env vars above (pending your explicit approval).
