# TamilTune AI Discovery — Phase 13 Google Login Root Cause Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Observed Error:** `"Google sign-in could not be verified"`  
**Date:** 2026-12-28

---

## 1. Exact Root Cause (100% Confirmed)

**Environment variable name mismatch between Vercel Preview (`VITE_API_URL`) and `frontend/src/config/app.js` (`VITE_API_BASE_URL`):**

1. `frontend/src/config/app.js:11` is the **only** API base URL configuration in `frontend/src`:
   ```js
   export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || (isNativeApp() ? NATIVE_API_URL : '/api');
   ```
2. `npx vercel env ls --project frontend --scope deepak-a820` shows Vercel Preview has **`VITE_API_URL`** configured, **NOT `VITE_API_BASE_URL`**:
   - `VITE_GOOGLE_CLIENT_ID` (`Preview`)
   - `VITE_API_URL` (`Preview`)
   - `VITE_API_BASE_URL` — **MISSING**
3. Because `import.meta.env.VITE_API_BASE_URL` is `undefined` at build time, `API_BASE_URL` falls back to **`/api`**.
4. When the user completes Google account selection, `frontend/src/context/AuthContext.jsx` calls:
   `api.post('/auth/google', { idToken })` → **`POST https://<preview-origin>/api/auth/google`**
5. `vercel.json` / `frontend/vercel.json` rewrites `/api/:path*` to the **PRODUCTION** backend:
   `https://tamiltunes-backend.onrender.com/api/:path*`
6. Therefore, the **staging** Google ID token (`aud = Staging Web Client ID`) is sent to the **production** backend (`tamiltunes-backend.onrender.com`), which verifies it against the **production** `GOOGLE_CLIENT_IDS`, fails with `bad_audience` in `backend/src/services/auth/googleToken.js:58`, and returns:
   `HTTP 401 {"success":false,"message":"Google sign-in could not be verified"}`

*(This also explains why `tamiltune-ai-backend-staging` logs show no failed login attempt — the browser request never reached staging.)*

---

## 2. Complete End-to-End Request Trace

1. **Google Button (`frontend/src/lib/googleAuth.js`):** GIS popup succeeds using Preview's `VITE_GOOGLE_CLIENT_ID` and passes `idToken` to `Login.jsx` `finish(idToken)`.
2. **AuthContext (`frontend/src/context/AuthContext.jsx:64-73`):** `loginWithGoogle(idToken)` calls `api.post('/auth/google', { idToken })`.
3. **Axios Instance (`frontend/src/services/api.js:20`):** Uses `baseURL: API_BASE_URL` from `frontend/src/config/app.js:11`.
4. **Actual Destination:** `/api/auth/google` → Vercel rewrite → `https://tamiltunes-backend.onrender.com/api/auth/google` (**production**) instead of `https://tamiltune-ai-backend-staging.onrender.com/api/auth/google` (**staging**).
5. **Rejection:** Production backend's `verifyGoogleIdToken` rejects the staging `aud` (`bad_audience`) and returns `401 "Google sign-in could not be verified"`.

---

## 3. Recommended Staging-Only Fix (No Code Changes Required)

1. In **Vercel → Project `frontend` → Settings → Environment Variables**, add **`VITE_API_BASE_URL`** scoped to **`Preview` (branch `staging/ai-discovery-ml`)** with value:
   `https://tamiltune-ai-backend-staging.onrender.com/api`
   *(Optional cleanup: remove `VITE_API_URL` from Preview since the app does not read it.)*
2. **Redeploy** the `staging/ai-discovery-ml` Preview in Vercel so Vite bakes `VITE_API_BASE_URL` into the bundle.
3. Confirm in **Render → `tamiltune-ai-backend-staging`** that `GOOGLE_CLIENT_IDS` matches Vercel Preview's `VITE_GOOGLE_CLIENT_ID` and `VERCEL_TEAM_SLUG=deepak-a820` (so CORS allows the Preview origin).
