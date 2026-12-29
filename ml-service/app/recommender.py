"""TamilTune Hybrid Recommendation Engine (Content-Based + Collaborative + Diversity Ranking)."""
from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any
import math
import re
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


def _track_text(track: dict[str, Any]) -> str:
    parts = [
        str(track.get("composer") or ""),
        " ".join(track.get("singers") or []),
        str(track.get("artist") or ""),
        str(track.get("movie") or track.get("album") or ""),
        str(track.get("genre") or ""),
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


MOOD_PROFILES: dict[str, dict[str, Any]] = {
    "heartbreak": {"label": "Heartbreak", "keywords": ["sad", "pain", "breakup", "pirivu", "kanneer", "missing", "melancholy", "cry", "broken", "pirindha", "azhugai", "throgam", "marakka"], "anti": ["kuthu", "party", "dj", "celebration", "dappankuthu", "kalyanam"], "composers": ["yuvan shankar raja", "g. v. prakash"], "energy": 0.28, "tempo": (60, 92)},
    "love": {"label": "Love", "keywords": ["love", "kadhal", "anbe", "uyire", "romance", "sweet", "heart", "nesam", "kaadhal"], "anti": ["kuthu", "breakup", "pirivu"], "composers": ["a. r. rahman", "harris jayaraj", "anirudh ravichander"], "energy": 0.55, "tempo": (85, 115)},
    "romantic": {"label": "Romantic", "keywords": ["romantic", "melody", "duet", "munbe", "vaseegara", "poove", "ennavale", "kaathalae"], "anti": ["kuthu", "party", "workout"], "composers": ["a. r. rahman", "harris jayaraj", "govind vasantha"], "energy": 0.45, "tempo": (75, 108)},
    "rainy-night": {"label": "Rainy Night", "keywords": ["rain", "mazhai", "night", "iravu", "breeze", "chill", "megam", "thuli", "saral"], "anti": ["kuthu", "party", "workout"], "composers": ["a. r. rahman", "yuvan shankar raja", "santhosh narayanan"], "energy": 0.35, "tempo": (68, 98)},
    "peaceful-morning": {"label": "Peaceful Morning", "keywords": ["morning", "kaalai", "peace", "calm", "suprabatham", "flute", "acoustic", "thendral"], "anti": ["kuthu", "party", "dj", "sad"], "composers": ["ilaiyaraaja", "a. r. rahman", "sean roldan"], "energy": 0.30, "tempo": (65, 95)},
    "motivation": {"label": "Motivation", "keywords": ["mass", "motivation", "energetic", "victory", "fire", "hero", "workout", "vetri", "power", "leo"], "anti": ["sad", "lullaby", "kanneer"], "composers": ["anirudh ravichander", "santhosh narayanan", "thaman"], "energy": 0.88, "tempo": (115, 155)},
    "travel": {"label": "Travel", "keywords": ["travel", "road", "journey", "payanam", "highway", "breeze", "oor", "trip", "drive"], "anti": ["kanneer", "pirivu"], "composers": ["yuvan shankar raja", "hiphop tamizha", "g. v. prakash"], "energy": 0.65, "tempo": (95, 128)},
    "celebration": {"label": "Celebration", "keywords": ["kuthu", "dance", "party", "celebration", "festival", "folk", "beat", "rowdy", "gaana"], "anti": ["sad", "melancholy", "alone"], "composers": ["anirudh ravichander", "yuvan shankar raja", "deva"], "energy": 0.92, "tempo": (118, 160)},
    "relaxation": {"label": "Relaxation", "keywords": ["relax", "lofi", "soft", "unplugged", "instrumental", "soothing", "chill", "piano"], "anti": ["kuthu", "party", "mass"], "composers": ["govind vasantha", "sean roldan", "pradeep kumar"], "energy": 0.25, "tempo": (60, 90)},
    "loneliness": {"label": "Loneliness", "keywords": ["alone", "thani", "thanimai", "silence", "longing", "soulful", "yaarum"], "anti": ["party", "kuthu", "festival"], "composers": ["yuvan shankar raja", "ilaiyaraaja", "santhosh narayanan"], "energy": 0.22, "tempo": (58, 88)},
    "nostalgia": {"label": "Nostalgia", "keywords": ["90s", "2000s", "classic", "retro", "golden", "ilaiyaraaja", "ilayaraja", "rahman", "spb"], "anti": ["dj", "trap"], "composers": ["ilaiyaraaja", "a. r. rahman", "deva", "vidyasagar"], "max_year": 2011, "energy": 0.48, "tempo": (75, 112)},
    "late-night": {"label": "Late Night", "keywords": ["midnight", "night", "ambient", "slow", "dream", "moon", "nila", "kanavu", "iravu"], "anti": ["kuthu", "workout", "festival"], "composers": ["a. r. rahman", "pradeep kumar", "yuvan shankar raja"], "energy": 0.32, "tempo": (62, 94)},
}


_SHORT_PROMO_RE = re.compile(r"\b(teaser|trailer|promo|promotional|glimpse|snippet|ringtone|preview\s*clip|short\s*edit)\b", re.IGNORECASE)
_TAMIL_SCRIPT_RE = re.compile(r"[\u0b80-\u0bff]")


def _is_verified_tamil(track: dict[str, Any]) -> bool:
    lang = str(track.get("language") or "").strip().lower()
    if lang in ("tamil", "tam"):
        return True
    if lang and lang not in ("unknown", "all"):
        return False
    text = " ".join([
        str(track.get("title") or ""),
        str(track.get("lyrics") or ""),
        str(track.get("lyricSnippet") or ""),
        str(track.get("movie") or ""),
        str(track.get("album") or ""),
    ])
    return bool(_TAMIL_SCRIPT_RE.search(text))


def _is_full_length_eligible(track: dict[str, Any], min_duration_sec: int = 120) -> bool:
    if track.get("previewOnly") is True:
        return False
    if _SHORT_PROMO_RE.search(str(track.get("title") or "")):
        return False
    raw_dur = track.get("duration")
    if raw_dur is None:
        return True
    try:
        dur = float(raw_dur)
    except (TypeError, ValueError):
        return True
    if dur <= 0:
        return True
    return dur >= min_duration_sec


def _duration_preference_bonus(track: dict[str, Any]) -> float:
    raw_dur = track.get("duration")
    if raw_dur is None:
        return 0.0
    try:
        dur = float(raw_dur)
    except (TypeError, ValueError):
        return 0.0
    if dur <= 0:
        return 0.0
    if 120 <= dur <= 600:
        return 0.06
    if dur > 600:
        return 0.02
    return 0.0


def _canonical_key(track: dict[str, Any]) -> str:
    title = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", str(track.get("title") or "").lower())
    title = re.sub(r"\b(from|feat\.?|ft\.?|remix|unplugged|live|lofi|slowed|reverb|version)\b", " ", title)
    title = re.sub(r"[^a-z0-9\u0b80-\u0bff]+", " ", title).strip()
    singers = track.get("singers") or []
    raw_art = singers[0] if singers else (track.get("artist") or "")
    art = re.sub(r"[^a-z0-9\u0b80-\u0bff]+", " ", str(raw_art).lower().split(",")[0]).strip()
    return f"{title}::{art}"


MIN_MOOD_RELEVANCE_SCORE = 0.20


def _has_keyword_match(text: str, kw: str) -> bool:
    if not text or not kw:
        return False
    if _TAMIL_SCRIPT_RE.search(kw) or " " in kw:
        return kw in text
    return bool(re.search(rf"\b{re.escape(kw)}\b", text, re.IGNORECASE))


def compute_mood_score(track: dict[str, Any], target_mood: str | None, intensity: float = 0.7) -> float:
    if not target_mood:
        return 0.0
    key = target_mood.strip().lower().replace(" ", "-")
    profile = MOOD_PROFILES.get(key)
    score = 0.0
    track_mood = str(track.get("mood") or "").strip().lower().replace(" ", "-")
    has_explicit_match = bool(track_mood and track_mood == key)
    has_conflicting_mood = bool(track_mood and track_mood != key)
    if has_explicit_match:
        score += 0.55
    lyric_hits = 0
    context_hits = 0
    year = 0
    if profile:
        raw_energy = track.get("energy")
        if raw_energy is not None:
            try:
                target_e = max(0.1, min(1.0, profile["energy"] * (0.75 + 0.35 * intensity)))
                score += max(0.0, 0.20 * (1.0 - abs(float(raw_energy) - target_e) / 0.8))
            except (TypeError, ValueError):
                pass
        raw_tempo = track.get("tempo")
        if raw_tempo is not None:
            try:
                t = float(raw_tempo)
                tmin, tmax = profile["tempo"]
                if tmin <= t <= tmax:
                    score += 0.15
                else:
                    dist = (tmin - t) if t < tmin else (t - tmax)
                    score += max(0.0, 0.15 * (1.0 - dist / 45.0))
            except (TypeError, ValueError):
                pass
        singers_raw = track.get("singers") or []
        singers_str = " ".join(singers_raw) if isinstance(singers_raw, list) else str(singers_raw)
        lyrics_and_title = " ".join([
            str(track.get("lyrics") or ""),
            str(track.get("lyricSnippet") or ""),
            str(track.get("title") or ""),
        ]).lower()
        context_text = " ".join([
            str(track.get("movie") or track.get("album") or ""),
            str(track.get("genre") or ""),
            str(track.get("mood") or ""),
            " ".join(track.get("tags") or []),
        ]).lower()
        hay = f"{lyrics_and_title} {context_text} {track.get('composer') or ''} {track.get('artist') or ''} {singers_str}".lower()
        lyric_hits = sum(1 for kw in profile["keywords"] if _has_keyword_match(lyrics_and_title, kw))
        context_hits = sum(1 for kw in profile["keywords"] if not _has_keyword_match(lyrics_and_title, kw) and _has_keyword_match(context_text, kw))
        score += min(0.75, lyric_hits * 0.30 + context_hits * 0.16)

        creator_prior = 0.0
        comp = str(track.get("composer") or "").strip().lower()
        if comp and any(c in comp for c in profile.get("composers", [])):
            creator_prior += 0.05
        if any(s in hay for s in profile.get("singers", [])):
            creator_prior += 0.03
        score += min(0.08, creator_prior)

        try:
            year = int(track.get("year") or 0)
        except (TypeError, ValueError):
            year = 0
        if profile.get("max_year") and 0 < year <= profile["max_year"]:
            score += 0.28
        if any(_has_keyword_match(hay, ak) for ak in profile.get("anti", [])):
            score = max(0.0, score - 0.35)
    if track.get("moodQueryMatch") == key:
        score += 0.14 if score > 0 else 0.08
    if has_conflicting_mood and lyric_hits == 0:
        score = max(0.0, score - 0.25)
    has_direct_evidence = has_explicit_match or lyric_hits > 0 or context_hits > 0 or bool(profile and profile.get("max_year") and 0 < year <= profile["max_year"])
    if not has_direct_evidence:
        score = min(0.15, score)
    return min(1.0, score) * (0.7 + 0.3 * max(0.1, min(1.0, intensity)))


def explain_recommendation(
    track: dict[str, Any],
    *,
    preferred_composers: set[str],
    preferred_artists: set[str],
    learned_comp_score: float = 0.0,
    learned_art_score: float = 0.0,
    target_mood: str | None = None,
    mood_score: float = 0.0,
    collab_score: float = 0.0,
    content_score: float = 0.0,
) -> str:
    composer = str(track.get("composer") or "").strip()
    comp_matched = bool(composer and (composer.lower() in preferred_composers or learned_comp_score >= 0.12))
    matched_singer = next(
        (str(s).strip() for s in (track.get("singers") or [track.get("artist") or ""]) if str(s).strip() and (str(s).strip().lower() in preferred_artists or learned_art_score >= 0.10)),
        "",
    )
    if target_mood and mood_score >= MIN_MOOD_RELEVANCE_SCORE:
        label = (MOOD_PROFILES.get(target_mood.strip().lower().replace(" ", "-")) or {}).get("label") or target_mood
        if comp_matched:
            return f"Matches {label} mood · Composer: {composer}"
        if matched_singer:
            return f"Matches {label} mood · Artist: {matched_singer}"
        return f"Matches {label} mood"
    if comp_matched:
        return f"Similar composer: {composer}"
    if matched_singer:
        return f"Artist you enjoy: {matched_singer}"
    if collab_score >= 0.35:
        return "Popular among listeners with similar preferences"
    if content_score >= 0.25:
        return "Inspired by your recent listens"
    if track.get("movie") or track.get("album"):
        return f"From {track.get('movie') or track.get('album')}"
    return "Recommended Tamil discovery"


def hybrid_rank(
    candidates: list[dict[str, Any]],
    *,
    seed_tracks: list[dict[str, Any]] | None = None,
    user_track_ids: list[str] | None = None,
    liked_ids: set[str] | None = None,
    replayed_ids: set[str] | None = None,
    skipped_ids: set[str] | None = None,
    blocked_ids: set[str] | None = None,
    exclude_ids: set[str] | None = None,
    recent_track_ids: set[str] | None = None,
    preferred_artists: list[str] | None = None,
    preferred_composers: list[str] | None = None,
    preferred_genres: list[str] | None = None,
    preferred_moods: list[str] | None = None,
    artist_weights: dict[str, float] | None = None,
    composer_weights: dict[str, float] | None = None,
    genre_weights: dict[str, float] | None = None,
    co_occurrences: dict[str, dict[str, float]] | None = None,
    target_mood: str | None = None,
    intensity: float = 0.7,
    min_duration_sec: int = 120,
    strict_tamil_only: bool = True,
    limit: int = 20,
) -> list[dict[str, Any]]:
    seeds = seed_tracks or []
    liked = liked_ids or set()
    replayed = replayed_ids or set()
    skipped = skipped_ids or set()
    blocked = blocked_ids or set()
    excluded = exclude_ids or set()
    recent_ids = recent_track_ids or set()
    pref_art = {a.strip().lower() for a in (preferred_artists or []) if a}
    pref_comp = {c.strip().lower() for c in (preferred_composers or []) if c}
    pref_gen = {g.strip().lower() for g in (preferred_genres or []) if g}
    pref_moods = {m.strip().lower() for m in (preferred_moods or []) if m}
    art_w = {k.strip().lower(): float(v) for k, v in (artist_weights or {}).items() if k}
    comp_w = {k.strip().lower(): float(v) for k, v in (composer_weights or {}).items() if k}
    gen_w = {k.strip().lower(): float(v) for k, v in (genre_weights or {}).items() if k}

    eligible: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    for c in candidates:
        tid = c.get("id")
        if not tid or tid in blocked:
            continue
        if strict_tamil_only and not _is_verified_tamil(c):
            continue
        if not _is_full_length_eligible(c, min_duration_sec):
            continue
        ck = _canonical_key(c)
        if ck != "::" and ck in seen_keys:
            continue
        if ck != "::":
            seen_keys.add(ck)
        eligible.append(c)
    content_scores = compute_content_scores(seeds, eligible)
    collab_scores = compute_collaborative_scores(user_track_ids or [], co_occurrences or {}, eligible)

    scored: list[tuple[float, dict[str, Any]]] = []
    for c in eligible:
        tid = c["id"]
        c_score = content_scores.get(tid, 0.0)
        cf_score = collab_scores.get(tid, 0.0)
        pop_score = min(1.0, math.log1p(float(c.get("playCount") or 0)) / 6.0)
        m_score = compute_mood_score(c, target_mood, intensity)
        if target_mood and m_score < MIN_MOOD_RELEVANCE_SCORE:
            continue
        comp_key = str(c.get("composer") or "").strip().lower()
        genre_key = str(c.get("genre") or "").strip().lower()
        singers_list = [str(s).strip().lower() for s in (c.get("singers") or []) if s] or ([str(c.get("artist") or "").strip().lower()] if c.get("artist") else [])
        learned_comp = min(0.25, max(-0.1, comp_w.get(comp_key, 0.0) * 0.12)) if comp_key else 0.0
        learned_art = min(0.22, max(-0.1, max([art_w.get(s, 0.0) * 0.1 for s in singers_list] or [0.0])))
        learned_gen = min(0.15, gen_w.get(genre_key, 0.0) * 0.1 + (0.12 if genre_key in pref_gen else 0.0)) if genre_key else 0.0
        pref_mood_boost = 0.10 if str(c.get("mood") or "").strip().lower() in pref_moods else 0.0
        pref_bonus = (0.12 if comp_key in pref_comp else 0.0) + (0.12 if any(s in pref_art for s in singers_list) else 0.0) + learned_comp + learned_art + learned_gen + pref_mood_boost
        like_boost = 0.15 if tid in liked else 0.0
        replay_boost = 0.14 if tid in replayed else 0.0
        skip_penalty = 0.85 if tid in skipped else 0.0
        refresh_penalty = 0.65 if tid in excluded else 0.0
        repetition_penalty = 0.30 if tid in recent_ids else 0.0
        is_tamil = str(c.get("language") or "").strip().lower() == "tamil"
        tamil_boost = 0.08 if is_tamil else 0.0
        cold_start_richness = 0.05 if (not seeds and c.get("composer") and c.get("year")) else 0.0
        dur_bonus = _duration_preference_bonus(c)

        if target_mood:
            total = max(0.0, 0.54 * m_score + 0.18 * c_score + 0.14 * cf_score + 0.08 * pop_score + dur_bonus + tamil_boost + like_boost + replay_boost + pref_bonus - skip_penalty - refresh_penalty - repetition_penalty)
        else:
            total = max(0.0, 0.45 * c_score + 0.25 * cf_score + 0.15 * pop_score + dur_bonus + tamil_boost + cold_start_richness + like_boost + replay_boost + pref_bonus - skip_penalty - refresh_penalty - repetition_penalty)
        explanation = explain_recommendation(
            c,
            preferred_composers=pref_comp,
            preferred_artists=pref_art,
            learned_comp_score=learned_comp,
            learned_art_score=learned_art,
            target_mood=target_mood,
            mood_score=m_score,
            collab_score=cf_score,
            content_score=c_score,
        )
        scored.append((total, {**c, "score": round(total, 4), "explanation": explanation, "algorithmVersion": "hybrid-v4"}))

    # Partition fresh (non-excluded) items ahead of excluded items for Refresh Mix
    scored.sort(key=lambda x: x[0], reverse=True)
    fresh_scored = [(s, it) for s, it in scored if it["id"] not in excluded] if excluded else scored
    excluded_scored = [(s, it) for s, it in scored if it["id"] in excluded] if excluded else []
    ordered_scored = fresh_scored + excluded_scored

    artist_counts: Counter[str] = Counter()
    composer_counts: Counter[str] = Counter()
    final: list[dict[str, Any]] = []
    deferred: list[dict[str, Any]] = []
    for _, item in ordered_scored:
        singers_val = item.get("singers")
        first_singer = singers_val[0] if isinstance(singers_val, list) and singers_val else (singers_val if isinstance(singers_val, str) else item.get("artist") or "")
        key = str(first_singer).strip().lower()
        comp_k = str(item.get("composer") or "").strip().lower()
        if (key and artist_counts[key] >= 2) or (comp_k and len(ordered_scored) >= 6 and composer_counts[comp_k] >= 3):
            deferred.append(item)
            continue
        if key:
            artist_counts[key] += 1
        if comp_k:
            composer_counts[comp_k] += 1
        final.append(item)
        if len(final) >= limit:
            break
    if len(final) < limit:
        final.extend(deferred[: limit - len(final)])
    return final[:limit]
