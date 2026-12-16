# ParallelLock

[![CI Pipeline](https://github.com/Sarvan-Singh7/ParallelLock/actions/workflows/ci.yml/badge.svg)](https://github.com/Sarvan-Singh7/ParallelLock/actions/workflows/ci.yml)

A high-concurrency movie ticket booking engine built with **Node.js**, **Express**, **PostgreSQL**, and **React**, designed for rolling deploys.

ParallelLock demonstrates how to solve the classic **"check-then-act" race condition**, double-booking anomalies, and distributed deadlocks in high-demand seat reservation systems using **PostgreSQL row-level locks** (`SELECT ... FOR UPDATE`) and transactional isolation—without external cache layers or distributed lock managers.

---

## ⚡ What It Solves

When thousands of users contend for the exact same high-demand seats at the exact same millisecond (e.g., blockbuster ticket drops, concert releases):
1. **Zero Double-Booking:** Strict row-level locking (`SELECT ... FOR UPDATE`) on physical seat records guarantees that exactly one transaction holds a seat. All concurrent competing transactions fail fast with `409 Conflict`.
2. **Deterministic Deadlock Prevention:** Multi-seat bookings sort seat IDs in strictly ascending numerical order (`ORDER BY seat_id ASC`) prior to acquisition, eliminating cyclic wait graphs across concurrent transactions.
3. **Fail-Fast Connection Protection:** Configured `lock_timeout = '2s'` and `statement_timeout = '5s'` abort stalled transactions before they can saturate the database connection pool.
4. **Passive Two-Phase Lifecycle:** Seats transition through `AVAILABLE` ➔ `HELD` (configurable reservation window, default 8 minutes) ➔ `BOOKED` (upon payment confirmation). Expired holds are reclaimed passively during subsequent queries on the database clock (`now()`), eliminating dependency on background sweeper crons.
5. **Decoupled Payment Execution:** Payment processing runs outside database transactions, preventing slow third-party payment gateways from holding database locks.

---

## 🏗️ Architecture: Built vs. Planned

| Layer / Feature | Status | Details |
|---|:---:|---|
| **PostgreSQL Schema & Row Locks** | **Built** | `shows`, `seats`, `show_seats`, `bookings`, `users` with foreign keys and unique constraints |
| **Deterministic Seat Ordering** | **Built** | `SELECT ... FOR UPDATE` ordered by `seat_id ASC` |
| **Fail-Fast Lock Timeouts** | **Built** | `lock_timeout = 2s`, `statement_timeout = 5s` per transaction |
| **Passive Expiry on DB Clock** | **Built** | Expiry evaluated against `now()` in SQL queries |
| **Auth & Security (S0 Hardened)** | **Built** | Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 4`), password max 128 chars, JWT HS256-pinned (`JWT_EXPIRES_IN=12h` prod default), deleted-user 401 guard, exact `CLIENT_ORIGIN` CORS (no credentials/wildcard), Helmet JSON CSP headers, 100kb payload limits, IDOR 403 checks, TLS/HTTPS production config guard ([docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md)) |
| **Automated Concurrency Test Suite** | **Built** | 100 & 500 parallel user contention tests + 300 deadlock reversal tests + security + deploy suite (98 passing tests across 15 files; raw log in `docs/last-test-run.txt`) |
| **React Interactive Booking Client** | **Built** | Movie catalog, auditorium layout, seat selection, 8-min countdown, checkout & tickets |
| **Idempotency Keys (`Idempotency-Key`)** | **Built** | Prevents duplicate holds on retry; returns `200` with `Idempotency-Replayed: true` |
| **Payment State Machine (`PAYMENT_PENDING`)** | **Built** | Two-phase commit with `payment_started_at`, 2-min lazy crash recovery, hold extension, and duplicate charge gating |
| **Payments, Signed Webhooks & Refunds** | **Built** | Three-phase payment (Phase A tx → Phase B external → Phase C tx), `payments` + `payment_events` tables, HMAC-SHA256 constant-time verification, deduplication-in-one-tx, two-phase refund, `retryRefund`, `MOCK_PAYMENT_MODE=sync\|async`, `REFUND_PENDING`/`REFUNDED` states |
| **Advisory-Locked Sweeper** | **Built** | Dedicated-client session advisory lock (`pg_try_advisory_lock` with `SKIP LOCKED`), 30s interval, zero pool leakage, process shutdown cleanup (`SIGTERM`/`SIGINT`), bounded refund retries (`refund_attempts` max 5) |
| **Automated Database Invariants** | **Built** | Automated consistency queries (`npm run check:invariants`) asserting 0 invariant violations across all tables |
| **Sliding-Window Rate Limiting** | **Built** | In-memory `RateLimitStore` (pluggable Redis interface), LRU eviction (100k keys), injectable clock, hold limiter (10/min per user id), login brute-force barrier (10 fails/15min per email, 60 fails/15min per IP, successful login resets email, byte-identical 429), register limiter (30/10min per IP), trusted proxy hop-count support |
| **Measured Benchmarks (L1)** | **Built** | Autocannon read/write benchmark suite (`npm run bench`): 30s read tests @ 50 & 200 conns, 200-user single-seat contention (20 rounds, 3 runs), 200-seat concurrent holds, detailed in `docs/BENCHMARKS.md` |
| **Health & Readiness Probes** | **Built** | `GET /health` (process liveness: uptime + timestamp) & `GET /ready` (readiness: DB `SELECT 1` query check) |
| **Multi-Stage Docker Setup** | **Built** | Multi-stage Dockerfile for server (non-root `node` user, healthcheck) and client (non-root `nginx` user on 8080, SPA rewrites, `.dockerignore`) |
| **CI Pipeline** | **Built** | GitHub Actions workflow with real PostgreSQL service container, `npm audit --audit-level=high`, ESLint (`npm run lint`), migrations, full 98 tests (15 files), invariant checks, client build |
| **Deployment Config & 5-Day Scheduler (D2)** | **Built** | `render.yaml` + `netlify.toml`, env-only `npm start` & advisory-locked `db:migrate`, unique `(screen_id, starts_at)` constraint (`008`), non-destructive `seed:init`/`seed:refresh`, `ensureUpcomingShows` 6h worker, `npm run smoke` verification ([docs/DEPLOY.md](docs/DEPLOY.md)) |
| **Ticket Confirmation Emails** | *Planned* | Asynchronous transactional ticket confirmation & cancellation emails via queue/worker |
| **Redis Cache & Gate** | *Planned* | Read-through caching for movie catalog and Redis distributed rate limiter (`RateLimitStore` adapter) |
| **Real Payment Provider** | *Planned* | Production payment provider adapter (Stripe / Razorpay) in test mode replacing mock payment strategies |
| **SSE Live Seat Updates** | *Planned* | Server-Sent Events (SSE) pushing real-time seat availability deltas to active auditorium maps |
| **Admin Catalog Management** | *Planned* | Admin dashboard and endpoints for theater management, movie cataloging, and showtime scheduling |
| **Production Cloud Deployment** | *Planned* | Live deployment on cloud infrastructure (Render API + Neon Postgres + Netlify React) |

---

## 🛠️ Prerequisites

- **Node.js:** `>= 22.0.0` (matches `engines.node` and `node:22-alpine` Docker images; uses native ESM and Node `--env-file` in dev)
- **Docker & Docker Compose:** For running the isolated PostgreSQL 16 Alpine container
- **Git**

---

## 🚀 Exact Setup Commands

### 1. Start the PostgreSQL Container
From the repository root (`parallellock/`):
```bash
docker compose up -d
```
> **Note:** PostgreSQL is mapped to host port **`5433`** (internal `5432`) to prevent port collisions with any existing local PostgreSQL instances.

### 2. Configure Environment Variables
```bash
cd server
cp .env.example .env
```
Ensure `server/.env` contains:
```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/parallellock
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/parallellock_test
JWT_SECRET=super_secret_development_key_minimum_32_characters_long_12345
PORT=4000
CLIENT_ORIGIN=http://localhost:5173
HOLD_SECONDS=480
WEBHOOK_SECRET=at_least_16_chars_random_string
MOCK_PAYMENT_MODE=sync
TRUST_PROXY=1
ENABLE_RATE_LIMITER=true
RATE_LIMIT_HOLDS_PER_MIN=10
RATE_LIMIT_LOGIN_FAIL_IP_PER_15MIN=60
RATE_LIMIT_LOGIN_FAIL_EMAIL_PER_15MIN=10
RATE_LIMIT_REGISTER_PER_10MIN=30
```

### 3. Run Migrations & Seed the Database
```bash
# Still in server directory
npm install
npm run migrate
npm run seed:init      # or npm run seed for full local dev reset
npm run seed:refresh   # non-destructive 5-day show refresh
```
> **Important:** `seed:init` creates base venues, screens, seats, and movies once (never truncates existing data); `seed:refresh` safely adds upcoming shows for today + `SHOW_DAYS_AHEAD` (default `5`) days without touching existing bookings.

### 4. Start the Backend API Server
```bash
npm run start:dev   # or npm run dev with auto-watch
```
*(In production platforms without `.env`, `npm start` runs `node src/server.js` using platform env vars directly.)*
The API server will listen on `http://localhost:4000`.

### 5. Start the React Frontend
In a new terminal window:
```bash
cd parallellock/client
npm install
npm run dev
```
The client application will start at `http://localhost:5173`.

---

## 👤 Seed Accounts for Testing

The database comes pre-seeded with sample theaters, movies, shows, and two test users:

| Email | Password | Role |
|---|---|---|
| `alice@example.com` | `Password123` | Customer |
| `bob@example.com` | `Password123` | Customer |

---

## 🧪 How to Run Tests

Ensure PostgreSQL is running (`docker compose up -d`), then run the test suites from `parallellock/server`:

```bash
cd server

# Run the complete test suite (integration + concurrency)
npm test

# Run only the concurrency stress tests
npm run test:concurrency

# Run database invariant verification
npm run check:invariants

# Run the complete measured benchmark suite (L1)
npm run bench

# Run ESLint check
npm run lint

# Run deployment migrations safely (env-vars only, advisory locked)
npm run db:migrate

# Run end-to-end HTTP smoke check against a running server
npm run smoke -- http://localhost:4000
```

See [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md) for the security audit findings table, route auth/ownership matrix, and scan outputs.
See [docs/BENCHMARKS.md](docs/BENCHMARKS.md) for full measured hardware specs, throughput tables, and contention percentiles.
See [docs/DEPLOY.md](docs/DEPLOY.md) for deployment procedures designed for rolling deploys, health probes, and production configuration.

---

## 🔒 Security Highlights (S0 Hardened)

- **HTTP & Payload Hardening:** Helmet headers configured for JSON APIs, `x-powered-by` disabled, `100kb` JSON and webhook raw body caps, exact `CLIENT_ORIGIN` CORS (`credentials: false`, no wildcards or trailing slash), JSON `404` for unknown `/api` routes, and `65s`/`66s` server keep-alive timeouts behind Render's proxy.
- **Authentication & Authorization:** Argon2id password hashing (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 4`, 128-char password max guard), JWT verification pinned to `['HS256']` with `JWT_EXPIRES_IN=12h` prod default, active-user check (`requireActiveUser` returns `401` if a user is deleted), and ownership enforcement (`403` IDOR checks on read/pay/release).
- **Production Config Guard:** Fails fast at boot if `NODE_ENV=production` lacks TLS (`sslmode=require`), HTTPS `CLIENT_ORIGIN`, `TRUST_PROXY`, valid `JWT_SECRET` (≥ 32 non-default chars), valid `WEBHOOK_SECRET`, or active rate limiter.
- **Client & Container Hardening:** Netlify CSP/HSTS/`_headers`, React `ErrorBoundary`, non-root Docker images (`node:22-alpine` / `nginx:1.27-alpine`), `.dockerignore` excluding secrets/docs/tests, and `npm audit --audit-level=high` + ESLint in CI.
- **Client Token Note:** Auth JWT is stored in `localStorage` for SPA simplicity (acceptable for this scope, though vulnerable to XSS — mitigated with strict CSP and zero `dangerouslySetInnerHTML`); migrating to `HttpOnly` cookies is straightforward later.

---

## 📊 Verified Benchmark Summary (L1)

> *Local single-machine results (AMD Ryzen 5 5600H 12 logical cores, 15.34 GB RAM, Node.js v22.17.0, PostgreSQL 16 Alpine, pool size 10, `NODE_ENV=production`, `ENABLE_RATE_LIMITER=false`) — not production cluster capacity. Full tables in [docs/BENCHMARKS.md](docs/BENCHMARKS.md).*

| Benchmark | Workload | Key Measured Result (Median of 3 runs) |
|---|---|---|
| **(a) Read @ 50 conns** | `GET /shows/:id/seats` (30s × 3) | **298.64 req/s** (`287.61–317.57`), p50 **158 ms**, p99 **268 ms**, **0** errors |
| **(a) Read @ 200 conns** | `GET /shows/:id/seats` (30s × 3) | **306.9 req/s** (`305.07–346.17`), p50 **604 ms**, p99 **1088 ms**, **0** errors |
| **(b) 1-Seat Contention** | 200 concurrent × 20 rounds (4,000 req/run) | **20** × `201` (exactly 1 winner/round), **3980** × `409`, **0** × `503`/`5xx`, p99 **1101.62 ms** |
| **(c) 200 Distinct Seats** | 200 concurrent holds on 200 seats | **200** × `201`, **0** × `409`/`503`/`5xx`, **1.366 s** (**146.43 req/s**), p99 **1344.20 ms** |
| **Post-Benchmark Invariants** | `npm run check:invariants` | **0 violations** across all checks |

---

## ⏱️ 5-Minute Live Demo Script

Follow this script to demonstrate the concurrency guarantees live in an interview or demo:

### Demo 1: Two Browsers Competing for the Exact Same Seat
1. Open an incognito browser window and a regular browser window at `http://localhost:5173`.
2. In Window 1, log in as `alice@example.com` / `Password123`.
3. In Window 2, log in as `bob@example.com` / `Password123`.
4. Both navigate to the same movie showtime (e.g. *The Last Orbit*, 7:30 PM).
5. Both select the exact same seat (e.g., `F7`).
6. Click **Proceed** on both browsers at the exact same moment:
   - **Winner:** One user gets a `201 Created`, holds the seat, and is redirected to checkout with an 8-minute countdown timer.
   - **Loser:** The other user immediately receives a `409 Conflict` banner stating the seat was just taken, and their seat map refreshes to show `F7` as unavailable.

### Demo 2: 20 Parallel Requests for 1 Seat (`npm run demo:parallel`)
Demonstrate raw transactional concurrency at the CLI:
```bash
cd server
npm run demo:parallel
```
- **What happens:** Fires 20 concurrent HTTP requests across independent worker promises targeting the exact same show and seat ID.
- **Result:** Exactly **1 request wins** (`201 Created`), **19 requests fail fast** (`409 Conflict`), and a database assertion verifies exactly 1 held row exists.

### Demo 3: The Check-Then-Act Vulnerability (`npm run demo:unsafe`)
Demonstrate why row-level locking is required by running a simulation without locks:
```bash
cd server
npm run demo:unsafe
```
- **What happens:** Simulates the naive `SELECT status FROM seats WHERE ...` followed by `UPDATE seats SET status = 'HELD'`.
- **Result:** Multiple concurrent workers read the seat as available simultaneously and overwrite each other, causing double-booking anomalies.

### Demo 4: Automatic Passive Hold Expiry
1. In `server/.env`, set `HOLD_SECONDS=10` and restart the server.
2. In the browser, select a seat and proceed to checkout.
3. Watch the countdown timer reach `00:00`.
4. Refresh or attempt payment—the server rejects payment with `410 Hold Expired` on the database clock and returns the seat back to `AVAILABLE` for any other user to claim immediately.

---

## ⚠️ Known Limitations

1. **Single Node / Single Database:** Row-level locks (`FOR UPDATE`) operate within a single PostgreSQL database instance. Multi-region multi-master databases require distributed coordination or partitioned sharding.
2. **Transient DB Clock Offset:** Timeouts rely on PostgreSQL `now()`. If application servers have heavy clock drift relative to the database, minor countdown discrepancies can occur (mitigated by using `serverTime` offsets returned in the API responses).
3. **Seed Dates Relative to Today:** Seeded showtimes are created for today and upcoming days. Re-run `npm run seed` if testing on a new date.