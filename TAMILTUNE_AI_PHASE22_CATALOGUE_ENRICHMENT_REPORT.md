# TamilTune AI Discovery — Phase 22 Catalogue Enrichment Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml`  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Schema & Provider Metadata Findings

1. **Prisma `Song` & `TrackFeature` Models (`backend/prisma/schema.prisma`):**
   - `Song` stores `id`, `title`, `artist`, `album`, `composer`, `singers[]`, `movie`, `year`, and `language`, but has no `genre`, `mood`, `tempo`, or `energy` columns.
   - `TrackFeature` stores `trackId` (`@unique`), `mood`, `tempo`, `energy`, and `featureVector` (`Json @default("{}")`), enabling rich provenance, confidence scores, normalized `genre`/`composer`/`singers`/`album`/`year`/`language`, and `missingFields` tracking **without any database migration**.
2. **Free Provider Metadata Gaps:**
   - **JioSaavn (`jiosaavnProvider.js`):** Provides `composer`, `singers`, `movie`, `album`, `year`, and `language`, but does not provide acoustic BPM (`tempo`) or `energy`.
   - **iTunes Search API (`itunesProvider.js`):** Previously omitted `item.primaryGenreName`; updated `itunesProvider.js` to preserve `genre: item.primaryGenreName` when present. Neither provider supplies genuine BPM/energy floats, so `tempo` and `energy` remain `null` unless genuinely supplied.

---

## 2. Implemented Changes

| File | Purpose |
|---|---|
| `backend/src/services/discovery/catalogueEnrichment.js` | Safe enrichment pipeline: `auditTrackMetadata()`, `inferMoodWithConfidence()` (threshold `>= 0.35`, never forces mood on sparse tracks), `enrichTrackMetadata()` (no fabrication, confidence + per-field provenance in `featureVector`, `unknown` language preservation), and `enrichCatalogueBatch()` (deduplicates `song.id`, processes in batches, catches per-track errors, upserts idempotently by `trackId`, reports before/after coverage). |
| `backend/src/services/music/itunesProvider.js` | Preserves genuine `primaryGenreName` as `genre` on iTunes fallback results. |
| `backend/src/controllers/discoveryController.js` | `loadCatalogAndUserContext()` merges persisted `TrackFeature` fields (`mood`, `tempo`, `energy`, `featureVector.genre/composer/album/year/language`) and runs zero-network in-memory `enrichTrackMetadata()` so `hybrid-v3` always receives normalized features. |
| `backend/src/services/discovery/discoveryEngine.js` | Adds `genre` to `trackTokens()` and `mlCandidates` payload for `hybrid-v3`. |
| `ml-service/app/recommender.py` | Includes `genre` in `_track_text()` TF-IDF content similarity. |
| `backend/scripts/enrich-catalogue.mjs` | Safe batch CLI runner (`--dry-run`, `--limit`, `--provider-lookup`) for local/staging `TrackFeature` population without touching `Song` or user tables. |
| `backend/test/catalogue-enrichment.test.js` | Regression suite covering missing-field auditing, zero-fabrication guarantees, Tamil/Hindi/English/unknown language classification, free-provider provenance, idempotent duplicate-free batching, error resilience, all 12 moods, and `hybrid-v3` personalization. |
| `backend/package.json` | Added `&& node test/catalogue-enrichment.test.js` to `"scripts.test"`. |

---

## 3. Catalogue Coverage & Validation Results

- **Controlled Catalogue Sample (`catalogue-enrichment.test.js`):**
  - `TrackFeature` coverage measured `beforePopulated: 0 / 4 (0.0000)` → `afterPopulated: 4 / 4 (1.0000)` with deduplicated `song.id` inputs and `4` unique `TrackFeature` rows after re-running (`0` duplicates created).
  - Sparse tracks kept `mood: null`, `tempo: null`, `energy: null`, `composer: null`, `year: null`, and `language: 'unknown'` without fabrication.
  - All 12 `MOOD_UNIVERSE` moods returned Tamil-eligible recommendations while excluding `hindi_leak`, and personalized `UserMusicPreference` recommendations passed.
- **Local CLI Dry-Run (`node scripts/enrich-catalogue.mjs --dry-run`):** Executed cleanly (`exit 0`, `totalTracks: 0` in local dev in-memory store).

---

## 4. Full Verification Suite Results

| Suite | Command | Result | Details |
|---|---|---|---|
| **Backend Full Suite** | `npm test --prefix F:\project\project-home-recs\backend` | **PASS** | Exit code `0` (`2m 19s`, in-memory fallback store), including `discovery.test.js` and `catalogue-enrichment.test.js`. |
| **Python ML Suite** | `.\.venv\Scripts\python.exe -m pytest -v` (in `ml-service`) | **PASS** | `9 passed, 0 failed` (`1.87 s`). |
| **Frontend Vitest + Lint + Build** | `npm test`, `npm run lint`, `npm run build` (in `frontend`) | **PASS** | `80` test files (`620` tests) passed (`3.72 s`), `oxlint` `0` errors, `vite build` `1.12 s` (PWA precache `97` entries, `1859.15 KiB`). |
| **Playwright Desktop & Mobile Audit** | `node phase11_audit_ui.mjs` | **PASS** | Desktop (`1280x800`): `overflow: false`, `pageErrors: []`, `homeRetryRecovered: true`, `feedbackCalls: 2`, `savedPrefs` verified. Mobile (`390x844`): `overflow: false`, `pageErrors: []`. |

---

## 5. Safety Confirmation

- No paid APIs used and no missing metadata fabricated.
- No database migrations, resets, deletions, or truncations performed.
- Production repo (`F:\project\project`), production databases/services, and `master` remain untouched.
- No commits, pushes, or deployments performed.
