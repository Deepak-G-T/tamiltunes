# TamilTune AI Discovery — Phase 21 Readiness Remediation Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Summary of Implemented Fixes

| # | Item | File Modified | Change Implemented | Status |
|---|---|---|---|---|
| 1 | `getPreviewRegex()` for Vercel Preview URLs | `backend/src/app.js` | Updated `getPreviewRegex(slug)` to `new RegExp(\`^https:\\/\\/(?:in-five-11|frontend)(?:-[a-zA-Z0-9_-]+)?-${escapedSlug}\\.vercel\\.app$\`)` so both `in-five-11-*` and `frontend-*` Preview origins are accepted without manual `CORS_ORIGIN` updates. | **Fixed & Verified** |
| 2 | CORS origin regression tests | `backend/test/cors-native.test.js` | Added assertions for 3 accepted Vercel Preview origins (`in-five-11-abc123-deepak-a820.vercel.app`, `frontend-rfwd3w0rs-deepak-a820.vercel.app`, `frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app`) and 4 rejected origins (`evil-app-deepak-a820.vercel.app`, `frontend-rfwd3w0rs-otherteam.vercel.app`, `https://frontend-rfwd3w0rs-deepak-a820.vercel.app.evil.com`, `http://frontend-rfwd3w0rs-deepak-a820.vercel.app`). | **Fixed & Verified** |
| 3 | Include `discovery.test.js` in `npm test` | `backend/package.json` | Appended `&& node test/discovery.test.js` to `"scripts.test"` so AI Discovery regressions run automatically on every full backend test run. | **Fixed & Verified** |

---

## 2. Verification & Test Results

All checks were executed locally in `F:\project\project-home-recs` after the final code edit:

| Suite | Command | Result | Details |
|---|---|---|---|
| **Backend Full Suite** | `npm test --prefix F:\project\project-home-recs\backend` | **PASS** | Exit code `0` (`2m 20s`, in-memory fallback store); includes `test/cors-native.test.js`, `test/health-no-db.test.js`, and `test/discovery.test.js`. |
| **Python ML Suite** | `.\.venv\Scripts\python.exe -m pytest -v` (in `ml-service`) | **PASS** | `9 passed, 0 failed` (`1.84 s`). |
| **Frontend Vitest + Lint + Build** | `npm test`, `npm run lint`, `npm run build` (in `frontend`) | **PASS** | Exit code `0`; `80` Vitest test files passed, `oxlint` `0` errors, `vite build` succeeded in `942 ms` (PWA precache `97` entries, `1859.15 KiB`). |
| **Playwright Desktop & Mobile UI Audit** | `node phase11_audit_ui.mjs` | **PASS** | Desktop (`1280x800`): `homeRetryRecovered: true`, `feedbackCalls: 2` (`like`, `skip`), `savedPrefs` verified, `overflow: false`, `pageErrors: []`. Mobile (`390x844`): `overflow: false`, `pageErrors: []`. |

---

## 3. Architecture & Operational Reviews (Items 4–8)

### 4. `TrackFeature` Enrichment (Safe Approach)
- **Current State:** `track_features` (`mood`, `tempo`, `energy`, `valence`, `era`, `tags`) currently has `0` populated rows in staging/dev; `discoveryEngine.js` infers mood/energy/tempo heuristics at request time from track metadata.
- **Recommended Safe Approach:**
  - Do **not** run synchronous external enrichment calls inside `/api/discovery/*` request paths.
  - Populate `TrackFeature` asynchronously via:
    1. A non-blocking post-import/post-ingest hook when new songs are persisted to PostgreSQL, deriving initial deterministic baseline features using the existing `moodUniverse.js` heuristic classifier (`tempo`, `energy`, `mood` tags, `era`).
    2. An idempotent offline batch backfill script (`upsert` keyed by `trackId`) that enriches existing catalog rows in small batches (`100–200` rows) without locking tables or altering existing `Song` records.

### 5. iTunes Fallback Tamil Filtering
- **Current State:** `backend/src/services/music/itunesProvider.js` (`searchItunesFallback`) appends `tamil` to search terms when `normLang === 'tamil' || normLang === 'all'`, runs `detectLanguage(song)` on returned items, and drops confirmed non-Tamil items via `shouldDropLanguage`. However, items with missing language metadata remain classified as `unknown`.
- **Recommended Safe Approach:**
  - Preserve `unknown` handling during general fallback search so legitimate Tamil tracks lacking explicit language tags are not silently discarded.
  - For Tamil-only AI Discovery mood/recommendation pools when `MUSIC_PROVIDER=jiosaavn`, apply `classifyTamilTrack` / `detectLanguage === 'tamil'` filtering to `itunesProvider` fallback candidates, or rank `tamil`-confirmed tracks strictly ahead of `unknown` tracks and surface a transparent pool-coverage notice when Tamil-confirmed matches are sparse.

### 6. `recommendation_logs` and `mood_sessions` Retention
- **Current State:** Every `/api/discovery/recommendations` and `/api/discovery/mood-session` call inserts rows into `recommendation_logs` and `mood_sessions` with composite `(user_id, created_at DESC)` indexes, with no automated pruning job.
- **Recommended Safe Approach:**
  - Add a scheduled maintenance job (e.g., daily off-peak cron or Render scheduled task) that deletes `recommendation_logs` and expired `mood_sessions` older than **90 days** in bounded batches (`DELETE ... WHERE created_at < NOW() - INTERVAL '90 days' LIMIT 5000`) to avoid long table locks and keep Neon storage bounded.
  - Keep aggregated user taste signals (`UserMusicPreference`, `DiscoveryFeedback`, `PlayEvent` summaries) intact so long-term personalization is unaffected.

### 7. ML Cold-Start Fallback Improvements
- **Current State:** Render Free tier `ml-service` cold starts take `~22.5 s`, exceeding `ML_TIMEOUT_MS = 2500`, causing the first request after 15 minutes of inactivity to fall back to `node-hybrid-fallback-v3`.
- **Recommended Safe Approach:**
  - Keep `ML_TIMEOUT_MS = 2500` with `AbortController` so user-facing latency stays responsive.
  - For staging/production SLAs, either configure an external lightweight `/health` keep-warm ping (every 10–14 minutes) or upgrade `ml-service` to an always-on Render instance once approved.
  - Maintain feature parity between `node-hybrid-fallback-v3` and Python `hybrid-v3` (shared mood profiles, Tamil filtering, skip/repetition penalties, and learned composer/artist weights) so fallback responses remain consistent during ML wake-ups.

### 8. CTR and Skip Telemetry Requirements
- **Current State:** `hybrid-v3` vs `hybrid-v2` quality gains (`precisionAtK`, `ndcgAtK`) are measured on controlled benchmarks; live user CTR and skip-rate telemetry are not yet aggregated across production traffic.
- **Recommended Telemetry Plan:**
  - Join `RecommendationLog` (`algorithmVersion`, `trackId`, `mood`, `position`, `createdAt`) with `DiscoveryFeedback` (`like`, `replay`, `skip`, `hide`) and `PlayEvent` (`completionRatio`, `skippedEarly`) within a 24-hour attribution window.
  - Track per-`algorithmVersion` KPIs:
    - **CTR / Accept Rate:** `(plays + likes) / impressions`
    - **Early Skip Rate:** `skips_under_30s / plays`
    - **Mood Diversity:** unique artists/composers per session
  - Gate any future `hybrid-v4` rollout behind side-by-side `algorithmVersion` comparison on these live telemetry metrics.

---

## 4. Safety & Scope Confirmation

- No database migrations were executed.
- Production repo (`F:\project\project`), production Neon, production Render, and `master` remain untouched.
- No files were committed, pushed, or deployed.
