-- TamilTune 2.0 Phase 1 — Canonical Music Catalogue (Additive Only)
-- Nothing is dropped, truncated, renamed, or rewritten. Safe to run multiple times.

CREATE TABLE IF NOT EXISTS "metadata_sources" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "source_type" TEXT NOT NULL,
  "trust_score" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "playback_capable" BOOLEAN NOT NULL DEFAULT false,
  "terms_url" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "metadata_sources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "movies" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "normalized_title" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'tamil',
  "release_year" INTEGER,
  "release_date" TIMESTAMP(3),
  "date_precision" TEXT,
  "poster_url" TEXT,
  "synopsis" TEXT,
  "tmdb_id" TEXT,
  "source_id" TEXT,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "movies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "movies_tmdb_id_key" ON "movies"("tmdb_id");
CREATE INDEX IF NOT EXISTS "movies_normalized_title_idx" ON "movies"("normalized_title");
CREATE INDEX IF NOT EXISTS "movies_language_release_year_idx" ON "movies"("language", "release_year" DESC);

CREATE TABLE IF NOT EXISTS "album_tracks" (
  "id" TEXT NOT NULL,
  "album_id" TEXT NOT NULL,
  "song_id" TEXT NOT NULL,
  "source_id" TEXT,
  "disc_number" INTEGER NOT NULL DEFAULT 1,
  "track_number" INTEGER,
  "membership_type" TEXT NOT NULL DEFAULT 'original',
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "album_tracks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "album_tracks_album_id_song_id_key" ON "album_tracks"("album_id", "song_id");
CREATE INDEX IF NOT EXISTS "album_tracks_song_id_idx" ON "album_tracks"("song_id");
CREATE INDEX IF NOT EXISTS "album_tracks_album_id_disc_number_track_number_idx" ON "album_tracks"("album_id", "disc_number", "track_number");

CREATE TABLE IF NOT EXISTS "song_artist_credits" (
  "id" TEXT NOT NULL,
  "song_id" TEXT NOT NULL,
  "artist_id" TEXT NOT NULL,
  "source_id" TEXT,
  "role" TEXT NOT NULL,
  "credit_order" INTEGER NOT NULL DEFAULT 0,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "song_artist_credits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "song_artist_credits_song_id_artist_id_role_key" ON "song_artist_credits"("song_id", "artist_id", "role");
CREATE INDEX IF NOT EXISTS "song_artist_credits_artist_id_role_idx" ON "song_artist_credits"("artist_id", "role");
CREATE INDEX IF NOT EXISTS "song_artist_credits_song_id_role_credit_order_idx" ON "song_artist_credits"("song_id", "role", "credit_order");

CREATE TABLE IF NOT EXISTS "album_artist_credits" (
  "id" TEXT NOT NULL,
  "album_id" TEXT NOT NULL,
  "artist_id" TEXT NOT NULL,
  "source_id" TEXT,
  "role" TEXT NOT NULL,
  "credit_order" INTEGER NOT NULL DEFAULT 0,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "album_artist_credits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "album_artist_credits_album_id_artist_id_role_key" ON "album_artist_credits"("album_id", "artist_id", "role");
CREATE INDEX IF NOT EXISTS "album_artist_credits_artist_id_role_idx" ON "album_artist_credits"("artist_id", "role");

CREATE TABLE IF NOT EXISTS "movie_song_links" (
  "id" TEXT NOT NULL,
  "movie_id" TEXT NOT NULL,
  "song_id" TEXT NOT NULL,
  "source_id" TEXT,
  "link_type" TEXT NOT NULL DEFAULT 'soundtrack',
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "movie_song_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "movie_song_links_movie_id_song_id_key" ON "movie_song_links"("movie_id", "song_id");
CREATE INDEX IF NOT EXISTS "movie_song_links_song_id_idx" ON "movie_song_links"("song_id");
CREATE INDEX IF NOT EXISTS "movie_song_links_movie_id_link_type_idx" ON "movie_song_links"("movie_id", "link_type");

CREATE TABLE IF NOT EXISTS "artist_aliases" (
  "id" TEXT NOT NULL,
  "artist_id" TEXT NOT NULL,
  "source_id" TEXT,
  "alias" TEXT NOT NULL,
  "normalized_alias" TEXT NOT NULL,
  "script" TEXT NOT NULL DEFAULT 'en',
  CONSTRAINT "artist_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "artist_aliases_artist_id_normalized_alias_key" ON "artist_aliases"("artist_id", "normalized_alias");
CREATE INDEX IF NOT EXISTS "artist_aliases_normalized_alias_idx" ON "artist_aliases"("normalized_alias");

CREATE TABLE IF NOT EXISTS "album_aliases" (
  "id" TEXT NOT NULL,
  "album_id" TEXT NOT NULL,
  "source_id" TEXT,
  "alias" TEXT NOT NULL,
  "normalized_alias" TEXT NOT NULL,
  "script" TEXT NOT NULL DEFAULT 'en',
  CONSTRAINT "album_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "album_aliases_album_id_normalized_alias_key" ON "album_aliases"("album_id", "normalized_alias");
CREATE INDEX IF NOT EXISTS "album_aliases_normalized_alias_idx" ON "album_aliases"("normalized_alias");

CREATE TABLE IF NOT EXISTS "movie_aliases" (
  "id" TEXT NOT NULL,
  "movie_id" TEXT NOT NULL,
  "source_id" TEXT,
  "alias" TEXT NOT NULL,
  "normalized_alias" TEXT NOT NULL,
  "script" TEXT NOT NULL DEFAULT 'en',
  CONSTRAINT "movie_aliases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "movie_aliases_movie_id_normalized_alias_key" ON "movie_aliases"("movie_id", "normalized_alias");
CREATE INDEX IF NOT EXISTS "movie_aliases_normalized_alias_idx" ON "movie_aliases"("normalized_alias");

CREATE TABLE IF NOT EXISTS "provider_track_mappings" (
  "id" TEXT NOT NULL,
  "song_id" TEXT NOT NULL,
  "source_id" TEXT NOT NULL,
  "external_id" TEXT NOT NULL,
  "isrc" TEXT,
  "match_confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  "last_checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "provider_track_mappings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "provider_track_mappings_source_id_external_id_key" ON "provider_track_mappings"("source_id", "external_id");
CREATE INDEX IF NOT EXISTS "provider_track_mappings_song_id_idx" ON "provider_track_mappings"("song_id");
CREATE INDEX IF NOT EXISTS "provider_track_mappings_isrc_idx" ON "provider_track_mappings"("isrc");

CREATE TABLE IF NOT EXISTS "provider_availability" (
  "id" TEXT NOT NULL,
  "mapping_id" TEXT NOT NULL,
  "region_code" TEXT NOT NULL,
  "is_streamable" BOOLEAN NOT NULL DEFAULT false,
  "is_downloadable" BOOLEAN NOT NULL DEFAULT false,
  "reason_code" TEXT,
  "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3),
  CONSTRAINT "provider_availability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "provider_availability_mapping_id_region_code_key" ON "provider_availability"("mapping_id", "region_code");
CREATE INDEX IF NOT EXISTS "provider_availability_region_code_is_streamable_idx" ON "provider_availability"("region_code", "is_streamable");

-- Foreign keys added idempotently, verified by table, local columns, referenced table,
-- referenced columns, confdeltype (ON DELETE action), and confupdtype (ON UPDATE CASCADE).
-- Fails loudly if an equivalent FK exists with mismatched actions or if a constraint name collides.
DO $$
DECLARE
  fk RECORD;
  existing_fk RECORD;
  expected_del_code "char";
  expected_upd_code CONSTANT "char" := 'c'; -- CASCADE
BEGIN
  FOR fk IN
    SELECT * FROM (VALUES
      ('movies',                  'source_id',  'metadata_sources',        'id', 'movies_source_id_fkey',                  'SET NULL'),
      ('album_tracks',            'album_id',   'albums',                  'id', 'album_tracks_album_id_fkey',             'CASCADE'),
      ('album_tracks',            'song_id',    'songs',                   'id', 'album_tracks_song_id_fkey',              'CASCADE'),
      ('album_tracks',            'source_id',  'metadata_sources',        'id', 'album_tracks_source_id_fkey',            'SET NULL'),
      ('song_artist_credits',     'song_id',    'songs',                   'id', 'song_artist_credits_song_id_fkey',       'CASCADE'),
      ('song_artist_credits',     'artist_id',  'artists',                 'id', 'song_artist_credits_artist_id_fkey',     'CASCADE'),
      ('song_artist_credits',     'source_id',  'metadata_sources',        'id', 'song_artist_credits_source_id_fkey',     'SET NULL'),
      ('album_artist_credits',    'album_id',   'albums',                  'id', 'album_artist_credits_album_id_fkey',     'CASCADE'),
      ('album_artist_credits',    'artist_id',  'artists',                 'id', 'album_artist_credits_artist_id_fkey',    'CASCADE'),
      ('album_artist_credits',    'source_id',  'metadata_sources',        'id', 'album_artist_credits_source_id_fkey',    'SET NULL'),
      ('movie_song_links',        'movie_id',   'movies',                  'id', 'movie_song_links_movie_id_fkey',         'CASCADE'),
      ('movie_song_links',        'song_id',    'songs',                   'id', 'movie_song_links_song_id_fkey',          'CASCADE'),
      ('movie_song_links',        'source_id',  'metadata_sources',        'id', 'movie_song_links_source_id_fkey',        'SET NULL'),
      ('artist_aliases',          'artist_id',  'artists',                 'id', 'artist_aliases_artist_id_fkey',          'CASCADE'),
      ('artist_aliases',          'source_id',  'metadata_sources',        'id', 'artist_aliases_source_id_fkey',          'SET NULL'),
      ('album_aliases',           'album_id',   'albums',                  'id', 'album_aliases_album_id_fkey',            'CASCADE'),
      ('album_aliases',           'source_id',  'metadata_sources',        'id', 'album_aliases_source_id_fkey',           'SET NULL'),
      ('movie_aliases',           'movie_id',   'movies',                  'id', 'movie_aliases_movie_id_fkey',            'CASCADE'),
      ('movie_aliases',           'source_id',  'metadata_sources',        'id', 'movie_aliases_source_id_fkey',           'SET NULL'),
      ('provider_track_mappings', 'song_id',    'songs',                   'id', 'provider_track_mappings_song_id_fkey',   'CASCADE'),
      ('provider_track_mappings', 'source_id',  'metadata_sources',        'id', 'provider_track_mappings_source_id_fkey', 'CASCADE'),
      ('provider_availability',   'mapping_id', 'provider_track_mappings', 'id', 'provider_availability_mapping_id_fkey',  'CASCADE')
    ) AS t(src_table, src_col, ref_table, ref_col, constraint_name, on_delete_action)
  LOOP
    expected_del_code := CASE fk.on_delete_action
      WHEN 'CASCADE' THEN 'c'::"char"
      WHEN 'SET NULL' THEN 'n'::"char"
      WHEN 'RESTRICT' THEN 'r'::"char"
      WHEN 'NO ACTION' THEN 'a'::"char"
      WHEN 'SET DEFAULT' THEN 'd'::"char"
      ELSE NULL
    END;

    IF expected_del_code IS NULL THEN
      RAISE EXCEPTION 'Unsupported expected ON DELETE action "%" for %.%', fk.on_delete_action, fk.src_table, fk.constraint_name;
    END IF;

    SELECT c.conname, c.confdeltype, c.confupdtype
      INTO existing_fk
    FROM pg_constraint c
    JOIN pg_class src ON src.oid = c.conrelid
    JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_class ref ON ref.oid = c.confrelid
    JOIN pg_namespace ref_ns ON ref_ns.oid = ref.relnamespace
    WHERE c.contype = 'f'
      AND src_ns.nspname = current_schema()
      AND ref_ns.nspname = current_schema()
      AND src.relname = fk.src_table
      AND ref.relname = fk.ref_table
      AND (
        SELECT array_agg(a.attname::text ORDER BY u.ord)
        FROM unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = src.oid AND a.attnum = u.attnum
      ) = ARRAY[fk.src_col]::text[]
      AND (
        SELECT array_agg(a.attname::text ORDER BY u.ord)
        FROM unnest(c.confkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = ref.oid AND a.attnum = u.attnum
      ) = ARRAY[fk.ref_col]::text[]
    LIMIT 1;

    IF FOUND THEN
      IF existing_fk.confdeltype <> expected_del_code OR existing_fk.confupdtype <> expected_upd_code THEN
        RAISE EXCEPTION
          'Foreign key action mismatch on %.% (existing constraint %): %.% -> %.% expected confdeltype=% (%) / confupdtype=% (CASCADE), found confdeltype=% / confupdtype=%. Refusing to silently accept or drop/replace.',
          current_schema(), fk.src_table, existing_fk.conname,
          fk.src_table, fk.src_col, fk.ref_table, fk.ref_col,
          expected_del_code, fk.on_delete_action, expected_upd_code,
          existing_fk.confdeltype, existing_fk.confupdtype;
      END IF;
    ELSE
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(%I) ON DELETE %s ON UPDATE CASCADE',
        fk.src_table,
        fk.constraint_name,
        fk.src_col,
        fk.ref_table,
        fk.ref_col,
        fk.on_delete_action
      );
    END IF;
  END LOOP;
END $$;

-- Seed canonical metadata sources idempotently
INSERT INTO "metadata_sources" ("id", "name", "source_type", "trust_score", "playback_capable", "is_active")
VALUES
  ('editorial', 'TamilTune Editorial', 'editorial', 1.0, false, true),
  ('jiosaavn', 'JioSaavn', 'provider', 0.85, true, true),
  ('itunes', 'Apple iTunes Search', 'provider', 0.90, false, true),
  ('youtube', 'YouTube IFrame Embed', 'provider', 0.70, true, true),
  ('community', 'Community Reports', 'community', 0.40, false, true)
ON CONFLICT ("id") DO NOTHING;
