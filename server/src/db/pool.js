import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

// A single pool is shared across the whole process.
// Hosted Postgres strings (e.g. Neon with ?sslmode=require) preserve strict TLS settings from the URL.
const connectionString = (process.env.NODE_ENV === 'test' && env.TEST_DATABASE_URL)
  ? env.TEST_DATABASE_URL
  : env.DATABASE_URL;

const pool = new Pool({
  connectionString,
  max: env.PG_POOL_MAX,
});

pool.on('error', (err) => {
  // Log unexpected idle-client errors safely without leaking connection strings or credentials.
  console.error('Unexpected pg pool error:', {
    name: err?.name || 'Error',
    code: err?.code,
    message: err?.message,
  });
});

export default pool;
