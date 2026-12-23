CREATE TABLE "playlist_metadata" (
  "playlistId" TEXT PRIMARY KEY REFERENCES "playlists"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "tracks" JSONB NOT NULL
);
