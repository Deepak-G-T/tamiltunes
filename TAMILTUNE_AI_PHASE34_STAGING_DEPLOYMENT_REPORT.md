# TamilTune AI Discovery — Phase 34 Staging Deployment Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Approved Commit:** `3c9b0cbfbb228ba6a233f876d0eeedbd9b2dc720`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Step 1 — Pre-Deployment Verification: **PASS**

- **Active Branch:** `staging/ai-discovery-ml`
- **Local `HEAD` & Remote `origin/staging/ai-discovery-ml`:** `3c9b0cbfbb228ba6a233f876d0eeedbd9b2dc720`
- **Unrelated Search/Quota Files Committed:** `0`
- **Unexpected Prisma Migrations Committed:** `0`
- **Baseline Health:**
  - `https://tamiltune-ai-backend-staging.onrender.com/api/health` → `200 OK` (`{"status":"ok","uptime":13,"ready":true,"db":"ready"}`)
  - `https://tamiltunes-1.onrender.com/health` → `200 OK` (`{"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`)

---

## 2. Step 2 — Render Staging Backend (`tamiltune-ai-backend-staging`): **BLOCKED (Auth Expired)**

- **Blocker:** `render.exe` returned `Error: your token is expired; run render login to get a new one`.
- **Live Preflight Check:** `OPTIONS /api/health` with `Origin: https://frontend-ahj5ls3d7-deepak-a820.vercel.app` returned `401`, confirming `tamiltune-ai-backend-staging` is not yet serving commit `3c9b0cb` (which contains the `getPreviewRegex()` fix for `frontend-*.vercel.app`).
- **Required User Action:**
  1. Run `render login` in your terminal (or open Render Dashboard → `tamiltune-ai-backend-staging` and `tamiltunes-1`).
  2. Verify `tamiltune-ai-backend-staging` settings:
     - Branch: `staging/ai-discovery-ml`
     - Root Directory: `backend`
     - Plan: `Free`
     - Env vars: staging Neon `DATABASE_URL` (`?sslmode=require&connect_timeout=15&connection_limit=5`), `ML_SERVICE_URL=https://tamiltunes-1.onrender.com`, `ML_INTERNAL_KEY`, `GOOGLE_CLIENT_IDS`, `ADMIN_EMAILS`, `VERCEL_TEAM_SLUG=deepak-a820`, `APP_ENV=staging`.
  3. Trigger **Manual Deploy → Deploy latest commit** (`3c9b0cb`) on `tamiltune-ai-backend-staging` and `tamiltunes-1`.

---

## 3. Step 3 — Vercel Preview Deployment: **PASS**

- **Project:** `deepak-a820/frontend` (Preview only — Production untouched)
- **Preview Deployment ID:** `dpl_8FHhsuPgcXyxNREyHLWToJSa7veS`
- **Preview URL:** `https://frontend-ahj5ls3d7-deepak-a820.vercel.app` (`● Ready`, `23s` build)
- **Branch Alias:** `https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app`
- **Preview Env Vars Verified (`vercel env ls`):**
  - `VITE_API_BASE_URL` → `Preview (staging/ai-discovery-ml)`
  - `VITE_GOOGLE_CLIENT_ID` → `Preview`
  - `VITE_API_URL` → `Preview`

---

## 4. Steps 4 & 5 — Live Staging Smoke Test & Catalogue Diagnostics: **PENDING**

Once Render staging deploys `3c9b0cb` and `https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app` is added to the staging Google OAuth Authorized JavaScript Origins:
1. Verify `OPTIONS /api/health` returns `Access-Control-Allow-Origin` for the Preview URL.
2. Sign in via Google OAuth (admin account) on `https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app` and test `/discover`, all 12 moods, Tamil filtering, Like/Skip, Preferences, Refresh Mix, and ML fallback.
3. Call `GET https://tamiltune-ai-backend-staging.onrender.com/api/admin/discovery/catalogue-audit` with the verified admin JWT and record the aggregate counts before requesting Phase 27 enrichment approval.
