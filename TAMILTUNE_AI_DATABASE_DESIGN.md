# TamilTune AI Discovery Database Design

Additive migration: `backend/prisma/migrations/20261228000000_ai_discovery/migration.sql`.

## New Models (Reusing Existing `User`, `Song`, `PlayEvent`, `ListeningHistory`, `UserTaste`)
- **`UserMusicPreference` (`user_music_preferences`)**: `userId` (unique FK → `users.id`), `preferredGenres`, `preferredArtists`, `preferredMoods`, `personalizationConsent`.
- **`TrackFeature` (`track_features`)**: `trackId` (unique), `mood`, `tempo`, `energy`, `featureVector` (JSONB).
- **`TrackRelationship` (`track_relationships`)**: `sourceTrackId`, `targetTrackId`, `relationshipType`, `confidence`.
- **`RecommendationLog` (`recommendation_logs`)**: `userId` (FK), `trackId`, `algorithmVersion`, `score`, `explanation`.
- **`DiscoveryFeedback` (`discovery_feedback`)**: `userId` (FK), `trackId`, `feedbackType`.
- **`MoodSession` (`mood_sessions`)**: `userId` (FK), `mood`, `intensity`.

## Rollback
All tables are purely additive; rolling back requires only dropping the 6 new tables without touching `users`, `songs`, `playlists`, `favorites`, `listening_history`, or `play_events`.
