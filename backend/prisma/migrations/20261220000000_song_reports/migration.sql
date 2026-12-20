-- CreateEnum
CREATE TYPE "SongReportReason" AS ENUM ('WRONG_SONG', 'WRONG_METADATA', 'WONT_PLAY', 'BAD_QUALITY');

-- CreateEnum
CREATE TYPE "SongReportStatus" AS ENUM ('PENDING', 'REVIEWING', 'RESOLVED', 'REJECTED');

-- CreateTable
CREATE TABLE "song_reports" (
    "id" TEXT NOT NULL,
    "song_id" TEXT NOT NULL,
    "provider_id" TEXT,
    "song_title" TEXT,
    "song_artist" TEXT,
    "user_id" TEXT,
    "reason" "SongReportReason" NOT NULL,
    "diagnostics" JSONB,
    "status" "SongReportStatus" NOT NULL DEFAULT 'PENDING',
    "admin_note" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "song_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "song_reports_song_id_idx" ON "song_reports"("song_id");

-- CreateIndex
CREATE INDEX "song_reports_status_idx" ON "song_reports"("status");

-- CreateIndex
CREATE INDEX "song_reports_reason_idx" ON "song_reports"("reason");

-- CreateIndex
CREATE INDEX "song_reports_created_at_idx" ON "song_reports"("created_at");
