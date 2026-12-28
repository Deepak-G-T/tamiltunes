# TamilTune AI Discovery — Phase 16 Advanced Mood Intelligence Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28

---

## 1. Improvements Implemented

1. **Richer Mood Profiles (`backend/src/services/discovery/moodUniverse.js`, `ml-service/app/recommender.py`):**
   - Expanded all 12 mood profiles (`heartbreak`, `love`, `romantic`, `rainy-night`, `peaceful-morning`, `motivation`, `travel`, `celebration`, `relaxation`, `loneliness`, `nostalgia`, `late-night`) with `antiKeywords`, `composers`, `singers`, `maxYear` (for `nostalgia`), `energy`, and `tempoRange`.
2. **Intelligent Duplicate Suppression (`canonicalTrackKey`, `deduplicateMoodCatalog`, `_canonical_key`):**
   - Collapses duplicate song variants across albums/compilations (stripping `(From "...")`, `Remix`, `Unplugged`, `Live`, `Lofi`, etc.) before ranking in both Node (`discoveryEngine.js`) and Python (`recommender.py`).
3. **Combined Mood + Preferences + Feedback (`hybrid-v2` / `node-hybrid-fallback-v2`):**
   - Combines mood relevance (`0.55` in ML / `0.58` in Node), `likedIds` boost (`+0.12`), `preferredArtists` / `preferredComposers` (`+0.14`–`+0.15`), stronger `skippedIds` suppression (`-0.85`), and session `excludeIds` refresh penalty (`-0.45`).
4. **Session-Aware Recommendation Refresh (`frontend/src/pages/Discovery.jsx`, `frontend/src/services/discoveryApi.js`, `backend/src/controllers/discoveryController.js`):**
   - Added **Refresh Mix** button (`data-testid="refresh-mood-mix"`) in Mood Universe passing currently shown `excludeIds` to `POST /api/discovery/mood-session` so repeated refreshes rotate in fresh tracks.
5. **Improved Explanations & Transparent Missing-Metadata Fallback:**
   - Combines mood + preference reasons (e.g. `"Matches Rainy Night mood · Artist: Shreya Ghoshal"`, `"Matches Nostalgia mood (1994 classic)"`) and falls back transparently (`"Popular Tamil discovery (limited mood metadata)"` / `"Recommended Tamil discovery (limited mood metadata)"`) when metadata is absent.

---

## 2. Measured `hybrid-v2` vs `hybrid-v1` / Popularity Baseline (`k=3`, 12 Moods, 24-Track Untagged Catalog)

Evaluated across all 12 moods on a 24-track multi-mood Tamil catalog *without* explicit `track.mood` labels (the exact condition where `hybrid-v1` previously fell back to popularity order):

| Metric | `hybrid-v2` (Phase 16) | `hybrid-v1` / Popularity Baseline |
|---|---|---|
| `precisionAtK` (`k=3`) | **`0.6667`** (max for 2 relevant/mood) | `0.0833` |
| `recallAtK` (`k=3`) | **`1.0000`** | `0.1250` |
| `ndcgAtK` (`k=3`) | **`0.9745`** | `0.1089` |
| `coverage` | **`1.0000`** | `0.1250` |
| `diversity` | **`0.5833`** | `0.0833` |

---

## 3. Test Results

| Suite | Result | Details |
|---|---|---|
| Python ML Pytest (`.\.venv\Scripts\python.exe -m pytest -v`) | **PASS** | `8 passed, 0 failed` (`2.49 s`), including 12-mood distinctness, duplicate suppression, session refresh, and Like/Skip feedback |
| Backend Discovery Tests (`node backend/test/discovery.test.js`) | **PASS** | Verified 12 moods, duplicate variant collapsing, session refresh rotation, `401` auth, `400` validation, and `node-hybrid-fallback-v2` |
| Frontend Vitest (`npm test --prefix frontend`) | **PASS** | `80` test files, `620` tests passed (`4.74 s`) |
| Frontend Lint & Build (`oxlint` + `vite build`) | **PASS** | `0` lint errors (`750 ms`); build `1.80 s`, PWA `97` precache entries |
| Playwright Desktop (`1280x800`) & Mobile (`390x844`) | **PASS** | `overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2` |

---

## 4. Changed Files (Uncommitted, Local Only)

- `backend/src/services/discovery/moodUniverse.js`
- `backend/src/services/discovery/discoveryEngine.js`
- `backend/src/controllers/discoveryController.js`
- `backend/test/discovery.test.js`
- `ml-service/app/main.py`
- `ml-service/app/recommender.py`
- `ml-service/tests/test_recommender.py`
- `frontend/src/services/discoveryApi.js`
- `frontend/src/pages/Discovery.jsx`
