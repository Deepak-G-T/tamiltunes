"""Offline evaluation metrics: Precision@K, Recall@K, NDCG@K, Coverage, Diversity, Novelty."""
from __future__ import annotations

import math
from typing import Any


def precision_at_k(recommended: list[str], relevant: set[str], k: int = 10) -> float:
    if k <= 0:
        return 0.0
    top = recommended[:k]
    return sum(1 for r in top if r in relevant) / float(k)


def recall_at_k(recommended: list[str], relevant: set[str], k: int = 10) -> float:
    if not relevant:
        return 0.0
    top = recommended[:k]
    return sum(1 for r in top if r in relevant) / float(len(relevant))


def ndcg_at_k(recommended: list[str], relevant: set[str], k: int = 10) -> float:
    if not relevant or k <= 0:
        return 0.0
    dcg = 0.0
    for idx, item in enumerate(recommended[:k]):
        if item in relevant:
            dcg += 1.0 / math.log2(idx + 2)
    idcg = sum(1.0 / math.log2(i + 2) for i in range(min(len(relevant), k)))
    return dcg / idcg if idcg > 0 else 0.0


def evaluate_against_baseline(
    user_cases: list[dict[str, Any]],
    catalog_size: int,
    k: int = 10,
) -> dict[str, Any]:
    """Compare hybrid recommendations vs popularity baseline across held-out user test sets."""
    if not user_cases:
        return {"k": k, "hybrid": {}, "popularityBaseline": {}}

    def _agg(field: str) -> dict[str, float]:
        ps, rs, ns = [], [], []
        seen: set[str] = set()
        artists: set[str] = set()
        total_items = 0
        for case in user_cases:
            recs = case.get(field) or []
            rel = set(case.get("relevantIds") or [])
            ids = [r["id"] if isinstance(r, dict) else r for r in recs]
            ps.append(precision_at_k(ids, rel, k))
            rs.append(recall_at_k(ids, rel, k))
            ns.append(ndcg_at_k(ids, rel, k))
            seen.update(ids[:k])
            for r in recs[:k]:
                total_items += 1
                if isinstance(r, dict) and r.get("artist"):
                    artists.add(str(r["artist"]).lower())
        n = len(user_cases)
        return {
            "precisionAtK": round(sum(ps) / n, 4),
            "recallAtK": round(sum(rs) / n, 4),
            "ndcgAtK": round(sum(ns) / n, 4),
            "coverage": round(len(seen) / max(1, catalog_size), 4),
            "diversity": round(len(artists) / max(1, total_items), 4),
        }

    return {
        "k": k,
        "usersEvaluated": len(user_cases),
        "hybrid": _agg("hybridRecs"),
        "popularityBaseline": _agg("baselineRecs"),
    }
