# TamilTune AI Discovery — Phase 26 Staging Diagnostics Report

**Repository:** `F:\project\project-home-recs`  
**Branch:** `staging/ai-discovery-ml` (`HEAD`: `d76763d`)  
**Production Repo (`F:\project\project`):** Untouched  
**Date:** 2026-12-28  

---

## 1. Git Change Review (Approved AI Discovery vs Unrelated Files)

### Approved AI Discovery Files (For Staging Commit Upon Approval)
- **Backend:** `backend/package.json`, `backend/src/app.js`, `backend/src/controllers/discoveryController.js`, `backend/src/prisma/client.js`, `backend/src/routes/adminRoutes.js`, `backend/src/services/discovery/discoveryEngine.js`, `backend/src/services/discovery/moodUniverse.js`, `backend/src/services/discovery/catalogueAudit.js`, `backend/src/services/discovery/catalogueEnrichment.js`, `backend/src/services/music/itunesProvider.js`, `backend/scripts/enrich-catalogue.mjs`
- **Backend Tests:** `backend/test/cors-native.test.js`, `backend/test/discovery.test.js`, `backend/test/catalogue-enrichment.test.js`, `backend/test/catalogue-audit-endpoint.test.js`
- **Frontend:** `frontend/src/pages/Discovery.jsx`, `frontend/src/services/discoveryApi.js`
- **ML Service:** `ml-service/app/main.py`, `ml-service/app/recommender.py`, `ml-service/tests/test_recommender.py`

### Unrelated Search/Quota Files (Excluded — Never Stage)
- `backend/src/controllers/musicController.js`
- `backend/src/services/music/providerManager.js`
- `backend/src/services/music/searchHelpers.js`
- `backend/src/services/music/youtubeIframeProvider.js`
- `backend/test/search-catalogue-quota.test.js`

---

## 2. Phase 25 `catalogue-audit` Endpoint Review

- **Route:** `GET /api/admin/discovery/catalogue-audit`
- **Auth & RBAC:** Protected by `requireAdmin` (`requireAuth` JWT + DB `isActive` + `role === 'admin'` + `ADMIN_EMAILS`).
- **Staging-Only Gate:** `isStagingDiagnosticsEnabled()` returns `404` in production (`APP_ENV=production` or `tamiltunes-backend`) and allows staging (`APP_ENV=staging` or `RENDER_SERVICE_NAME` containing `staging` or `ENABLE_STAGING_CATALOGUE_AUDIT=true`).
- **Privacy & Safety:** Aggregate counts only (`totalSongs`, `visibleSongs`, `totalTrackFeatures`, `matchedTrackFeatures`, `unmatchedSongs`, `languageCounts`, `duplicates`, `metadataCoverageByField`). Zero user PII, zero credentials, zero DB writes.

---

## 3. Staging Deployment Instructions (Pending Explicit User Approval)

1. Stage and commit **only** the approved AI Discovery files on `staging/ai-discovery-ml`.
2. Push `staging/ai-discovery-ml` to `origin` (never `master`).
3. Deploy/redeploy `tamiltune-ai-backend-staging` and `tamiltunes-1` (ML) on Render staging, and Vercel Preview on `staging/ai-discovery-ml`.
4. With an authenticated staging admin JWT, call:
   `GET https://tamiltune-ai-backend-staging.onrender.com/api/admin/discovery/catalogue-audit`
5. Save the aggregate JSON output (zero PII/credentials) and proceed to Phase 27 enrichment approval.

**Current Status:** Live `GET /api/admin/discovery/catalogue-audit` execution is **PENDING** user authorization to commit, push, and deploy `staging/ai-discovery-ml`.
