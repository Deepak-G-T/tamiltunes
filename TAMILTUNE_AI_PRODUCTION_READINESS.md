# TamilTune AI Discovery Production Readiness

## Required Environment Variables (Names Only — Never Commit Values)
- `DATABASE_URL` — PostgreSQL connection string (Neon)
- `ML_SERVICE_URL` — Optional URL of deployed Python FastAPI service (`ml-service`). If omitted or unreachable, Node.js automatically falls back to `node-hybrid-fallback-v1`.
- `ML_INTERNAL_KEY` — Optional shared header (`X-Internal-ML-Key`) between Node.js and Python ML service (never exposed to frontend).

## Deployment Checklist
1. Apply additive Prisma migration `20261228000000_ai_discovery` (`npx prisma migrate deploy`).
2. Deploy `ml-service/Dockerfile` (optional; Node.js fallback remains active if unavailable).
3. Deploy Node.js backend (`backend/`) and React frontend (`frontend/`).
4. Keep `com.tamiltunes.app` signing credentials in GitHub Actions Secrets (`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`).
