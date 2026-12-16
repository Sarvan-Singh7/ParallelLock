/**
 * seedRefresh.js – Non-destructive, idempotent show & inventory refresh script
 *
 * Ensures future shows exist for today + SHOW_DAYS_AHEAD (default 5) days
 * without ever truncating or touching existing bookings.
 */
import pool from '../../db/pool.js';
import { env } from '../../config/env.js';
import { ensureUpcomingShows } from '../../modules/catalog/showRefresh.service.js';

async function main() {
  try {
    const result = await ensureUpcomingShows(env.SHOW_DAYS_AHEAD);
    if (!result.ran) {
      console.log(`ℹ️  seed:refresh skipped (${result.reason}).`);
    } else {
      console.log(`✅  seed:refresh complete: created=${result.created}, skipped=${result.skipped}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('❌  seed:refresh failed:', err?.message || 'Unknown error');
  process.exit(1);
});
