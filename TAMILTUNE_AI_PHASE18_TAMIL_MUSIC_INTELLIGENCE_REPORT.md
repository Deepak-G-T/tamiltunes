# TamilTune AI Discovery — Phase 18 Tamil Music Intelligence Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28

---

## 1. Improvements Implemented

1. **Confidence-Based Tamil Language Classifier (`classifyTamilTrack` in `backend/src/services/discovery/moodUniverse.js`):**
   - Classifies tracks into `'tamil'`, `'non_tamil'`, or `'unknown'` with confidence scores (`0.0–0.98`) and explicit reasons.
   - Uses explicit `song.language`, Tamil Unicode script (`\u0b80-\u0bff`), non-Tamil Indic scripts, and Tamil/non-Tamil creator & title cues.
   - **Never** classifies missing language metadata as non-Tamil automatically (`status: 'unknown'`, `confidence: 0.45`).
2. **Non-Tamil Leakage Filtering & Sparse-Result Transparency (`discoveryEngine.js`, `discoveryController.js`):**
   - Filters out confirmed `'non_tamil'` tracks while preserving `'tamil'` and `'unknown'` tracks (giving `'tamil'` a `+0.08` ranking boost).
   - When non-Tamil tracks are filtered out and fewer than `5` Tamil-eligible tracks remain, returns a transparent `notice` (`"Showing N Tamil-eligible tracks (M non-Tamil results filtered out)."`).
   - Refined mood search queries in `MOOD_UNIVERSE` (`peaceful-morning`, `travel`, `relaxation`, `loneliness`, `late-night`) so JioSaavn returns Tamil tracks directly.
3. **Metadata Normalization (`normalizeDiscoveryTrack` in `discoveryController.js`):**
   - Normalizes `singers`, `artist`, `composer`, valid `year` (`1940–2035`), and lowercased `language` (preserving missing `language` as undefined rather than forcing non-Tamil).

---

## 2. Verification Results

| Check | Result | Details |
|---|---|---|
| **Tamil / Hindi / English / Unknown Classification & Filtering (`backend/test/discovery.test.js`)** | **PASS** | Tamil (`முன்பே வா`, `Munbe Vaa`) kept, unknown-language (`Indigo Breeze`) kept, Hindi (`Tum Se Hi`) & English (`You Say`) filtered out (`filteredNonTamilCount: 2`), `notice` populated |
| **Live 12-Mood + `hybrid-v2` Check (`POST /api/discovery/mood-session`)** | **PASS** | `moodsTested: 12`, `nonTamilLeaks: 0` (confirmed non-Tamil tracks), `uniqueTop5Across12Moods: 45`; `loneliness` & `late-night` shifted to Tamil tracks (*Kadhal Sadugudu*, *Madanorchavam*, *Aasa Kooda*) *(Note: iTunes tracks with missing `language` metadata like `Arz Kiya Hai` / `Faded` in `relaxation` are conservatively kept as `unknown`)* |
| **Python ML Pytest (`.\.venv\Scripts\python.exe -m pytest -v`)** | **PASS** | `8 passed, 0 failed` (`2.41 s`) |
| **Frontend Vitest / Lint / Build** | **PASS** | `80` files, `620` tests passed (`5.28 s`); `oxlint` `0` errors (`741 ms`); `vite build` `1.32 s` |
| **Playwright Desktop (`1280x800`) & Mobile (`390x844`)** | **PASS** | Verified after final build (`overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2`) |

---

## 3. Changed Files (Local Only, Uncommitted)

- `backend/src/services/discovery/moodUniverse.js`
- `backend/src/services/discovery/discoveryEngine.js`
- `backend/src/controllers/discoveryController.js`
- `backend/test/discovery.test.js`
