-- Additive canonical album verification fields on songs (no destructive operations; migrate diff against real Postgres untested)

ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "canonical_album_id" TEXT;
ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "film_name" TEXT;
ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "album_status" TEXT;
ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "album_checked_at" TIMESTAMP(3);
ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "album_rule_version" INTEGER;

CREATE INDEX IF NOT EXISTS "songs_album_status_film_name_idx" ON "songs"("album_status", "film_name");
