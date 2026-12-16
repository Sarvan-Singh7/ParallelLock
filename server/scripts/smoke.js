/**
 * smoke.js – End-to-end HTTP smoke verification script (D2)
 *
 * Usage:
 *   npm run smoke -- http://localhost:4000
 *   node scripts/smoke.js https://your-api.onrender.com
 */
import crypto from 'node:crypto';

const rawBaseUrl = process.argv[2] || process.env.SMOKE_BASE_URL;
if (!rawBaseUrl) {
  console.error('Usage: node scripts/smoke.js <baseUrl>');
  process.exit(1);
}

const baseUrl = rawBaseUrl.replace(/\/+$/, '');

async function requestJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function step(name, fn) {
  try {
    const result = await fn();
    console.log(`PASS: ${name}`);
    return result;
  } catch (err) {
    console.error(`FAIL: ${name} -> ${err.message}`);
    process.exit(1);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function run() {
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const email1 = `smoke+${stamp}@example.invalid`;
  const pass1 = `${crypto.randomBytes(12).toString('base64url')}Aa1!`;
  const email2 = `smoke2+${stamp}@example.invalid`;
  const pass2 = `${crypto.randomBytes(12).toString('base64url')}Bb2!`;

  await step('GET /health returns 200 ok', async () => {
    const r = await requestJson('/health');
    assert(r.status === 200 && r.body.status === 'ok', `Expected 200 ok, got ${r.status}`);
  });

  await step('GET /ready returns 200 ready', async () => {
    const r = await requestJson('/ready');
    assert(r.status === 200 && r.body.status === 'ready', `Expected 200 ready, got ${r.status}`);
  });

  const { showId, pickedSeatIds } = await step('Pick upcoming show with at least 2 free seats', async () => {
    const moviesRes = await requestJson('/api/v1/movies');
    assert(moviesRes.status === 200 && Array.isArray(moviesRes.body.movies), 'Failed to list movies');

    for (const m of moviesRes.body.movies) {
      const showsRes = await requestJson(`/api/v1/movies/${m.id}/shows`);
      if (showsRes.status !== 200 || !Array.isArray(showsRes.body.days)) continue;

      for (const day of showsRes.body.days) {
        for (const theater of day.theaters || []) {
          for (const show of theater.shows || []) {
            if (show.freeSeats < 2) continue;
            const seatMapRes = await requestJson(`/api/v1/shows/${show.id}/seats`);
            if (seatMapRes.status !== 200) continue;
            const free = (seatMapRes.body.seats || []).filter((s) => s.status === 'AVAILABLE');
            if (free.length >= 2) {
              return {
                showId: show.id,
                pickedSeatIds: [Number(free[0].id), Number(free[1].id)],
              };
            }
          }
        }
      }
    }
    throw new Error('No upcoming show with 2 AVAILABLE seats found');
  });

  await step(`Register throwaway user 1 (${email1})`, async () => {
    const r = await requestJson('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Smoke Tester 1', email: email1, password: pass1 }),
    });
    assert(r.status === 201 && r.body.token, `Expected 201, got ${r.status}`);
  });

  const token1 = await step('Log in throwaway user 1', async () => {
    const r = await requestJson('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: email1, password: pass1 }),
    });
    assert(r.status === 200 && r.body.token, `Expected 200 token, got ${r.status}`);
    return r.body.token;
  });

  const bookingId = await step('Hold 2 seats as user 1 (201)', async () => {
    const r = await requestJson(`/api/v1/shows/${showId}/holds`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token1}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ seatIds: pickedSeatIds }),
    });
    assert(r.status === 201 && r.body.booking?.id, `Expected 201 booking, got ${r.status}`);
    return r.body.booking.id;
  });

  await step('Second throwaway user gets 409 holding same 2 seats', async () => {
    const reg2 = await requestJson('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Smoke Tester 2', email: email2, password: pass2 }),
    });
    assert(reg2.status === 201 && reg2.body.token, `Expected 201 for user 2, got ${reg2.status}`);

    const conflict = await requestJson(`/api/v1/shows/${showId}/holds`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${reg2.body.token}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ seatIds: pickedSeatIds }),
    });
    assert(conflict.status === 409, `Expected 409 conflict, got ${conflict.status}`);
  });

  await step('Pay for held booking as user 1', async () => {
    const r = await requestJson(`/api/v1/bookings/${bookingId}/pay`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token1}` },
      body: JSON.stringify({ method: 'MOCK' }),
    });
    assert(r.status === 200 && r.body.booking?.status === 'CONFIRMED', `Expected 200 CONFIRMED, got ${r.status}`);
  });

  await step('Read confirmed booking by ID', async () => {
    const r = await requestJson(`/api/v1/bookings/${bookingId}`, {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert(
      r.status === 200 && String(r.body.booking?.id) === String(bookingId) && r.body.booking?.status === 'CONFIRMED',
      `Unexpected booking read response (${r.status})`
    );
  });

  await step('Verify booking appears in GET /api/v1/me/bookings', async () => {
    const r = await requestJson('/api/v1/me/bookings', {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert(r.status === 200 && Array.isArray(r.body.bookings), `Expected 200 list, got ${r.status}`);
    const found = r.body.bookings.some((b) => String(b.id) === String(bookingId));
    assert(found, 'Confirmed booking missing from /api/v1/me/bookings');
  });

  console.log('\n✅  All smoke test steps passed.');
}

run();
