# TamilTune AI Discovery — Phase 28 Advanced Music Intelligence (`hybrid-v4`)

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Date:** 2026-12-28  

---

## 1. `hybrid-v4` & `node-hybrid-fallback-v4` Improvements

1. **Replay & Like/Skip Learning:** Separated `replayedIds` (`+0.14` boost) from `likedIds` (`+0.15` boost) in `discoveryEngine.js`, `recommender.py`, and `main.py` while keeping `skip` penalties (`-0.85`) and repetition fatigue (`-0.30` for `>= 3` plays in 36h).
2. **Cold-Start Quality & Tamil Bias:** Added `popScore` (`log1p(playCount)`), `tamil_boost` (`+0.08`), and `cold_start_richness` (`+0.05` when `composer` and `year` are present on cold-start) so new users with zero history receive high-quality, diverse Tamil recommendations instead of flat zero scores.
3. **Refresh Mix (`excludeIds`) Rotation:** Increased `refreshPenalty` from `0.45` to `0.65` in both Python `hybrid-v4` and Node `node-hybrid-fallback-v4`.
4. **Composer + Artist Diversity Cap:** Re-ranking now caps both primary artist (`<= 2`) and composer (`<= 3` when `>= 6` candidates exist) to prevent single-composer domination.
5. **Incomplete-Metadata Mood Inference:** Added singer-profile matching in `recommender.py` `compute_mood_score()` and safe string/array `singers` handling in `moodUniverse.js`.
6. **Version Alignment:** Fixed `ml-service/app/main.py` returning `"hybrid-v1"` on the outer response; both `main.py` and `recommender.py` now return `"hybrid-v4"`, and Node fallback returns `"node-hybrid-fallback-v4"`.

---

## 2. Reproducible Evaluation (`hybrid-v4` vs Popularity Baseline)

*Note: Controlled synthetic benchmark (`8` Tamil tracks across 4 composers, `3` user personas, `k = 4`) — not real-user live telemetry.*

| Metric (`k = 4`) | `hybrid-v4` | `popularityBaseline` | Delta |
|---|---|---|---|
| **Precision@4** | `0.5000` | `0.2500` | `+0.2500` |
| **Recall@4** | `1.0000` | `0.5000` | `+0.5000` |
| **NDCG@4** | `1.0000` | `0.4355` | `+0.5645` |
| **Catalog Coverage** | `0.8750` | `0.5000` | `+0.3750` |
| **Artist Diversity** | `0.5000` | `0.3333` | `+0.1667` |

- `ml-service` pytest: **9 passed, 0 failed** (`1.93 s`).
- `backend/test/discovery.test.js`: **PASS**.
