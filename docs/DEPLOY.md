# Deployment Guide – ParallelLock (Render + Neon + Netlify)

This guide covers deploying **ParallelLock** across **Neon Postgres** (database), **Render** (Node.js API server), and **Netlify** (React client). ParallelLock is **designed for rolling deploys** using database-level passive expiry and advisory-locked workers.

---

## 1. Environment Variables Reference (Names & Requirements Only)

| Variable | Component | Required | Purpose |
|---|---|:---:|---|
| `DATABASE_URL` | Server | **Yes** | Neon Postgres connection string with `?sslmode=require` (enforced in production) |
| `JWT_SECRET` | Server | **Yes** | Cryptographically random key (at least 32 characters; dev keywords rejected) |
| `JWT_EXPIRES_IN` | Server | No | Token lifetime (defaults to `12h` when `NODE_ENV=production`) |
| `WEBHOOK_SECRET` | Server | **Yes** | Cryptographically random HMAC-SHA256 webhook verification key (at least 16 chars) |
| `CLIENT_ORIGIN` | Server | **Yes** | Exact Netlify origin (`https://...`, **no trailing slash**, **no wildcard**) |
| `NODE_ENV` | Server | **Yes** | Set to `production` |
| `TRUST_PROXY` | Server | **Yes (prod)** | Set to `1` behind Render's reverse proxy (see Section 4) |
| `PORT` | Server | Platform | Set automatically by Render |
| `PG_POOL_MAX` | Server | No | Max pooled Postgres connections per instance (default `10`) |
| `HOLD_SECONDS` | Server | No | Reservation window in seconds (default `480`) |
| `ENABLE_RATE_LIMITER` | Server | No | Must not be `false` in production (default `true`) |
| `MOCK_PAYMENT_MODE` | Server | No | `sync` or `async` |
| `SWEEPER_INTERVAL_MS` | Server | No | Background housekeeping cadence in ms (default `30000`) |
| `AUTO_REFRESH_SHOWS` | Server | No | Set `true` to auto-run `ensureUpcomingShows` at startup and every 6 hours |
| `SHOW_DAYS_AHEAD` | Server | No | Upcoming days window in `Asia/Kolkata` (default `5`) |
| `ALLOW_SEED` | Server (one-off) | No | Required (`true`) to allow running `npm run seed:init` once in production |
| `SEED_DEMO_USERS` | Server (one-off) | No | Optional (`true`) to insert Alice/Bob demo accounts during `seed:init` |
| `DEMO_PASSWORD` | Server (one-off) | No | Optional demo password (if omitted when `SEED_DEMO_USERS=true`, a random password is printed once) |
| `VITE_API_URL` | Client | **Yes** | Your Render API base URL (`https://your-service.onrender.com`, no trailing `/api/v1`) |

> [!CAUTION]
> **Production Config Guard:** When `NODE_ENV=production`, `server/src/config/env.js` refuses to boot (exit code `1`) unless secrets pass placeholder checks, `DATABASE_URL` includes TLS (`?sslmode=require`), `CLIENT_ORIGIN` uses `https://` without wildcards or trailing slashes, `TRUST_PROXY` is set, and `ENABLE_RATE_LIMITER` is not `false`.

---

## 2. Click-by-Click Deployment Steps

### Step A: Provision Neon PostgreSQL
1. Sign in to **Neon** and click **New Project** (PostgreSQL 16).
2. Choose a region close to your Render region (e.g., US East / Singapore).
3. From the **Connection Details** panel, copy the **Pooled** or **Direct** connection string ending in `?sslmode=require`. Keep it private — never commit it.
4. *(Recommended for read-only verification)* Create or note a read-only SQL role for post-deploy `check:invariants` checks.

### Step B: Deploy Backend API on Render (`render.yaml`)
1. Push your repository to GitHub (the repo includes `render.yaml` at the root).
2. In the **Render Dashboard**, click **New +** → **Blueprint** (or **Web Service** connected to your repo).
3. If creating manually instead of via Blueprint, configure:
   - **Root Directory:** `server`
   - **Build Command:** `npm ci`
   - **Pre-Deploy Command:** `npm run db:migrate`
   - **Start Command:** `npm start` *(does not use `--env-file`)*
   - **Health Check Path:** `/health`
4. Add secret environment variables (`DATABASE_URL`, `JWT_SECRET`, `WEBHOOK_SECRET`, `CLIENT_ORIGIN`) in the Render **Environment** tab. Leave `CLIENT_ORIGIN` temporarily as a placeholder if deploying before Netlify, then update it right after Step C.
5. Wait for the first deploy to finish (migrations `001` through `008` execute safely under `pg_advisory_lock`).

### Step C: Update CSP & Deploy Frontend on Netlify (`netlify.toml`)
1. Update the API origin placeholder in `client/public/_headers` and `netlify.toml` (`https://REPLACE_WITH_YOUR_RENDER_API_ORIGIN.onrender.com`) to match your real Render URL (`https://your-api.onrender.com`), commit, and push.
2. In the **Netlify Dashboard**, click **Add new site** → **Import an existing project**.
3. Select your GitHub repo. Netlify reads `netlify.toml` (`base = "client"`, `command = "npm run build"`, `publish = "dist"`).
4. Under **Site Configuration → Environment variables**, set:
   - `VITE_API_URL` = `https://your-api.onrender.com` *(origin only; `apiClient.js` appends `/api/v1`)*
5. Click **Deploy site** and copy your live `https://...netlify.app` URL.
6. Go back to **Render → Environment** and set `CLIENT_ORIGIN` to that exact Netlify URL (`https://your-site.netlify.app`, **no trailing slash**).

### Step D: Seed Base Data Once & Keep Shows Fresh
1. Open the **Render Shell** for your web service (or run locally once pointing at production `DATABASE_URL`).
2. Run initial base seed (`seed:init` refuses to truncate or overwrite existing data):
   ```bash
   ALLOW_SEED=true SEED_DEMO_USERS=true npm run seed:init
   ```
   *(If `DEMO_PASSWORD` is unset, copy the generated password printed once to stdout.)*
3. Populate the next 5 days of shows non-destructively:
   ```bash
   npm run seed:refresh
   ```
4. With `AUTO_REFRESH_SHOWS=true` set in `render.yaml`, the server also runs `ensureUpcomingShows(SHOW_DAYS_AHEAD)` at startup and every 6 hours under `pg_try_advisory_lock` so showtimes stay fresh automatically.

---

## 3. CORS, `TRUST_PROXY=1`, and Free-Tier Cautions

- **CORS (`server/src/common/middleware/cors.js`):** Accepts **only** the exact `CLIENT_ORIGIN` origin, sends `Vary: Origin`, rejects trailing slashes/wildcards, and keeps `Access-Control-Allow-Credentials` disabled (tokens are sent via `Authorization: Bearer`).
- **Reverse Proxy (`TRUST_PROXY=1`):** Render routes traffic through 1 upstream proxy hop. Setting `TRUST_PROXY=1` lets Express read the real client IP for registration/login rate limiting while preventing header spoofing. Adjust if you add a second proxy (e.g., Cloudflare in front of Render → `TRUST_PROXY=2`).
- **Free-Tier Cautions (Check Current Platform Limits):**
  - Free-tier plans and quotas change frequently — **verify current limits** on Render, Neon, and Netlify before relying on them.
  - Render free web services spin down after inactivity, causing ~30–60s cold-start latency on the first request (during which `GET /health` wakes the service and `AUTO_REFRESH_SHOWS` catches up missed slots).
  - Neon free tier databases may auto-suspend after idle periods, causing an initial reconnect delay (`GET /ready` reflects DB status).

---

## 4. Rolling Deploys, Health Probes & Rollback

### Rolling Deploys & Locks
- **Database Migrations (`npm run db:migrate`):** Wrapped in session-level `pg_advisory_lock(7741209)` so concurrent deploy instances serialize safely, skipping already-applied files inside `schema_migrations`.
- **Passive Expiry:** Seat hold expiry evaluates against PostgreSQL `now()`, keeping old and new container versions consistent during rolling updates.
- **Liveness vs. Readiness:**
  - `GET /health` returns HTTP `200` when Node's event loop is up (no DB dependency).
  - `GET /ready` executes `SELECT 1` and returns HTTP `200` (`connected`) or `503` (`disconnected`).

### Rollback Procedure
1. **Application Rollback:** In Render **Deploys**, select the previous green deploy and click **Rollback to this deploy** (note: additive migrations `001`–`008` are backward-compatible with prior schema versions).
2. **Database Recovery:** Use **Neon Branches / Point-in-Time Restore** to restore state prior to any bad release before rolling back code.

---

## 5. Post-Deploy Verification Checklist

Complete these three checks after every deployment:

1. **Automated End-to-End Smoke Test (HTTP):**
   ```bash
   cd server
   npm run smoke -- https://your-api.onrender.com
   ```
   Confirm every step prints `PASS` (health, ready, movie/show lookup, throwaway user hold, 409 conflict by second user, mock pay, booking read, `/me/bookings`).
2. **Database Invariant Check (Read-Only Connection):**
   ```bash
   DATABASE_URL="postgresql://readonly_user:pass@ep-xyz.neon.tech/parallellock?sslmode=require" npm run check:invariants
   ```
   Confirm output reads: `All invariants hold: 0 violations across all checks.`
3. **Two-Window Browser Seat-Fight Test:**
   - Open your live Netlify URL in a normal window (User A) and an Incognito window (User B).
   - Select the exact same show and seat in both windows and click **Proceed** simultaneously.
   - Verify one window enters Checkout with an active countdown while the other receives `409` Conflict and updates the seat map.
