-- Additive, backward-compatible migration: default existing and new UserTaste rows to ["tamil"].
ALTER TABLE "user_taste" ADD COLUMN "languages" TEXT[] NOT NULL DEFAULT ARRAY['tamil']::TEXT[];
