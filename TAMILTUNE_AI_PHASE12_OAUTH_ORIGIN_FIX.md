# TamilTune AI Discovery — Phase 12 Google OAuth `origin_mismatch` Diagnosis

**Repository:** `F:\project\project-home-recs` (`staging/ai-discovery-ml`)  
**Current Preview Login URL:** `https://frontend-fsodp62u0-deepak-a820.vercel.app`  
**Observed Error:** `Google OAuth Error 400: origin_mismatch`  
**Date:** 2026-12-28

---

## 1. Findings

1. **Preview Deployment Inspected (`npx vercel inspect https://frontend-fsodp62u0-deepak-a820.vercel.app --scope deepak-a820`):**
   - **Deployment ID:** `dpl_9YTrAxEJzUzLBE5THCqbdbnjwgGH` (`target: preview`, `status: Ready`)
   - **Per-deployment URL:** `https://frontend-fsodp62u0-deepak-a820.vercel.app`
   - **Assigned Alias:** `https://frontend-git-master-deepak-a820.vercel.app`
   - *(Note: unauthenticated CLI `fetch('/login')` hits Vercel Deployment Protection HTML, so the built JS asset could not be scraped unauthenticated from CLI.)*

2. **`VITE_GOOGLE_CLIENT_ID` Status (`npx vercel env ls --project frontend --scope deepak-a820`):**
   - `VITE_GOOGLE_CLIENT_ID` **is now configured for `Preview`** (created `13m ago`), alongside `VITE_API_URL` (`Preview`, `31m ago`) and the separate `Production` `VITE_GOOGLE_CLIENT_ID` (`38d ago`).
   - This is why the earlier `"Google sign-in is not set up for this build yet."` message disappeared and Google Identity Services (`accounts.google.com/gsi/client`) now opens — proving the Preview `VITE_GOOGLE_CLIENT_ID` is embedded in the build.

3. **Exact Origin Sent to Google Identity Services:**
   - When you open `https://frontend-fsodp62u0-deepak-a820.vercel.app` in the browser, `window.location.origin` is:
     **`https://frontend-fsodp62u0-deepak-a820.vercel.app`**
   - Google Cloud Console OAuth **does not allow wildcards** (`https://*.vercel.app`) in **Authorized JavaScript origins**. Every new Vercel Preview deploy generates a new per-deploy hash (`15y5rzkb1`, `5qp2gyag7`, `fsodp62u0`, etc.).

4. **Root Cause of `Error 400: origin_mismatch`:**
   - Google Cloud Console OAuth client settings are external to this workstation/CLI (not readable locally without Google Cloud admin access), **and** the exact mismatch is caused by opening the per-deployment hash URL `https://frontend-fsodp62u0-deepak-a820.vercel.app` when that specific origin is not listed in the staging OAuth client's **Authorized JavaScript origins** (e.g., if only an older preview URL or only the branch alias was added).

---

## 2. Exact Origin(s) to Add (Staging OAuth Client Only)

In **Google Cloud Console → APIs & Services → Credentials → your STAGING OAuth 2.0 Web Client ID → Authorized JavaScript origins**, add:

1. **Immediate fix for the current Preview URL:**
   `https://frontend-fsodp62u0-deepak-a820.vercel.app`
2. **Recommended stable alias so future Preview deploys don't break on every hash change:**
   Use the stable Vercel branch alias in your browser instead of the per-deploy hash URL, and add that alias to Authorized JavaScript origins:
   - `https://frontend-git-staging-ai-discovery-ml-deepak-a820.vercel.app` (for `staging/ai-discovery-ml` branch previews)
   - `https://frontend-git-master-deepak-a820.vercel.app` (alias currently shown on `dpl_9YTrAxEJzUzLBE5THCqbdbnjwgGH`)

*(No trailing slash, no path, `https://` required. Allow ~5 minutes for Google OAuth propagation after saving.)*
