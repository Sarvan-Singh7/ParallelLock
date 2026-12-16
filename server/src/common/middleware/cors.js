import { env } from '../../config/env.js';

/**
 * CORS middleware.
 *
 * Allows requests from exact CLIENT_ORIGIN only (no wildcard, no trailing slash, credentials off).
 */
export function cors(req, res, next) {
  const origin = req.headers.origin;
  const allowedOrigin = (env.CLIENT_ORIGIN || '').replace(/\/+$/, '');

  res.setHeader('Vary', 'Origin');

  if (origin && allowedOrigin && allowedOrigin !== '*' && origin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Idempotency-Key, X-Request-Id'
    );
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, DELETE, OPTIONS'
    );
  }

  // Respond to preflight requests immediately.
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
}
