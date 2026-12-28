# TamilTune AI Discovery — Phase 10 Final Staging Audit

**Worktree:** `F:\project\project-home-recs` (branch `staging/ai-discovery-ml`, commit `75b1d26`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Staging ML Service:** `https://tamiltunes-1.onrender.com`  
**Staging Database:** Neon `tamiltune-ai-staging` (`20261228000000_ai_discovery` applied)  
**Date:** 2026-12-28

---

## Executive Decision

**STAGING READINESS: PASS (APPROVED FOR STAGING)**  
**PRODUCTION READINESS: CONDITIONAL (Awaiting Explicit Production Approval & Remaining Items Below)**

Zero **Critical** or **High** blockers remain in the staging environment. All 7 authenticated staging E2E tests (Phase 9), ML unit/auth tests (`6/6`), backend discovery HTTP/fallback tests, frontend Vitest suite (`80` files / `619` tests), and desktop/mobile Playwright UI checks passed.

---

## 1. Frontend Audit (`/discover`)

- **Vitest Suite (`npm test --prefix frontend`):** **PASS** — `80` test files, `619` tests passed (`3.07 s`).
- **Playwright UI Audit (`vite preview` with mocked `/api/**` routes):** **PASS**
  - **Desktop (`1280x800`):** `overflow: false`, `pageErrors: []`, recommendation cards and explanations (`Similar composer: A. R. Rahman`, `Matches Romantic mood`) rendered cleanly.
    - Evidence: `C:\Users\deepa\.gemini\antigravity\brain\c1f7992a-e655-4370-b831-416ecec35d20\scratch\discover-desktop.png`
  - **Mobile (`390x844`):** `overflow: false`, `consoleErrors: []`, `pageErrors: []`, responsive 1-column card stack and bottom navigation bar intact.
    - Evidence: `C:\Users\deepa\.gemini\antigravity\brain\c1f7992a-e655-4370-b831-416ecec35d20\scratch\discover-mobile.png`
  - **States Verified:**
    - **Loading state:** `Analysing Tamil catalogue...` spinner verified (`loadingVisible: true`).
    - **Error state:** `role="alert"` banner displayed `"Server error"` on simulated HTTP `500` (`discover-error.png`).
    - **Preference controls:** `Personalisation: On` -> `Personalisation: Paused` toggle and `Clear history` button wired in `Discovery.jsx`.

---

## 2. ML Fallback & Resilience

- **Implementation (`backend/src/services/discovery/discoveryEngine.js`):**
  - `callPythonMlRecommend` uses `AbortController` with `ML_TIMEOUT_MS = 2500` and `X-Internal-Key`.
  - On non-2xx status, network failure, or timeout, `getPersonalizedRecommendations` automatically falls back to `rankInNode()` (`algorithmVersion: "node-hybrid-fallback-v1"`).
- **Verification:** `node backend/test/discovery.test.js` **PASS** (unreachable `ML_SERVICE_URL` cleanly returns `node-hybrid-fallback-v1` without failing the request). Shared staging services were not disrupted.

---

## 3. Recommendation Quality (`ml-service/app/recommender.py`)

- **Pytest (`.\.venv\Scripts\python.exe -m pytest -v`):** **PASS** — `6 passed, 0 failed` (`1.50 s`).
- **Ranking & Diversity:**
  - Combines TF-IDF (`ngram_range=(1, 2)`) cosine similarity (`0.50`), collaborative co-occurrence (`0.30`), log popularity (`0.20`), mood bonus (`0.22`), preference bonus (`0.15` composer / `0.15` singer), and skip penalty (`0.75`).
  - Diversity re-ranker caps primary artist density at `2` before deferring additional tracks.
  - Explanations clearly separate verified metadata (`Similar composer: ...`, `Artist you enjoy: ...`, `From ...`) from inferred signals (`Based on your listening history`, `Matches ... mood`).

---

## 4. Performance (Measured Staging Latencies — Phase 9)

| Endpoint | Status | Warm Latency | Notes |
|---|---|---|---|
| Backend `GET /api/health` | `200` | `283 ms` | `ready: true, db: "ready"` |
| ML `GET /health` | `200` | `269 ms` | Render Free cold start observed at `22.3–22.5 s` |
| `GET /api/discovery/home` | `200` | `595 ms` | `16` tracks, `hybrid-v1` |
| `GET /api/discovery/recommendations?limit=5` | `200` | `220 ms` | `5` tracks, `hybrid-v1` |
| `POST /api/discovery/feedback` | `201` | `391 ms` | Persisted in Neon staging |
| `PUT` / `GET /api/discovery/preferences` | `200` | `83 ms` / `80 ms` | Persisted in Neon staging |

---

## 5. Security

- **Authentication & Authorization:** `loginGate` + `requireAuth` enforce `401` on unauthenticated discovery requests; internal ML `/recommend` & `/evaluate` enforce `X-Internal-Key` (`401` when missing/invalid).
- **Cross-User Isolation:** Verified in Phase 9 between User A and User B (`distinctPrefs: true`, body `userId` spoof ignored in favor of `req.user.id`, `DELETE /history` scoped to caller).
- **Input Validation & Rate Limits:** `400` on invalid `feedbackType`, unsupported `mood`, and empty `assistant` message; `RateLimit-Limit: 300` per 15-min window active on `/api/*`.

---

## 6. Findings Classified by Severity

| Severity | Finding | Impact / Recommended Fix |
|---|---|---|
| **Critical** | None | — |
| **High** | None | — |
| **Medium** | **Feedback buttons not wired in `/discover` UI** (`Discovery.jsx`) | `discoveryApi.sendFeedback()` and `POST /api/discovery/feedback` work, but `TrackRow` only shows Queue (`+`) and Play buttons. Add Like / Skip / Hide buttons in a follow-up UI patch if user feedback from `/discover` is required before production launch. |
| **Medium** | **Render Free ML cold start (`~22.5 s`) exceeds `ML_TIMEOUT_MS` (`2500 ms`)** | Safe by design (first request falls back to `node-hybrid-fallback-v1` while ML wakes). Documented expected behavior on Free tier; an always-on instance or pre-warm ping eliminates this. |
| **Low** | **No UI editor for `preferredArtists` / `preferredGenres` / `preferredMoods` in `Discovery.jsx`** | Only `Personalisation: On/Paused` and `Clear history` are exposed in the UI; API already supports full preference editing. |
| **Low** | **`getHome()` error swallowed in `Discovery.jsx`** (`catch(() => {})`) | Surface a non-blocking alert if `/discovery/home` fails, matching the other tabs. |
| **Low** | **Local uncommitted changes not yet on `staging/ai-discovery-ml` HEAD** | Unrelated Search/Quota changes (`6` files) and `TAMILTUNE_AI_*.md` docs remain uncommitted in the local worktree. |

---

## 7. Recommended Next Steps (Awaiting Approval)

1. Decide whether to wire Like/Skip feedback buttons into `Discovery.jsx` `TrackRow` before production release.
2. When ready for production (separate explicit approval required):
   - Apply `20261228000000_ai_discovery` to production Neon (`?sslmode=require&connect_timeout=15&connection_limit=5`, without `channel_binding=require`).
   - Provision production ML service (`ML_SERVICE_URL` + `ML_INTERNAL_KEY`).
   - Merge approved AI Discovery changes to `master` and verify production Render & Vercel deployments.
