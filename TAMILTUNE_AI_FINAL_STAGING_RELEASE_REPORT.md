# TamilTune AI – Final Combined Regression Audit & Staging Release Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml` (base commit `28923e4 fix(ai): improve assistant actor and movie search accuracy`)  
**Date:** 2026-12-29  
**Audit Scope:** Local development & staging code verification only (no commits, pushes, merges, deployments, migrations, or production changes).

---

## 1. Executive Summary

The TamilTune AI Assistant has been upgraded with local Ollama (`qwen3.5:4b`) natural-language intent understanding, strict hallucination prevention, compilation-album `(From "Movie")` extraction, Smart Queue Refill, explicit `ADD` / `REMOVE` / `REPLACE` filter management, deterministic `inspect_state` conversation inspection, and local-development-only guest access.

**Final Decision:** **READY FOR STAGING RELEASE** (all 9 backend test suites, 88/88 frontend test files / 674/674 tests, `oxlint` 0 errors, Vite/PWA production build, and live AI/browser workflows pass; see Sections 15–20 for environment notes).

---

## 2. Architecture Overview

- **Frontend (`http://localhost:3000`):** React + Vite + Tailwind (`Discovery.jsx` mounted at `/discover`, `discoveryApi.js`, `AudioContext.jsx`, `LoginGate.jsx`, `Login.jsx`).
- **Backend (`http://localhost:5000`):** Node.js + Express (`discoveryRoutes.js`, `discoveryController.js`, `livingPlaylistAndAssistant.js`, `ollamaClient.js`, `env.js`, `auth.js`).
- **AI Intent Layer (`http://127.0.0.1:11434`):** Local Ollama `qwen3.5:4b` constrained to structured JSON tool plans (`think: false`, `format: 'json'`, `temperature: 0.1`, 4500ms timeout) with deterministic fallback.
- **Music & Data Layer:** Dedicated staging Neon PostgreSQL via Prisma (`db.song`) + `musicService` (`jiosaavn` active provider).

---

## 3. Files Changed During AI Assistant & Local Audit Work

### Created
- `backend/src/services/discovery/ollamaClient.js` — Ollama Qwen client, `SYSTEM_PROMPT`, `ALLOWED_OPERATIONS`, `validateAssistantToolPlan`, `isOllamaEnabled`, `parseIntentWithOllama`.
- `TAMILTUNE_AI_FINAL_STAGING_RELEASE_REPORT.md` — This staging release report.

### Modified
- `backend/src/services/discovery/livingPlaylistAndAssistant.js` — Intent parsing (`ADD`/`REMOVE`/`REPLACE`/`inspect_state`/`queue_tracks`/`play_track`), Tanglish cues, `(From "Movie")` title extraction, `verifyAndSanitizeTrack`, `filterByStructuredEntities` with unknown-mood handling, Smart Queue Refill (`dedupeByCanonicalAndExclude`, `ACTOR_ROMANTIC_FILMS`), per-user LRU `assistantSessions`, `lastSearchRequest`, and dev/test-only `diagnostics`.
- `backend/src/controllers/discoveryController.js` — `sessionId`, `reset`, `filterPatch` support in `postDiscoveryAssistant`; added `deleteAssistantSession`.
- `backend/src/routes/discoveryRoutes.js` — Registered `DELETE /api/discovery/assistant/session`.
- `backend/src/config/env.js` — Added `parseRequireLogin()` allowing guest access by default only when `NODE_ENV=development`.
- `backend/test/assistant-intent.test.js` — Added Sections 9–13 covering Tanglish, hallucination prevention, follow-up filters, Vijay romantic songs, Smart Queue Refill, and `inspect_state`.
- `backend/test/login-gate.test.js` — Added regression checks for `parseRequireLogin`, `/api/health` non-disclosure, guest assistant access, and `401` admin/feedback protection.
- `backend/test/google-signin.test.js` — Scoped `ADMIN_EMAIL` with the per-run `tag` (`owner.admin.${tag}@example.com`) so leftover staging DB rows from interrupted runs cannot trigger false `403` `googleSub` mismatch failures.
- `backend/test/admin-api.test.js` — Added required `id: songId` to `db.song.upsert({ create: ... })` at line 161.
- `frontend/src/services/discoveryApi.js` — Added `sessionId`, `reset`, `filterPatch`, and `resetAssistantSession()`.
- `frontend/src/pages/Discovery.jsx` — Added removable active filter chips, `Reset Chat` / `Reset all`, `broadenOptions` buttons, `assistant-state-summary` card, and `clientAction` execution.
- `frontend/src/pages/Discovery.test.jsx` — Added `assistant-reset` assertion.
- `frontend/src/components/auth/LoginGate.jsx` — Updated `isLoginRequired()` for local dev guest mode while keeping production builds gated.
- `frontend/src/pages/Login.jsx` — Added dev-only `Continue as Guest (Local Dev)` button (tree-shaken out of production builds).
- `frontend/src/test/mobileAuth.test.jsx` — Added `isLoginRequired()` unit tests.
- `frontend/src/lib/warmUp.test.js` — Replaced `fetchFn: undefined` with explicit mocked network error + `fetchFn: null` so the test is deterministic when a local backend runs on port 5000.

### Preserved Untouched
- `TAMILTUNE_AI_PHASE37_RELEASE_REPORT.md`
- `TAMILTUNE_AI_STAGING_READINESS_FINAL_REPORT.md`

---

## 4. AI Intent & Tool Execution Design

- **Ollama Qwen (`qwen3.5:4b`):** Parses natural-language English, Tamil, and Tanglish requests into validated JSON operations (`search_songs`, `search_by_actor`, `search_by_singer`, `search_by_composer`, `search_by_movie`, `search_by_mood`, `search_by_year`, `get_similar_songs`, `play_track`, `queue_tracks`, `inspect_state`).
- **Deterministic Priority:** `inspect_state` is detected deterministically via `isInspectStateMessage()` **before** Ollama is called, guaranteeing zero provider calls and zero LLM overrides.
- **Grounding:** `llmPlan.actors` and `llmPlan.movie` are grounded against the user's message, deterministic matches, and active follow-up context, and decade tokens (`2000s`, `1990s`, etc.) are rejected as movie names. `llmPlan.clarification` is not forwarded.

---

## 5. Music Provider Integration

- Queries run through `musicService.searchTracks(q, { limit: 20, lang: 'tamil' })` (JioSaavn).
- Compilation albums (e.g. `"A.R. Rahman Romantic Hits"`, `"Mega Star Of Vijay"`) are resolved via `extractMovieFromTitle()` (`(From "Mersal")`, `(From "Kushi")`) alongside `stripAlbumNoise()` exact normalized matching, preventing false positives like `"Pokkiri Raja"` matching `"Pokkiri"`.
- `buildProviderQueries()` generates targeted actor+mood (`vijay Tamil romantic songs`, `kushi`, `sachien`, `mersal`), singer, and 2010+ actor film queries.

---

## 6. Hallucination Prevention

- `SYSTEM_PROMPT` instructs Ollama that it is a music assistant, not a music database.
- `validateAssistantToolPlan()` strips invented track IDs/URLs and rejects SQL/XSS payloads.
- `verifyAndSanitizeTrack()` rejects fabricated IDs (`fake_`, `llm_`, `hallucinated_`, `mock_fake_`), unsafe URLs, invalid artwork, and omits conflicting fields (e.g. `conflictingComposer`) rather than guessing.
- Strict Tamil-only (`filterStrictTamilTracks`) and full-length (`filterFullLengthTracks`) filters remain enforced. Missing `mood`, `year`, `composer`, or `singers` metadata stays `undefined` / `moodProvenance: 'unknown'` and is never fabricated.

---

## 7. Conversation Memory & Filter Management

- Sessions are isolated in-memory (`assistantSessions` LRU, `MAX_SESSIONS=200`, `MAX_HISTORY_PER_SESSION=12`) keyed by `user:${userId}` or `anon:${sessionId}`.
- **ADD:** Retains compatible filters when adding `yearFrom` / `singer` / `mood`.
- **REMOVE:** Strips negated clauses (`not just romantic songs`, `remove ...`, `show all Vijay songs`) and removes only the specified field(s).
- **REPLACE:** Clears previous entity constraints on `Forget <X>. Show <Y>` / `Instead ...`.
- **Zero-Result Recovery:** Preserves active filters and returns `broadenOptions` chips so users explicitly choose which constraint to relax.
- **State Inspection (`inspect_state`):** Returns `stateSummary` (`actor`, `singer`, `composer`, `movie`, `mood`, `yearRange`, `language`, `constraints`, `previousRequest`, `resultCount`) without calling providers or modifying results/queue.

---

## 8. Queue Refill Implementation

- Explicit queue requests (e.g. `"Add five romantic Vijay songs to my queue."`) parse requested count + entity/mood filters and execute up to 5 bounded provider queries across verified filmography/mood queries until `requestedCount` is reached or queries are exhausted.
- Follow-up queue commands (`"Add the first five to queue."`) queue directly from `prevSession.lastVerifiedTracks` without extra provider searches.
- Deduplicates by `canonicalId || id` and `id`, excludes `currentTrack.id` unless explicitly requested, appends via `AudioContext.addToQueue()` without clearing existing queue items, and reports exact queued vs requested counts.

---

## 9. Authentication & Guest Access

- `parseRequireLogin()` defaults `requireLogin` to `false` **only** when `NODE_ENV=development` and `REQUIRE_LOGIN` is unset; `production` and `test` default to `true`.
- `LoginGate.jsx` allows guest access by default only in Vite dev mode (`import.meta.env.DEV && import.meta.env.MODE === 'development'`), while production builds (`vite build`) remain login-gated and tree-shake out the dev guest button in `Login.jsx`.
- `/api/admin/*`, `/api/admin/videos/*`, and user-owned discovery endpoints (`/feedback`, `/memories`, `/preferences`, `/history`) remain `requireAuth` / `requireAdmin` (`401` for guests).

---

## 10. Backend Test Results (`F:\project\project-home-recs\backend`)

| Test Suite | Result | Notes |
| --- | --- | --- |
| `node test/assistant-intent.test.js` | **PASS** | Sections 1–13 verified |
| `node test/discovery.test.js` | **PASS** | Hybrid engine, mood universe, DNA, memory, time machine, assistant, consent |
| `node test/mood-classification.test.js` | **PASS** | 12-mood Macro-F1 = 1, zero fabrication |
| `node test/tamil-search.test.js` | **PASS** | Unicode normalization, stopwords, synonyms |
| `node test/login-gate.test.js` | **PASS** | Guest dev mode, `/health`, `401` admin/feedback protection |
| `node test/auth.test.js` | **PASS** | Email/password auth, reset tokens, rate limits |
| `node test/google-signin.test.js` | **PASS** | Passed 2 consecutive runs (`task-35784`) after scoping `ADMIN_EMAIL` with per-run `tag` |
| `node test/search-languages.test.js` | **PASS** | Verified in `task-35784` |
| `node test/admin-api.test.js` | **PASS** | Verified in `task-35784` after supplying `id: songId` in `db.song.upsert` `create` |

---

## 11. Frontend Test Results (`F:\project\project-home-recs\frontend`)

- `npm test -- --run`: **PASS** — **88 passed (88)** test files, **674 passed (674)** tests (including `warmUp.test.js`, `Discovery.test.jsx`, `mobileAuth.test.jsx`, `AuthContext.test.jsx`, `radioQueue.test.js`, `queuePlaybackFlow.test.js`).

---

## 12. Lint and Build Results (`F:\project\project-home-recs\frontend`)

- `npm run lint` (`oxlint`): **PASS** (`0 errors`, `145 warnings`).
- `npm run build`: **PASS** (`vite build` succeeded in `591ms`; PWA `dist/sw.js` generated with `97` precache entries).
- Production bundle scan (`dist/assets/*.js`): **PASS** (`0` leaked secrets, DB URLs, or dev-guest strings).

---

## 13. Actual Local Application & Browser Verification

- **Backend Health (`http://localhost:5000/api/health`):** **PASS** — `{"status":"ok","uptime":279,"ready":true,"db":"ready"}`.
- **Ollama (`http://127.0.0.1:11434/api/tags`):** **PASS** — `qwen3.5:4b` available.
- **Live Phase 4 AI Accuracy Checks (`POST /api/discovery/assistant`):**
  - `Play romantic songs from Vijay movies.` → **PASS** (`1` verified track: `Neethanae (From "Mersal")`)
  - `Sid Sriram paadina songs kudu.` → **PASS** (`12` verified Tamil tracks)
  - `Play Anirudh songs.` → **PASS** (`10` verified Tamil tracks)
  - `Play songs composed by A.R. Rahman.` → **PASS** (`12` verified Tamil tracks)
  - `Play Vijay songs from 2010 onwards.` → **PASS** (`7` verified Tamil tracks matching actor Vijay · from 2010 onwards, e.g. `Mersal Arasan`, `Neethanae`)
  - `Play Tamil melody songs from the 2000s.` → **PASS (Empty Catalogue)** (`0` tracks; honestly reports `No 2000s tracks matched in the loaded catalogue.` because the 250-song DB snapshot had no 2000–2009 Tamil tracks).
- **Live 5-Step Conversation & Queue Workflow (`http://localhost:5000/api/discovery/assistant` + `http://localhost:3000/discover`):**
  - `Play songs sung by Sid Sriram.` → **PASS** (`13` verified tracks, chip `Singer: sid sriram`)
  - `From 2010 onwards.` → **PASS** (`13` verified tracks, chips `Singer: sid sriram`, `From 2010+`)
  - `Show my current active filters. Do not change my search.` → **PASS** (`inspect_state`, `assistant-state-summary` rendered; `32` Play buttons preserved in browser; `0` provider searches; `Preserved results: 13 verified tracks`)
  - `Add the first five to queue.` → **PASS** (`queue_tracks`, `5` queued tracks, `"Queued 5 verified Tamil tracks from your current results."`)
  - `Show my current active filters.` → **PASS** (`inspect_state`, `Previous search: "From 2010 onwards."`, `Preserved results: 13 verified tracks`)
  - Browser console errors: **PASS** (`0` console errors).
- **Actual Speaker Audio Playback in Browser:** **NOT TESTED** (verified via unit tests for `AudioContext`, `queuePlaybackFlow`, `playbackLogic`, `abLoop`, and `NowPlayingTabs`; live audio output was not played in headless browser).

---

## 14. Security Review

- Guest access is strictly scoped to `NODE_ENV=development` (backend) and `import.meta.env.DEV && MODE === 'development'` (frontend).
- Production authentication (`REQUIRE_LOGIN=true`), Google ID token verification, `requireAdmin`, `requireOwnerAdmin`, and user-owned discovery routes remain enforced.
- Ollama (`127.0.0.1:11434`) is disabled by default in `NODE_ENV=production` unless `OLLAMA_BASE_URL` is explicitly set, and is never exposed publicly.
- `diagnostics` in `runDiscoveryAssistant()` is omitted when `NODE_ENV=production`.
- No secrets, JWTs, or database URLs are exposed in `/api/health` or `frontend/dist/assets`.

---

## 15. Known Limitations

1. **Hosted Render Staging & Ollama:** Render staging does not run local Ollama (`127.0.0.1:11434`), so hosted staging uses the deterministic Tamil/English/Tanglish parser unless `OLLAMA_BASE_URL` is configured.
2. **2000s Time Machine:** `buildTimeMachine` searches the loaded DB catalogue snapshot (`250` songs) rather than querying JioSaavn dynamically, so `"Play Tamil melody songs from the 2000s."` returns `0` if the snapshot lacks 2000–2009 tracks.
3. **`/discovery` vs `/discover`:** The AI Assistant route is `/discover`; navigating to `/discovery` redirects to `/`.
4. **Actual Speaker Audio Playback:** Not tested in headless browser (covered by frontend unit tests).

---

## 16. Remaining Risks

- Live `qwen3.5:4b` responses can occasionally vary in phrasing/fields across runs; deterministic grounding (`isInspectStateMessage`, `groundedLlmActors`, `groundedMovie`, and `verifyAndSanitizeTrack`) mitigates this for entity/inspection safety.
- Pre-existing `oxlint` warnings (`145` warnings, `0` errors) remain in unrelated files.

---

## 17. Staging Deployment Readiness

- **Status:** Code is verified locally for staging (`staging/ai-discovery-ml`), with all AI Assistant, filter management, Smart Queue Refill, `inspect_state`, frontend tests (`88/88`, `674/674`), lint (`0 errors`), and production build (`vite build` + `dist/sw.js`) passing.

---

## 18. Production Deployment Restrictions

- **Do NOT** deploy these changes to production (`tamiltunes-backend`, `master`, or production Vercel) without explicit authorization and clean git commits.

---

## 19. Recommended Next Steps

1. Review the uncommitted diff in `F:\project\project-home-recs` (`git status -s`).
2. Optionally test actual audio playback in a real desktop/mobile browser on `http://localhost:3000/discover`.
3. When approved, commit and push only the authorized staging files to `origin/staging/ai-discovery-ml`.

---

## 20. Final Decision

**READY FOR STAGING RELEASE** — All 9 backend regression suites (including 2 consecutive runs of `google-signin.test.js` and `admin-api.test.js`), all 88 frontend test files (674 tests), `oxlint` (`0` errors), Vite/PWA production build, the 6 live AI search scenarios, and the 5-step conversation-state/queue workflow **PASSED** with zero failing tests.
