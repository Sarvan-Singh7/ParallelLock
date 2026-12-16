/**
 * securityAudit.test.js – Integration tests for Milestone S0: Security Hardening
 *
 * Covers:
 * - Item 3: Helmet headers, x-powered-by disabled, >100kb JSON & webhook limits, CORS exact match (no credentials), unknown /api 404 JSON
 * - Item 4: JWT alg:none rejected, >128 char password rejected (Argon2 DoS guard), argon2id hash prefix, deleted user token -> 401
 * - Item 5: IDOR protections (User B cannot read/pay/release User A's booking -> 403; seat map never leaks holder identity)
 * - Item 6: Unhandled 500 error shape never leaks stack traces or SQL text
 * - Item 7: Production config guard (TLS DATABASE_URL, https CLIENT_ORIGIN without trailing slash/wildcard, TRUST_PROXY set, rate limiter enabled, valid MOCK_PAYMENT_MODE) & seed guard
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { execSync } from 'node:child_process';
import app from '../../src/app.js';
import pool from '../../src/db/pool.js';
import { env, validateProductionConfig } from '../../src/config/env.js';
import { setupTestDb, cleanDb, closeDb, seedTestShow, testPool } from '../helpers/db.js';

describe('Milestone S0: Security Hardening & Audit Controls', () => {
  let showId;
  let seatIds;

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await cleanDb();
    const seeded = await seedTestShow();
    showId = seeded.showId;
    seatIds = seeded.seatIds;
  });

  afterAll(async () => {
    await closeDb();
  });

  // ─── Item 3: HTTP Hardening & CORS ──────────────────────────────────────────
  describe('HTTP Hardening, Body Limits, CORS & 404 Shape', () => {
    it('sets Helmet security headers and removes X-Powered-By', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    });

    it('rejects JSON bodies exceeding 100kb with 413 PAYLOAD_TOO_LARGE', async () => {
      const oversized = { email: 'a@b.com', password: 'x'.repeat(110 * 1024) };
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send(oversized);

      expect(res.status).toBe(413);
      expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('rejects webhook raw bodies exceeding 100kb with 413 PAYLOAD_TOO_LARGE', async () => {
      const largeRaw = JSON.stringify({ id: 'evt_big', data: 'z'.repeat(110 * 1024) });
      const res = await request(app)
        .post('/api/v1/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send(largeRaw);

      expect(res.status).toBe(413);
      expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('allows exact CLIENT_ORIGIN with credentials off and blocks untrusted origins', async () => {
      const exactOrigin = env.CLIENT_ORIGIN.replace(/\/+$/, '');

      const allowedRes = await request(app)
        .get('/health')
        .set('Origin', exactOrigin);
      expect(allowedRes.headers['access-control-allow-origin']).toBe(exactOrigin);
      expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();

      const evilRes = await request(app)
        .get('/health')
        .set('Origin', 'https://evil-attacker.example');
      expect(evilRes.headers['access-control-allow-origin']).toBeUndefined();

      const slashRes = await request(app)
        .get('/health')
        .set('Origin', `${exactOrigin}/`);
      expect(slashRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('returns canonical JSON 404 error shape for unknown /api routes', async () => {
      const res = await request(app).get('/api/v1/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'API route not found.',
          details: {},
        },
      });
    });
  });

  // ─── Item 4: Auth Controls ──────────────────────────────────────────────────
  describe('Auth Hardening (JWT alg pinning, password max 128, argon2id, deleted user)', () => {
    it('rejects JWT with alg:none as 401 UNAUTHORIZED', async () => {
      const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ sub: '1', name: 'Forged' })).toString('base64url');
      const unsignedToken = `${header}.${payload}.`;

      const res = await request(app)
        .get('/api/v1/me/bookings')
        .set('Authorization', `Bearer ${unsignedToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects JWT signed with disallowed algorithm HS384 as 401', async () => {
      const token = jwt.sign({ sub: '1', name: 'WrongAlg' }, env.JWT_SECRET, { algorithm: 'HS384' });
      const res = await request(app)
        .get('/api/v1/me/bookings')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects passwords longer than 128 characters on register and login (Argon2 DoS guard)', async () => {
      const longPassword = 'A'.repeat(129);

      const regRes = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Long Pass', email: 'long@example.com', password: longPassword });
      expect(regRes.status).toBe(422);
      expect(regRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(regRes.body.error.details.password).toContain('128');

      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'long@example.com', password: longPassword });
      expect(loginRes.status).toBe(422);
      expect(loginRes.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('hashes passwords with argon2id, leaks no sensitive fields, and returns 401 after user deletion', async () => {
      const regRes = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Ephemeral User', email: 'ephemeral@example.com', password: 'StrongPassword123' });

      expect(regRes.status).toBe(201);
      expect(Object.keys(regRes.body).sort()).toEqual(['token', 'user']);
      expect(Object.keys(regRes.body.user).sort()).toEqual(['email', 'id', 'name']);

      const { rows } = await testPool.query('SELECT password_hash FROM users WHERE id = $1', [regRes.body.user.id]);
      expect(rows[0].password_hash.startsWith('$argon2id$')).toBe(true);

      // Valid token works before deletion
      const beforeDel = await request(app)
        .get('/api/v1/me/bookings')
        .set('Authorization', `Bearer ${regRes.body.token}`);
      expect(beforeDel.status).toBe(200);

      // Delete user from DB
      await testPool.query('DELETE FROM users WHERE id = $1', [regRes.body.user.id]);

      // Deleted user's token must now fail with 401
      const afterDel = await request(app)
        .get('/api/v1/me/bookings')
        .set('Authorization', `Bearer ${regRes.body.token}`);
      expect(afterDel.status).toBe(401);
      expect(afterDel.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  // ─── Item 5: IDOR & Seat Map Privacy ────────────────────────────────────────
  describe('IDOR Authorization & Seat Map Privacy', () => {
    it('prevents user B from reading, paying, or releasing user A booking (403) and hides holder in seat map', async () => {
      const regA = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Alice Owner', email: 'alice.idor@example.com', password: 'Password123!' });
      const regB = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Bob Attacker', email: 'bob.idor@example.com', password: 'Password123!' });

      const tokenA = regA.body.token;
      const tokenB = regB.body.token;

      // User A holds seat 0
      const holdRes = await request(app)
        .post(`/api/v1/shows/${showId}/holds`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ seatIds: [seatIds[0]] });
      expect(holdRes.status).toBe(201);
      const bookingId = holdRes.body.booking.id;

      // User B tries to read User A's booking
      const readRes = await request(app)
        .get(`/api/v1/bookings/${bookingId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(readRes.status).toBe(403);
      expect(readRes.body.error.code).toBe('FORBIDDEN');

      // User B tries to pay for User A's booking
      const payRes = await request(app)
        .post(`/api/v1/bookings/${bookingId}/pay`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ method: 'MOCK' });
      expect(payRes.status).toBe(403);
      expect(payRes.body.error.code).toBe('FORBIDDEN');

      // User B tries to release User A's booking
      const delRes = await request(app)
        .delete(`/api/v1/bookings/${bookingId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(delRes.status).toBe(403);
      expect(delRes.body.error.code).toBe('FORBIDDEN');

      // Seat map for User B must show UNAVAILABLE with no holder info
      const seatMapRes = await request(app)
        .get(`/api/v1/shows/${showId}/seats`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(seatMapRes.status).toBe(200);
      expect(seatMapRes.body.myHold).toBeNull();
      const targetSeat = seatMapRes.body.seats.find((s) => s.id === String(seatIds[0]));
      expect(targetSeat.status).toBe('UNAVAILABLE');
      expect(targetSeat).not.toHaveProperty('userId');
      expect(targetSeat).not.toHaveProperty('bookingId');
      expect(targetSeat).not.toHaveProperty('email');
      expect(JSON.stringify(seatMapRes.body)).not.toContain('alice.idor@example.com');
      expect(JSON.stringify(seatMapRes.body)).not.toContain('Alice Owner');
    });
  });

  // ─── Item 6: Error Sanitization (No Stack / SQL Leak) ───────────────────────
  describe('Error Sanitization', () => {
    it('never leaks stack traces or SQL text on unexpected 500 errors', async () => {
      const originalQuery = pool.query.bind(pool);
      const pgErr = Object.assign(new Error('ERROR: relation "secret_sql_table" does not exist'), {
        code: '42P01',
        detail: 'SELECT * FROM users WHERE password_hash = $1',
      });
      pool.query = vi.fn().mockRejectedValueOnce(pgErr);

      try {
        const res = await request(app).get('/api/v1/movies');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'An unexpected error occurred.',
            details: {},
          },
        });
        const bodyText = JSON.stringify(res.body);
        expect(bodyText).not.toContain('secret_sql_table');
        expect(bodyText).not.toContain('SELECT');
        expect(bodyText).not.toContain('stack');
      } finally {
        pool.query = originalQuery;
      }
    });
  });

  // ─── Item 7: Production Config Guard & Destructive Seed Guard ───────────────
  describe('Production Config Guard & Destructive Seed Guard', () => {
    const validProd = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@ep-db.neon.tech/parallellock?sslmode=require',
      JWT_SECRET: 'a_very_secure_and_cryptographically_sound_jwt_key_32_chars',
      WEBHOOK_SECRET: 'secure_prod_webhook_secret_key_987654321',
      CLIENT_ORIGIN: 'https://parallellock.netlify.app',
      TRUST_PROXY: 1,
      ENABLE_RATE_LIMITER: true,
      MOCK_PAYMENT_MODE: 'sync',
    };

    it('accepts a strictly hardened production configuration', () => {
      const res = validateProductionConfig(validProd);
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
    });

    it('rejects DATABASE_URL without TLS (sslmode=require) in production', () => {
      const res = validateProductionConfig({
        ...validProd,
        DATABASE_URL: 'postgresql://user:pass@ep-db.neon.tech/parallellock',
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes('TLS'))).toBe(true);
    });

    it('rejects non-https, wildcard, or trailing-slash CLIENT_ORIGIN in production', () => {
      const httpRes = validateProductionConfig({ ...validProd, CLIENT_ORIGIN: 'http://parallellock.netlify.app' });
      expect(httpRes.valid).toBe(false);

      const slashRes = validateProductionConfig({ ...validProd, CLIENT_ORIGIN: 'https://parallellock.netlify.app/' });
      expect(slashRes.valid).toBe(false);

      const wildRes = validateProductionConfig({ ...validProd, CLIENT_ORIGIN: 'https://*.netlify.app' });
      expect(wildRes.valid).toBe(false);
    });

    it('rejects missing TRUST_PROXY or ENABLE_RATE_LIMITER=false in production', () => {
      const noProxy = validateProductionConfig({ ...validProd, TRUST_PROXY: undefined });
      expect(noProxy.valid).toBe(false);

      const disabledLimiter = validateProductionConfig({ ...validProd, ENABLE_RATE_LIMITER: false });
      expect(disabledLimiter.valid).toBe(false);
    });

    it('destructive seed refuses to run when NODE_ENV=production', () => {
      try {
        execSync('node src/db/seeds/seed.js', {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: 'production',
            DATABASE_URL: validProd.DATABASE_URL,
            JWT_SECRET: validProd.JWT_SECRET,
            WEBHOOK_SECRET: validProd.WEBHOOK_SECRET,
            CLIENT_ORIGIN: validProd.CLIENT_ORIGIN,
            TRUST_PROXY: '1',
            ENABLE_RATE_LIMITER: 'true',
            MOCK_PAYMENT_MODE: 'sync',
          },
          stdio: 'pipe',
        });
        expect.unreachable('seed.js should refuse in production');
      } catch (err) {
        expect(err.status).toBe(1);
        const stderr = err.stderr ? err.stderr.toString() : '';
        expect(stderr).toContain('Refusing to run destructive seed');
      }
    });
  });
});
