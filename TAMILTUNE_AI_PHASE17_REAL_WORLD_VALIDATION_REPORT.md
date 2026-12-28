# TamilTune AI Discovery — Phase 17 Real-World Validation Report

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28

---

## 1. Real-World Live Provider + `hybrid-v2` Validation (12 Moods)

Executed `POST /api/discovery/mood-session` across all 12 moods against live `musicService` (JioSaavn + iTunes fallback) and live FastAPI `ml-service` (`hybrid-v2`) with zero synthetic labels:

- **Moods Tested:** `12` (`heartbreak`, `love`, `romantic`, `rainy-night`, `peaceful-morning`, `motivation`, `travel`, `celebration`, `relaxation`, `loneliness`, `nostalgia`, `late-night`)
- **Unique Top-5 Songs Across 12 Moods:** **`54`** (out of `60` slots)
- **Average Pairwise Top-5 Jaccard Overlap:** **`0.0158`** (`1.58%`)
- **Identical Top-5 Pairs:** **`0`**
- **Intra-Mood Canonical Duplicates:** **`0`** across all 12 moods
- **Selected Real Tracks Observed:**
  - `heartbreak`: *It's A Break Up Da (From "Kadhalikka Neramillai")* (`saavn_uggmKqPz`, `"Matches Heartbreak mood"`)
  - `love`: *Don'u Don'u Don'u (From "Maari")*, *Velicha Poove (From "Ethir Neechal")*
  - `romantic`: *Vellai Pura Ondru (From "Pudhu Kavithai") (Duet)*, *Rajaavin Paarvai (From "Anbe Vaa")*
  - `rainy-night`: *Kan Pesum Varthaigal (From "7G Rainbow Colony")*, *Ninaithu Ninaithuu (From "7G Rainbow Colony")*
  - `motivation`: *Maya Masthava (From "Maayavan")*
  - `celebration`: *Arabic Kuthu (From "Beast")*
  - `nostalgia`: *Ithu Oru Ponmalai*, *Poongathave Thaal*

---

## 2. Refresh Mix, Feedback, Preferences & Fallback Checks

| Check | Result | Observed Evidence |
|---|---|---|
| **Refresh Mix (`excludeIds`)** | **PASS** | `romantic` call 1 top-2 `["saavn_n60hw1NY", "saavn_-__crtyJ"]` -> call 2 top-2 `["saavn_HW2gBJCD", "saavn_njDbTwxl"]` (`rotatedTop1: true`) |
| **Like / Skip / Preferred Artist** | **PASS** | Liked `saavn_jlBMldVu`, skipped `saavn_HW2gBJCD`, set `preferredArtists`; `skippedMovedDown: true` |
| **ML Unavailable Fallback** | **PASS** | Closed `ML_SERVICE_URL` fell back cleanly to `node-hybrid-fallback-v2` |

---

## 3. Baseline Comparison (`hybrid-v2` vs `hybrid-v1` / Popularity, Phase 16 Measured Benchmark)

On the 24-track untagged multi-mood catalog (`k=3`, 12 moods):
- **`hybrid-v2`:** `precisionAtK = 0.6667`, `recallAtK = 1.0000`, `ndcgAtK = 0.9745`, `coverage = 1.0000`, `diversity = 0.5833`
- **`hybrid-v1` / Popularity Baseline (without `track.mood`):** `precisionAtK = 0.0833`, `recallAtK = 0.1250`, `ndcgAtK = 0.1089`, `coverage = 0.1250`, `diversity = 0.0833`

*(Note: synthetic benchmark labels are clearly distinguished from the live JioSaavn runs above, which have no ground-truth user labels.)*

---

## 4. Real-World Metadata Gaps & Cold-Start Limitations Observed

Across `105` unique live tracks returned during the 12-mood run:
- `missingExplicitMoodTag`: `105 / 105` (no `TrackFeature` rows populated in local in-memory DB)
- `missingEnergy`: `105 / 105`
- `missingTempo`: `105 / 105`
- `missingComposer`: `47 / 105` (primarily iTunes fallback tracks)
- `missingYear`: `0 / 105`
- `missingSingersAfterNorm`: `0 / 105`
- **Provider Language Leakage Limitation:** When JioSaavn returned 0 tracks for `peaceful-morning`, `travel`, `relaxation`, `loneliness`, or `late-night`, `musicService.searchTracks` fell back to `itunesProvider`, which returned non-Tamil tracks (e.g., *Kabira*, *Kaise Hua*, *Get You*, *Sahiba*, *Tum Se Hi*). Filtering or preferring Tamil-only results on mood fallback queries is a recommended future improvement.
- **Cold-Start Limitation:** New users with zero `listeningHistory`, `discoveryFeedback`, or `UserMusicPreference` rely purely on mood query + metadata matching until they play, like, or configure preferences.

---

## 5. Regression Suites & Playwright UI Audits (Latest Verified Runs)

- **Python ML Pytest:** `8 passed, 0 failed` (`2.49 s`)
- **Backend Discovery Tests (`node backend/test/discovery.test.js`):** **PASS**
- **Frontend Vitest / Lint / Build:** `80` files, `620` tests passed (`4.74 s`); `oxlint` `0` errors; `vite build` `1.80 s`
- **Playwright Desktop (`1280x800`) & Mobile (`390x844`):** **PASS** (`overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2`)
