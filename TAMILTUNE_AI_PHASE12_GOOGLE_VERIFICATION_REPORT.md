# TamilTune AI Discovery — Phase 12 Staging Google Verification Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Observed Frontend Error:** `"Google sign-in could not be verified"`  
**Date:** 2026-12-28

---

## 1. Observed Evidence (No Secrets Exposed)

1. **Backend Token Verification Code (`backend/src/controllers/authController.js` lines 155–164 & `backend/src/services/auth/googleToken.js`):**
   - `googleLogin` first checks `if (!config.googleClientIds.length)`. When empty, it immediately returns:
     `HTTP 503 {"success":false,"code":"GOOGLE_NOT_CONFIGURED","message":"Google sign-in is not set up yet"}`
   - Only when `config.googleClientIds.length > 0` does it call `verifyGoogleIdToken(req.body.idToken, { clientIds: config.googleClientIds })` (which returns `401` `GOOGLE_FAIL` if the audience/signature fails).
   - `config.googleClientIds` is parsed from `process.env.GOOGLE_CLIENT_IDS` (comma-separated) in `backend/src/config/env.js`.

2. **Live Staging Backend Probe (`https://tamiltune-ai-backend-staging.onrender.com`):**
   - `GET /api/health` → **`200 OK`** (`17,965 ms` cold-start wake-up, `{"status":"ok","uptime":12,"ready":true,"db":"ready"}`).
   - `POST /api/auth/google` (dummy token) → **`503 Service Unavailable`** (`17,892 ms`):
     `{"success":false,"code":"GOOGLE_NOT_CONFIGURED","message":"Google sign-in is not set up yet"}`

3. **Render Logs Check:**
   - Local `render` CLI token is expired (`your token is expired; run render login`), so dashboard logs were not queried from CLI; however, the live `503 GOOGLE_NOT_CONFIGURED` response directly proves `config.googleClientIds` is empty on `tamiltune-ai-backend-staging`.

---

## 2. Exact Root Cause

**`GOOGLE_CLIENT_IDS` is unset or empty on `tamiltune-ai-backend-staging` in Render**, so the new **TamilTune Staging Web Client ID** is **not** included on the staging backend.  
*(Note: when `POST /api/auth/google` returns a non-2xx error without a specific handled code or falls through in the frontend error handler, the UI displays the generic `"Google sign-in could not be verified"` message.)*

---

## 3. Recommended Fix (Staging Only — Awaiting Your Action)

In **Render Dashboard → `tamiltune-ai-backend-staging` → Environment → Environment Variables**:
- Add **`GOOGLE_CLIENT_IDS`** = `<your TamilTune Staging Web Client ID>` (the exact same `*.apps.googleusercontent.com` value set in Vercel Preview `VITE_GOOGLE_CLIENT_ID`).
- Save and let `tamiltune-ai-backend-staging` restart. Production `tamiltunes-backend` remains untouched.
