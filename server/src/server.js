/**
 * server.js – entry point.
 *
 * Imports the pre-built Express app and calls listen().
 * Keeping listen() here (not in app.js) means tests can import app.js
 * without accidentally opening a port.
 */
import app      from './app.js';
import { env }  from './config/env.js';
import pool     from './db/pool.js';
import { sweeper } from './modules/booking/sweeper.js';

const server = app.listen(env.PORT, () => {
  console.log(`🚀  ParallelLock API listening on port ${env.PORT}`);

  // Start background sweeper in non-test environments
  if (process.env.NODE_ENV !== 'test') {
    sweeper.startSweeper();
  }
});

// Render/ALB proxy keep-alive alignment (avoids upstream 502 race conditions)
server.keepAliveTimeout = 65_000;
server.headersTimeout   = 66_000;

// Fail-fast process error handlers (log safely without secrets/bodies, then exit)
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', {
    name: reason?.name || 'Error',
    message: reason?.message || String(reason),
  });
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', {
    name: err?.name || 'Error',
    message: err?.message || String(err),
  });
  process.exit(1);
});

// Graceful shutdown: stop sweeper, stop accepting new connections, close DB pool, then exit.
function shutdown(signal) {
  console.log(`Shutting down (${signal})...`);
  sweeper.stopSweeper();

  const forceTimer = setTimeout(() => {
    process.exit(1);
  }, 10_000);
  forceTimer.unref?.();

  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error('Error closing database pool:', err?.message);
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
