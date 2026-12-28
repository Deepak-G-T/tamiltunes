# TamilTune AI Discovery — Phase 15 Mood Universe Fix Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28

---

## 1. Root Cause Identified (Phase 1)

1. **Fixed Catalog Pool (`backend/src/controllers/discoveryController.js`):**
   - `loadCatalogAndUserContext` loaded only `db.song.findMany({ take: 150 })` or a single `'Tamil hits'` search (`11`–`30` tracks), regardless of which mood was selected, and `postMoodSession` requested `limit: 20` from that same pool.
   - `TrackFeature` (`track_features`: `mood`, `tempo`, `energy`) was never queried or merged onto candidate tracks.
2. **ML Service Ignored Mood Features (`ml-service/app/recommender.py`):**
   - `hybrid_rank()` previously checked only `str(c.get("mood") or "").lower() == target_mood.lower()`. Because JioSaavn/`Song` records lacked a `mood` string matching `'rainy-night'`, `'peaceful-morning'`, etc., `mood_bonus` evaluated to `0.0` for every track and every mood, causing all 12 moods to return the exact same ranking.

---

## 2. Changes Implemented (Phase 2)

1. **`backend/src/services/discovery/moodUniverse.js`:**
   - Added mood-specific provider search queries (`query`) and `tempoRange` alongside `keywords` and `energy` for all 12 moods.
   - Updated `scoreTrackForMood()` to score `song.mood` / `trackFeature.mood`, `energy` proximity (scaled by `intensity`), `tempo` proximity, keyword/genre/composer/era cues, and `_moodQueryMatch`.
2. **`backend/src/controllers/discoveryController.js`:**
   - Updated `loadCatalogAndUserContext(userId, seedTrackId, { targetMood })` to fetch mood-specific tracks from `musicService.searchTracks(moodDef.query, { limit: 20 })` (tagged `_moodQueryMatch: moodDef.id`) and merge `db.trackFeature.findMany({ take: 300 })` (`mood`, `tempo`, `energy`) onto candidates.
   - Passed `targetMood` from `getDiscoveryRecommendations`, `postMoodSession`, and `getLivingPlaylist`.
3. **`backend/src/services/discovery/discoveryEngine.js`:**
   - Re-weighted `rankInNode()` when `targetMood` is set (`0.58 * moodScore + ...`), forwards `mood`, `energy`, `tempo`, `moodQueryMatch`, and `intensity` to `ml-service`, and returns a transparent fallback label (`"Popular Tamil discovery (limited mood metadata)"`) when mood metadata is insufficient.
4. **`ml-service/app/main.py` & `ml-service/app/recommender.py`:**
   - Added `intensity: float = 0.7` to `RecommendRequest` and `hybrid_rank()`.
   - Added `MOOD_PROFILES` and `compute_mood_score()` for all 12 moods using `mood`, `energy`, `tempo`, keywords, era, and `moodQueryMatch`, weighted at `0.55` when `target_mood` is set, plus transparent fallback (`"Recommended Tamil discovery (limited mood metadata)"`).
5. **Tests Updated:**
   - `backend/test/discovery.test.js` (added 12-mood distinctness + limited-metadata fallback test)
   - `ml-service/tests/test_recommender.py` (`test_all_12_moods_produce_distinct_top_tracks_and_transparent_fallback`)

---

## 3. Verification & Overlap Metrics (Phase 3)

| Check | Result | Details |
|---|---|---|
| Python ML Pytest (`.\.venv\Scripts\python.exe -m pytest -v`) | **PASS** | `7 passed, 0 failed` (`2.67 s`) |
| Backend Discovery Tests (`node backend/test/discovery.test.js`) | **PASS** | All 12 moods selected distinct `#1` tracks (`12/12`); transparent fallback verified |
| 12-Mood Live ML (`hybrid-v1`) Benchmark (24-track multi-mood catalog, `POST /api/discovery/mood-session`) | **PASS** | `distinctTop1Across12Moods: 12`, `uniqueTop3SongsAcross12Moods: 25`, `avgPairwiseTop3JaccardOverlap: 0.0364`, `identicalTop3Pairs: 0` *(Note: live `jiosaavn.com` returned `fetch failed` from this local network during the benchmark, so seeded catalog tracks were used)* |
| Frontend Vitest (`npm test --prefix frontend`) | **PASS** | `80` test files, `620` tests passed (`4.33 s`) |
| Frontend Lint (`npm run lint --prefix frontend`) | **PASS** | `oxlint` `0` errors (`670 ms`) |
| Frontend Build (`npm run build --prefix frontend`) | **PASS** | `vite build` `1.08 s`, PWA `97` precache entries |
| Playwright Desktop (`1280x800`) & Mobile (`390x844`) UI | **PASS** | `overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2` |

---

## 4. Next Steps (Stopped Before Commit / Deploy)

All changes are local in `F:\project\project-home-recs` (`staging/ai-discovery-ml`). No files were committed, pushed, or deployed.
