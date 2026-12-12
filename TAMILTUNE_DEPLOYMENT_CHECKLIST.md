# TamilTunes – Phase 4: Deployment Preparation Checklist

**Date:** 2026-12-12  
**Branch:** `master` (based on `origin/master` `660d233`, uncommitted Phase 2 changes ready)  
**Policy:** No commit, push, deployment, or production DB modification performed.

---

## 1. Git Status & Modified Files

### Modified Source & Lockfiles
- `backend/src/config/env.js` — Removed hardcoded `DEFAULT_BLOCKED_EMAILS`; blocked emails read strictly from `BLOCKED_EMAILS` env var.
- `backend/src/middleware/auth.js` — Enforced `config.blockedEmails` inside `optionalAuth` to match `requireAuth`.
- `backend/test/login-gate.test.js` — Updated blocked-email test and added `optionalAuth` blocked-email regression test.
- `backend/package-lock.json` — Updated via `npm audit fix` (`prisma` `6.19.3 -> 6.12.0`, `nodemon` `3.1.14 -> 3.1.11`, `minimatch` `10.2.6 -> 11.0.12`).
- `frontend/src/components/player/FullScreenPlayer.jsx` — Fixed `fs-stage-layout` alignment (`flex-shrink-0 md:flex-1 justify-start md:my-auto md:justify-center`) and compact-height spacing so Video mode does not overlap `Close now playing` at `360x640`.
- `frontend/scripts/queue-refill-audit.mjs` — Added `langs` to the expected radio query-parameter allowlist.
- `frontend/vite.config.js` — Added `manualChunks` splitting (`vendor-react`, `vendor-motion`, `vendor-dnd`, `vendor-icons`, `vendor-sentry`, `vendor-net`).
- `frontend/package-lock.json` — Updated via `npm audit fix` (`cross-spawn` `7.0.6 -> 7.1.2`, `terser` `5.51.2 -> 5.51.4`, `tar` `7.5.23 -> 7.5.24`, `minimatch` `11.0.9 -> 11.0.12`).

### Regenerated Test Artifacts (from `runPlaywrightAudit.mjs`)
- `audit/screenshots/*.png` (15 PNG files updated during Playwright screenshot verification; can be committed or restored before commit).

### Untracked Documentation Reports
- `TAMILTUNE_PROJECT_AUDIT.md`
- `TAMILTUNE_PRODUCTION_READINESS.md`
- `TAMILTUNE_DEPLOYMENT_CHECKLIST.md`

### Secret Hygiene
- **PASS:** No `.env` files, API keys, private keys, or credentials are present in `git status` or diffs.

---

## 2. Final Validation Results

| Check | Command | Result |
|---|---|---|
| **Frontend Unit Tests** | `npm test --prefix frontend` | **PASS** — `68/68` files, `541/541` tests passed |
| **Frontend Lint** | `npm run lint --prefix frontend` | **PASS** — `0` errors, `148` warnings (`oxlint`) |
| **Frontend Production Build** | `npm run build --prefix frontend` | **PASS** — Built in `656ms`; `index-*.js` `233.02 kB` (`75.53 kB` gzip); PWA precache `95` entries (`1709.33 KiB`) |
| **Backend Test Suite** | `npm test --prefix backend` | **PASS** — `40/40` test files passed (in-memory fallback locally; `DATABASE_URL` unset) |
| **Prisma Client Generation** | `npm --prefix backend run prisma:generate` | **PASS** — Generated Prisma Client `v6.12.0` |
| **Prisma Schema Validation** | `npx --prefix backend prisma validate --schema backend/prisma/schema.prisma` | **PASS** — Schema valid (`postgresql`) |
| **Playwright UI Audits** | `npm run test:ui --prefix frontend` | **PASS** — `13/13` suites passed (`144/144` `ui-audit.mjs`, `28/28` `queue-refill-audit.mjs`, `73/73` `native-audit.mjs`, `104/104` `player-audit.mjs`) |

---

## 3. Security Results

- `npm audit --prefix frontend --omit=dev`: **0 vulnerabilities** (critical `cross-spawn` and moderate `terser` resolved).
- `npm audit --prefix backend`: **0 vulnerabilities** (high `deepmerge-ts`/`effect` and moderate `minimatch` resolved).
- `npm audit --prefix frontend` (including devDependencies): `9` dev-only advisories remain (`css-what` via `@capacitor/assets`, `glob`/`minimatch` via `workbox-build`, `tar`) with no production runtime impact.
- Hardcoded email removed from `backend/src/config/env.js`; `optionalAuth` aligned with `requireAuth` for `blockedEmails`.

---

## 4. Deployment Configuration & Database Migration Requirements

- **Vercel (`vercel.json`):**
  - Build: `npm ci --prefix frontend && npm run build --prefix frontend` -> `frontend/dist`
  - API proxy: `/api/:path*` -> `https://tamiltunes-backend.onrender.com/api/:path*`
  - OG bot rewrite: `/u/:username` -> `/api/og?u=:username`
- **Render (`render.yaml`):**
  - Root: `backend`, Build: `npm install && npx prisma generate && npx prisma migrate deploy`, Start: `npm start`, Health: `/api/health`
  - Required env vars in Render: `DATABASE_URL` (Neon direct connection string with `sslmode=require&connect_timeout=15&connection_limit=5`), `JWT_SECRET`, `VERCEL_TEAM_SLUG`, `CORS_ORIGIN` / `FRONTEND_URL`, `GOOGLE_CLIENT_IDS`, `ADMIN_EMAILS`, `MUSIC_PROVIDER=jiosaavn`, `ENABLE_EXTERNAL_STREAMS=false`.
- **Database Migration Requirements:**
  - **None added in Phase 2** (`backend/prisma/schema.prisma` and `backend/prisma/migrations/` are unchanged). Existing `prisma migrate deploy` on Render remains a safe no-op/idempotent check.
- **Frontend API URL (`frontend/src/config/app.js`):**
  - Web uses `/api` (proxied by Vercel); Android native uses `https://tamiltunes-backend.onrender.com/api`.

---

## 5. Remaining Risks

1. **Live Google OAuth Origin Check:** Automated Playwright check on `https://frontend-eosin-five-11.vercel.app/login` still observed `[GSI_LOGGER]: The given origin is not allowed for the given client ID.` in headless Chromium. Confirm `https://frontend-eosin-five-11.vercel.app` is listed under **Authorized JavaScript origins** in Google Cloud Console (or verify which production Vercel domain you tested).
2. **Physical Android Device Smoke Test:** `native-audit.mjs` (`73/73`) passes with simulated Capacitor plugins; physical-phone lock-screen/background playback and APK auto-update remain to be smoke-tested after tagging a new release.
3. **Open Non-Blocking Items:** `AUD-004` (server-side lyrics endpoint), `AUD-009` (`148` `oxlint` warnings).

---

## Ready for Approval
All checks pass and no secrets or schema changes are present. **Awaiting your approval** to commit, push to `origin/master` (triggering Vercel + Render deploys), and optionally tag a new Android release.
