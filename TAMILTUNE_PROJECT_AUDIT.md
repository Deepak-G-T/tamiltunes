# TamilTunes – Complete Full-Stack Project Audit

**Audit Date:** 2026-12-12  
**Repository:** `f:/project/project` (`master` at `660d233`)  
**Scope:** Read-only full-stack architecture, functionality, UI/UX, PWA, security, performance, database, and test audit. No application code, database schema, environment variables, or deployments were modified during this audit.

---

## 1. Project Overview

TamilTunes is a full-stack Tamil & South Asian music streaming web application, Progressive Web App (PWA), and Capacitor-wrapped Android app. It streams audio metadata and URLs via JioSaavn, pairs songs with official YouTube video embeds (`youtube-nocookie.com`) without downloading or re-hosting media, and provides user accounts (Google Sign-In in production), playlists, favourites, listening history, smart radio/queue management, Wrapped summaries, an admin console, and an intelligent Dynamic Theme Engine.

---

## 2. Technology Stack Discovered

| Layer | Technologies & Versions |
|---|---|
| **Frontend** | React `19.3.1`, Vite `8.3.6`, React Router DOM `7.18.5`, Tailwind CSS `4.3.5` (`@tailwindcss/vite`), Framer Motion `14.14.0`, Lucide React `1.73.0`, `@dnd-kit/*`, Axios `1.21.1`, `@sentry/react` `11.16.0` |
| **PWA** | `vite-plugin-pwa` `2.0.0` (`injectManifest`), Workbox `7.4.1` (`src/sw.js`) |
| **Mobile (Android)** | Capacitor `8.6.2` (`@capacitor/android`, `app`, `preferences`, `network`, `share`, `haptics`, `status-bar`, `splash-screen`), `capacitor-music-controls-plugin` `8.0.0`, `@capgo/capacitor-social-login` `8.7.13` |
| **Backend** | Node.js (ESM), Express `4.21.2`, Helmet `8.0.0`, CORS `2.8.5`, `express-rate-limit` `7.5.0`, `jsonwebtoken` `9.0.2`, `bcryptjs` `3.0.2`, Zod `4.6.7`, `@sentry/node` `11.16.0`, `pngjs` `7.0.0`, `jpeg-js` `0.4.4` |
| **Database & ORM** | PostgreSQL (Neon in production, Singapore region) with Prisma `6.4.1` (`@prisma/client` `6.4.1`), plus an in-memory fallback store for local dev when `DATABASE_URL` is unset |
| **Testing & Linting** | Vitest `5.1.0` (frontend unit/component tests), Playwright `1.65.1` (13 UI/PWA/native audit scripts + theme/styles audits), Node test scripts (backend), `oxlint` `1.90.0` (no TypeScript / no `tsconfig.json`) |
| **Deployment** | Frontend on Vercel (`vercel.json`), Backend on Render (`render.yaml`), Signed Android APK via GitHub Actions (`.github/workflows/android-release.yml`) |

---

## 3. Project Structure

- `frontend/` – React + Vite + PWA + Capacitor Android source (`src/pages/`, `src/components/`, `src/context/`, `src/hooks/`, `src/lib/`, `src/services/`, `scripts/`, `android/`)
- `backend/` – Express API (`src/app.js`, `src/routes/`, `src/controllers/`, `src/services/`, `src/middleware/`, `src/config/`, `prisma/schema.prisma`, `prisma/migrations/`, `test/`, `scripts/`)
- `api/` – Vercel serverless / OG helper entrypoints (`vercel.json` rewrites `/u/:username` bot traffic to `/api/og` and `/api/:path*` to Render)
- `.github/workflows/` – `android-release.yml`, `android-debug.yml`, `backend-postgres-test.yml`
- `render.yaml`, `vercel.json`, `CHANGELOG_USER.md`, `AUDIT_REPORT.md`, `AUDIT_FRONTEND.md`

---

## 4. Completed Features (Verified `PASS`)

| Feature | Classification | Evidence |
|---|---|---|
| **Homepage & Navigation** | `PASS` | `home-audit.mjs` passed; responsive grids verified at `1366x768`, `768x1024`, `390x844`, `360x640`. |
| **Song Search & Language Filtering** | `PASS` | `search-audit.mjs` passed; backend `search-languages.test.js` & `search-funnel.test.js` passed (including dub separation & Indic transliteration). |
| **Audio Music Playback & Controls** | `PASS` | `player-audit.mjs`, `native-audit.mjs` (73/73), `playbackLogic.test.js`, `playbackEnd.test.js` passed (play/pause, seek, next/prev, playback speed, sleep timer, volume, recovery). |
| **Queue Management, Shuffle, Repeat & No-Repeat** | `PASS` | `queue-audit.mjs` passed (desktop/mobile, drag reorder, swipe-to-remove + undo); backend `no-repeat*.test.js` & `queue-api.test.js` passed. |
| **User Registration & Login (Google Sign-In)** | `PASS` | `auth-audit.mjs`, `native-audit.mjs`, backend `google-signin.test.js` & `login-gate.test.js` passed. |
| **User Profile & Public `/u/:username`** | `PASS` | `Profile.jsx`, `UserProfile.jsx`, `EditProfileSheet.jsx`, `ogHtml.test.js`, and backend `community*.test.js` passed. |
| **Playlists & Playlist Import** | `PASS` | `PlaylistDetail.jsx`, `PlaylistImportModal.jsx`, backend `playlist-import.test.js` & `playlist-search.test.js` passed. |
| **Favourite Songs & Recently Played / History** | `PASS` | `Favorites.jsx`, `History.jsx`, `PlayTracker.jsx`, and backend `api.test.js` passed. |
| **Admin Console & Video Moderation** | `PASS` | `adminUi.test.jsx`, `admin-video-audit.mjs`, backend `admin-api.test.js` & `admin-video-access.test.js` passed (2FA, user moderation, song hiding, video matching). |
| **Dynamic Theme Engine & Now Playing Styles** | `PASS` | `theme-audit.mjs` (69/69), `now-playing-styles-audit.mjs` (72/72), `themeMoodEngine.test.js`, and backend `theme-palette.test.js` passed. |
| **PWA Manifest, Service Worker & Offline Shell** | `PASS` | `pwa-audit.mjs` passed; Vite PWA builds `dist/sw.js` precaching 111 entries (`1711.30 KiB`) with `offline.html` fallback and stream exclusion rules (`swRules.test.js`). |
| **Android Native Bridge & In-App Updater** | `PASS` | `native-audit.mjs` (73/73) passed (media notification, lock-screen controls, back-button stack, APK update verification). |

---

## 5. Partially Completed Features (`PARTIAL`)

| Feature | Classification | Evidence & Gap |
|---|---|---|
| **Lyrics Display** | `PARTIAL` | `FullScreenPlayer.jsx` (lines 707, 815) renders a Lyrics button and `BottomSheet` **only when `currentSong.lyrics` is present**, but neither `jiosaavnProvider.js` nor any backend music route fetches or populates lyrics for streamed tracks. |
| **YouTube Video Mode on Small Phones (`360x640`)** | `PARTIAL` | Video mode works on desktop and `390x844`, and `21/23` checks pass in `ui-audit.mjs`, but at `360x640` the video container (`#yt-player-iframe`) overflows upward (`y: -43.125`) and intercepts pointer events on `button[aria-label="Close now playing"]`. |
| **Queue Refill Audit Alignment** | `PARTIAL` | Queue refill works functionally (`27/28` checks pass in `queue-refill-audit.mjs`), but the new `langs` query parameter is not yet in the audit script's expected query-key allowlist. |

---

## 6. Missing Features (`MISSING`)

| Feature | Classification | Notes |
|---|---|---|
| **TypeScript / Static Type Checking** | `MISSING` | No `tsconfig.json` or `.ts`/`.tsx` files exist in `frontend/src` or `backend/src`; relies solely on runtime checks, Zod, and `oxlint`. |
| **Server-Side Lyrics Endpoint / Provider** | `MISSING` | No `/api/music/lyrics` route or JioSaavn lyrics fetch is implemented to feed the existing `FullScreenPlayer` lyrics sheet. |

---

## 7. Failed Features (`FAIL`)

| Feature / Check | Classification | Evidence |
|---|---|---|
| **Mobile Video Mode Header Overlap (`360x640`)** | `FAIL` | Both `src/test/runPlaywrightAudit.mjs` (line 372) and `scripts/ui-audit.mjs` (lines 115, 125) fail at `360x640` in Video mode because `#yt-player-iframe` renders at `y: -43.125` and blocks taps on `Close now playing`. |
| **Queue Refill Query-Param Audit Assertion** | `FAIL` | `scripts/queue-refill-audit.mjs` fails 1/28 checks (`limit,exclude,langs` includes `langs`). |

*(Note: Live database persistence was `NOT VERIFIED` locally because `DATABASE_URL` is not configured in this local environment; backend tests exercised the in-memory fallback store locally, while real Postgres is exercised in `.github/workflows/backend-postgres-test.yml`.)*

---

## 8. Frontend Audit

- **Architecture:** Clean separation across `context/` (`AuthContext`, `AudioContext`, `ThemeContext`), `pages/`, `components/`, `hooks/`, and `lib/` pure helpers. Routes and `/admin` are lazy-loaded via `React.lazy`.
- **Error & Loading States:** `ErrorBoundary`, `PageLoader`, cold-start wake-up banner (`tamiltunes:server-coldstart` in `frontend/src/services/api.js`), offline banner, and queue refill retry banners are implemented.
- **Linting:** `oxlint` reports **0 errors** and **148 warnings** (e.g., `react-hooks/exhaustive-deps` and `no-unused-vars` in test/audit scripts and `AudioContext.jsx`).
- **Bundle Size:** Vite production build succeeds in `829ms`, though two large chunks exceed 450 kB uncompressed (`index-*.js`: `452.70 kB` / `144.31 kB` gzip; `esm-*.js`: `458.40 kB` / `153.95 kB` gzip).

---

## 9. Backend Audit

- **Architecture:** Express app (`backend/src/app.js`) with modular routes, controllers, services, Zod validation (`validateBody`), Helmet security headers, `X-Robots-Tag: noindex, nofollow`, and centralized `errorHandler`.
- **Auth & Access Control:** `requireAuth` validates JWT, checks `isActive`, `blockedEmails`, and `passwordChangedAt`, and updates `lastSeenAt` (throttled to 1/min). Production enforces `JWT_SECRET`, `VERCEL_TEAM_SLUG`, `ADMIN_EMAILS`, and Google-only sign-in (`PASSWORD_AUTH=false`).
- **Minor Gaps Found:**
  - `optionalAuth` (`backend/src/middleware/auth.js:74`) does not check `config.blockedEmails` (unlike `requireAuth`), though `REQUIRE_LOGIN` defaults to `true`.
  - `requireAuth` performs a `db.user.findUnique` query on every authenticated request, adding latency on cold/remote Neon DB connections.
  - `DEFAULT_BLOCKED_EMAILS` in `backend/src/config/env.js:52` hardcodes a specific email address in source control instead of relying solely on `BLOCKED_EMAILS` env var.

---

## 10. Database Audit

- **Schema (`backend/prisma/schema.prisma`):** 17 models (`User`, `Song`, `VideoReport`, `Album`, `Artist`, `Playlist`, `PlaylistSong`, `Favorite`, `ListeningHistory`, `Follow`, `PlayEvent`, `SpeedDialOverride`, `QueueState`, `PasswordResetToken`, `AuditLog`, `AppSetting`, `UserSongBlock`, `UserTaste`, `VideoMatch`, `PlaylistImport`, `MissingSongQuery`) with 20 migrations.
- **Indexing & Relations:** Good composite indexes on `listening_history(userId, playedAt DESC)`, `play_events(userId, playedAt DESC)`, `songs(canonicalId)`, `songs(language, year)`, and `users(last_seen_at)`.
- **Deployment Note:** `render.yaml` runs `npx prisma migrate deploy` at build time rather than startup to avoid slowing Render wake-ups against Neon.
- **Schema Observation:** `backend/prisma/schema.prisma` line 58-60 places `videoReports`, `songBlocks`, and `taste` relation fields after `@@map` and `@@index` in `model User` (valid in Prisma, but non-standard ordering).

---

## 11. API Integration Audit

- **JioSaavn (`backend/src/services/music/jiosaavnProvider.js`, `providerManager.js`):** Unofficial upstream API (`JIOSAAVN_API_URL`) with caching (`cacheService.js`), spam/remix filtering, Tamil dubbing heuristics, and stream URL resolution (`streamGuard.js`). No lyrics endpoint integration.
- **YouTube (`youtubeIframeProvider.js`, `videoLookup.js`):** Official `youtube-nocookie.com` iframe embed only; channel allow-list + daily quota budget (`YOUTUBE_DAILY_BUDGET=5000`) fail-closed when `YOUTUBE_API_KEY` or allow-list is unset.
- **Theme Palette Endpoint (`backend/src/routes/themeRoutes.js`):** `GET /api/theme/palette` includes HTTPS-only, host allow-list, private IP / DNS SSRF protection, 60 req/min per-user rate limit, and caching (`theme-palette.test.js` passed 5/5).

---

## 12. Mobile & PWA Audit

- **Responsive UI:** `10/13` Playwright UI audit suites passed across desktop (`1366x768`, `1280x720`, `1920x1080`), tablet (`768x1024`), and mobile (`412x915`, `390x844`, `360x640`, plus 130% font scale). **Video mode at `360x640` fails** due to `#yt-player-iframe` overlapping the close button.
- **PWA Manifest & Service Worker:** `vite.config.js` configures `manifest.webmanifest` (`display: standalone`, `any` + `maskable` 192/512 icons, narrow/wide screenshots). `src/sw.js` uses `StaleWhileRevalidate` for public music GETs and images, `NetworkFirst` + `/offline.html` for navigation, and strictly excludes streams, Range requests, auth, and user-private endpoints.

---

## 13. Security Audit

- **Strengths:**
  - `helmet` enabled; `JWT_SECRET` and `VERCEL_TEAM_SLUG` required in production; `ADMIN_EMAILS` enforced in production; Sentry event scrubbing (`scrubEvent` in `backend/src/monitoring.js`) strips emails, tokens, users, and headers.
  - SSRF protection on `/api/theme/palette` blocks private IP ranges and redirects.
  - CORS strictly whitelists explicit origins + team-pinned Vercel preview regex (`isOriginAllowed` in `backend/src/app.js`).
- **Issues Found:**
  - `npm audit --prefix frontend --omit=dev` reports **2 vulnerabilities (1 critical `cross-spawn`, 1 moderate `terser`)**.
  - `npm audit --prefix backend --omit=dev` reports **5 vulnerabilities (4 high, 1 low)** via `prisma` (`prisma` is listed under `dependencies` instead of `devDependencies` in `backend/package.json`).
  - `DEFAULT_BLOCKED_EMAILS` contains a literal email in `backend/src/config/env.js`.
  - `optionalAuth` lacks the `blockedEmails` check present in `requireAuth`.

---

## 14. Performance Audit

- **Measured UI Performance:** `theme-audit.mjs` and `now-playing-styles-audit.mjs` verified **60 fps** (Vinyl/Classic) and **59.4 fps** (Cassette) under 4x CPU throttling with zero layout shift.
- **Bottlenecks:**
  - Render free tier sleeps after 15 minutes of inactivity (mitigated in UI by 5s wake-up banner and read-only cold-start retries).
  - `frontend/dist/assets/index-*.js` (`452.70 kB`) and `esm-*.js` (`458.40 kB`) are large initial JS bundles.
  - Per-request `db.user.findUnique` in `requireAuth` adds DB round-trips on every authenticated endpoint.

---

## 15. Testing Results (Executed During Audit & After Phase 2 Fixes)

| Check | Command | Before Phase 2 | After Phase 2 |
|---|---|---|---|
| **Frontend Unit/Component Tests** | `npm test --prefix frontend` | **PASS** — 68/68 files, 541/541 tests | **PASS** — 68/68 files, 541/541 tests |
| **Frontend Lint** | `npm run lint --prefix frontend` | **PASS** — 0 errors, 148 warnings | **PASS** — 0 errors, 148 warnings |
| **Frontend Production Build + PWA** | `npm run build --prefix frontend` | **PASS** — `index-*.js` 452.70 kB (`144.31 kB` gzip) | **PASS** — `index-*.js` 233.02 kB (`75.53 kB` gzip); 95 precache entries (`1709.33 KiB`) |
| **Backend Test Suite** | `npm test --prefix backend` | **PASS** — 40/40 test files | **PASS** — 40/40 test files (with updated `blockedEmails` + `optionalAuth` assertions) |
| **Prisma Client Generation** | `npm --prefix backend run prisma:generate` | — | **PASS** — Generated Prisma Client v6.12.0 |
| **Playwright UI Audits (13 suites)** | `npm run test:ui --prefix frontend` | **10/13** passed | **PASS — 13/13 suites passed** (`144/144` in `ui-audit.mjs`, `28/28` in `queue-refill-audit.mjs`, `73/73` in `native-audit.mjs`, `104/104` in `player-audit.mjs`) |
| **Theme & Now Playing Styles Audits** | `theme-audit.mjs` & `now-playing-styles-audit.mjs` | **PASS** — 69/69 & 72/72 | **PASS** — 69/69 & 72/72 |
| **Dependency Audit (Prod)** | `npm audit --omit=dev` | Backend: 5 (4 high, 1 low); Frontend: 2 (1 critical, 1 moderate) | **PASS — 0 vulnerabilities** in `frontend --omit=dev` and **0 vulnerabilities** in `backend` |

---

## 20. Phase 2 – Critical Fixes & Quality Improvements Log

### Fixed Issues
- **AUD-001 (Critical — Fixed):** Updated `frontend` lockfile via `npm audit fix --prefix frontend` (`cross-spawn` `7.0.6 -> 7.1.2`, `terser` `5.51.2 -> 5.51.4`, `tar` `7.5.23 -> 7.5.24`, `minimatch` `11.0.9 -> 11.0.12`). `npm audit --prefix frontend --omit=dev` now reports **0 vulnerabilities**.
- **AUD-002 (High — Fixed):** Updated `frontend/src/components/player/FullScreenPlayer.jsx` (`fs-stage-layout` changed to `flex-shrink-0 md:flex-1 justify-start md:my-auto md:justify-center` with tighter compact-height margins) so Video mode never overflows upward into the top bar at `360x640`. Both `runPlaywrightAudit.mjs` and `ui-audit.mjs` (`144/144`) now pass.
- **AUD-003 (High — Fixed):** Updated `backend` lockfile via `npm audit fix --prefix backend` (`prisma` `6.19.3 -> 6.12.0`, `nodemon` `3.1.14 -> 3.1.11`, `minimatch` `10.2.6 -> 11.0.12`) while keeping `prisma` available for Render's `npx prisma generate && npx prisma migrate deploy`. `npm audit --prefix backend` now reports **0 vulnerabilities**, and `prisma generate` succeeded.
- **AUD-005 (Medium — Fixed):** Removed the hardcoded `DEFAULT_BLOCKED_EMAILS` email from `backend/src/config/env.js`; blocked emails are now configured strictly via `BLOCKED_EMAILS`.
- **AUD-006 (Medium — Fixed):** Added `config.blockedEmails` enforcement to `optionalAuth` in `backend/src/middleware/auth.js` and added regression coverage in `backend/test/login-gate.test.js`.
- **AUD-007 (Medium — Fixed):** Added `manualChunks` in `frontend/vite.config.js` (`vendor-react`, `vendor-motion`, `vendor-dnd`, `vendor-icons`, `vendor-sentry`, `vendor-net`), reducing the main `index-*.js` entry chunk from `452.70 kB` (`144.31 kB` gzip) to `233.02 kB` (`75.53 kB` gzip) and `QueueContent-*.js` from `76.62 kB` to `30.84 kB`.
- **AUD-008 (Low — Fixed):** Updated `frontend/scripts/queue-refill-audit.mjs` query-param allowlist to include `langs`; `queue-refill-audit.mjs` now passes `28/28`.

### Files Changed
- `frontend/package-lock.json`
- `backend/package-lock.json`
- `backend/src/config/env.js`
- `backend/src/middleware/auth.js`
- `backend/test/login-gate.test.js`
- `frontend/src/components/player/FullScreenPlayer.jsx`
- `frontend/scripts/queue-refill-audit.mjs`
- `frontend/vite.config.js`
- `TAMILTUNE_PROJECT_AUDIT.md`

### Remaining Vulnerabilities & Issues
- **Frontend devDependencies (`npm audit --prefix frontend`):** 9 dev-only advisories remain (`css-what` via `@capacitor/assets`, `glob`/`minimatch` via `workbox-build`/`vite-plugin-pwa`, and `tar` — fixing `workbox-build` requires a breaking downgrade). Production runtime (`--omit=dev`) has **0** vulnerabilities.
- **Remaining Open Audit Items:**
  - `AUD-004` (Medium): Backend lyrics endpoint/provider for streamed songs (currently `FullScreenPlayer` only shows Lyrics if `song.lyrics` is present).
  - `AUD-009` (Low): 148 `oxlint` warnings (0 errors).
  - Real-device testing on a physical Android phone and live Neon Postgres migration execution (`DATABASE_URL` unset locally; covered in CI `.github/workflows/backend-postgres-test.yml`).

---

## 16. Deployment Readiness

- **Web (Vercel) & Backend (Render) & Android APK:** CI/CD pipelines (`.github/workflows/android-release.yml`, `vercel.json`, `render.yaml`) are in place and tested.
- **Readiness Verdict:** **Conditionally Ready (Needs Minor Fixes Before Broad Release)** — Core playback, auth, search, playlists, theming, and native Android controls are solid, but the `360x640` Video-mode pointer-interception bug and production dependency vulnerabilities should be resolved first.

---

## 17. Critical & Prioritized Issues

| Issue ID | Severity | Affected File / Component | Description | Recommended Solution |
|---|---|---|---|---|
| **AUD-001** | **Critical** | `frontend/package.json` (`cross-spawn`) | `npm audit --omit=dev` flags 1 critical (`cross-spawn` 7.0.0–7.1.0 command injection on Windows) and 1 moderate (`terser`) vulnerability. | Update/override `cross-spawn` and `terser` to patched versions and move build-only tools to `devDependencies` if appropriate. |
| **AUD-002** | **High** | `frontend/src/components/player/FullScreenPlayer.jsx`, `VideoSlot.jsx` | At `360x640` in Video mode, `#yt-player-iframe` renders at `y: -43.125` (outside top viewport) and intercepts pointer events on `button[aria-label="Close now playing"]` (failing `runPlaywrightAudit.mjs` and `ui-audit.mjs`). | Constrain the VideoSlot/FullScreenPlayer header z-index and top safe-area spacing on compact viewports (`max-height: 667px` / `360x640`) so the video box stays below the header (`y >= 56px`). |
| **AUD-003** | **High** | `backend/package.json` (`prisma` / `deepmerge-ts`, `effect`) | `prisma` CLI is in `dependencies` instead of `devDependencies`, introducing 4 high + 1 low `npm audit --omit=dev` vulnerabilities into production installs. | Move `prisma` to `devDependencies` (keeping `@prisma/client` in `dependencies`) and upgrade to patched versions. |
| **AUD-004** | **Medium** | `frontend/src/components/player/FullScreenPlayer.jsx`, `backend/src/services/music/` | Lyrics sheet UI exists (`open-lyrics`), but no backend endpoint or provider populates `song.lyrics`, leaving lyrics unavailable for streamed tracks. | Implement a lyrics lookup endpoint (or JioSaavn lyrics fetch) with caching, or hide/disable the unpopulated path cleanly. |
| **AUD-005** | **Medium** | `backend/src/config/env.js:52` | `DEFAULT_BLOCKED_EMAILS` hardcodes a personal email address in source code. | Remove the hardcoded email from source and manage blocked emails exclusively via `BLOCKED_EMAILS` environment variable. |
| **AUD-006** | **Medium** | `backend/src/middleware/auth.js:67-89` | `optionalAuth` does not enforce `config.blockedEmails` (unlike `requireAuth`). | Add the same `blockedEmails` check to `optionalAuth` for consistency when `REQUIRE_LOGIN=false`. |
| **AUD-007** | **Medium** | `frontend/vite.config.js` / bundle | Main chunks `index-*.js` (`452.70 kB`) and `esm-*.js` (`458.40 kB`) are large for mobile 3G/4G loads. | Split heavy vendor libraries (e.g., `framer-motion`, `@dnd-kit/*`, `lucide-react`) via `manualChunks` or lazy-load `FullScreenPlayer` modals. |
| **AUD-008** | **Low** | `frontend/scripts/queue-refill-audit.mjs` | 1/28 check fails because `langs` query param was added to radio requests without updating the audit allowlist. | Update the expected query parameter allowlist in `queue-refill-audit.mjs` to include `langs`. |
| **AUD-009** | **Low** | `frontend/` (`oxlint`) | 148 lint warnings remain (unused variables, `exhaustive-deps`, useless regex escapes). | Clean up lint warnings incrementally to keep CI signal sharp. |

---

## 18. Recommended Improvements

1. Fix the `360x640` Video-mode layout so the YouTube container never overlaps the Now Playing header.
2. Remediate `npm audit` vulnerabilities in both `frontend` and `backend`.
3. Add a lightweight short-TTL in-memory cache (e.g., 30s) or slim `select` in `requireAuth` to reduce Neon DB round-trips.
4. Implement chunk splitting in `vite.config.js` to shrink initial mobile JS payload.
5. Add backend lyrics retrieval if lyrics support is desired for streamed songs.

---

## 19. Prioritized Action Plan

1. **P0 (Immediate):** Fix `360x640` Video-mode header overlap (`AUD-002`) and re-run `runPlaywrightAudit.mjs` + `ui-audit.mjs`.
2. **P1 (Security):** Move `prisma` to `devDependencies` in `backend/package.json` (`AUD-003`) and patch `cross-spawn` / `terser` in `frontend` (`AUD-001`).
3. **P1 (Security Hygiene):** Remove hardcoded email from `DEFAULT_BLOCKED_EMAILS` (`AUD-005`) and align `optionalAuth` (`AUD-006`).
4. **P2 (QA):** Update `queue-refill-audit.mjs` (`AUD-008`) so `run-ui-audits.mjs` passes 13/13.
5. **P2 (Performance & UX):** Split large Vite vendor chunks (`AUD-007`) and wire backend lyrics support (`AUD-004`) if desired.
