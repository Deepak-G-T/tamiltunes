# TamilTune AI Discovery — Phase 37 Playback, Queue & Like Fix Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Root Causes & Fixes Implemented

### 1. Queue Integration (`frontend/src/context/AudioContext.jsx`, `frontend/src/pages/Discovery.jsx`)
- **Fixed:** `playRecommendedTrack()` in `Discovery.jsx` populates the global `AudioContext` queue (`playSong(playable, updatedList, { type: 'discovery', label })`) so `Next` and `Previous` navigate through the active recommendation list, while preserving TamilTune's existing `MusicPlayer` and provider resolution (`/api/music/song/:id?fresh=1`).
- **Refresh Queue Sync:** Added `updateDiscoveryQueue(songs, label)` in `AudioContext.jsx` (active only when `q.source?.type === 'discovery'`) so clicking **Refresh Mix** updates both the displayed recommendations and the upcoming `MusicPlayer` queue without interrupting the currently playing track.

### 2. Like, Unlike, Persistence & Deduplication (`backend/src/controllers/discoveryController.js`, `backend/src/routes/discoveryRoutes.js`, `backend/src/prisma/client.js`, `frontend/src/services/discoveryApi.js`, `frontend/src/pages/Discovery.jsx`)
- **Root Cause:** `Discovery.jsx` kept `feedbackState` only in local React state (lost on reload), disabled the Like button once liked (preventing Unlike), and `postDiscoveryFeedback` inserted a new row on every request (creating duplicates).
- **Fixes:**
  - Added `GET /api/discovery/feedback` (`requireAuth`) and `userFeedback` in `GET /api/discovery/home` so liked/skipped state hydrates on mount and persists across page reloads.
  - Updated `POST /api/discovery/feedback` to support `'unlike'`, deduplicate repeated `'like'` / `'skip'` submissions (`deduplicated: true`, HTTP `200`), and keep `'like'` and `'skip'` mutually exclusive per `(userId, trackId)`.
  - Updated `Discovery.jsx` Like button to toggle Like ↔ Unlike (`aria-pressed`, `aria-label`), keep Skip distinct, update UI immediately, and show error feedback when saving fails.
  - Updated `discoveryFeedback.findMany` and `deleteMany` in `backend/src/prisma/client.js` to filter by `trackId` and `feedbackType`.

### 3. Refresh Mix & 12-Mood Ranking
- Preserved accumulated `excludedByMoodRef` exclusions across 5 consecutive refreshes, syncing refreshed tracks to both `moodResult.tracks` and `AudioContext` queue (`updateDiscoveryQueue`).
- Preserved Phase 36 lyrics-first 12-mood classifier (`moodUniverse.js`, `1.0000` Macro-F1 on the 36-track evaluation dataset).

---

## 2. Test & Verification Results

| Suite | Result | Details |
|---|---|---|
| **Backend Discovery Tests** (`node test/discovery.test.js`) | **PASS** | Verified `GET /api/discovery/feedback` (`401` unauth, `200` auth), Like -> duplicate Like (`deduplicated: true`) -> Unlike -> Skip, 5 consecutive Refresh Mix calls, and `node-hybrid-fallback-v4`. |
| **Backend Mood & Enrichment Tests** | **PASS** | `mood-classification.test.js` (`Macro-F1: 1.0000`) and `catalogue-enrichment.test.js` passed. |
| **Python ML Suite (`pytest -v`)** | **PASS** | `10 passed, 0 failed` (`2.62 s`). |
| **Frontend Vitest, Lint & Build** | **PASS** | `80` files / `620` tests passed (`3.59 s`), `oxlint` `0` errors, `vite build` (`1.00 s`, PWA precache `97` entries / `1861.72 KiB`). |
| **Playwright Interaction Audit** (`phase37_interaction_audit.mjs`) | **PASS** | Verified playback + queue Next/Previous, Like -> reload -> persists -> Unlike -> reload -> persists, Skip distinct from Like, failing feedback error display, 5x consecutive Refresh Mix (`excludeCounts: [2, 4, 6, 8, 10]`), and `pageErrors: []`. |

No commits, pushes, deployments, or production modifications were performed.
