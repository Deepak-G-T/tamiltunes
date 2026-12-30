# TamilTunes Deployment Runbook (`feature/smart-queue`)

All commands below are written for **Windows PowerShell** inside `F:\project\project-smart-queue`.

## 1. Neon Scratch Database Test (Pre-Merge)

1. Set `TEST_DATABASE_URL` to a disposable Neon scratch database (never production):
   ```powershell
   $env:TEST_DATABASE_URL = "postgresql://USER:PASS@ep-scratch.aws.neon.tech/tamiltunes_test?sslmode=require"
   $env:DATABASE_URL = $env:TEST_DATABASE_URL
   ```
2. Run backend tests, apply migrations, and verify schema drift is empty:
   ```powershell
   npm test --prefix backend
   npx --prefix backend prisma migrate deploy --schema ./backend/prisma/schema.prisma
   npx --prefix backend prisma migrate diff --from-migrations ./backend/prisma/migrations --to-schema-datamodel ./backend/prisma/schema.prisma --shadow-database-url "$env:TEST_DATABASE_URL"
   ```

## 2. Set Render and Vercel Environment Variables

- **Render (`tamiltunes-backend`):**
  - `DATABASE_URL` = Production Neon direct connection string
  - `JWT_SECRET` = Production secret
  - `NODE_ENV` = `production`
  - `CORS_ORIGIN` = Exact Vercel production origin(s), comma-separated
  - `VERCEL_TEAM_SLUG` = Your Vercel team slug
  - `MUSIC_PROVIDER` = `jiosaavn`
  - `ENABLE_EXTERNAL_STREAMS` = `false`
  - `QUEUE_ALGO` = unset (defaults to `v1`; set `v2` only when ready)
- **Vercel (`frontend`):**
  - `VITE_API_BASE_URL` = Production Render API URL (or `/api` if proxied via `vercel.json`)

## 3. One-Time Production Baseline

If the production database was initialized prior to `20261117000000_init`, run the one-time baseline from `backend/`:
```powershell
Set-Location F:\project\project-smart-queue\backend
$env:DATABASE_URL = "<render external url>"
npm run db:baseline
Remove-Item Env:DATABASE_URL
Set-Location F:\project\project-smart-queue
```

## 4. Push `feature/smart-queue`

```powershell
Set-Location F:\project\project-smart-queue
git push -u origin feature/smart-queue
```

## 5. Open a Pull Request into `master` and Merge

1. Open a PR from `feature/smart-queue` into `master` on GitHub (`Deepak-G-T/tamiltunes`).
2. Verify CI checks pass, then merge the PR into `master` (never merge `feature/canonical-albums`).

## 6. Watch Render Logs for `migrate deploy` and `/api/health`

1. Open the Render dashboard for `tamiltunes-backend` and watch the deploy logs for:
   - `prisma migrate deploy` applying `20261229000000_smart_queue`
   - `Connected to PostgreSQL via Prisma (tables verified)`
2. Verify health check:
   ```powershell
   Invoke-RestMethod "https://<your-render-service>.onrender.com/api/health"
   ```

## 7. Post-Deploy Phone Test List

- [ ] Sign in / load home shelves on a real phone browser
- [ ] Search a Tamil song and verify results load
- [ ] Play audio, switch Audio/Video toggle (YouTube IFrame visible, >= 200x200), tap to play if paused
- [ ] Open FullScreenPlayer and collapse to MiniPlayer (verify scroll lock & layout clearance)
- [ ] Play near end of queue / click Next and verify Smart Queue refill works cleanly
- [ ] Confirm `/api/events` records `play` / `complete` / `skip` without UI errors

## 8. Rollback Steps

1. In **Render Dashboard** (`tamiltunes-backend`), select **Rollback** / **Redeploy** on the previous healthy production deployment.
2. In **Vercel Dashboard** (`frontend`), select **Instant Rollback** on the previous healthy Production deployment.
3. Note: All migrations in `20261229000000_smart_queue` are **additive only** (`CREATE TABLE IF NOT EXISTS` / nullable columns / indexes), so rolling back application code is safe without reverting the database schema.
