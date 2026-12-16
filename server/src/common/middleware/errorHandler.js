import { AppError } from '../errors.js';
import { env } from '../../config/env.js';

/**
 * Central error handler (must be the LAST middleware registered in app.js).
 *
 * Maps AppError instances to the canonical JSON shape:
 *   { error: { code, message, details } }
 *
 * Never leaks stack traces, SQL text, bodies, tokens, emails, or secrets.
 */
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    // Known application error – send the code and message as-is.
    if (err.status === 503) {
      res.setHeader('Retry-After', '1');
    }
    if (err.status === 429) {
      const retryAfter = Math.max(1, Math.ceil(Number(err.details?.retryAfter) || 60));
      res.setHeader('Retry-After', String(retryAfter));
    }
    return res.status(err.status).json({
      error: {
        code:    err.code,
        message: err.message,
        details: err.status === 429 ? {} : err.details,
      },
    });
  }

  // Express payload-limit error (e.g. >100kb JSON or webhook body)
  if (err?.status === 413 || err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: {
        code:    'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit.',
        details: {},
      },
    });
  }

  // Express malformed JSON error
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        code:    'INVALID_JSON',
        message: 'Malformed JSON request body.',
        details: {},
      },
    });
  }

  // Postgres lock-timeout surfaces as error code 55P03.
  if (err?.code === '55P03') {
    res.setHeader('Retry-After', '1');
    return res.status(503).json({
      error: {
        code:    'SERVICE_UNAVAILABLE',
        message: 'The service is temporarily busy. Please try again.',
        details: {},
      },
    });
  }

  // Unexpected 5xx – log sanitized info for operators (no req.body, headers, tokens, emails, or SQL in prod).
  if (env.NODE_ENV === 'production') {
    console.error('Unhandled error:', {
      method: req?.method,
      path:   req?.originalUrl,
      name:   err?.name || 'Error',
      code:   err?.code || 'UNKNOWN',
    });
  } else {
    console.error('Unhandled error:', {
      method:  req?.method,
      path:    req?.originalUrl,
      name:    err?.name || 'Error',
      code:    err?.code,
      message: err?.message,
    });
  }

  return res.status(500).json({
    error: {
      code:    'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      details: {},
    },
  });
}
