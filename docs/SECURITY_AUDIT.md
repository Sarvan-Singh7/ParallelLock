# ParallelLock Security Audit Report (Milestone S0)

**Audit Scope:** Full backend (`server/`), frontend (`client/`), Dockerfiles, CI workflow, git history, and runtime configuration prior to first cloud deployment (Render API, Neon Postgres, Netlify React).

---

## 1. Findings Table

| ID | Severity | File / Area | Evidence Found | Status | Fix Applied |
|---|---|---|---|---|---|
| **S0-01** | Medium | `server/test-conn.js` | Tracked debug script containing hardcoded local PostgreSQL URLs (`localhost:5432`). | **Fixed** | Deleted via `git rm server/test-conn.js`. |
| **S0-02** | Low | `docs/ParallelLock_Interview_Guide.*`, `Sarvan.txt` | Personal interview prep notes (`ParallelLock_Interview_Guide.html`/`.pdf`) were tracked in git (`8b0dbfa`); `Sarvan.txt` appeared in earlier history (`51f159f`, `e924b6f`, `0df2406`, `c20df26`). Zero real cloud secrets or private keys found in history. | **Fixed** | Moved `ParallelLock_Interview_Guide.*` out of repo, untracked via `git rm --cached`, added `docs/ParallelLock_Interview_Guide.*` to `.gitignore`. `Sarvan.txt` remains ignored and untracked. |
| **S0-03** | Critical / High | `server/package.json`, `client/package.json` | Initial `npm audit` reported 8 vulnerabilities in server (`zod <4.6.6` high; `tinypool <=2.1.1` critical under `vitest`) and 5 in client (`react-router` high, `esbuild` moderate). | **Fixed** | Upgraded `zod@^4.6.7`, `vitest@^5.1.2`, `react-router-dom@^7.18.7`, and `vite@^8.4.4`. Both `npm audit` scans now report `0 vulnerabilities`. |
| **S0-04** | High | `server/src/app.js` | Missing `helmet` security headers; `x-powered-by` enabled by default; no request size limits on `express.json()` or webhook `express.raw()`; unknown `/api/*` paths fell through to Express default HTML 404. | **Fixed** | Configured `helmet` for strict JSON API (`defaultSrc: 'none'`, `frameAncestors: 'none'`, `frameguard: 'deny'`), disabled `x-powered-by`, added `limit: '100kb'` to JSON and webhook raw parsers, added `/api` JSON 404 handler. |
| **S0-05** | Medium | `server/src/common/middleware/cors.js` | Sent `Access-Control-Allow-Credentials: true` unnecessarily for `Authorization: Bearer` tokens and did not strip trailing slashes from `CLIENT_ORIGIN`. | **Fixed** | Removed `Access-Control-Allow-Credentials`, stripped trailing slashes, rejected `*`, added `Vary: Origin` and `Idempotency-Key` allowed header. |
| **S0-06** | Medium | `server/src/server.js` | Default Node HTTP `keepAliveTimeout` (5s) causes intermittent 502s behind Render/ALB reverse proxies (60s idle); missing `unhandledRejection`/`uncaughtException` handlers; graceful shutdown did not close `pg.Pool`. | **Fixed** | Set `keepAliveTimeout = 65000` and `headersTimeout = 66000`; added process crash handlers logging safely and exiting 1; `shutdown()` calls `pool.end()`. |
| **S0-07** | High | `server/src/common/middleware/auth.js`, `booking.routes.js` | `requireAuth` verified HS256 JWT signature cleanly, but endpoints like `GET /me/bookings` and `GET /bookings/:id` did not reject valid JWTs belonging to deleted DB users with `401`. | **Fixed** | Added `requireActiveUser` middleware checking user existence via `authRepo.findById` and mounted it on all protected booking/me/hold routes. |
| **S0-08** | Medium | `server/src/modules/auth/auth.schema.js`, `auth.service.js` | Passwords lacked an upper length bound (Argon2 CPU/memory DoS vector); JWT expiry was hardcoded to `7d` instead of env-configured; Argon2id options were implicit defaults. | **Fixed** | Added `.max(128)` on register & login passwords; read `JWT_EXPIRES_IN` (defaulting to `'12h'` in production); explicitly pinned `argon2.argon2id` (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`). |
| **S0-09** | Medium | `server/src/common/middleware/errorHandler.js`, `pool.js`, `app.js` | `errorHandler` logged raw `err` object and lacked explicit 413 `entity.too.large` mapping; `/ready` echoed raw `err.message` even in production. | **Fixed** | Added explicit `413 PAYLOAD_TOO_LARGE` and `400 INVALID_JSON` handling; sanitized error/pool logs to omit request bodies, tokens, emails, and SQL details; `/ready` masks raw DB error message in production. |
| **S0-10** | High | `server/src/config/env.js`, `seed.js` | Production config check validated secret strength only — did not enforce TLS on `DATABASE_URL`, `https://` without slash/wildcard on `CLIENT_ORIGIN`, `TRUST_PROXY`, active rate limiter, or `seed.js` production block. | **Fixed** | Added `validateProductionConfig` enforcing TLS `DATABASE_URL`, exact `https://` `CLIENT_ORIGIN`, `TRUST_PROXY` set, `ENABLE_RATE_LIMITER !== false`, valid `MOCK_PAYMENT_MODE`; guarded `seed.js` against `NODE_ENV=production`. |
| **S0-11** | Medium | `client/public/_headers`, `client/src/main.jsx` | Missing Netlify security headers (`CSP`, `X-Frame-Options`, `HSTS`, etc.) and top-level React ErrorBoundary. | **Fixed** | Added `client/public/_headers` (with marked API placeholder in `connect-src`) and `ErrorBoundary.jsx` wrapping the app. |
| **S0-12** | Medium | `client/Dockerfile`, `.dockerignore` | Client Nginx image ran as root without `HEALTHCHECK`; missing `.dockerignore` files in `server/` and `client/`. | **Fixed** | Switched `client/Dockerfile` to non-root `USER nginx` on port `8080` with `HEALTHCHECK`; created `server/.dockerignore` and `client/.dockerignore`. |
| **S0-13** | Low | `.github/workflows/ci.yml`, `server/eslint.config.js` | CI lacked ESLint enforcement and `npm audit --audit-level=high` vulnerability gates. | **Fixed** | Added minimal ESLint v9 config + `npm run lint` and `npm audit --audit-level=high` in CI for both `server` and `client`. |

---

## 2. Route Auth & Ownership Matrix

| Method & Path | Auth Middleware | Rate Limiter | Ownership / Integrity Check |
|---|---|---|---|
| `GET /health`, `GET /api/v1/health` | None (Public Liveness) | None | N/A |
| `GET /ready`, `GET /api/v1/ready` | None (Public Readiness) | None | N/A (`SELECT 1` only; sanitized error in prod) |
| `POST /api/v1/auth/register` | None | `registerRateLimiter` (30/10m IP) | Unique email check in Postgres |
| `POST /api/v1/auth/login` | None | `loginRateLimiter` (fails only: 10/15m email, 60/15m IP) | Argon2id password verify; zero enumeration leak |
| `GET /api/v1/movies` | None | None | Public catalog |
| `GET /api/v1/movies/:id/shows` | None | None | Public schedule |
| `GET /api/v1/shows/:id/seats` | `optionalAuth` (HS256) | None | Marks caller's active holds `'MINE'`; others `'UNAVAILABLE'` with zero holder PII/userId/bookingId |
| `POST /api/v1/shows/:id/holds` | `requireAuth`, `requireActiveUser` | `holdRateLimiter` (10/min `req.user.id`) | Row-locked `req.user.id` + `Idempotency-Key` scoped by `user_id` |
| `GET /api/v1/bookings/:id` | `requireAuth`, `requireActiveUser` | None | Verifies `String(booking.user_id) === String(req.user.id)` else `403 FORBIDDEN` |
| `POST /api/v1/bookings/:id/pay` | `requireAuth`, `requireActiveUser` | None | Verifies `String(booking.user_id) === String(req.user.id)` else `403 FORBIDDEN` |
| `DELETE /api/v1/bookings/:id` | `requireAuth`, `requireActiveUser` | None | Verifies `String(booking.user_id) === String(req.user.id)` else `403 FORBIDDEN` |
| `GET /api/v1/me/bookings` | `requireAuth`, `requireActiveUser` | None | Scoped by `WHERE b.user_id = $1` |
| `POST /api/v1/webhooks/payments` | HMAC-SHA256 raw body check (`timingSafeEqual`) | None | Verified via `WEBHOOK_SECRET` constant-time digest; deduplicated via `payment_events` unique constraint |

---

## 3. SQL Parameterization & Client Storage Trade-offs

- **SQL Injection Audit:** All database queries across `server/src` use parameterized `$1, $2, ...` placeholders. Zero template literals or string concatenations exist inside SQL statements (`SQL template interpolation count: 0`).
- **Client Token Storage (`localStorage` Trade-off):**
  - The React SPA stores the JWT (`pl_token`) and display user info (`pl_user`) in `localStorage` and sends `Authorization: Bearer <token>` on API calls (cross-origin Netlify frontend → Render backend without cookies).
  - **Trade-off:** Unlike `HttpOnly; SameSite` cookies, `localStorage` tokens can be read if an attacker achieves XSS.
  - **Mitigations applied:** Zero `dangerouslySetInnerHTML`, zero `eval()` / `new Function()`, React automatic output escaping, and strict Netlify CSP (`script-src 'self'; object-src` disallowed via `default-src 'self'; frame-ancestors 'none'`) in `client/public/_headers`, paired with shortened `12h` production token lifetimes (`JWT_EXPIRES_IN`).

---

## 4. Raw Scan Outputs

### A. `git ls-files` Sensitive File Check (Post-S0 Cleanup)
```text
docs/design/.gitkeep
docs/design/Design_Figma.pdf
server/.env.example
```
*(No `.env`, `Sarvan*`, `*.pem`, `*.key`, `test-conn.js`, or `ParallelLock_Interview_Guide.*` files are tracked.)*

### B. Full Git History Secret & Filename Scan
```text
Total commits scanned: 21
Files touching sensitive-name patterns across history:
  8b0dbfa Bugs resolved of Ci => docs/ParallelLock_Interview_Guide.html, docs/ParallelLock_Interview_Guide.pdf
  c20df26 My Data => Sarvan.txt
  0df2406 feat: complete P2-M4... => Sarvan.txt, server/.env.example
  e924b6f feat: complete P2-M3... => Sarvan.txt, server/.env.example
  51f159f Updated docs => Sarvan.txt
  b369c59 First Commit of this Project => server/.env.example, server/test-conn.js

Secret-pattern scan across all 21 commit diffs:
  23 hits (ALL were localhost dev defaults, placeholder examples like 'user:pass@ep-xyz.region.aws.neon.tech',
  'super_secret_development_key_...', or 'at_least_16_chars_...').
  Zero real production keys, Neon credentials, Render tokens, or PEM keys were ever committed.
```

### C. SQL Parameterization & Client Bundle Scans
```text
=== SERVER SQL CHECK ===
SQL OUTSIDE REPO: server/src/modules/payment/payment.service.js:49 await client.query("SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '5s';");
SQL OUTSIDE REPO: server/src/modules/payment/payment.service.js:156 await client.query("SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '5s';");
Total SQL template interpolations in server/src: 0

=== CLIENT BUNDLE CHECK ===
index-heqC91SI.js -> VITE vars: [] | secret strings: []
(Only public VITE_API_URL is read via import.meta.env.VITE_API_URL; no backend secrets referenced in client/src.)

=== DESIGN_FIGMA.PDF CHECK ===
Size: 23809181 bytes | Metadata: [ '/Producer (Figma)', '/Creator (Figma)', '/Title (Untitled)' ]
```

### D. Dependency Audits (`npm audit`)
**Pre-Fix (`server`):** `8 vulnerabilities (4 moderate, 2 high, 2 critical)` — `zod <4.6.6` (high), `tinypool <=2.1.1` (critical via `vitest`), `@vitest/mocker`/`esbuild`/`semver` (moderate).
**Pre-Fix (`client`):** `5 vulnerabilities (3 moderate, 2 high)` — `react-router` (high via `react-router-dom`), `esbuild` (moderate via `vite`), `semver` (moderate).

**Post-Fix Output:**
```text
=== SERVER NPM AUDIT ===
found 0 vulnerabilities
=== CLIENT NPM AUDIT ===
found 0 vulnerabilities
```

### E. ESLint Output (`server`)
```text
> parallellock-server@1.0.0 lint
> eslint src/
(exit code 0, 0 errors, 0 warnings)
```
