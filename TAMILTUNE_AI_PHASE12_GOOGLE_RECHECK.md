# TamilTune AI Discovery — Phase 12 Staging Google OAuth Recheck

**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Preview URL:** `https://frontend-fsodp62u0-deepak-a820.vercel.app`  
**Date:** 2026-12-28

---

## 1. Live Staging Backend Probe Results

| Check | Endpoint | Status | Latency | Observed Response |
|---|---|---|---|---|
| Health | `GET /api/health` | **PASS (`200`)** | `436 ms` | `{"status":"ok","uptime":33,"ready":true,"db":"ready"}` |
| Google Config | `POST /api/auth/google` (dummy token) | **LOADED (`401`)** | `428 ms` | `{"success":false,"message":"Google sign-in could not be verified"}` |
| CORS Preflight | `OPTIONS /api/auth/google` (`Origin: https://frontend-fsodp62u0-deepak-a820.vercel.app`) | **PASS (`200`)** | `420 ms` | `POST` |

### What Changed Since Previous Check
- Previously, `POST /api/auth/google` returned **`503 GOOGLE_NOT_CONFIGURED`** (`"Google sign-in is not set up yet"`).
- Now it returns **`401`** (`"Google sign-in could not be verified"`), proving **`GOOGLE_CLIENT_IDS` is loaded** in `tamiltune-ai-backend-staging` (which restarted `33s` before the probe) and `verifyGoogleIdToken()` is executing.

---

## 2. Client ID Comparison & Render Logs Visibility

- **Security / CLI Limitation:** Neither raw Render env vars nor raw Vercel env values are printed/exposed, and the local `render` CLI token is expired (`your token is expired; run render login`), so Render runtime logs (`Google sign-in refused: <reason>`) could not be read from CLI.
- **What to check in Render Logs:** Look for the line logged by `backend/src/controllers/authController.js:162`:
  `Google sign-in refused: <reason>`

---

## 3. Exact Reasons Login Can Still Show `"Google sign-in could not be verified"`

Because `tamiltune-ai-backend-staging` now has `GOOGLE_CLIENT_IDS` loaded, `"Google sign-in could not be verified"` (`HTTP 401`) occurs only when:

1. **Audience mismatch (`wrong_audience`) between Vercel Preview `VITE_GOOGLE_CLIENT_ID` and Render `GOOGLE_CLIENT_IDS`:**
   - The `aud` claim in the Google ID token issued to `frontend-fsodp62u0` does not match any entry in `GOOGLE_CLIENT_IDS` on `tamiltune-ai-backend-staging`.
   - Common causes: a trailing space/quote/newline in `GOOGLE_CLIENT_IDS`, using the production Client ID on one side and staging Client ID on the other, or `frontend-fsodp62u0` having been built *before* `VITE_GOOGLE_CLIENT_ID` was updated in Vercel Preview.
2. **Vercel Preview `VITE_API_URL` not pointing to `https://tamiltune-ai-backend-staging.onrender.com/api`:**
   - `vercel.json` / `frontend/vercel.json` rewrite `/api/:path*` to **production** `https://tamiltunes-backend.onrender.com/api/:path*`.
   - If `VITE_API_URL` in Vercel Preview was missing `/api` (or wasn't baked into `frontend-fsodp62u0` at build time), the browser posts the staging Google ID token to **production** `tamiltunes-backend`, which rejects it with `401 "Google sign-in could not be verified"`.
3. **Timing:** `tamiltune-ai-backend-staging` had `uptime: 33` seconds at the time of this probe; if the login attempt happened before that restart finished, retry now.

---

## 4. Next Verification Steps (No Code Changes Needed)

1. In **Render → `tamiltune-ai-backend-staging` → Logs**, check the `Google sign-in refused: <reason>` line (`wrong_audience` vs no log at all, which means the request went to production `tamiltunes-backend` instead of staging).
2. Confirm **`VITE_API_URL`** in Vercel Preview equals `https://tamiltune-ai-backend-staging.onrender.com/api` (note the trailing `/api`) and **`VITE_GOOGLE_CLIENT_ID`** in Vercel Preview exactly matches **`GOOGLE_CLIENT_IDS`** in Render staging, then retry login (or redeploy Preview if env vars changed after `dpl_9YTrAxEJzUzLBE5THCqbdbnjwgGH`).
