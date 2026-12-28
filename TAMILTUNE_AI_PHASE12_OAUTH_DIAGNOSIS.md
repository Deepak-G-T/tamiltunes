# TamilTune AI Discovery — Phase 12 Staging Google OAuth Diagnosis

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`, commit `d76763d`)  
**Latest Staging Preview URL:** `https://frontend-5qp2gyag7-deepak-a820.vercel.app`  
**Observed Error:** `"Google sign-in is not set up for this build yet."`  
**Date:** 2026-12-28

---

## 1. Exact Root Cause

Verified via `npx vercel env ls --project frontend --scope deepak-a820` (no secret values exposed):

| Variable Name | Type | Environments Configured |
|---|---|---|
| `VITE_API_URL` | `Config` | **`Preview`** (configured) |
| `VITE_GOOGLE_CLIENT_ID` | `Config` | **`Production` ONLY** (missing from `Preview`) |

Because `VITE_GOOGLE_CLIENT_ID` is a **build-time** Vite environment variable and is **not set for `Preview`**, `import.meta.env.VITE_GOOGLE_CLIENT_ID` evaluates to `undefined` when Vercel builds the `staging/ai-discovery-ml` Preview (`https://frontend-5qp2gyag7-deepak-a820.vercel.app`).  
In `frontend/src/lib/googleAuth.js`, `getGoogleClientId()` returns `''`, `googleConfigured()` returns `false`, and `frontend/src/pages/Login.jsx` (line 74) renders:
> `"Google sign-in is not set up for this build yet."`

---

## 2. Existing Google OAuth Implementation

- **Frontend (`frontend/src/lib/googleAuth.js`):**
  - Loads Google Identity Services (`https://accounts.google.com/gsi/client`).
  - Calls `window.google.accounts.id.initialize({ client_id: getGoogleClientId(), ux_mode: 'popup', ... })`.
  - Receives a Google **ID token** (JWT) in the callback and posts it to `POST /api/auth/google`.
- **Backend (`backend/src/controllers/authController.js` & `backend/src/services/auth/googleToken.js`):**
  - Verifies the RS256 ID token against Google's JWKS (`https://www.googleapis.com/oauth2/v3/certs`), issuer, expiry, and audience against `GOOGLE_CLIENT_IDS` (`backend/src/config/env.js`).
  - Fail-closed: if `GOOGLE_CLIENT_IDS` is empty on the backend, `verifyGoogleIdToken` returns `{ ok: false, reason: 'not_configured' }`.

---

## 3. Google OAuth Origin & Redirect URI Requirements

- Because TamilTune uses **Google Identity Services (GIS) `ux_mode: 'popup'` ID-token flow** (not an OAuth 2.0 authorization code redirect flow), Google Cloud Console requires:
  - **Authorized JavaScript origins:** The exact Preview origin(s), e.g.:
    - `https://frontend-5qp2gyag7-deepak-a820.vercel.app` (current deployment URL)
    - `https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app` (stable Vercel branch alias for `staging/ai-discovery-ml`)
  - **Authorized redirect URIs:** None required for the GIS popup ID-token flow.

---

## 4. Safest Staging-Only Recommendation (Without Touching Production OAuth)

1. **Create a separate staging-only Google OAuth 2.0 Web Client ID** in Google Cloud Console (never modify or reuse the production Web Client ID's origins).
2. Add the staging Preview origin(s) (`https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app` and/or `https://frontend-5qp2gyag7-deepak-a820.vercel.app`) to **Authorized JavaScript origins** on that staging Web Client ID.
3. In **Vercel (`deepak-a820/frontend`) → Environment Variables**, add `VITE_GOOGLE_CLIENT_ID` scoped strictly to **`Preview` (branch `staging/ai-discovery-ml`)** with the staging Web Client ID, then redeploy the Preview.
4. In **Render (`tamiltune-ai-backend-staging`) → Environment Variables**, set `GOOGLE_CLIENT_IDS` to that same staging Web Client ID (keeping production `tamiltunes-backend` untouched).
