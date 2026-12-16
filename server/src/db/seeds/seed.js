/**
 * seed.js
 *
 * Dev-only seed script. Truncates all tables and re-inserts:
 * - 2 demo users (Alice and Bob) with argon2-hashed password
 * - 2 theaters in Chandigarh with 3 screens total
 * - Standard 96-seat layout per screen (Row C blocked, aisles at col 7)
 * - 5 fictional movies
 * - Shows for today + next 2 days (slots 10:30, 14:00, 19:30, 22:45)
 * - show_seats inventory (active seats only; GOLD = 32000, SILVER = 22000)
 * - Scattered BOOKED and HELD demo seats on the first show
 *
 * Run with: npm run seed
 */
import argon2 from 'argon2';
import pg from 'pg';
import { env } from '../../config/env.js';

async function seed() {
  if (env.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') {
    console.error('❌  Refusing to run destructive seed script in production.');
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  console.log('🌱  Seeding database...');

  try {
    await client.query('BEGIN');

    // 1. Truncate all tables in dependency order
    await client.query(`
      TRUNCATE TABLE
        payment_events,
        payments,
        booking_items,
        show_seats,
        bookings,
        shows,
        movies,
        seats,
        screens,
        theaters,
        users
      RESTART IDENTITY CASCADE;
    `);

    // 2. Demo Users
    const passwordHash = await argon2.hash('Password123');
    const userRes = await client.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES
         ('Alice Smith', 'alice@example.com', $1),
         ('Bob Jones',   'bob@example.com',   $1)
       RETURNING id, email`,
      [passwordHash]
    );
    const [alice, bob] = userRes.rows;

    // 3. Theaters
    const theaterRes = await client.query(`
      INSERT INTO theaters (name, address, city, timezone)
      VALUES
        ('Aster Cinema - Sector 17', 'Sector 17, Central Complex', 'Chandigarh', 'Asia/Kolkata'),
        ('Lumen Pictures - Elante',  'Elante Mall, Industrial Area Phase I', 'Chandigarh', 'Asia/Kolkata')
      RETURNING id, name
    `);
    const [aster, lumen] = theaterRes.rows;

    // 4. Screens
    const screenRes = await client.query(`
      INSERT INTO screens (theater_id, name, format)
      VALUES
        (${aster.id}, 'Screen 1', 'LASER'),
        (${aster.id}, 'Screen 2', '2D'),
        (${lumen.id}, 'Audi 1',   'IMAX')
      RETURNING id, theater_id, name, format
    `);
    const screens = screenRes.rows;

    // 5. Seats for every screen (8 rows A-H, 12 seats each, aisle at col 7)
    // Standard cinema layout: Front rows A-B = SILVER (22000), Row C = walkway (inactive), Back rows D-H = GOLD (32000).
    const rowLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    for (const screen of screens) {
      for (let r = 0; r < rowLabels.length; r++) {
        const rowLabel = rowLabels[r];
        const gridRow = r + 1;
        const section = r < 3 ? 'SILVER' : 'GOLD';
        const isActive = (rowLabel !== 'C');

        for (let seatNum = 1; seatNum <= 12; seatNum++) {
          const seatLabel = String(seatNum);
          // Col 1-6 for seats 1-6; Col 8-13 for seats 7-12 (Col 7 is the aisle gap)
          const gridCol = (seatNum <= 6) ? seatNum : seatNum + 1;

          await client.query(
            `INSERT INTO seats (screen_id, row_label, seat_label, section, grid_row, grid_col, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [screen.id, rowLabel, seatLabel, section, gridRow, gridCol, isActive]
          );
        }
      }
    }

    // 6. Movies: Ramayana on top, followed by blockbusters and originals
    // Notice release_date ordering: catalog orders by `release_date DESC, id ASC`
    const movieRes = await client.query(`
      INSERT INTO movies (title, synopsis, duration_min, certificate, languages, genres, poster_url, release_date)
      VALUES
        (
          'Ramayana: The Legend of Prince Rama',
          'An epic mythological saga chronicling Prince Rama, Sita, and Lakshmana in their journey of dharma, devotion, and the monumental battle against the demon king Ravana.',
          165,
          'U',
          ARRAY['Hindi', 'Telugu', 'Tamil', 'Kannada', 'English'],
          ARRAY['Mythology', 'Action', 'Drama', 'Fantasy'],
          '/posters/ramayana.png',
          '2026-12-01'
        ),
        (
          'Godzilla x Kong: The New Empire',
          'Two ancient titans, Godzilla and Kong, face off in an epochal battle as humans unravel their origins and connection to Skull Island mysteries while a colossal threat emerges from Hollow Earth.',
          115,
          'UA 13+',
          ARRAY['English', 'Hindi', 'Tamil', 'Telugu'],
          ARRAY['Action', 'Sci-fi', 'Adventure'],
          '/posters/godzilla-x-kong.jpg',
          '2026-11-28'
        ),
        (
          'Kalki 2898 AD',
          'Set in a post-apocalyptic world in the year 2898 AD, a modern avatar descends to protect the innocent against the tyrannical Supreme Yaskin in an epic futuristic mythological collision.',
          181,
          'UA 16+',
          ARRAY['Telugu', 'Hindi', 'Tamil', 'Malayalam'],
          ARRAY['Sci-fi', 'Action', 'Mythology'],
          '/posters/kalki-2898-ad.jpg',
          '2026-11-25'
        ),
        (
          'Dune: Part Two',
          'Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family. Facing a choice between love and the fate of the universe, he prevents a catastrophic future.',
          166,
          'UA 13+',
          ARRAY['English', 'Hindi'],
          ARRAY['Sci-fi', 'Adventure', 'Drama'],
          '/posters/dune-part-two.jpg',
          '2026-11-20'
        ),
        (
          'Stree 2: Sarkate Ka Aatank',
          'The town of Chanderi is haunted once again, this time by a headless entity named Sarkata that abducts modern independent women. Vicky and his loyal friends team up with Stree to save the town.',
          147,
          'UA 16+',
          ARRAY['Hindi'],
          ARRAY['Comedy', 'Horror'],
          '/posters/stree-2.jpg',
          '2026-11-18'
        ),
        (
          'Oppenheimer',
          'The story of American scientist J. Robert Oppenheimer and his historical role in the Manhattan Project, leading to the development of the atomic bomb during World War II.',
          180,
          'A',
          ARRAY['English', 'Hindi'],
          ARRAY['Biography', 'Drama', 'History'],
          '/posters/oppenheimer.jpg',
          '2026-11-15'
        ),
        (
          'Spider-Man: Beyond the Spider-Verse',
          'Miles Morales catapults across the Multiverse, joining forces with Gwen Stacy and a new team of Spider-People to face down a villain more powerful than anything they have ever encountered.',
          140,
          'U',
          ARRAY['English', 'Hindi', 'Tamil', 'Telugu'],
          ARRAY['Animation', 'Action', 'Adventure', 'Sci-fi'],
          '/posters/spider-man.jpg',
          '2026-11-10'
        ),
        (
          'Interstellar (IMAX Re-Release)',
          'When Earth becomes uninhabitable in the future, a farmer and ex-NASA pilot is tasked with piloting a spacecraft along with a team of researchers to find a new planet for humans.',
          169,
          'UA 13+',
          ARRAY['English', 'Hindi'],
          ARRAY['Sci-fi', 'Adventure', 'Drama'],
          '/posters/interstellar.jpg',
          '2026-11-05'
        ),
        (
          'The Last Orbit',
          'A crew stranded beyond lunar orbit races to decipher an alien transmission before life support fails in the dark expanse of space.',
          138,
          'UA 13+',
          ARRAY['Hindi', 'English'],
          ARRAY['Sci-fi', 'Adventure'],
          '/posters/the-last-orbit.jpg',
          '2026-10-25'
        ),
        (
          'Where Tides Return',
          'An estranged father and daughter reunite on a coastal lighthouse facing imminent demolition while weathering an unexpected cyclone.',
          124,
          'U',
          ARRAY['Malayalam', 'Hindi'],
          ARRAY['Drama', 'Adventure'],
          '/posters/where-tides-return.jpg',
          '2026-10-20'
        ),
        (
          'Neon After Midnight',
          'A late-night radio host receives frantic calls from a mysterious vigilante roaming the neon-soaked, rain-drenched city streets.',
          116,
          'A',
          ARRAY['Hindi'],
          ARRAY['Thriller', 'Mystery'],
          '/posters/neon-after-midnight.jpg',
          '2026-10-15'
        ),
        (
          'The Sunday Garden',
          'Two rival botanists in heritage Old Delhi uncover an heirloom mystical flower that only blooms once every ten years.',
          128,
          'UA 13+',
          ARRAY['Hindi', 'Punjabi'],
          ARRAY['Romance', 'Drama'],
          '/posters/the-sunday-garden.jpg',
          '2026-10-10'
        ),
        (
          'Beyond the Ridge',
          'High school runners training in the scenic Shivalik foothills uncover a clandestine environmental crime threatening their pristine valley.',
          110,
          'U',
          ARRAY['English', 'Hindi'],
          ARRAY['Adventure', 'Drama'],
          '/posters/beyond-the-ridge.jpg',
          '2026-10-05'
        )
      RETURNING id, title, languages
    `);
    const movies = movieRes.rows;

    // 7. Shows (today and next 5 days in Asia/Kolkata)
    // Slots: 10:30, 14:00, 19:30, 22:45
    // Round-robin movie assignment, only future shows.
    const now = new Date();
    const timeSlots = ['10:30', '14:00', '19:30', '22:45'];
    let movieIdx = 0;
    const createdShows = [];

    // Get current date components in Asia/Kolkata (today through next 5 days)
    for (let dayOffset = 0; dayOffset <= 5; dayOffset++) {
      const d = new Date(now.getTime() + dayOffset * 86400000);
      const dateStr = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD

      for (const slot of timeSlots) {
        const startsAt = new Date(`${dateStr}T${slot}:00+05:30`);
        if (startsAt <= now) {
          continue; // Only future slots
        }

        for (const screen of screens) {
          const movie = movies[movieIdx % movies.length];
          movieIdx++;

          const showRes = await client.query(
            `INSERT INTO shows (movie_id, screen_id, starts_at, language, format)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, movie_id, screen_id, starts_at, language, format`,
            [movie.id, screen.id, startsAt.toISOString(), movie.languages[0], screen.format]
          );
          const show = showRes.rows[0];
          createdShows.push(show);

          // Create show_seats for this show from all ACTIVE seats for this screen.
          // Blocked seats (Row C) have is_active=false, so they receive NO show_seats row.
          await client.query(
            `INSERT INTO show_seats (show_id, seat_id, status, price_cents)
             SELECT $1, s.id, 'AVAILABLE',
                    CASE WHEN s.section = 'GOLD' THEN 32000 ELSE 22000 END
             FROM seats s
             WHERE s.screen_id = $2 AND s.is_active = true`,
            [show.id, screen.id]
          );
        }
      }
    }

    // 8. Scatter realistic BOOKED and HELD seats on the first upcoming show
    if (createdShows.length > 0) {
      const firstShow = createdShows[0];

      // Get seat IDs for Row A seats 5, 6 (GOLD) and Row G seats 3, 4 (SILVER)
      const seatRows = await client.query(
        `SELECT id, row_label, seat_label, section FROM seats
         WHERE screen_id = $1 AND (
           (row_label = 'A' AND seat_label IN ('5', '6')) OR
           (row_label = 'G' AND seat_label IN ('3', '4'))
         )`,
        [firstShow.screen_id]
      );

      const bookedSeats = seatRows.rows.filter(s => s.row_label === 'A');
      const heldSeats   = seatRows.rows.filter(s => s.row_label === 'G');

      // Alice has a confirmed booking for A5 and A6 (SILVER)
      if (bookedSeats.length === 2) {
        const totalCents = 22000 * 2;
        const bRes = await client.query(
          `INSERT INTO bookings (ref, user_id, show_id, status, seat_ids, total_cents, hold_expires_at, paid_at)
           VALUES ('PL-DEMO001', $1, $2, 'CONFIRMED', $3, $4, now() + interval '8 minutes', now())
           RETURNING id`,
          [alice.id, firstShow.id, bookedSeats.map(s => s.id), totalCents]
        );
        const bookingId = bRes.rows[0].id;

        await client.query(
          `UPDATE show_seats
           SET status = 'BOOKED', booking_id = $1, hold_expires_at = NULL
           WHERE show_id = $2 AND seat_id = ANY($3)`,
          [bookingId, firstShow.id, bookedSeats.map(s => s.id)]
        );

        for (const s of bookedSeats) {
          await client.query(
            `INSERT INTO booking_items (booking_id, show_id, seat_id, price_cents)
             VALUES ($1, $2, $3, 22000)
             ON CONFLICT DO NOTHING`,
            [bookingId, firstShow.id, s.id]
          );
        }
      }

      // Bob has an active hold for G3 and G4 (GOLD, valid for 8 minutes)
      if (heldSeats.length === 2) {
        const totalCents = 32000 * 2;
        const holdExpires = new Date(Date.now() + 8 * 60 * 1000);
        const bRes = await client.query(
          `INSERT INTO bookings (ref, user_id, show_id, status, seat_ids, total_cents, hold_expires_at, paid_at)
           VALUES ('PL-DEMO002', $1, $2, 'CREATED', $3, $4, $5, NULL)
           RETURNING id`,
          [bob.id, firstShow.id, heldSeats.map(s => s.id), totalCents, holdExpires.toISOString()]
        );
        const bookingId = bRes.rows[0].id;

        await client.query(
          `UPDATE show_seats
           SET status = 'HELD', booking_id = $1, hold_expires_at = $2
           WHERE show_id = $3 AND seat_id = ANY($4)`,
          [bookingId, holdExpires.toISOString(), firstShow.id, heldSeats.map(s => s.id)]
        );

        for (const s of heldSeats) {
          await client.query(
            `INSERT INTO booking_items (booking_id, show_id, seat_id, price_cents)
             VALUES ($1, $2, $3, 32000)
             ON CONFLICT DO NOTHING`,
            [bookingId, firstShow.id, s.id]
          );
        }
      }
    }

    await client.query('COMMIT');
    console.log('✅  Database seeded successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌  Seed failed:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

seed();
