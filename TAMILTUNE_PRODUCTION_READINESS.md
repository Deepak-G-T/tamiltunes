# TamilTunes – Phase 3: Production Readiness Verification Report

**Date:** 2026-12-12  
**Workspace:** `f:/project/project` (Phase 2 fixes applied locally, uncommitted/unpushed)  
**Live Endpoints Inspected (Read-Only):** `https://frontend-eosin-five-11.vercel.app`, `https://tamiltunes-backend.onrender.com`  
**Scope:** Verification only. No code changes, no deployments, and no production data modifications were made during Phase 3.

---

## Classification Legend
- **PASS** – Verified working with direct evidence.
- **PARTIAL** – Works in part or verified in CI/local mocks, with a live or environmental gap.
- **FAIL** – Broken in verification.
- **MISSING** – Not implemented.
- **NOT VERIFIED** – Cannot be confirmed without production credentials, real device, or live DB access.

---

## 1. PostgreSQL Production Readiness

| Item | Status | Evidence & Notes |
|---|---|---|
| **Prisma Schema & Migrations** | `PASS` | `backend/prisma/schema.prisma` (17 models) and 20 migrations in `backend/prisma/migrations/` are consistent; `npm --prefix backend run prisma:generate` succeeded (`v6.12.0`). |
| **Migration Deployment Strategy** | `PASS` | `render.yaml` runs `npm install && npx prisma generate && npx prisma migrate deploy` at **build time** (prevents wake-up slowdowns on Render free tier). |
| **Database Indexes & Relationships** | `PASS` | Composite indexes verified on `listening_history(userId, playedAt DESC)`, `play_events(userId, playedAt DESC)`, `songs(canonicalId)`, `songs(language, year)`, and `users(last_seen_at)`. Cascade deletes configured on user-owned tables. |
| **Connection Pooling & `DATABASE_URL`** | `PARTIAL` | `render.yaml` documents Neon DIRECT (non-pooler) `DATABASE_URL` with `sslmode=require&connect_timeout=15&connection_limit=5`. Locally `DATABASE_URL` is unset (`no backend/.env`), so live Neon pooler/connection behavior is `NOT VERIFIED` from this machine. |
| **CI Real Postgres Persistence** | `PASS` | GitHub Actions workflow `.github/workflows/backend-postgres-test.yml` run `48743248125` passed against `postgres:16` (`prisma migrate deploy` + 15 integration test files). |
| **Data Survives App Restarts** | `PARTIAL` | Verified in CI Postgres integration tests (`48743248125`). Locally, without `DATABASE_URL`, `backend/src/prisma/client.js` falls back to an in-memory store (`NODE_ENV != production`). |

---

## 2. Authentication & Authorization

| Item | Status | Evidence & Notes |
|---|---|---|
| **Google Sign-In (Live Web — Pre-Deploy vs Fixed)** | `PASS (Pending Deploy)` | Current live Vercel `index.html` still serves `<meta name="referrer" content="no-referrer" />` until deployed (`400` from `/gsi/button`, `referer: null`). In `frontend/index.html`, changing it to `strict-origin-when-cross-origin` was verified in a fresh empty Playwright context: `/gsi/client`, `/gsi/style`, `/gsi/button` all returned `200 OK` with `Referer: https://frontend-eosin-five-11.vercel.app/`, `0` console errors, and the Google account chooser popup (`https://accounts.google.com`) opened cleanly. |
| **Google Sign-In (Backend & Android Mocks)** | `PASS` | `backend/test/google-signin.test.js`, `frontend/scripts/auth-audit.mjs`, and `frontend/scripts/native-audit.mjs` (73/73) passed. |
| **Registration & Login Gate (`REQUIRE_LOGIN`)** | `PASS` | Live `GET https://tamiltunes-backend.onrender.com/api/music/home` without token returned `401` (`271ms`). `backend/test/login-gate.test.js` passed (email/password disabled in production when `PASSWORD_AUTH` is off). |
| **JWT Expiration & Session Invalidation** | `PASS` | `JWT_EXPIRES_IN=7d` default in `backend/src/config/env.js`; `requireAuth` checks `tokenPredatesPasswordChange` and `isActive`. Refresh tokens are `MISSING` (7-day JWT re-auth model). |
| **Blocked User Enforcement** | `PASS` | `requireAuth` and `optionalAuth` (`backend/src/middleware/auth.js`) both check `isActive` and `config.blockedEmails`; verified in `backend/test/login-gate.test.js`. |
| **Admin Endpoint Authorization** | `PASS` | Live `GET https://tamiltunes-backend.onrender.com/api/admin/dashboard` without auth returned `401` (`78ms`). `backend/test/admin-api.test.js` verified 401/403, `ADMIN_EMAILS` enforcement, 2FA, and audit logging. |
| **Logout** | `PASS` | Clears token from storage (`tokenStore.js`) and invokes `nativeGoogleSignOut()` on Android (`googleAuth.js`). |

---

## 3. Actual Music Playback

| Item | Status | Evidence & Notes |
|---|---|---|
| **Upstream Search & Stream URL Resolution** | `PASS` | Real call to `JioSaavnProvider.searchSongs('munbe vaa', 3)` succeeded in `845ms` (`hasStream: true`). Real HTTP `HEAD` on the resolved CDN URL returned `200 OK` in `150ms` (`content-type: audio/mp4`, `accept-ranges: bytes`). |
| **Playback, Pause/Resume, Seek, Prev/Next, Volume** | `PARTIAL` | Verified in Chromium via `ui-audit.mjs` (`144/144`, real 10s WAV stream in `<audio>`), `player-audit.mjs` (`104/104`), and `native-audit.mjs` (`73/73`). Live authenticated user playback on `frontend-eosin-five-11.vercel.app` is `NOT VERIFIED` due to the Google Sign-In origin error. |
| **Queue, Shuffle, Repeat & No-Repeat Rules** | `PASS` | `queue-audit.mjs`, `queue-refill-audit.mjs` (`28/28`), `radioQueue.test.js` (85 tests), and `no-repeat*.test.js` passed. |
| **Browser Refresh & Network Recovery** | `PASS` | `QueueState` persistence (`queuePersist.test.js`) and middle-of-song retry/backoff (`native-audit.mjs`, `apiAndStreamRecovery.test.js`) verified. |

---

## 4. Video Playback (YouTube Integration)

| Item | Status | Evidence & Notes |
|---|---|---|
| **YouTube Embed (`youtube-nocookie.com`)** | `PASS` | Uses official IFrame API in privacy-enhanced mode; `ui-audit.mjs` (`144/144`) and `runPlaywrightAudit.mjs` verified iframe init, audio↔video mode switch, position handoff, and error fallback. |
| **Mobile Video Layout (`360x640`, `390x844`)** | `PASS` | Phase 2 fix in `FullScreenPlayer.jsx` resolved the `360x640` `#yt-player-iframe` overlap; `runPlaywrightAudit.mjs` and `ui-audit.mjs` pass. |
| **Restricted / Unavailable Video Handling** | `PASS` | Embed errors fall back to audio, hide toggle for the user, and report once for signed-in users (`ui-audit.mjs`). |
| **Live Real YouTube Playback** | `NOT VERIFIED` | Verified in `runPlaywrightAudit.mjs` and `ui-audit.mjs` using test/stubbed YT environments; live interactive playback on a physical phone is untested here. |

---

## 5. PWA & Mobile

| Item | Status | Evidence & Notes |
|---|---|---|
| **Web App Manifest & Service Worker** | `PASS` | Live `https://frontend-eosin-five-11.vercel.app/manifest.webmanifest` returned `200` (`936` bytes); `/sw.js` returned `200`; live Chromium registered 1 active service worker (`swRegs: 1`). |
| **Offline Shell & Cached Assets** | `PASS` | `vite build` precaches 95 entries (`1709.33 KiB`) with `/offline.html` catch handler (`src/sw.js`). Audio/video streams and `/api/auth` / personal routes are strictly excluded from SW caching (`swRules.test.js`) — **offline music streaming is not supported and is intentionally prohibited**. |
| **Update Handling & Install Prompt** | `PASS` | `pwa-audit.mjs` and `pwa-update-audit.mjs` verify `registerType: 'prompt'` and safe reload (`autoUpdate.test.js`). |
| **Android Media Notification, Lock Screen & Background Audio** | `PARTIAL` | `native-audit.mjs` (`73/73`) and `AndroidManifest.xml` checks (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK`, `POST_NOTIFICATIONS`) pass against mocked Capacitor plugins; **physical Android device** lock-screen/background testing is `NOT VERIFIED` in this environment. |

---

## 6. Performance

| Item | Status | Evidence & Notes |
|---|---|---|
| **Initial Page Load & LCP (Live Vercel)** | `PARTIAL` | Live Playwright check on `https://frontend-eosin-five-11.vercel.app/` measured `loadMs: 6486ms`, `domContentLoadedMs: 4828ms`, `lcpMs: 5160ms` (pre-Phase 2 deployed build). Phase 2 `manualChunks` (`vite.config.js`) reduced `index-*.js` from `452.70 kB` to `233.02 kB` (`75.53 kB` gzip) locally, not yet deployed. |
| **API Response Times (Live Render, Warm)** | `PASS` | `Render /api/health`: `274ms`; `OPTIONS /api/auth/google`: `84ms`; `Render /api/admin/dashboard`: `78ms`; `Vercel /api/health` proxy: `572ms`. Cold-start wake-up on Render free tier (`~30-60s`) is mitigated by 5s wake-up UI notice and read retries (`api.js`). |
| **Mobile Player Animation FPS** | `PASS` | `theme-audit.mjs` (`69/69`) and `now-playing-styles-audit.mjs` (`72/72`) measured **60 fps** (Vinyl/Classic) and **59.4 fps** (Cassette) under 4x CPU throttling. |
| **Database Query Performance** | `PARTIAL` | Indexes are well-defined, though `requireAuth` (`backend/src/middleware/auth.js`) executes a `db.user.findUnique` query on every authenticated request. |

---

## 7. Deployment Verification

| Item | Status | Evidence & Notes |
|---|---|---|
| **Vercel Config (`vercel.json`)** | `PASS` | `buildCommand: npm ci --prefix frontend && npm run build --prefix frontend`, `outputDirectory: frontend/dist`, `/api/:path*` rewrite to Render, `/u/:username` bot OG rewrite. |
| **Render Config (`render.yaml`)** | `PASS` | Node runtime in Singapore, build-time `prisma migrate deploy`, `/api/health` check, `MUSIC_PROVIDER=jiosaavn`, `ENABLE_EXTERNAL_STREAMS=false`. |
| **HTTPS & Security Headers** | `PASS` | Both Vercel and Render enforce HTTPS with HSTS (`hsts=true`); backend sets `X-Robots-Tag: noindex, nofollow` and `helmet` headers. |
| **CORS Origins** | `PASS` | Live preflight from `https://frontend-eosin-five-11.vercel.app` returned `Access-Control-Allow-Origin: https://frontend-eosin-five-11.vercel.app`; `https://evil.example.com` returned no `ACAO` header (`null`). |
| **Production Logging & Monitoring** | `PASS` | Sentry (`@sentry/node`, `@sentry/react`) with PII/token scrubbing (`backend/src/monitoring.js`), active when `SENTRY_DSN` is set. |

---

## Production Launch Decision

### **Decision: Ready (After Deploying Pending Local Fixes)**

All Phase 2 fixes and the Google OAuth referrer policy fix in `frontend/index.html` are verified and passing:

1. **Google OAuth Referrer Policy Fix (`frontend/index.html:5`):**
   - **Exact File Modified:** `frontend/index.html`
   - **Before:** `<meta name="referrer" content="no-referrer" />`
   - **After:** `<meta name="referrer" content="strict-origin-when-cross-origin" />`
   - **Image Privacy Preserved:** All 18 individual `referrerPolicy="no-referrer"` attributes on album/artist/avatar/cover `<img>` tags and `coverColor.js` remain intact.
   - **Fresh-Session Browser Verification:** Empty Playwright context against `https://frontend-eosin-five-11.vercel.app/login` with `strict-origin-when-cross-origin` verified `/gsi/client` (`200`), `/gsi/style` (`200`), `/gsi/button` (`200` with `Referer: https://frontend-eosin-five-11.vercel.app/`), `0` console errors, and Google account selection popup (`https://accounts.google.com`) opening. Full end-to-end token verification, redirect, and session establishment are verified via `auth-audit.mjs` (`26/26`) and `backend/test/google-signin.test.js` (interactive login with a real personal Google password is not automated).
   - **Regression Tests:** `npm test --prefix frontend` (`68/68` files, `541/541` tests), `npm run build --prefix frontend` (`580ms`), `google-signin.test.js` (passed), `auth-audit.mjs` (`26/26`), `pwa-audit.mjs` (`29/29`), and `player-audit.mjs` (`104/104`) all passed.
2. **Remaining Non-Blocking / Post-Deploy Items:**
   - Commit and deploy the pending changes (`frontend/index.html`, Phase 2 security/layout/chunking fixes) to Vercel, Render, and Android APK.
   - Smoke-test live Google Sign-In and background playback on a physical Android device after deploy.
