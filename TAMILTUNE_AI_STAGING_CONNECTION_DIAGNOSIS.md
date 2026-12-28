# TamilTune AI Discovery — Staging Connection Diagnosis

**Repository:** `F:\project\project-home-recs` (branch `staging/ai-discovery-ml`, commit `75b1d26`)  
**Staging Backend:** `https://tamiltune-ai-backend-staging.onrender.com`  
**Staging ML Service:** `https://tamiltunes-1.onrender.com`  
**Neon Staging Branch:** `tamiltune-ai-staging` (`ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech`, DB `tamiltunes_live`)  
**Date:** 2026-12-28

---

## 1. Observed Evidence (No Secrets Printed)

1. **Staging `DATABASE_URL` Inspection (`backend/.env.staging`):**
   - **Scheme:** `postgresql`
   - **Host:** `ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech` (**Direct** connection — `IS_POOLER=False`, no `-pooler.` suffix)
   - **Database:** `tamiltunes_live`
   - **Query Parameters:** `?sslmode=require&channel_binding=require`
   - **Missing Parameters:** No `connect_timeout` and no `connection_limit` (compare against `render.yaml` lines 29–31, which explicitly specify: `?sslmode=require&connect_timeout=15&connection_limit=5` and warn: **`(drop channel_binding=... if Neon adds it)`**).

2. **Prisma Datasource (`backend/prisma/schema.prisma`):**
   - Uses `provider = "postgresql"` and `url = env("DATABASE_URL")` (no `directUrl` configured).
   - `prisma migrate deploy` requires a direct connection (which `ep-misty-rain-...` provides), **and** must survive Neon Free compute wake-up + TLS handshake during Render's build phase.

3. **DNS & Network:**
   - `ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech` resolves cleanly via DNS (`13.228.46.236`, `13.228.184.177`, `52.220.170.93`, region `ap-southeast-1`).
   - From this local Windows workstation, outbound TCP port `5432` is blocked (`Test-NetConnection` -> `False`).

4. **Live Staging Services:**
   - **Staging Backend (`https://tamiltune-ai-backend-staging.onrender.com/api/health`):** Currently returning **`HTTP 502 Bad Gateway`** (`359 ms`, Render proxy 502 page). (In Phase 7 it previously returned `200 OK`, indicating the staging backend deploy/instance is currently down or failed.)
   - **Staging ML (`https://tamiltunes-1.onrender.com/health`):** **`HTTP 200 OK`** (`22,507 ms` cold-start wake-up) returning `{"status":"ok","service":"tamiltune-ml","version":"1.0.0"}`.

---

## 2. Exact Root Cause

`DATABASE_URL` in Render staging was pasted directly from Neon's connection dialog with **`?sslmode=require&channel_binding=require`** and **without `connect_timeout` / `connection_limit`**:
1. **`channel_binding=require` incompatibility:** Prisma's Rust migration/query engine (`prisma migrate deploy` on Render) can fail with `P1001` when `channel_binding=require` is enforced during TLS/SCRAM handshake (this is why `render.yaml` explicitly warns to drop `channel_binding=...`).
2. **Missing `connect_timeout` for suspended Neon Free compute:** Neon Free branches suspend after inactivity and take several seconds to wake up. Without `connect_timeout=15` (or `30`), `npx prisma migrate deploy` times out with `P1001` before the Neon compute finishes waking up.

*(Secondary note: if `tamiltune-ai-backend-staging` is in Render's Oregon/US region instead of Singapore, cross-region latency further increases the chance of hitting the default connect timeout.)*

---

## 3. One Recommended Fix (Waiting for Your Approval)

Update the **`DATABASE_URL`** environment variable on **`tamiltune-ai-backend-staging`** in Render (and `backend/.env.staging` if used later) to **drop `channel_binding=require`** and **add `connect_timeout=15&connection_limit=5`** (matching `render.yaml`!), keeping the direct Neon staging host:

```text
postgresql://<USER>:<PASSWORD>@ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech/tamiltunes_live?sslmode=require&connect_timeout=15&connection_limit=5
```

Then wake the `tamiltune-ai-staging` Neon branch (or click Retry/Manual Deploy on `tamiltune-ai-backend-staging` in Render) so `npx prisma migrate deploy` completes cleanly.
