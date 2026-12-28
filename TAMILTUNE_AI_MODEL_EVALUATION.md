# TamilTune AI Model Evaluation

## Algorithms
1. **Content-Based Filtering:** TF-IDF (`ngram_range=(1,2)`) + cosine similarity in Python (`ml-service/app/recommender.py`) and token Jaccard similarity in Node.js fallback (`backend/src/services/discovery/discoveryEngine.js`) over composer, singers, artist, movie/album, mood, language, and decade.
2. **Collaborative Filtering:** Item-item co-occurrence scoring from user listening sequences.
3. **Hybrid Ranking & Diversity:** Weighted blend (`0.50 content + 0.30 collaborative + 0.20 popularity + mood/preference bonuses - 0.45 skip penalty`) with per-artist diversity capping (`max 2` per artist in primary slice).

## Offline Evaluation Metrics (`evaluation.py` / `evaluateOfflineBaseline`)
- `Precision@K`, `Recall@K`, `NDCG@K`, `Coverage`, `Diversity` compared against a popularity-only baseline.
- Verified in `backend/test/discovery.test.js` (`hybrid.precisionAtK > popularityBaseline.precisionAtK`).
- **Environment note:** Python runtime is not installed on this Windows host, so `ml-service/tests/test_recommender.py` (`pytest`) is ready to run in CI/Docker but was not executed locally.
