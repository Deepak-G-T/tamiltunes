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
    skippedIds: list[str] = Field(default_factory=list)
    blockedIds: list[str] = Field(default_factory=list)
    preferredArtists: list[str] = Field(default_factory=list)
    preferredComposers: list[str] = Field(default_factory=list)
    coOccurrences: dict[str, dict[str, float]] = Field(default_factory=dict)
    targetMood: str | None = None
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
        skipped_ids=set(body.skippedIds),
        blocked_ids=set(body.blockedIds),
        preferred_artists=body.preferredArtists,
        preferred_composers=body.preferredComposers,
        co_occurrences=body.coOccurrences,
        target_mood=body.targetMood,
        limit=max(1, min(100, body.limit)),
    )
    return {"items": items, "algorithmVersion": "hybrid-v1"}


@app.post("/evaluate")
def evaluate(body: EvaluateRequest, x_internal_key: str | None = Header(default=None)):
    _check_auth(x_internal_key)
    return evaluate_against_baseline(body.userCases, catalog_size=body.catalogSize, k=body.k)
