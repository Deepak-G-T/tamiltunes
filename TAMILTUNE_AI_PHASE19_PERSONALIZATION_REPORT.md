# TamilTune AI Discovery — Phase 19 Personalization Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28

---

## 1. Personalized Learning Features Implemented (`hybrid-v3` / `node-hybrid-fallback-v3`)

1. **`learnUserTasteSignals()` (`backend/src/services/discovery/discoveryEngine.js`):**
   - Queries only the authenticated user's own `listeningHistory`, `playEvent`, `discoveryFeedback`, `userMusicPreference`, and `userTaste` (`where: { userId }`, gated by `personalizationConsent !== false`).
   - Learns `artistWeights`, `composerWeights`, and `genreWeights` using exponential recency decay (`exp(-ageDays / 14)`) combined with `like`/`replay` (`+0.85`) and `skip` (`-0.35`) feedback.
   - Detects repeated listening patterns (`recentTrackIds` for plays within 36 hours or tracks played `>= 3` times) and applies a `-0.30` repetition fatigue penalty so recommendations surface fresh songs by the user's preferred composers/singers rather than repeating the same overplayed tracks.
2. **ML Service `hybrid-v3` (`ml-service/app/main.py`, `ml-service/app/recommender.py`):**
   - Accepts `recentTrackIds`, `preferredGenres`, `preferredMoods`, `artistWeights`, `composerWeights`, and `genreWeights`.
   - Combines learned personal weights, mood relevance (all 12 moods), Tamil-language filtering, Like boost (`+0.15`), Skip penalty (`-0.85`), Refresh penalty (`-0.45`), and repetition fatigue (`-0.30`).
   - Generates transparent personalized explanations (`"Similar composer: A. R. Rahman"`, `"Artist you enjoy: ..."`, `"Inspired by your recent listens"`, `"Matches <Mood> mood"`).
3. **Cold-Start & Cross-User Isolation:**
   - New users (`userId: null` or zero history/feedback) receive mood + popularity + diversity-ranked Tamil results without errors.
   - All taste signals remain strictly isolated per `userId`.

---

## 2. Controlled Evaluation: `hybrid-v3` vs `hybrid-v2` (No Fabricated Real-User Claims)

Evaluated on a controlled 5-track scenario (`t1` over-repeated A. R. Rahman track, `t2`/`t3` fresh A. R. Rahman Melody tracks, `t4` popular Mass track, `t5` Folk track) with learned taste (`composer_weights={"a. r. rahman": 2.0}`, `genre_weights={"melody": 1.2}`, `recent_track_ids={"t1"}`):

| Metric (`k=3`) | `hybrid-v3` (Personalized) | `hybrid-v2` (Unpersonalized Baseline) |
|---|---|---|
| Top-3 Order | `["t2", "t3", "t1"]` | `["t4", "t1", "t5"]` |
| `precisionAtK` | **`0.6667`** | `0.0000` |
| `recallAtK` | **`1.0000`** | `0.0000` |
| `ndcgAtK` | **`1.0000`** | `0.0000` |
| `coverage` | `0.6000` | `0.6000` |
| `diversity` | `1.0000` | `1.0000` |

---

## 3. Verification Results

| Suite | Result | Details |
|---|---|---|
| **Python ML Pytest (`.\.venv\Scripts\python.exe -m pytest -v`)** | **PASS** | `9 passed, 0 failed` (`1.77 s`), including `test_personalization_weights_and_repetition_fatigue` |
| **Backend Discovery Tests (`node backend/test/discovery.test.js`)** | **PASS** | Verified `learnUserTasteSignals`, repetition fatigue, cold-start, 12 moods, Tamil/non-Tamil/unknown filtering, `401` auth, `400` validation, and `node-hybrid-fallback-v3` |
| **Frontend Vitest (`npm test --prefix frontend`)** | **PASS** | `80` test files, `620` tests passed (`3.07 s`) |
| **Frontend Lint & Build (`oxlint` + `vite build`)** | **PASS** | `0` lint errors; build `775 ms` (PWA `97` precache entries) |
| **Playwright Desktop (`1280x800`) & Mobile (`390x844`)** | **PASS** | `overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2` |

---

## 4. Changed Files (Local Only, Uncommitted)

- `backend/src/services/discovery/discoveryEngine.js`
- `backend/test/discovery.test.js`
- `ml-service/app/main.py`
- `ml-service/app/recommender.py`
- `ml-service/tests/test_recommender.py`
