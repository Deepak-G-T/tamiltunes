-- Additive AI Discovery tables (zero destructive operations on existing user/catalog data)

CREATE TABLE IF NOT EXISTS "user_music_preferences" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "preferred_genres" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "preferred_artists" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "preferred_moods" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "personalization_consent" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_music_preferences_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_music_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_music_preferences_user_id_key" ON "user_music_preferences"("user_id");

CREATE TABLE IF NOT EXISTS "track_features" (
    "id" TEXT NOT NULL,
    "track_id" TEXT NOT NULL,
    "mood" TEXT,
    "tempo" DOUBLE PRECISION,
    "energy" DOUBLE PRECISION,
    "feature_vector" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "track_features_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "track_features_track_id_key" ON "track_features"("track_id");
CREATE INDEX IF NOT EXISTS "track_features_mood_idx" ON "track_features"("mood");

CREATE TABLE IF NOT EXISTS "track_relationships" (
    "id" TEXT NOT NULL,
    "source_track_id" TEXT NOT NULL,
    "target_track_id" TEXT NOT NULL,
    "relationship_type" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "track_relationships_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "track_relationships_source_target_type_key" ON "track_relationships"("source_track_id", "target_track_id", "relationship_type");
CREATE INDEX IF NOT EXISTS "track_relationships_source_track_id_idx" ON "track_relationships"("source_track_id");
CREATE INDEX IF NOT EXISTS "track_relationships_target_track_id_idx" ON "track_relationships"("target_track_id");

CREATE TABLE IF NOT EXISTS "recommendation_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "track_id" TEXT NOT NULL,
    "algorithm_version" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "explanation" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "recommendation_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recommendation_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "recommendation_logs_user_id_created_at_idx" ON "recommendation_logs"("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "recommendation_logs_track_id_idx" ON "recommendation_logs"("track_id");

CREATE TABLE IF NOT EXISTS "discovery_feedback" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "track_id" TEXT NOT NULL,
    "feedback_type" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "discovery_feedback_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "discovery_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "discovery_feedback_user_id_created_at_idx" ON "discovery_feedback"("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "discovery_feedback_user_id_track_id_idx" ON "discovery_feedback"("user_id", "track_id");

CREATE TABLE IF NOT EXISTS "mood_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "mood" TEXT NOT NULL,
    "intensity" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mood_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mood_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "mood_sessions_user_id_created_at_idx" ON "mood_sessions"("user_id", "created_at" DESC);
