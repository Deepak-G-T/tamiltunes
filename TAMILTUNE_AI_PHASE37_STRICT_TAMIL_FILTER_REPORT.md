# TamilTune AI Discovery — Phase 37 Strict Tamil Language Filter Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Strict Tamil Filtering Rules Implemented

1. **No Creator/Album-Based Tamil Guessing (`backend/src/services/discovery/moodUniverse.js`, `frontend/src/lib/tamilLanguage.js`, `ml-service/app/recommender.py`):**
   - Removed `TAMIL_CREATOR_RE` from `classifyTamilTrack()`. A track with `composer: 'A. R. Rahman'` or `artist: 'Sid Sriram'` and missing language metadata is now classified as `unknown` (never automatically `tamil`).
   - Only explicit `language` (`'tamil'` / `'tam'`) or Tamil Unicode script (`[\u0b80-\u0bff]`) verifies a track as `tamil`.
2. **Strict Tamil-Only Mode Across All Discovery Features (`strictTamilOnly = true`):**
   - **Mood Universe, Refresh Mix & Play Mood Mix:** `rankInNode()`, `getPersonalizedRecommendations()`, `buildMoodJourney()`, and Python `hybrid_rank()` (`strictTamilOnly: true`) exclude Hindi, Telugu, Malayalam, Kannada, English, and `unknown` tracks.
   - **Song DNA, Music Memory, Time Machine, Living Mix & AI Assistant:** `discoveryController.js` (`getSongDna`, `getMusicMemories`, `getTimeMachine`) and `livingPlaylistAndAssistant.js` (`generateLivingPlaylist`, `runDiscoveryAssistant`) filter tracks through `filterStrictTamilTracks(..., { strictTamilOnly: true })`.
   - **Transparent Insufficient-Tamil Notice:** Returns a clear `notice` (*"Showing N verified Tamil tracks (M non-Tamil or unknown-language tracks excluded)."*) whenever fewer than `5` verified Tamil tracks remain after filtering.
3. **Global Queue & Restoration Preservation (`frontend/src/context/AudioContext.jsx`, `radioQueue.js`, `queuePersist.js`):**
   - `playSong()` with `type: 'discovery'` / `strictLanguage: 'tamil'` rejects non-Tamil/unknown tracks and filters the queue via `filterStrictTamilQueue()`.
   - `updateDiscoveryQueue()` filters refreshed tracks through `filterStrictTamilQueue()` and preserves `context.strictLanguage = 'tamil'`.
   - `toSaved()` / `fromSaved()` (`queuePersist.js`) and `applyRestored()` (`AudioContext.jsx`) persist and restore `strictLanguage: 'tamil'`, filtering `upcoming`, `history`, and `currentSong` on queue restoration so `Next`/`Previous` never introduce non-Tamil tracks.

---

## 2. Verification Results

| Suite | Result | Details |
|---|---|---|
| **Backend Discovery, Mood & Enrichment Tests** | **PASS** | `discovery.test.js` (strict Tamil filter rejecting Hindi/Telugu/Malayalam/unknown & creator-only guesses + transparent notice), `mood-classification.test.js`, and `catalogue-enrichment.test.js` all passed. |
| **Python ML Suite (`pytest -v`)** | **PASS** | `12 passed, 0 failed` (`1.45 s`), including `test_strict_tamil_only_rejects_hindi_telugu_malayalam_and_unknown`. |
| **Frontend Vitest, Lint & Build** | **PASS** | `81` test files / `622` tests passed (`3.25 s`), including `src/lib/tamilLanguage.test.js` (Tamil accepted; Hindi/Telugu/Malayalam/unknown rejected; Next/Previous & queue restoration preserve `strictLanguage: 'tamil'`); `oxlint` `0` errors; `vite build` `585 ms` (PWA precache `97` entries / `1863.14 KiB`). |

No commits, pushes, deployments, or production modifications were performed.
