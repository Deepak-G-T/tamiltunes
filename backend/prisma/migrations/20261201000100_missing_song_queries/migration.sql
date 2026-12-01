-- Additive and idempotent: anonymous counts of missing-song search queries (no user data). Safe to run again.
CREATE TABLE IF NOT EXISTS "missing_song_queries" (
    "id" TEXT NOT NULL,
    "normalized_query" TEXT NOT NULL,
    "display_query" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "last_reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "missing_song_queries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "missing_song_queries_normalized_query_key" ON "missing_song_queries"("normalized_query");
CREATE INDEX IF NOT EXISTS "missing_song_queries_count_idx" ON "missing_song_queries"("count" DESC);
