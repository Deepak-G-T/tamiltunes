# TamilTune AI Discovery — Phase 20 Production Readiness Audit

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml` (local `HEAD`: `d76763d`, plus uncommitted Phase 15–19 AI Discovery improvements)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28

---

## Executive Readiness Decision

- **Code & Architecture Readiness:** **READY FOR STAGING COMMIT/DEPLOY** (all test suites, lint, production build, and Playwright audits pass).
- **Production Deployment Readiness:** **CONDITIONAL — 0 Critical, 1 High, 4 Medium, 3 Low Findings** to resolve before merging/deploying to production.

---

## 1. Test & Verification Summary (Latest Runs)

| Suite | Result | Details |
|---|---|---|
| Python ML Pytest (`.\.venv\Scripts\python.exe -m pytest -v`) | **PASS** | `9 passed, 0 failed` (`1.68 s`) |
| Backend Discovery Tests (`node backend/test/discovery.test.js`) | **PASS** | Hybrid `node-hybrid-fallback-v3`, 12 moods, Tamil/non-Tamil/unknown filtering, personalization, duplicate suppression, session refresh, `401` auth, `400` validation |
| Full Backend Suite (`npm test --prefix backend`) | **PASS** | Exit code `0` (`2m 16s`, local in-memory store fallback) |
| Frontend Vitest (`npm test --prefix frontend`) | **PASS** | `80` test files, `620` tests passed (`3.02 s`) |
| Frontend Lint & Production Build (`oxlint` + `vite build`) | **PASS** | `0` lint errors; build `734 ms` (PWA `97` precache entries) |
| Playwright Desktop (`1280x800`) & Mobile (`390x844`) | **PASS** | `overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2`, `savedPrefs` verified |

---

## 2. Audit Across All 7 Areas

1. **ML Engine (`hybrid-v3`):** All 12 moods, learned composer/artist/genre weights, repetition fatigue, Like/Skip/Refresh, and cold-start users verified (`9/9` pytest). *Limitation:* Live user click-through data is not yet collected; evaluation metrics (`precisionAtK: 0.6667`, `ndcgAtK: 1.0` vs `hybrid-v2` `0.0`) are from controlled benchmarks.
2. **User Privacy & Isolation:** All `UserMusicPreference`, `DiscoveryFeedback`, `ListeningHistory`, `PlayEvent`, and `MoodSession` queries are strictly scoped to `req.user.id` (`401` when unauthenticated), gated by `personalizationConsent !== false`, and `DELETE /api/discovery/history` clears only the caller's signals.
3. **Backend (`/api/discovery/*`):** `loginGate` + `requireAuth` + `apiLimiter` (`300 req/15m`) active; `400` validation on `/feedback`, `/mood-session`, `/assistant`; `loadCatalogAndUserContext` bounds DB queries (`take: 150–300`) and caches provider searches (`180 s` TTL).
4. **ML Service (`ml-service`):** `X-Internal-Key` enforced (`401` on missing/wrong key), `ML_TIMEOUT_MS = 2500` with `AbortController` falls back cleanly to `node-hybrid-fallback-v3` on timeout, non-2xx, or malformed JSON.
5. **Frontend (`/discover`):** Charcoal + `#e11d48` theme preserved; Like/Skip duplicate-submission guard, AI Taste Preferences editor, Refresh Mix, `getHome()` Retry banner, loading/empty/error states, and desktop/mobile responsiveness verified.
6. **Database (Prisma):** 6 additive models (`UserMusicPreference`, `TrackFeature`, `TrackRelationship`, `RecommendationLog`, `DiscoveryFeedback`, `MoodSession`) with composite `(user_id, created_at DESC)` indexes; `20261228000000_ai_discovery` already applied on Neon staging (`tamiltune-ai-staging`), **not yet** on production Neon.
7. **Deployment Readiness:** Staging Render + Vercel Preview env vars (`VITE_API_BASE_URL`, `VITE_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_IDS`, `ML_SERVICE_URL`, `ML_INTERNAL_KEY`) diagnosed in Phases 12–14.

---

## 3. Findings Classified by Severity & Exact Recommended Fixes

| Severity | Area | Finding | Exact Recommended Fix |
|---|---|---|---|
| **High** | **Deployment / CORS** | `getPreviewRegex()` in `backend/src/app.js:67` only matches `in-five-11-...` Vercel URLs, not `frontend-...-<teamSlug>.vercel.app`, causing browser `Network Error` on Preview deploys unless every Preview hash is manually added to `CORS_ORIGIN`. | Update `getPreviewRegex` in `backend/src/app.js:67` to allow `(?:in-five-11\|frontend)` (and/or add the staging Preview origin to `CORS_ORIGIN` in Render staging). |
| **Medium** | **Deployment / DB** | Production Neon does **not** yet have migration `20261228000000_ai_discovery`, and Render `DATABASE_URL` must omit `channel_binding=require` and include `?sslmode=require&connect_timeout=15&connection_limit=5` to avoid `P1001`. | Verify production `DATABASE_URL` query params match `render.yaml` before deploying `20261228000000_ai_discovery` to production. |
| **Medium** | **ML Service / Latency** | Render Free tier cold start on `ml-service` takes `~22.5 s`, exceeding `ML_TIMEOUT_MS = 2500`, so the first request after 15 minutes of inactivity falls back to `node-hybrid-fallback-v3`. | Acceptable on Free tier by design; for production SLA, keep `ml-service` warm (e.g., `/health` monitor) or upgrade to an always-on instance when approved. |
| **Medium** | **Backend / Catalog** | `TrackFeature` (`mood`, `tempo`, `energy`) has `0` populated rows in staging/dev (`105/105` live tracks lacked explicit audio features), and iTunes fallback can still return untagged (`unknown` language) non-Tamil tracks on sparse queries. | Add a background job or import enrichment to populate `TrackFeature` rows, and optionally filter `itunesProvider` results by Tamil metadata when `MUSIC_PROVIDER=jiosaavn`. |
| **Medium** | **Git / Release Hygiene** | Phase 15–19 changes (`9` tracked + `2` test files) are currently uncommitted in `staging/ai-discovery-ml`, alongside `6` unrelated Search/Quota files and `32` `TAMILTUNE_AI_*.md` docs. | Stage and commit only the approved AI Discovery files on `staging/ai-discovery-ml` first (excluding the `6` Search/Quota files) before deploying staging/production. |
| **Low** | **Backend / Testing** | `node test/discovery.test.js` is not yet included in `backend/package.json`'s `"test"` script. | Append `&& node test/discovery.test.js` to `"test"` in `backend/package.json`. |
| **Low** | **Database / Growth** | `recommendation_logs` and `mood_sessions` grow on every `/recommendations` and `/mood-session` call with no retention cleanup job yet. | Add a scheduled cleanup (e.g., prune `recommendation_logs` older than 90 days) once production traffic scales. |
| **Low** | **Evaluation** | `hybrid-v3` vs `hybrid-v2` improvements are measured on controlled benchmarks; real-user CTR/skip-rate A/B telemetry is not yet evaluated on live production traffic. | Track `DiscoveryFeedback` acceptance vs skip rate per `algorithmVersion` (`RecommendationLog`) after staging/production rollout. |
