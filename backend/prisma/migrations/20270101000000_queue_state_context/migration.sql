-- Additive only: nothing is dropped, truncated, renamed, or rewritten.
-- Existing queue_state rows receive NULL for context_type and context_id.
-- Safe to run multiple times (idempotent).
ALTER TABLE "queue_state"
  ADD COLUMN IF NOT EXISTS "context_type" TEXT,
  ADD COLUMN IF NOT EXISTS "context_id" TEXT;
