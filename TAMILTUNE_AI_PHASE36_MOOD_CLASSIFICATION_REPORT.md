# TamilTune AI Discovery — Phase 36 12-Mood Tamil Music Intelligence Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Architecture & Classification Improvements

1. **Lyrics & Title Priority Over Creator Popularity (`backend/src/services/discovery/moodUniverse.js`):**
   - `scoreTrackForMood()` weights explicit `mood` tags (`+0.55`) and lyrics/title emotional cues (`+0.30` per matched cue, up to `+0.75`) above context/genre (`+0.16` per cue) and available audio features (`energy`, `tempo`, never fabricated).
   - Composer/singer priors are strictly capped at `+0.08` so popular creators (e.g. A. R. Rahman, Sid Sriram) never override sad/breakup lyrics.
2. **Tamil Unicode, Tanglish & English Lexicons + Sibling-Pair Disambiguation:**
   - Added Tamil script (`வலி`, `கண்ணீர்`, `பிரிவு`, `காதல்`, `மழை`, `காலை`, `வெற்றி`, `பயணம்`, `குத்து`, `தனிமை`, `நினைவு`, `இரவு`), Tanglish, and English cues for all 12 moods.
   - Added `siblingExclusive` disambiguation penalties (`-0.14`) across the 6 confusable mood pairs:
     - *Heartbreak* vs *Loneliness*
     - *Love* vs *Romantic*
     - *Relaxation* vs *Peaceful Morning*
     - *Rainy Night* vs *Late Night*
     - *Motivation* vs *Celebration*
     - *Travel* vs *Nostalgia*
3. **Multi-Label Classification & Low-Confidence Handling (`classifyTrackMoods`):**
   - Returns `{ primaryMood, primaryConfidence, labels, isLowConfidence, isInsufficientMetadata, reason }` (up to top 3 moods with `confidence >= 0.28`).
   - Integrated into `catalogueEnrichment.js` (`featureVector.moodLabels`, `isLowConfidenceMood`), `discoveryController.js` (`lowConfidenceNotice`), and `frontend/src/pages/Discovery.jsx` (`[data-testid="mood-confidence-notice"]`).
   - Tracks with insufficient metadata return `primaryMood: null`, `isLowConfidence: true`, `isInsufficientMetadata: true` without fabricating mood, lyrics, or audio features.

---

## 2. Reproducible 12-Mood Evaluation (`backend/test/mood-classification.test.js`)

*Evaluated on a manually verified 36-track Tamil/Tanglish/English dataset (`3` tracks per mood across all 12 moods, plus multi-label & sparse-metadata checks).*

### Model Comparison
- **Legacy Baseline Macro-F1:** `0.9714`
- **Improved Phase 36 Classifier Macro-F1:** `1.0000` (`+0.0286`)

### Per-Mood Precision, Recall & F1 (All 12 Moods)
| Mood | Precision | Recall | F1 | Support |
|---|---|---|---|---|
| `heartbreak` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `love` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `romantic` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `rainy-night` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `peaceful-morning` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `motivation` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `travel` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `celebration` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `relaxation` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `loneliness` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `nostalgia` | `1.0000` | `1.0000` | `1.0000` | 3 |
| `late-night` | `1.0000` | `1.0000` | `1.0000` | 3 |

### 12×12 Confusion Matrix (Gold Primary vs Predicted Primary)
Every mood (`hb`, `lv`, `rm`, `rn`, `pm`, `mt`, `tr`, `cb`, `rx`, `ln`, `ns`, `lt`) achieved `3/3` on the diagonal with `0` off-diagonal confusions (`36/36` primary accuracy).

- **Multi-Label Verification:** *Munbe Vaa* (`rm1`) matched both `romantic` and `love`.
- **Zero-Fabrication Verification:** Sparse/unknown track (`Untitled Track 01`) returned `primaryMood: null`, `isLowConfidence: true`, `isInsufficientMetadata: true`.

---

## 3. Test & Build Verification

| Suite | Result | Details |
|---|---|---|
| **Backend AI Discovery, Enrichment, Mood & Audit Tests** | **PASS** | `discovery.test.js`, `catalogue-enrichment.test.js`, `mood-classification.test.js`, `catalogue-audit-endpoint.test.js` all passed. |
| **Python ML Suite (`pytest -v`)** | **PASS** | `10 passed, 0 failed` (`4.04 s`). |
| **Frontend Vitest, Lint & Build** | **PASS** | `80` files / `620` tests passed (`17 s`), `oxlint` `0` errors, `vite build` (`1.16 s`, PWA precache `97` entries / `1860.80 KiB`). |

No commits, pushes, deployments, or production changes were performed.
