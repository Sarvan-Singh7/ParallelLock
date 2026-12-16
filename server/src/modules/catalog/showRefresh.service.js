/**
 * showRefresh.service.js – Non-destructive, idempotent upcoming show generator (D2)
 *
 * Ensures every screen has future slots today + next `daysAhead` days in Asia/Kolkata
 * at 10:30, 14:00, 19:30, and 22:45 under a session advisory lock.
 */
import pool from '../../db/pool.js';
import { env } from '../../config/env.js';
import { showRefreshRepo } from './showRefresh.repo.js';

export const SHOW_REFRESH_LOCK_ID = 8829105;
export const TIME_SLOTS_IST = ['10:30', '14:00', '19:30', '22:45'];
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

let refreshInterval = null;

/**
 * Ensures upcoming shows exist for today's remaining future slots plus `daysAhead` days.
 * Uses pg_try_advisory_lock and ON CONFLICT DO NOTHING so existing shows/bookings are untouched.
 */
export async function ensureUpcomingShows(
  daysAhead = env.SHOW_DAYS_AHEAD,
  { dbPool = pool, now = () => new Date() } = {}
) {
  const client = await dbPool.connect();
  let lockAcquired = false;

  try {
    lockAcquired = await showRefreshRepo.tryAcquireAdvisoryLock(client, SHOW_REFRESH_LOCK_ID);
    if (!lockAcquired) {
      return { ran: false, reason: 'LOCKED', created: 0, skipped: 0 };
    }

    const screens = await showRefreshRepo.listScreens(client);
    const movies = await showRefreshRepo.listMovies(client);

    if (screens.length === 0 || movies.length === 0) {
      return { ran: true, created: 0, skipped: 0 };
    }

    // Cache existing section prices per screen
    const priceByScreen = new Map();
    for (const screen of screens) {
      priceByScreen.set(screen.id, await showRefreshRepo.getScreenSectionPrices(screen.id, client));
    }

    const currentNow = now();
    let created = 0;
    let skipped = 0;

    for (let dayOffset = 0; dayOffset <= daysAhead; dayOffset++) {
      const targetDay = new Date(currentNow.getTime() + dayOffset * 86_400_000);
      const dateStr = targetDay.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const daysSinceEpoch = Math.floor(Date.parse(`${dateStr}T00:00:00Z`) / 86_400_000);

      for (let slotIdx = 0; slotIdx < TIME_SLOTS_IST.length; slotIdx++) {
        const slot = TIME_SLOTS_IST[slotIdx];
        const startsAt = new Date(`${dateStr}T${slot}:00+05:30`);
        if (startsAt <= currentNow) {
          continue;
        }

        for (let screenIdx = 0; screenIdx < screens.length; screenIdx++) {
          const screen = screens[screenIdx];
          const rrIdx =
            Math.abs(daysSinceEpoch * TIME_SLOTS_IST.length * screens.length + slotIdx * screens.length + screenIdx) %
            movies.length;
          const movie = movies[rrIdx];
          const prices = priceByScreen.get(screen.id);

          await client.query('BEGIN');
          try {
            const newShowId = await showRefreshRepo.insertShowIfMissing(
              {
                movieId: movie.id,
                screenId: screen.id,
                startsAtIso: startsAt.toISOString(),
                language: movie.languages[0] || 'English',
                format: screen.format,
              },
              client
            );

            if (newShowId) {
              await showRefreshRepo.populateShowSeats(
                newShowId,
                screen.id,
                prices.GOLD,
                prices.SILVER,
                client
              );
              created++;
            } else {
              skipped++;
            }
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          }
        }
      }
    }

    return { ran: true, created, skipped };
  } finally {
    if (lockAcquired) {
      try {
        await showRefreshRepo.releaseAdvisoryLock(client, SHOW_REFRESH_LOCK_ID);
      } catch {
        // Ignore unlock errors during teardown
      }
    }
    client.release();
  }
}

export function startShowRefresher(intervalMs = SIX_HOURS_MS, dbPool = pool) {
  if (refreshInterval) return;

  const runSafe = () => {
    ensureUpcomingShows(env.SHOW_DAYS_AHEAD, { dbPool })
      .then((res) => {
        if (res.ran) {
          console.log(`[ShowRefresh] Upcoming shows checked: created=${res.created}, skipped=${res.skipped}`);
        }
      })
      .catch((err) => {
        console.error('[ShowRefresh] Error refreshing shows:', err?.message);
      });
  };

  runSafe();
  refreshInterval = setInterval(runSafe, intervalMs);
  if (refreshInterval?.unref) {
    refreshInterval.unref();
  }
}

export function stopShowRefresher() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
}
