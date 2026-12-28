from fastapi.testclient import TestClient
from app.main import app
from app.recommender import hybrid_rank
from app.evaluation import evaluate_against_baseline

client = TestClient(app)


def test_health_endpoint():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_hybrid_rank_prefers_matching_composer_and_penalizes_skips():
    seeds = [{"id": "s0", "composer": "A. R. Rahman", "singers": ["Chinmayi"], "mood": "Romantic", "language": "tamil", "year": 2010}]
    candidates = [
        {"id": "c1", "title": "Track 1", "composer": "A. R. Rahman", "singers": ["Karthik"], "mood": "Romantic", "language": "tamil", "year": 2012, "playCount": 20},
        {"id": "c2", "title": "Track 2", "composer": "Other", "singers": ["Other"], "mood": "Party", "language": "tamil", "year": 2022, "playCount": 50},
        {"id": "c3", "title": "Track 3", "composer": "A. R. Rahman", "singers": ["Chinmayi"], "mood": "Romantic", "language": "tamil", "year": 2011, "playCount": 10},
    ]
    ranked = hybrid_rank(candidates, seed_tracks=seeds, skipped_ids={"c3"}, target_mood="Romantic", limit=3)
    assert ranked[0]["id"] == "c1"
    assert "Similar composer" in ranked[0]["explanation"] or "Romantic" in ranked[0]["explanation"]
    assert ranked[-1]["id"] == "c3"


def test_empty_catalog_and_cold_start_via_fastapi():
    empty_res = client.post("/recommend", json={"candidates": [], "limit": 5})
    assert empty_res.status_code == 200
    assert empty_res.json()["items"] == []

    cold_res = client.post(
        "/recommend",
        json={
            "candidates": [
                {"id": "a1", "title": "Arabic Kuthu", "composer": "Anirudh Ravichander", "singers": ["Anirudh Ravichander"], "mood": "Celebration", "language": "tamil", "year": 2022, "playCount": 30},
                {"id": "a2", "title": "Vaseegara", "composer": "Harris Jayaraj", "singers": ["Bombay Jayashri"], "mood": "Romantic", "language": "tamil", "year": 2001, "playCount": 10},
            ],
            "seedTracks": [],
            "preferredArtists": ["Bombay Jayashri"],
            "preferredComposers": ["Harris Jayaraj"],
            "targetMood": "Romantic",
            "limit": 2,
        },
    )
    assert cold_res.status_code == 200
    items = cold_res.json()["items"]
    assert items[0]["id"] == "a2"
    assert "Harris Jayaraj" in items[0]["explanation"]


def test_invalid_input_returns_422():
    bad = client.post("/recommend", json={"candidates": "not-a-list"})
    assert bad.status_code == 422


def test_evaluation_endpoint_and_metrics_against_baseline():
    payload = {
        "userCases": [
            {
                "relevantIds": ["a", "b"],
                "hybridRecs": [{"id": "a", "artist": "X"}, {"id": "c", "artist": "Y"}],
                "baselineRecs": [{"id": "z", "artist": "Z"}, {"id": "w", "artist": "Z"}],
            }
        ],
        "catalogSize": 10,
        "k": 2,
    }
    res = client.post("/evaluate", json=payload)
    assert res.status_code == 200
    report = res.json()
    assert report["hybrid"]["precisionAtK"] > report["popularityBaseline"]["precisionAtK"]
    assert report["hybrid"]["ndcgAtK"] > report["popularityBaseline"]["ndcgAtK"]
    direct = evaluate_against_baseline(payload["userCases"], catalog_size=10, k=2)
    assert direct["hybrid"]["diversity"] > direct["popularityBaseline"]["diversity"]


def test_internal_key_auth_enforced_when_configured(monkeypatch):
    monkeypatch.setenv("ML_INTERNAL_KEY", "staging-secret-key")
    unauth = client.post("/recommend", json={"candidates": []})
    assert unauth.status_code == 401
    wrong = client.post("/recommend", json={"candidates": []}, headers={"X-Internal-Key": "wrong"})
    assert wrong.status_code == 401
    ok = client.post("/recommend", json={"candidates": []}, headers={"X-Internal-Key": "staging-secret-key"})
    assert ok.status_code == 200
