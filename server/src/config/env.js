import { z } from 'zod';

const schema = z.object({
  DATABASE_URL:      z.string().url(),
  TEST_DATABASE_URL: z.string().url().optional(),
  JWT_SECRET:        z.string().min(16),
  JWT_EXPIRES_IN:    z.string().trim().min(1).optional(),
  WEBHOOK_SECRET:    z.string().min(16),
  PORT:              z.coerce.number().int().positive().default(4000),
  // Seat hold duration in seconds; defaults to 8 minutes
  HOLD_SECONDS:      z.coerce.number().int().positive().default(480),
  CLIENT_ORIGIN:     z.string().url().default('http://localhost:5173'),
  MOCK_PAYMENT_FAIL: z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(false),
  MOCK_PAYMENT_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
  MOCK_PAYMENT_MODE: z.enum(['sync', 'async']).default('sync'),
  SWEEPER_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  NODE_ENV:          z.string().default('development'),
  // Database pool & Show scheduler / seed configuration (D2)
  PG_POOL_MAX:       z.coerce.number().int().positive().default(10),
  SHOW_DAYS_AHEAD:   z.coerce.number().int().min(1).max(30).default(5),
  AUTO_REFRESH_SHOWS: z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(false),
  ALLOW_SEED:        z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(false),
  SEED_DEMO_USERS:   z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(false),
  DEMO_PASSWORD:     z.string().min(8).max(128).optional(),
  // Rate limiting & Proxy configuration (R1)
  TRUST_PROXY:       z.coerce.number().int().nonnegative().optional(),
  ENABLE_RATE_LIMITER: z.preprocess((val) => val === 'true' || val === true, z.boolean()).optional(),
  RATE_LIMIT_HOLDS_PER_MIN: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_LOGIN_FAIL_IP_PER_15MIN: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_LOGIN_FAIL_EMAIL_PER_15MIN: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_REGISTER_PER_10MIN: z.coerce.number().int().positive().default(30),
});

if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile?.();
  } catch {}
}

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌  Invalid environment variables:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

/**
 * Validate JWT and Webhook secrets for NODE_ENV=production.
 */
export function validateProductionSecrets(data) {
  if (data.NODE_ENV !== 'production') return { valid: true, errors: [] };

  const errors = [];

  if (!data.JWT_SECRET || data.JWT_SECRET.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters long in production.');
  }

  const insecureKeywords = ['development', 'dev_', 'example', 'replace_with', 'super_secret', 'at_least_16_chars'];
  const isSecretInsecure = (secret) => {
    const lower = (secret || '').toLowerCase();
    return insecureKeywords.some((keyword) => lower.includes(keyword));
  };

  if (isSecretInsecure(data.JWT_SECRET)) {
    errors.push('Refusing to start in production with default/development JWT_SECRET.');
  }

  if (isSecretInsecure(data.WEBHOOK_SECRET)) {
    errors.push('Refusing to start in production with default/development WEBHOOK_SECRET.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, errors: [] };
}

/**
 * Full production configuration guard (S0):
 * - Secrets check
 * - DATABASE_URL must enforce TLS (sslmode=require/verify-ca/verify-full or ssl=true)
 * - CLIENT_ORIGIN must be an exact https:// origin with no wildcard or trailing slash
 * - TRUST_PROXY must be configured (integer hop count)
 * - ENABLE_RATE_LIMITER must not be false
 * - MOCK_PAYMENT_MODE must be valid ('sync' or 'async')
 */
export function validateProductionConfig(data) {
  if (data.NODE_ENV !== 'production') return { valid: true, errors: [] };

  const secretResult = validateProductionSecrets(data);
  const errors = [...secretResult.errors];

  // 1. DATABASE_URL must use TLS in production
  try {
    const dbUrl = new URL(data.DATABASE_URL || '');
    const sslmode = (dbUrl.searchParams.get('sslmode') || '').toLowerCase();
    const ssl = (dbUrl.searchParams.get('ssl') || '').toLowerCase();
    const hasTls = ['require', 'verify-ca', 'verify-full'].includes(sslmode) || ssl === 'true';
    if (!hasTls) {
      errors.push('DATABASE_URL must require TLS (e.g. ?sslmode=require) in production.');
    }
  } catch {
    errors.push('DATABASE_URL must be a valid connection URL in production.');
  }

  // 2. CLIENT_ORIGIN must be https:// with no wildcard and no trailing slash
  const origin = data.CLIENT_ORIGIN || '';
  if (!origin.startsWith('https://')) {
    errors.push('CLIENT_ORIGIN must use https:// in production.');
  }
  if (origin.includes('*')) {
    errors.push('CLIENT_ORIGIN must not contain wildcards in production.');
  }
  if (origin.endsWith('/')) {
    errors.push('CLIENT_ORIGIN must not have a trailing slash in production.');
  }

  // 3. TRUST_PROXY must be set in production
  if (typeof data.TRUST_PROXY !== 'number' || Number.isNaN(data.TRUST_PROXY)) {
    errors.push('TRUST_PROXY must be set (e.g. 1 behind Render/reverse proxy) in production.');
  }

  // 4. Rate limiter cannot be disabled in production
  if (data.ENABLE_RATE_LIMITER === false) {
    errors.push('ENABLE_RATE_LIMITER must not be false in production.');
  }

  // 5. MOCK_PAYMENT_MODE must be valid
  if (!['sync', 'async'].includes(data.MOCK_PAYMENT_MODE)) {
    errors.push('MOCK_PAYMENT_MODE must be either "sync" or "async" in production.');
  }

  return { valid: errors.length === 0, errors };
}

const configCheck = validateProductionConfig(parsed.data);
if (!configCheck.valid) {
  console.error('❌  Production secret validation failed:');
  configCheck.errors.forEach((err) => console.error(`   - ${err}`));
  process.exit(1);
}

export const env = {
  ...parsed.data,
  JWT_EXPIRES_IN: parsed.data.JWT_EXPIRES_IN || (parsed.data.NODE_ENV === 'production' ? '12h' : '7d'),
};
