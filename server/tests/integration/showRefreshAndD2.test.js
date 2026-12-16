/**
 * showRefreshAndD2.test.js – Integration tests for Milestone D2:
 * Idempotent 5-day show refresh, advisory locks, unique slot constraint, and seed/script guards.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { execSync } from 'node:child_process';
import { setupTestDb, cleanDb, closeDb, seedTestShow, testPool } from '../helpers/db.js';
import {
  ensureUpcomingShows,
  SHOW_REFRESH_LOCK_ID,
} from '../../src/modules/catalog/showRefresh.service.js';

describe('Milestone D2: Idempotent Show Refresh & Deployment Guards', () => {
  let existingShowId;
  let seatIds;
  let userId;

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await cleanDb();
    const seeded = await seedTestShow();
    existingShowId = seeded.showId;
    seatIds = seeded.seatIds;
    userId = seeded.userId;
  });

  afterAll(async () => {
    await closeDb();
  });

  it('first ensureUpcomingShows creates future shows within window and second run creates 0', async () => {
    const fixedNow = new Date('2026-12-20T05:30:00.000Z'); // 11:00 IST on 2026-12-20 -> 10:30 passed, 14:00/19:30/22:45 remain today
    const daysAhead = 5;
    const { rows: beforeMaxRows } = await testPool.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM shows');
    const beforeMaxId = Number(beforeMaxRows[0].max_id);

    const first = await ensureUpcomingShows(daysAhead, { dbPool: testPool, now: () => fixedNow });
    expect(first.ran).toBe(true);
    // Today has 3 remaining slots (14:00, 19:30, 22:45) + 5 full days * 4 slots = 23 shows for 1 screen
    expect(first.created).toBe(23);
    expect(first.skipped).toBe(0);

    // Every newly created show must be strictly in the future and inside [fixedNow, end of dayOffset=5 IST]
    const maxWindowEnd = new Date('2026-12-25T23:59:59+05:30');
    const { rows: createdShows } = await testPool.query(
      'SELECT id, screen_id, starts_at FROM shows WHERE id > $1 ORDER BY starts_at ASC',
      [beforeMaxId]
    );
    expect(createdShows).toHaveLength(23);
    for (const s of createdShows) {
      const ts = new Date(s.starts_at).getTime();
      expect(ts).toBeGreaterThan(fixedNow.getTime());
      expect(ts).toBeLessThanOrEqual(maxWindowEnd.getTime());
    }

    // No duplicate (screen_id, starts_at)
    const { rows: dupes } = await testPool.query(
      'SELECT screen_id, starts_at, count(*) FROM shows GROUP BY screen_id, starts_at HAVING count(*) > 1'
    );
    expect(dupes).toHaveLength(0);

    // Second run with same clock creates 0 and skips all 23
    const second = await ensureUpcomingShows(daysAhead, { dbPool: testPool, now: () => fixedNow });
    expect(second.ran).toBe(true);
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(23);
  });

  it('respects advisory lock when another client already holds SHOW_REFRESH_LOCK_ID', async () => {
    const lockHolder = await testPool.connect();
    try {
      const { rows } = await lockHolder.query('SELECT pg_try_advisory_lock($1) AS locked', [
        SHOW_REFRESH_LOCK_ID,
      ]);
      expect(rows[0].locked).toBe(true);

      const res = await ensureUpcomingShows(5, { dbPool: testPool });
      expect(res.ran).toBe(false);
      expect(res.reason).toBe('LOCKED');
      expect(res.created).toBe(0);
    } finally {
      await lockHolder.query('SELECT pg_advisory_unlock($1)', [SHOW_REFRESH_LOCK_ID]);
      lockHolder.release();
    }
  });

  it('leaves existing booked show and its show_seats completely untouched', async () => {
    const fixedNow = new Date('2026-12-20T05:30:00.000Z'); // 11:00 IST
    const targetSlot = new Date('2026-12-20T14:00:00+05:30');

    // Update existing show to sit directly on today's 14:00 IST slot and attach a CONFIRMED booking
    await testPool.query('UPDATE shows SET starts_at = $1 WHERE id = $2', [
      targetSlot.toISOString(),
      existingShowId,
    ]);
    const bRes = await testPool.query(
      `INSERT INTO bookings (ref, user_id, show_id, status, seat_ids, total_cents, hold_expires_at, paid_at)
       VALUES ('PL-D2TEST1', $1, $2, 'CONFIRMED', $3, 32000, now() + interval '8 minutes', now())
       RETURNING id`,
      [userId, existingShowId, [seatIds[0]]]
    );
    const bookingId = bRes.rows[0].id;
    await testPool.query(
      `UPDATE show_seats SET status = 'BOOKED', booking_id = $1, hold_expires_at = NULL
       WHERE show_id = $2 AND seat_id = $3`,
      [bookingId, existingShowId, seatIds[0]]
    );

    // Run ensureUpcomingShows over the exact window containing targetSlot
    const res = await ensureUpcomingShows(5, { dbPool: testPool, now: () => fixedNow });
    expect(res.ran).toBe(true);
    expect(res.skipped).toBeGreaterThanOrEqual(1);

    // Original show ID, CONFIRMED booking, and BOOKED seat must remain untouched
    const { rows: seatCheck } = await testPool.query(
      'SELECT status, booking_id FROM show_seats WHERE show_id = $1 AND seat_id = $2',
      [existingShowId, seatIds[0]]
    );
    expect(seatCheck[0].status).toBe('BOOKED');
    expect(String(seatCheck[0].booking_id)).toBe(String(bookingId));

    // Also verify unique constraint prevents manual duplicate (screen_id, starts_at)
    await expect(
      testPool.query(
        `INSERT INTO shows (movie_id, screen_id, starts_at, language, format)
         SELECT movie_id, screen_id, starts_at, language, format FROM shows WHERE id = $1`,
        [existingShowId]
      )
    ).rejects.toThrow();

    // Also verify newly created show picked up screen's 32000 section price
    const { rows: newShowSeats } = await testPool.query(
      'SELECT DISTINCT price_cents FROM show_seats WHERE show_id > $1',
      [existingShowId]
    );
    expect(Number(newShowSeats[0].price_cents)).toBe(32000);
  });

  it('seed:init refuses when base tables already contain data and refuses in production without ALLOW_SEED=true', () => {
    // 1. Refuses in test DB because seedTestShow already populated theaters/screens/seats/movies
    try {
      execSync('node src/db/seeds/seedInit.js', {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: process.env.TEST_DATABASE_URL,
        },
        stdio: 'pipe',
      });
      expect.unreachable('seedInit should refuse when tables already have data');
    } catch (err) {
      expect(err.status).toBe(1);
      expect(err.stderr.toString()).toContain('already have data');
    }

    // 2. Refuses in production without ALLOW_SEED=true
    try {
      execSync('node src/db/seeds/seedInit.js', {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:pass@ep-db.neon.tech/parallellock?sslmode=require',
          JWT_SECRET: 'a_very_secure_and_cryptographically_sound_jwt_key_32_chars',
          WEBHOOK_SECRET: 'secure_prod_webhook_secret_key_987654321',
          CLIENT_ORIGIN: 'https://parallellock.netlify.app',
          TRUST_PROXY: '1',
          ENABLE_RATE_LIMITER: 'true',
          MOCK_PAYMENT_MODE: 'sync',
          ALLOW_SEED: 'false',
        },
        stdio: 'pipe',
      });
      expect.unreachable('seedInit should refuse in production without ALLOW_SEED=true');
    } catch (err) {
      expect(err.status).toBe(1);
      expect(err.stderr.toString()).toContain('ALLOW_SEED=true');
    }
  });
});
