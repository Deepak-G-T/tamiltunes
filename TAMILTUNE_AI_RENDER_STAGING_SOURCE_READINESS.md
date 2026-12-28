# TamilTune AI ML Service — Render Staging Source Readiness

**Worktree:** `F:\project\project-home-recs`  
**Local Staging Branch:** `staging/ai-discovery-ml` (branched from `release/v1.0.77`, uncommitted/untracked changes preserved)  
**Remote:** `origin` -> `https://github.com/Deepak-G-T/tamiltunes.git`  
**Production Repo:** `F:\project\project` (untouched)  
**Date:** 2026-12-28

---

## 1. Git Branch & Working Tree Inspection

- Created isolated local branch **`staging/ai-discovery-ml`** without committing, pushing, merging, or modifying `master`.
- All existing uncommitted AI Discovery changes and untracked files are preserved in the working tree:
  - **ML Service (`ml-service/`):** `Dockerfile`, `requirements.txt`, `.gitignore`, `.dockerignore`, `app/main.py`, `app/recommender.py`, `app/evaluation.py`, `tests/test_recommender.py`.
  - **Backend AI Discovery & Prisma:** `backend/prisma/schema.prisma`, `backend/prisma/migrations/20261228000000_ai_discovery/migration.sql`, `backend/src/app.js`, `backend/src/controllers/discoveryController.js`, `backend/src/routes/discoveryRoutes.js`, `backend/src/services/discovery/*`, `backend/test/discovery.test.js`.
  - **Frontend AI Discovery:** `frontend/src/App.jsx`, `frontend/src/components/layout/Sidebar.jsx`, `frontend/src/pages/Discovery.jsx`, `frontend/src/pages/Discovery.test.jsx`, `frontend/src/services/discoveryApi.js`.
  - **Local Ignore Hardening Added:** Created `ml-service/.gitignore` and `ml-service/.dockerignore` so `.venv/`, `.pytest_cache/`, and `__pycache__/` are excluded from future Git staging and Docker build contexts.

---

## 2. `ml-service/` Structure & Dockerfile Verification

| Requirement | Status | Verified Configuration |
|---|---|---|
| Required files (`Dockerfile`, `main.py`, `recommender.py`, `evaluation.py`, `requirements.txt`, `tests/`) | **PASS** | All present in `ml-service/`. |
| Working directory | **PASS** | `WORKDIR /app` |
| Dependency install | **PASS** | `COPY requirements.txt .` + `RUN pip install --no-cache-dir -r requirements.txt` (`fastapi>=0.115.0`, `uvicorn[standard]>=0.32.0`, `scikit-learn>=1.5.0`, `numpy>=1.26.0`, `pydantic>=2.9.0`, `pytest>=8.3.0`) |
| Non-root user | **PASS** | `RUN useradd --create-home --shell /bin/sh mluser && chown -R mluser:mluser /app` + `USER mluser` |
| Dynamic Render `PORT` & `0.0.0.0` bind | **PASS** | `CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001}"]` |
| Container health check | **PASS** | `HEALTHCHECK` probes `http://127.0.0.1:${PORT:-8001}/health` |
| `/health` & `X-Internal-Key` auth | **PASS** | `GET /health` returns `200 {"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`; `/recommend` and `/evaluate` enforce `X-Internal-Key` (`401` when `ML_INTERNAL_KEY` is set and missing/invalid). |

*Note: Local `docker build` could not run because Docker is not installed on this workstation; Render will execute the Docker build directly from `ml-service/Dockerfile` (Root Directory: `ml-service`).*

---

## 3. Safe GitHub Staging Strategy (Without Touching `master`)

1. Keep `master` and `.github/workflows/*` (`android-debug.yml`, `android-release.yml`, `backend-postgres-test.yml`) untouched.
2. Stage and commit ONLY the approved `staging/ai-discovery-ml` changes locally (`.gitignore` / `.dockerignore` ensure `.venv/` is excluded).
3. Push **only** `staging/ai-discovery-ml` to `origin` (`git push -u origin staging/ai-discovery-ml`) — do not open a PR into `master` or trigger production Render/Vercel deploys.
4. Point a separate **staging** Render Docker Web Service at branch `staging/ai-discovery-ml` with Root Directory `ml-service`, `Health Check Path` `/health`, and env var `ML_INTERNAL_KEY`.

---

## 4. Python Tests & Static Checks

- `.\.venv\Scripts\python.exe -m py_compile app\main.py app\recommender.py app\evaluation.py`: **PASS** (exit code `0`).
- `.\.venv\Scripts\python.exe -m pytest -v`: **6 passed, 0 failed** (`2.49s`):
  - `test_health_endpoint` — **PASS**
  - `test_hybrid_rank_prefers_matching_composer_and_penalizes_skips` — **PASS**
  - `test_empty_catalog_and_cold_start_via_fastapi` — **PASS**
  - `test_invalid_input_returns_422` — **PASS**
  - `test_evaluation_endpoint_and_metrics_against_baseline` — **PASS**
  - `test_internal_key_auth_enforced_when_configured` — **PASS**

---

## 5. Remaining Steps Requiring Your Approval

1. **Approval to Commit Locally** on `staging/ai-discovery-ml` (reviewing the exact staged file list first).
2. **Approval to Push `staging/ai-discovery-ml`** to `origin` (`Deepak-G-T/tamiltunes`).
3. **Approval to Create/Configure Staging Cloud Services** on Render (Docker web service for `ml-service` with `ML_INTERNAL_KEY`) and Neon (disposable staging branch `STAGING_DATABASE_URL` for `20261228000000_ai_discovery`).
