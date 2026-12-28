"""TamilTune Hybrid Recommendation Engine (Content-Based + Collaborative + Diversity Ranking)."""
from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any
import math
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


def _track_text(track: dict[str, Any]) -> str:
    parts = [
        str(track.get("composer") or ""),
        " ".join(track.get("singers") or []),
        str(track.get("artist") or ""),
        str(track.get("movie") or track.get("album") or ""),
        str(track.get("mood") or ""),
        str(track.get("language") or "tamil"),
        str((int(track["year"]) // 10) * 10) if track.get("year") else "",
    ]
    return " ".join(p.strip() for p in parts if p and p.strip())


def compute_content_scores(
    seed_tracks: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
) -> dict[str, float]:
    if not seed_tracks or not candidates:
        return {}
    corpus = [_track_text(t) for t in seed_tracks] + [_track_text(c) for c in candidates]
    if not any(corpus):
        return {c["id"]: 0.0 for c in candidates}
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=1)
    mat = vec.fit_transform(corpus)
    seed_vec = np.asarray(mat[: len(seed_tracks)].mean(axis=0))
    cand_mat = mat[len(seed_tracks) :]
    sims = cosine_similarity(seed_vec, cand_mat)[0]
    return {candidates[i]["id"]: float(max(0.0, sims[i])) for i in range(len(candidates))}


def compute_collaborative_scores(
    user_track_ids: list[str],
    co_occurrences: dict[str, dict[str, float]],
    candidates: list[dict[str, Any]],
) -> dict[str, float]:
    if not user_track_ids or not co_occurrences:
        return {}
    raw: dict[str, float] = defaultdict(float)
    user_set = set(user_track_ids)
    for src in user_track_ids:
        neighbors = co_occurrences.get(src) or {}
        for tgt, weight in neighbors.items():
            if tgt not in user_set:
                raw[tgt] += float(weight)
    if not raw:
        return {}
    peak = max(raw.values()) or 1.0
    return {c["id"]: min(1.0, raw.get(c["id"], 0.0) / peak) for c in candidates}


def explain_recommendation(
    track: dict[str, Any],
    *,
    preferred_composers: set[str],
    preferred_artists: set[str],
    target_mood: str | None = None,
    collab_score: float = 0.0,
    content_score: float = 0.0,
) -> str:
    composer = str(track.get("composer") or "").strip()
    if composer and composer.lower() in preferred_composers:
        return f"Similar composer: {composer}"
    for singer in (track.get("singers") or []):
        if str(singer).strip().lower() in preferred_artists:
            return f"Artist you enjoy: {singer}"
    if target_mood and str(track.get("mood") or "").lower() == target_mood.lower():
        return f"Matches {target_mood} mood"
    if collab_score >= 0.35:
        return "Popular among listeners with similar preferences"
    if content_score >= 0.25:
        return "Based on your listening history"
    if track.get("movie") or track.get("album"):
        return f"From {track.get('movie') or track.get('album')}"
    return "Recommended Tamil discovery"


def hybrid_rank(
    candidates: list[dict[str, Any]],
    *,
    seed_tracks: list[dict[str, Any]] | None = None,
    user_track_ids: list[str] | None = None,
    skipped_ids: set[str] | None = None,
    blocked_ids: set[str] | None = None,
    preferred_artists: list[str] | None = None,
    preferred_composers: list[str] | None = None,
    co_occurrences: dict[str, dict[str, float]] | None = None,
    target_mood: str | None = None,
    limit: int = 20,
) -> list[dict[str, Any]]:
    seeds = seed_tracks or []
    skipped = skipped_ids or set()
    blocked = blocked_ids or set()
    pref_art = {a.strip().lower() for a in (preferred_artists or []) if a}
    pref_comp = {c.strip().lower() for c in (preferred_composers or []) if c}

    eligible = [c for c in candidates if c.get("id") and c["id"] not in blocked]
    content_scores = compute_content_scores(seeds, eligible)
    collab_scores = compute_collaborative_scores(user_track_ids or [], co_occurrences or {}, eligible)

    scored: list[tuple[float, dict[str, Any]]] = []
    for c in eligible:
        tid = c["id"]
        c_score = content_scores.get(tid, 0.0)
        cf_score = collab_scores.get(tid, 0.0)
        pop_score = min(1.0, math.log1p(float(c.get("playCount") or 0)) / 6.0)
        mood_bonus = 0.22 if target_mood and str(c.get("mood") or "").lower() == target_mood.lower() else 0.0
        pref_bonus = 0.15 if str(c.get("composer") or "").strip().lower() in pref_comp else 0.0
        if any(str(s).strip().lower() in pref_art for s in (c.get("singers") or [])):
            pref_bonus += 0.15
        skip_penalty = 0.75 if tid in skipped else 0.0

        total = max(0.0, 0.50 * c_score + 0.30 * cf_score + 0.20 * pop_score + mood_bonus + pref_bonus - skip_penalty)
        explanation = explain_recommendation(
            c,
            preferred_composers=pref_comp,
            preferred_artists=pref_art,
            target_mood=target_mood,
            collab_score=cf_score,
            content_score=c_score,
        )
        scored.append((total, {**c, "score": round(total, 4), "explanation": explanation, "algorithmVersion": "hybrid-v1"}))

    # Diversity-aware greedy re-ranking (cap consecutive/same-artist density)
    scored.sort(key=lambda x: x[0], reverse=True)
    artist_counts: Counter[str] = Counter()
    final: list[dict[str, Any]] = []
    deferred: list[dict[str, Any]] = []
    for _, item in scored:
        key = str((item.get("singers") or [item.get("artist") or ""])[0]).strip().lower()
        if key and artist_counts[key] >= 2:
            deferred.append(item)
            continue
        if key:
            artist_counts[key] += 1
        final.append(item)
        if len(final) >= limit:
            break
    if len(final) < limit:
        final.extend(deferred[: limit - len(final)])
    return final[:limit]
