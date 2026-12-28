"""FastAPI entrypoint for TamilTune ML Recommendation Service."""
from __future__ import annotations

import os
from typing import Any
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .recommender import hybrid_rank
from .evaluation import evaluate_against_baseline

app = FastAPI(title="TamilTune AI Discovery ML Service", version="1.0.0")
INTERNAL_KEY = os.getenv("ML_INTERNAL_KEY", "")


def _check_auth(x_internal_key: str | None):
    expected = os.getenv("ML_INTERNAL_KEY", INTERNAL_KEY)
    if expected and x_internal_key != expected:
        raise HTTPException(status_code=401, detail="Unauthorized ML service caller")


class RecommendRequest(BaseModel):
    candidates: list[dict[str, Any]] = Field(default_factory=list)
    seedTracks: list[dict[str, Any]] = Field(default_factory=list)
    userTrackIds: list[str] = Field(default_factory=list)
    likedIds: list[str] = Field(default_factory=list)
    replayedIds: list[str] = Field(default_factory=list)
    skippedIds: list[str] = Field(default_factory=list)
    blockedIds: list[str] = Field(default_factory=list)
    excludeIds: list[str] = Field(default_factory=list)
    recentTrackIds: list[str] = Field(default_factory=list)
    preferredArtists: list[str] = Field(default_factory=list)
    preferredComposers: list[str] = Field(default_factory=list)
    preferredGenres: list[str] = Field(default_factory=list)
    preferredMoods: list[str] = Field(default_factory=list)
    artistWeights: dict[str, float] = Field(default_factory=dict)
    composerWeights: dict[str, float] = Field(default_factory=dict)
    genreWeights: dict[str, float] = Field(default_factory=dict)
    coOccurrences: dict[str, dict[str, float]] = Field(default_factory=dict)
    targetMood: str | None = None
    intensity: float = 0.7
    minDurationSec: int = 120
    strictTamilOnly: bool = True
    limit: int = 20


class EvaluateRequest(BaseModel):
    userCases: list[dict[str, Any]] = Field(default_factory=list)
    catalogSize: int = 100
    k: int = 10


@app.get("/health")
def health():
    return {"status": "ok", "service": "tamiltune-ml", "version": "1.0.0"}


@app.post("/recommend")
def recommend(body: RecommendRequest, x_internal_key: str | None = Header(default=None)):
    _check_auth(x_internal_key)
    items = hybrid_rank(
        body.candidates,
        seed_tracks=body.seedTracks,
        user_track_ids=body.userTrackIds,
        liked_ids=set(body.likedIds),
        replayed_ids=set(body.replayedIds),
        skipped_ids=set(body.skippedIds),
        blocked_ids=set(body.blockedIds),
        exclude_ids=set(body.excludeIds),
        recent_track_ids=set(body.recentTrackIds),
        preferred_artists=body.preferredArtists,
        preferred_composers=body.preferredComposers,
        preferred_genres=body.preferredGenres,
        preferred_moods=body.preferredMoods,
        artist_weights=body.artistWeights,
        composer_weights=body.composerWeights,
        genre_weights=body.genreWeights,
        co_occurrences=body.coOccurrences,
        target_mood=body.targetMood,
        intensity=body.intensity,
        min_duration_sec=max(0, body.minDurationSec),
        strict_tamil_only=body.strictTamilOnly,
        limit=max(1, min(100, body.limit)),
    )
    return {"items": items, "algorithmVersion": "hybrid-v4"}


@app.post("/evaluate")
def evaluate(body: EvaluateRequest, x_internal_key: str | None = Header(default=None)):
    _check_auth(x_internal_key)
    return evaluate_against_baseline(body.userCases, catalog_size=body.catalogSize, k=body.k)
