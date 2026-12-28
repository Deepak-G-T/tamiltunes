# TamilTune AI Discovery API Documentation

Base path: `/api/discovery` (protected by `loginGate`; user-owned endpoints require `requireAuth`).

- `GET /api/discovery/home` — Personalized recommendations, 12 moods, forgotten favorites, most replayed.
- `GET /api/discovery/recommendations?mood=&intensity=&limit=` — Hybrid recommendations with explanations.
- `GET /api/discovery/similar/:trackId` — Similar catalog tracks for a seed track.
- `GET /api/discovery/song-dna/:trackId` — Graph nodes & edges distinguishing `factual` metadata from `inferred` similarity.
- `POST /api/discovery/feedback` — Body: `{ trackId, feedbackType: "like"|"skip"|"hide"|"replay"|"queue" }`.
- `POST /api/discovery/mood-session` — Body: `{ mood, intensity, journeySteps? }`.
- `GET /api/discovery/memories?q=` — Real listening stats (`daily`, `weekly`, `monthly`, `yearly`), forgotten songs, unsaved replays, night sessions.
- `GET /api/discovery/time-machine?decade=2000s&composer=&singer=&movie=` — Decade & credit discovery.
- `POST /api/discovery/assistant` — Body: `{ message, currentTrackId? }`.
- `GET /api/discovery/living-playlist?mood=` — Adaptive playlist with per-track explanations.
- `GET /api/discovery/preferences` & `PUT /api/discovery/preferences` — Manage genres, artists, moods, and `personalizationConsent`.
- `DELETE /api/discovery/history` — Clears user listening history, feedback, mood sessions, and recommendation logs.
