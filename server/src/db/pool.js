import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

// A single pool is shared across the whole process.
const connectionString = (process.env.NODE_ENV === 'test' && env.TEST_DATABASE_URL)
  ? env.TEST_DATABASE_URL
  : env.DATABASE_URL;

const pool = new Pool({ connectionString });

pool.on('error', (err) => {
  // Log unexpected idle-client errors safely without leaking connection strings or credentials.
  console.error('Unexpected pg pool error:', {
    name: err?.name || 'Error',
    code: err?.code,
    message: err?.message,
  });
});

export default pool;
