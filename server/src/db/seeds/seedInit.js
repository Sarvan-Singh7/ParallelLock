/**
 * seedInit.js – Initial base data seed (non-truncating, safe for first-time setup)
 *
 * Creates base theaters, screens, seats, and movies.
 * - Refuses in production unless ALLOW_SEED=true
 * - Refuses if base tables already contain rows (use seed:refresh for shows)
 * - Demo users created ONLY when SEED_DEMO_USERS=true (uses DEMO_PASSWORD or prints a generated random one once)
 */
import crypto from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';
import { env } from '../../config/env.js';
import { ARGON2_OPTIONS } from '../../modules/auth/auth.service.js';

async function seedInit() {
  if (env.NODE_ENV === 'production' && !env.ALLOW_SEED) {
    console.error('❌  Refusing to run seed:init in production without ALLOW_SEED=true.');
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  try {
    // Refuse if base catalog/venue tables already contain data
    const checkRes = await client.query(`
      SELECT
        EXISTS(SELECT 1 FROM theaters LIMIT 1) AS has_theaters,
        EXISTS(SELECT 1 FROM screens LIMIT 1)  AS has_screens,
        EXISTS(SELECT 1 FROM seats LIMIT 1)    AS has_seats,
        EXISTS(SELECT 1 FROM movies LIMIT 1)   AS has_movies
    `);
    const existing = checkRes.rows[0];
    if (existing.has_theaters || existing.has_screens || existing.has_seats || existing.has_movies) {
      console.error('❌  Refusing seed:init because base tables already have data. Run `npm run seed:refresh` to add upcoming shows safely.');
      process.exit(1);
    }

    await client.query('BEGIN');

    // 1. Optional demo users
    if (env.SEED_DEMO_USERS) {
      const generated = !env.DEMO_PASSWORD;
      const demoPassword = env.DEMO_PASSWORD || crypto.randomBytes(12).toString('base64url');
      const passwordHash = await argon2.hash(demoPassword, ARGON2_OPTIONS);

      await client.query(
        `INSERT INTO users (name, email, password_hash)
         VALUES
           ('Alice Smith', 'alice@example.com', $1),
           ('Bob Jones',   'bob@example.com',   $1)
         ON CONFLICT (email) DO NOTHING`,
        [passwordHash]
      );

      if (generated) {
        console.log(`ℹ️  Generated demo user password (printed once): ${demoPassword}`);
      } else {
        console.log('ℹ️  Demo users seeded using DEMO_PASSWORD.');
      }
    }

    // 2. Theaters
    const theaterRes = await client.query(`
      INSERT INTO theaters (name, address, city, timezone)
      VALUES
        ('Aster Cinema - Sector 17', 'Sector 17, Central Complex', 'Chandigarh', 'Asia/Kolkata'),
        ('Lumen Pictures - Elante',  'Elante Mall, Industrial Area Phase I', 'Chandigarh', 'Asia/Kolkata')
      RETURNING id
    `);
    const [aster, lumen] = theaterRes.rows;

    // 3. Screens
    const screenRes = await client.query(
      `INSERT INTO screens (theater_id, name, format)
       VALUES
         ($1, 'Screen 1', 'LASER'),
         ($1, 'Screen 2', '2D'),
         ($2, 'Audi 1',   'IMAX')
       RETURNING id`,
      [aster.id, lumen.id]
    );
    const screens = screenRes.rows;

    // 4. Seats per screen (Rows A-B SILVER front, Row C walkway inactive, Rows D-H GOLD back, col 7 aisle)
    const rowLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    for (const screen of screens) {
      for (let r = 0; r < rowLabels.length; r++) {
        const rowLabel = rowLabels[r];
        const gridRow = r + 1;
        const section = r < 3 ? 'SILVER' : 'GOLD';
        const isActive = rowLabel !== 'C';

        for (let seatNum = 1; seatNum <= 12; seatNum++) {
          const gridCol = seatNum <= 6 ? seatNum : seatNum + 1;
          await client.query(
            `INSERT INTO seats (screen_id, row_label, seat_label, section, grid_row, grid_col, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [screen.id, rowLabel, String(seatNum), section, gridRow, gridCol, isActive]
          );
        }
      }
    }

    // 5. Movies
    await client.query(`
      INSERT INTO movies (title, synopsis, duration_min, certificate, languages, genres, poster_url, release_date)
      VALUES
        ('Ramayana: The Legend of Prince Rama', 'An epic mythological saga chronicling Prince Rama, Sita, and Lakshmana in their journey of dharma, devotion, and the monumental battle against the demon king Ravana.', 165, 'U', ARRAY['Hindi', 'Telugu', 'Tamil', 'Kannada', 'English'], ARRAY['Mythology', 'Action', 'Drama', 'Fantasy'], '/posters/ramayana.jpg', '2026-12-01'),
        ('Godzilla x Kong: The New Empire', 'Two ancient titans, Godzilla and Kong, face off in an epochal battle as humans unravel their origins and connection to Skull Island mysteries while a colossal threat emerges from Hollow Earth.', 115, 'UA 13+', ARRAY['English', 'Hindi', 'Tamil', 'Telugu'], ARRAY['Action', 'Sci-fi', 'Adventure'], '/posters/godzilla-x-kong.jpg', '2026-11-28'),
        ('Kalki 2898 AD', 'Set in a post-apocalyptic world in the year 2898 AD, a modern avatar descends to protect the innocent against the tyrannical Supreme Yaskin in an epic futuristic mythological collision.', 181, 'UA 16+', ARRAY['Telugu', 'Hindi', 'Tamil', 'Malayalam'], ARRAY['Sci-fi', 'Action', 'Mythology'], '/posters/kalki-2898-ad.jpg', '2026-11-25'),
        ('Dune: Part Two', 'Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family. Facing a choice between love and the fate of the universe, he prevents a catastrophic future.', 166, 'UA 13+', ARRAY['English', 'Hindi'], ARRAY['Sci-fi', 'Adventure', 'Drama'], '/posters/dune-part-two.jpg', '2026-11-20'),
        ('Stree 2: Sarkate Ka Aatank', 'The town of Chanderi is haunted once again, this time by a headless entity named Sarkata that abducts modern independent women. Vicky and his loyal friends team up with Stree to save the town.', 147, 'UA 16+', ARRAY['Hindi'], ARRAY['Comedy', 'Horror'], '/posters/stree-2.jpg', '2026-11-18'),
        ('Oppenheimer', 'The story of American scientist J. Robert Oppenheimer and his historical role in the Manhattan Project, leading to the development of the atomic bomb during World War II.', 180, 'A', ARRAY['English', 'Hindi'], ARRAY['Biography', 'Drama', 'History'], '/posters/oppenheimer.jpg', '2026-11-15'),
        ('Spider-Man: Beyond the Spider-Verse', 'Miles Morales catapults across the Multiverse, joining forces with Gwen Stacy and a new team of Spider-People to face down a villain more powerful than anything they have ever encountered.', 140, 'U', ARRAY['English', 'Hindi', 'Tamil', 'Telugu'], ARRAY['Animation', 'Action', 'Adventure', 'Sci-fi'], '/posters/spider-man.jpg', '2026-11-10'),
        ('Interstellar (IMAX Re-Release)', 'When Earth becomes uninhabitable in the future, a farmer and ex-NASA pilot is tasked with piloting a spacecraft along with a team of researchers to find a new planet for humans.', 169, 'UA 13+', ARRAY['English', 'Hindi'], ARRAY['Sci-fi', 'Adventure', 'Drama'], '/posters/interstellar.jpg', '2026-11-05'),
        ('The Last Orbit', 'A crew stranded beyond lunar orbit races to decipher an alien transmission before life support fails in the dark expanse of space.', 138, 'UA 13+', ARRAY['Hindi', 'English'], ARRAY['Sci-fi', 'Adventure'], '/posters/the-last-orbit.jpg', '2026-10-25'),
        ('Where Tides Return', 'An estranged father and daughter reunite on a coastal lighthouse facing imminent demolition while weathering an unexpected cyclone.', 124, 'U', ARRAY['Malayalam', 'Hindi'], ARRAY['Drama', 'Adventure'], '/posters/where-tides-return.jpg', '2026-10-20'),
        ('Neon After Midnight', 'A late-night radio host receives frantic calls from a mysterious vigilante roaming the neon-soaked, rain-drenched city streets.', 116, 'A', ARRAY['Hindi'], ARRAY['Thriller', 'Mystery'], '/posters/neon-after-midnight.jpg', '2026-10-15'),
        ('The Sunday Garden', 'Two rival botanists in heritage Old Delhi uncover an heirloom mystical flower that only blooms once every ten years.', 128, 'UA 13+', ARRAY['Hindi', 'Punjabi'], ARRAY['Romance', 'Drama'], '/posters/the-sunday-garden.jpg', '2026-10-10'),
        ('Beyond the Ridge', 'High school runners training in the scenic Shivalik foothills uncover a clandestine environmental crime threatening their pristine valley.', 110, 'U', ARRAY['English', 'Hindi'], ARRAY['Adventure', 'Drama'], '/posters/beyond-the-ridge.jpg', '2026-10-05')
    `);

    await client.query('COMMIT');
    console.log('✅  Base theaters, screens, seats, and movies initialized.');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('❌  seed:init failed:', err?.message || 'Unknown error');
    process.exit(1);
  } finally {
    await client.end();
  }
}

seedInit();
