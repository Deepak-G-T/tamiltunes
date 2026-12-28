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


def test_all_12_moods_produce_distinct_top_tracks_and_transparent_fallback():
    mood_tracks = [
        {"id": "m1", "title": "Pirivu Kanneer", "artist": "Sad Singer", "language": "tamil", "mood": "heartbreak", "energy": 0.25, "tempo": 72},
        {"id": "m2", "title": "Kadhal Anbe", "artist": "Love Singer", "language": "tamil", "mood": "love", "energy": 0.55, "tempo": 98},
        {"id": "m3", "title": "Munbe Vaa", "artist": "Shreya Ghoshal", "composer": "A. R. Rahman", "language": "tamil", "mood": "romantic", "energy": 0.45, "tempo": 88},
        {"id": "m4", "title": "Mazhai Saral", "artist": "Rain Singer", "language": "tamil", "mood": "rainy-night", "energy": 0.34, "tempo": 82},
        {"id": "m5", "title": "Kaalai Thendral", "artist": "Morning Singer", "language": "tamil", "mood": "peaceful-morning", "energy": 0.28, "tempo": 76},
        {"id": "m6", "title": "Vetri Power", "artist": "Anirudh", "language": "tamil", "mood": "motivation", "energy": 0.90, "tempo": 135},
        {"id": "m7", "title": "Payanam Highway", "artist": "Travel Singer", "language": "tamil", "mood": "travel", "energy": 0.66, "tempo": 112},
        {"id": "m8", "title": "Kuthu Party Beat", "artist": "Dance Singer", "language": "tamil", "mood": "celebration", "energy": 0.94, "tempo": 142},
        {"id": "m9", "title": "Soft Acoustic Chill", "artist": "Chill Singer", "language": "tamil", "mood": "relaxation", "energy": 0.24, "tempo": 70},
        {"id": "m10", "title": "Thanimai Silence", "artist": "Soul Singer", "language": "tamil", "mood": "loneliness", "energy": 0.20, "tempo": 68},
        {"id": "m11", "title": "Ilaiyaraaja Classic 90s", "artist": "SPB", "year": 1995, "language": "tamil", "mood": "nostalgia", "energy": 0.48, "tempo": 95},
        {"id": "m12", "title": "Nila Midnight Dream", "artist": "Night Singer", "language": "tamil", "mood": "late-night", "energy": 0.30, "tempo": 74},
    ]
    moods = ["heartbreak", "love", "romantic", "rainy-night", "peaceful-morning", "motivation", "travel", "celebration", "relaxation", "loneliness", "nostalgia", "late-night"]
    top_ids = []
    for m, expected in zip(moods, mood_tracks):
        ranked = hybrid_rank(mood_tracks, target_mood=m, limit=3)
        assert ranked[0]["id"] == expected["id"]
        assert "Matches " in ranked[0]["explanation"]
        top_ids.append(ranked[0]["id"])
    assert len(set(top_ids)) == 12

    plain = [{"id": "x1", "title": "Untagged Song", "artist": "Unknown", "language": "tamil"}]
    fb = hybrid_rank(plain, target_mood="rainy-night", limit=1)
    assert "limited mood metadata" in fb[0]["explanation"]


def test_duplicate_suppression_session_refresh_and_like_skip_feedback():
    cands = [
        {"id": "d1", "title": "Munbe Vaa (From \"Sillunu Oru Kaadhal\")", "artist": "Shreya Ghoshal", "composer": "A. R. Rahman", "language": "tamil", "mood": "romantic", "energy": 0.45, "tempo": 88},
        {"id": "d2", "title": "Munbe Vaa", "artist": "Shreya Ghoshal", "composer": "A. R. Rahman", "language": "tamil", "mood": "romantic", "energy": 0.45, "tempo": 88},
        {"id": "d3", "title": "Vaseegara", "artist": "Bombay Jayashri", "composer": "Harris Jayaraj", "language": "tamil", "mood": "romantic", "energy": 0.44, "tempo": 86},
        {"id": "d4", "title": "Kaathalae Kaathalae", "artist": "Chinmayi", "composer": "Govind Vasantha", "language": "tamil", "mood": "romantic", "energy": 0.42, "tempo": 84},
    ]
    r1 = hybrid_rank(cands, target_mood="romantic", limit=4)
    assert len(r1) == 3
    assert r1[0]["algorithmVersion"] == "hybrid-v4"

    r2 = hybrid_rank(cands, target_mood="romantic", exclude_ids={r1[0]["id"]}, limit=3)
    assert r2[0]["id"] != r1[0]["id"]

    r3 = hybrid_rank(cands, target_mood="romantic", liked_ids={"d4"}, skipped_ids={"d1", "d3"}, limit=3)
    assert r3[0]["id"] == "d4"

    r4 = hybrid_rank(cands, replayed_ids={"d3"}, skipped_ids={"d1"}, limit=3)
    assert r4[0]["id"] == "d3"
    assert r4[0]["score"] > 0


def test_personalization_weights_and_repetition_fatigue():
    cands = [
        {"id": "p1", "title": "Rahman Track Repeated", "artist": "Singer A", "composer": "A. R. Rahman", "genre": "Melody", "language": "tamil"},
        {"id": "p2", "title": "Rahman Track Fresh", "artist": "Singer B", "composer": "A. R. Rahman", "genre": "Melody", "language": "tamil"},
        {"id": "p3", "title": "Other Track", "artist": "Singer C", "composer": "Other", "genre": "Folk", "language": "tamil"},
    ]
    ranked = hybrid_rank(
        cands,
        composer_weights={"a. r. rahman": 2.0},
        genre_weights={"melody": 1.2},
        recent_track_ids={"p1"},
        limit=3,
    )
    assert ranked[0]["id"] == "p2"
    assert "A. R. Rahman" in ranked[0]["explanation"]


def test_five_consecutive_refreshes_and_insufficient_catalog():
    pool = [
        {"id": f"m_{i}", "title": f"Romantic Song {i}", "artist": f"Artist {i}", "composer": "A. R. Rahman", "mood": "romantic", "language": "tamil"}
        for i in range(15)
    ]
    seen = set()
    excluded = set()
    for step in range(5):
        batch = hybrid_rank(pool, target_mood="romantic", exclude_ids=excluded, limit=3)
        assert len(batch) == 3
        for item in batch:
            assert item["id"] not in seen, f"Repeated {item['id']} on refresh {step + 1}"
            seen.add(item["id"])
        excluded.update(item["id"] for item in batch)
    assert len(seen) == 15

    # Insufficient catalog: fresh tracks still come before excluded tracks
    small = hybrid_rank(pool[:2], target_mood="romantic", exclude_ids={"m_0"}, limit=5)
    assert [x["id"] for x in small] == ["m_1", "m_0"]

    # Empty catalog
    assert hybrid_rank([], target_mood="romantic", limit=5) == []


def test_full_length_song_filter_and_missing_duration():
    cands = [
        {"id": "d_60", "title": "Trending Short", "artist": "A", "language": "tamil", "mood": "romantic", "duration": 60},
        {"id": "d_90", "title": "Movie Teaser", "artist": "B", "language": "tamil", "mood": "romantic", "duration": 90},
        {"id": "d_180", "title": "Full 3 Min", "artist": "C", "language": "tamil", "mood": "romantic", "duration": 180},
        {"id": "d_360", "title": "Full 6 Min", "artist": "D", "language": "tamil", "mood": "romantic", "duration": 360},
        {"id": "d_720", "title": "Classical 12 Min", "artist": "E", "language": "tamil", "mood": "romantic", "duration": 720},
        {"id": "d_missing", "title": "Missing Duration", "artist": "F", "language": "tamil", "mood": "romantic"},
    ]
    res = hybrid_rank(cands, target_mood="romantic", limit=10)
    ids = [r["id"] for r in res]
    assert "d_60" not in ids
    assert "d_90" not in ids
    assert "d_180" in ids
    assert "d_360" in ids
    assert "d_720" in ids
    assert "d_missing" in ids


def test_strict_tamil_only_rejects_hindi_telugu_malayalam_and_unknown():
    cands = [
        {"id": "ta_1", "title": "Munbe Vaa", "composer": "A. R. Rahman", "language": "tamil", "mood": "romantic", "duration": 240},
        {"id": "hi_1", "title": "Tere Bina", "composer": "A. R. Rahman", "language": "hindi", "mood": "romantic", "duration": 240},
        {"id": "te_1", "title": "Telugu Hit", "composer": "Thaman", "language": "telugu", "mood": "romantic", "duration": 240},
        {"id": "ml_1", "title": "Malare", "artist": "Vijay Yesudas", "language": "malayalam", "mood": "romantic", "duration": 240},
        {"id": "unk_1", "title": "No Language Tag", "composer": "A. R. Rahman", "mood": "romantic", "duration": 240},
    ]
    res = hybrid_rank(cands, target_mood="romantic", strict_tamil_only=True, limit=5)
    assert [r["id"] for r in res] == ["ta_1"]
