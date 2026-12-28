# TamilTune AI Discovery — Phase 14 Staging Google Login `"Network Error"` Diagnosis

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Latest Preview URL:** `https://frontend-rfwd3w0rs-deepak-a820.vercel.app` (`Preview`, created `3m ago`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Observed Error:** `"Network Error"` after Google account selection  
**Date:** 2026-12-28

---

## 1. Observed Evidence (No Secrets Exposed)

1. **Vercel Preview Env Vars (`npx vercel env ls --project frontend --scope deepak-a820`):**
   - `VITE_API_BASE_URL` is now configured for **`Preview (staging/ai-discovery-ml)`** (`5m ago`).
   - `VITE_GOOGLE_CLIENT_ID` is configured for **`Preview`** (`39m ago`).
   - Therefore, the deployed Preview (`https://frontend-rfwd3w0rs-deepak-a820.vercel.app`) now sends `POST https://tamiltune-ai-backend-staging.onrender.com/api/auth/google`.

2. **Staging Backend Health:**
   - `GET https://tamiltune-ai-backend-staging.onrender.com/api/health` → **`200 OK`** (`{"status":"ok","uptime":1091,"ready":true,"db":"ready"}`). The staging backend is online and healthy.

3. **Live CORS Preflight Probes (`OPTIONS https://tamiltune-ai-backend-staging.onrender.com/api/auth/google`):**

| Origin Tested | HTTP Status | `Access-Control-Allow-Origin` | `Access-Control-Allow-Credentials` |
|---|---|---|---|
| `https://frontend-rfwd3w0rs-deepak-a820.vercel.app` (latest Preview) | `200` | **`null` (OMITTED)** | **`null` (OMITTED)** |
| `https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app` (branch alias) | `200` | **`null` (OMITTED)** | **`null` (OMITTED)** |
| `https://frontend-fsodp62u0-deepak-a820.vercel.app` (previous Preview) | `200` | **`null` (OMITTED)** | **`null` (OMITTED)** |

4. **Backend CORS Whitelist Code (`backend/src/app.js:64-78`):**
   ```js
   export const getPreviewRegex = (teamSlug = config.vercelTeamSlug) => {
     if (!teamSlug) return null;
     const escapedSlug = teamSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
     return new RegExp(`^https:\\/\\/in-five-11(?:-[a-zA-Z0-9_-]+)?-${escapedSlug}\\.vercel\\.app$`);
   };
   ```
   - `getPreviewRegex` only matches `https://in-five-11-...-<teamSlug>.vercel.app`, **NOT** `https://frontend-...-deepak-a820.vercel.app`!
   - When `isOriginAllowed(origin)` returns `false`, Express `cors` omits `Access-Control-Allow-Origin` from the response.

---

## 2. Exact Root Cause

**CORS rejection on `tamiltune-ai-backend-staging`:**
Because `getPreviewRegex()` in `backend/src/app.js` expects the prefix `in-five-11` instead of `frontend`, AND the Preview origin is not listed in `CORS_ORIGIN`, `tamiltune-ai-backend-staging` responds without `Access-Control-Allow-Origin`. The browser blocks `POST https://tamiltune-ai-backend-staging.onrender.com/api/auth/google` at CORS preflight — the request never reaches `googleLogin`, and Axios surfaces **`"Network Error"`**.

---

## 3. Recommended Fix (Awaiting Your Approval)

1. **Immediate Fix (No Code Changes — Staging Render Env Var Only):**
   In **Render → `tamiltune-ai-backend-staging` → Environment Variables**, set **`CORS_ORIGIN`** (comma-separated, no spaces or trailing slashes) to include both the current Preview URL and the stable branch alias:
   ```text
   https://frontend-rfwd3w0rs-deepak-a820.vercel.app,https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app
   ```
   *(Make sure this exact origin is also in your staging Google OAuth client's **Authorized JavaScript origins**.)*
2. **Optional Code Fix (if approved later):**
   Update `getPreviewRegex` in `backend/src/app.js` to allow `(?:in-five-11|frontend)` so future `frontend-*-deepak-a820.vercel.app` preview URLs work automatically without editing `CORS_ORIGIN` on every deploy.
