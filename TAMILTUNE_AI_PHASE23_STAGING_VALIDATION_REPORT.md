# TamilTune AI Discovery — Phase 23 Staging Catalogue Validation Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Staging Database Identity & Connectivity Check

- **Verified Staging Source (`backend/.env.staging`):**
  - **Hostname:** `ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech` (Neon branch `tamiltune-ai-staging`, confirmed non-production; no credentials printed or exposed).
  - **Database Name:** `tamiltunes_live`
  - **Query Parameters Observed:** `sslmode=require&channel_binding=require`
- **Staging Backend Health (`https://tamiltune-ai-backend-staging.onrender.com/api/health`):**
  - Returned `200 OK`: `{"status":"ok","uptime":10,"ready":true,"db":"ready"}`, confirming the staging Neon database is healthy and reachable from Render.
- **Direct Workstation-to-Neon Connectivity:** **BLOCKED (OS DNS Resolution Failure)**
  - `Resolve-DnsName ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech` (and `-pooler`) via the local OS DNS resolver returned no records, causing `PrismaClientInitializationError: Can't reach database server at ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech:5432` (while `Resolve-DnsName -Server 8.8.8.8` resolved the host).
  - Because `GET /api/songs` on the staging backend is protected by `loginGate` (`401 Unauthorized` without a user session) and Phase 23 forbids creating test users or writing to staging DB, direct `Song` / `TrackFeature` table counts from `tamiltunes_live` could not be queried from this workstation.

---

## 2. Read-Only Free-Provider `--dry-run` Catalogue Validation

Because `itunes.apple.com` is directly reachable from this workstation, we executed a read-only `--dry-run` enrichment and 12-mood validation across **120 live tracks** returned by `searchItunesFallback` for all 12 `MOOD_UNIVERSE` queries (plus `backend/scripts/enrich-catalogue.mjs --dry-run` on the local dev store):

### A. Coverage & Deduplication Metrics (Live Free-Provider Sample)
- **Raw Tracks Fetched:** `120` (across `12` mood queries)
- **Unique Tracks (`dryRun.totalTracks`):** `73`
- **Duplicate IDs Across Queries:** `47`
- **Duplicate Canonical Groups (`canonicalTrackKey`):** `20`
- **Before `TrackFeature` Coverage:** `0 / 73` (`0.0%`)
- **After `--dry-run` `TrackFeature` Coverage:** `73 / 73` (`100.0%` in-memory; `0` DB writes)

### B. Missing Metadata by Field (73 Unique Tracks)
| Field | Missing Before | Missing After `--dry-run` | Notes |
|---|---|---|---|
| `composer` | `120 / 120` raw | `73 / 73` unique | iTunes Search API does not expose composer; JioSaavn lookup is needed for composer enrichment. |
| `mood` | `120 / 120` raw | `72 / 73` unique | Only `1` track exceeded `>= 0.35` confidence without composer; `72` remained `null` (zero fabrication). |
| `tempo` | `120 / 120` raw | `73 / 73` unique | Not provided by iTunes/JioSaavn; preserved as `null`. |
| `energy` | `120 / 120` raw | `73 / 73` unique | Not provided by iTunes/JioSaavn; preserved as `null`. |
| `album` | `1 / 120` raw | `1 / 73` unique | `72 / 73` had genuine album/movie metadata. |
| `genre` | `0` | `0` | Preserved from iTunes `primaryGenreName` (e.g. `Tamil`, `Indian`). |

### C. Tamil-Language Classification (120 Raw Tracks)
- **`tamil`:** `28` tracks
- **`non_tamil`:** `44` tracks
- **`unknown`:** `48` tracks
- **Bug Found & Fixed During Validation:** `classifyTamilTrack()` in `backend/src/services/discovery/moodUniverse.js` called `(song.singers || []).join(' ')`, which threw `TypeError` when `itunesProvider.js` passed `singers` as a string. Fixed to handle both arrays and strings safely.

### D. Provider Request Volume & Processing Time Estimate
- **Measured iTunes Free-Provider Latency:** `1,305 ms` for `12` requests (`108.8 ms` average per request).
- **Measured In-Memory Enrichment Time:** `17 ms` for `120` raw / `73` unique tracks (`~0.23 ms` per track).
- **Estimated Full Staging Enrichment Cost (per 100–500 tracks needing core provider lookup):**
  - **Without provider lookup (local `Song` normalization + `TrackFeature` backfill):** `0` external requests, `< 0.5 s` total.
  - **With 1 free-provider lookup per missing-core track:** `1` request/track (`~11–55 s` for `100–500` tracks at `~110 ms/request`, or `~1–2 min` with `batchSize = 25` and JioSaavn rate-limit headroom).

---

## 3. All 12 Moods Tested on Enriched Catalogue

All 12 `MOOD_UNIVERSE` categories returned `5` Tamil-eligible tracks with **`0` `non_tamil` leaks**:

| Mood | Count | Non-Tamil Leaks | Top Ranked Tracks |
|---|---|---|---|
| `heartbreak` | 5 | 0 | *Breakup (Mashup)* (`0.4865`), *Aasa Kooda* (`0.1881`), *Chinna Ponnu* (`0.1881`) |
| `love` | 5 | 0 | *Kannazhaga (The Kiss of Love)* (`0.1881`), *Chinna Ponnu* (`0.1881`), *Mundhinam* (`0.1449`) |
| `romantic` | 5 | 0 | *Melody* (`0.1881`), *Vaarayo Vaarayo* (`0.1449`), *Melody* (`0.1081`) |
| `rainy-night` | 5 | 0 | *The Night We Met* (`0.1081`), *Aasa Kooda* (`0.08`), *Arabic Kuthu* (`0.08`) |
| `peaceful-morning` | 5 | 0 | *Vaarayo Vaarayo* (`0.1449`), *Aasa Kooda* (`0.08`), *Arabic Kuthu* (`0.08`) |
| `motivation` | 5 | 0 | *Arabic Kuthu* (`0.253`), *Naa Ready* (`0.253`), *Vikram (Title Track)* (`0.1449`) |
| `travel` | 5 | 0 | *Aasa Kooda* (`0.08`), *Arabic Kuthu* (`0.08`), *Vikram (Title Track)* (`0.08`) |
| `celebration` | 5 | 0 | *Arabic Kuthu* (`0.253`), *Vikram (Title Track)* (`0.1449`), *Kannazhaga* (`0.1449`) |
| `relaxation` | 5 | 0 | *Vaarayo Vaarayo* (`0.1449`), *Aasa Kooda* (`0.08`), *Arabic Kuthu* (`0.08`) |
| `loneliness` | 5 | 0 | *Melody* (`0.1449`), *Aasa Kooda* (`0.08`), *Arabic Kuthu* (`0.08`) |
| `nostalgia` | 5 | 0 | *Vaarayo Vaarayo* (`0.2422`), *Kannazhaga* (`0.2422`), *Mundhinam* (`0.2422`) |
| `late-night` | 5 | 0 | *The Night We Met* (`0.1081`), *Aasa Kooda* (`0.08`), *Arabic Kuthu* (`0.08`) |

---

## 4. Existing Test Suites (Re-run After `moodUniverse.js` Fix)

| Suite | Result | Details |
|---|---|---|
| **Backend Full Suite** (`npm test --prefix backend`) | **PASS** | Exit code `0` (`2m 17s`, in-memory fallback store), including `discovery.test.js` and `catalogue-enrichment.test.js`. |
| **Python ML Suite** (`pytest -v` in `ml-service`) | **PASS** | `9 passed, 0 failed` (`2.07 s`). |
| **Frontend Vitest** (`npm test --prefix frontend`) | **PASS** | `80` test files, `620` tests passed (`3.55 s`). |

---

## 5. Safety Confirmation

- Zero database migrations, inserts, updates, deletes, or truncations were executed.
- Staging database (`tamiltunes_live` on `ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech`), production databases/services, and `F:\project\project` remain untouched.
- No commits, pushes, or deployments were performed.
