/**
 * app.js – builds and exports the Express application.
 *
 * This module never calls app.listen() so it can be imported cleanly by
 * tests without binding a port.
 */
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { cors } from './common/middleware/cors.js';
import { errorHandler } from './common/middleware/errorHandler.js';

import authRoutes from './modules/auth/auth.routes.js';
import catalogRoutes from './modules/catalog/catalog.routes.js';
import seatsRoutes from './modules/seats/seats.routes.js';
import { holdsRouter, bookingRouter, meRouter } from './modules/booking/booking.routes.js';
import webhookRoutes from './modules/payment/payment.routes.js';
import pool from './db/pool.js';

const app = express();

// Explicitly disable X-Powered-By header
app.disable('x-powered-by');

// Trust proxy: Configured as a strict hop count (e.g. TRUST_PROXY=1 for Render/Cloudflare)
// Applied ONLY when explicitly set via environment variable.
// Must match the exact number of upstream reverse proxies to prevent IP header spoofing.
if (typeof env.TRUST_PROXY === 'number') {
  app.set('trust proxy', env.TRUST_PROXY);
}

// ── Security & Global middleware ────────────────────────────────────────────
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(cors);

// Mount raw body parser for payment webhooks BEFORE express.json() (100kb cap)
app.post('/api/v1/webhooks/payments', express.raw({ type: 'application/json', limit: '100kb' }));

app.use(express.json({ limit: '100kb' }));

// ── Liveness and Readiness probes ───────────────────────────────────────────
// GET /health – Process up probe (fast, no DB dependency)
const handleHealth = (_req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
};

// GET /ready – Readiness probe (verifies database connectivity)
const handleReady = async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({
      status: 'ready',
      db: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'not_ready',
      db: 'disconnected',
      error: env.NODE_ENV === 'production' ? 'Database unavailable' : err.message,
      timestamp: new Date().toISOString(),
    });
  }
};

app.get('/health', handleHealth);
app.get('/ready', handleReady);
app.get('/api/v1/health', handleHealth);
app.get('/api/v1/ready', handleReady);

// ── API routes ──────────────────────────────────────────────────────────────
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/movies', catalogRoutes);
app.use('/api/v1/shows', seatsRoutes);
app.use('/api/v1/shows', holdsRouter);
app.use('/api/v1/bookings', bookingRouter);
app.use('/api/v1/me', meRouter);
app.use('/api/v1/webhooks', webhookRoutes);

// ── Unknown /api route handler (JSON 404 shape) ─────────────────────────────
app.use('/api', (_req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'API route not found.',
      details: {},
    },
  });
});

// ── Error handler (must be last) ────────────────────────────────────────────
app.use(errorHandler);

export default app;
