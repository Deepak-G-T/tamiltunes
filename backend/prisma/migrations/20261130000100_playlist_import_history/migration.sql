-- Additive and idempotent: one new table for playlist import history (counts only), no existing table or value is touched. Safe to run again.
CREATE TABLE IF NOT EXISTS "playlist_imports" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "total_songs" INTEGER NOT NULL DEFAULT 0,
    "matched" INTEGER NOT NULL DEFAULT 0,
    "uncertain" INTEGER NOT NULL DEFAULT 0,
    "not_found" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL,
    "playlist_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "playlist_imports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "playlist_imports_user_id_created_at_idx" ON "playlist_imports"("user_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "playlist_imports" ADD CONSTRAINT "playlist_imports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
