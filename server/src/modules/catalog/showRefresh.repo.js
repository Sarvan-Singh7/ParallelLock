/**
 * showRefresh.repo.js – Repository for idempotent show scheduling and seat inventory
 */
export const showRefreshRepo = {
  async tryAcquireAdvisoryLock(client, lockId) {
    const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS acquired', [lockId]);
    return Boolean(rows[0]?.acquired);
  },

  async releaseAdvisoryLock(client, lockId) {
    await client.query('SELECT pg_advisory_unlock($1)', [lockId]);
  },

  async listScreens(client) {
    const { rows } = await client.query('SELECT id, format FROM screens ORDER BY id ASC');
    return rows;
  },

  async listMovies(client) {
    const { rows } = await client.query('SELECT id, languages FROM movies ORDER BY id ASC');
    return rows;
  },

  async getScreenSectionPrices(screenId, client) {
    const { rows } = await client.query(
      `SELECT DISTINCT s.section, ss.price_cents
       FROM show_seats ss
       JOIN seats s ON s.id = ss.seat_id
       WHERE s.screen_id = $1`,
      [screenId]
    );
    const prices = { GOLD: 32000, SILVER: 22000 };
    for (const r of rows) {
      if (r.section === 'GOLD' || r.section === 'SILVER') {
        prices[r.section] = Number(r.price_cents);
      }
    }
    return prices;
  },

  async insertShowIfMissing({ movieId, screenId, startsAtIso, language, format }, client) {
    const { rows } = await client.query(
      `INSERT INTO shows (movie_id, screen_id, starts_at, language, format)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (screen_id, starts_at) DO NOTHING
       RETURNING id`,
      [movieId, screenId, startsAtIso, language, format]
    );
    return rows[0]?.id || null;
  },

  async populateShowSeats(showId, screenId, goldPriceCents, silverPriceCents, client) {
    await client.query(
      `INSERT INTO show_seats (show_id, seat_id, status, price_cents)
       SELECT $1, s.id, 'AVAILABLE',
              CASE WHEN s.section = 'GOLD' THEN $3::int ELSE $4::int END
       FROM seats s
       WHERE s.screen_id = $2 AND s.is_active = true
       ON CONFLICT (show_id, seat_id) DO NOTHING`,
      [showId, screenId, goldPriceCents, silverPriceCents]
    );
  },
};
