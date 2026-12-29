-- Additive-only migration for feature/smart-queue.
-- Note: `prisma migrate diff` against a scratch Postgres is UNTESTED until run against a live PostgreSQL instance.

ALTER TABLE "songs"
  ADD COLUMN IF NOT EXISTS "composer" TEXT,
  ADD COLUMN IF NOT EXISTS "singers" TEXT,
  ADD COLUMN IF NOT EXISTS "year" INTEGER,
  ADD COLUMN IF NOT EXISTS "language" TEXT,
  ADD COLUMN IF NOT EXISTS "genre_tags" TEXT,
  ADD COLUMN IF NOT EXISTS "mood_tag" TEXT,
  ADD COLUMN IF NOT EXISTS "play_count" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "queue_events" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "song_id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "played_seconds" INTEGER NOT NULL DEFAULT 0,
  "source" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "queue_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "queue_events_user_id_created_at_idx" ON "queue_events"("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "queue_events_song_id_type_idx" ON "queue_events"("song_id", "type");
CREATE INDEX IF NOT EXISTS "queue_events_user_id_song_id_type_created_at_idx" ON "queue_events"("user_id", "song_id", "type", "created_at" DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'queue_events_user_id_fkey'
  ) THEN
    ALTER TABLE "queue_events"
      ADD CONSTRAINT "queue_events_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
