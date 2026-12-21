/**
 * Faster wake-up on Render's free plan. The server used to open its port only AFTER the database answered, so the first visitor waited for
 * "process start + database wake-up" and Render's proxy answered 502/503 in the meantime.
 * Now the port opens at once: the health check and CORS preflights are answered immediately, and every other request WAITS for initial boot.
 * Subsequent Neon suspension/connection errors are tracked in memory without querying PostgreSQL from /health.
 */
import http from 'node:http';

const PASS_THROUGH_PATHS = new Set(['/health', '/api/health']);
const DB_DEGRADED_TTL_MS = 15000;
const PRISMA_CONN_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);
const DB_CONN_PATTERN = /(can't reach database server|connection terminated|server has closed the connection|connection refused|econnreset|econnrefused|etimedout|production database access failure|database.*not.*ready|socket hang up)/i;

let readinessState = { ready: true, db: 'ready' };
let degradedAt = 0;

export function isDbConnectionError(err) {
  if (!err) return false;
  if (err.code && PRISMA_CONN_CODES.has(String(err.code))) return true;
  const msg = String(err.message || '');
  return DB_CONN_PATTERN.test(msg);
}

export function markDbUnavailable() {
  if (readinessState.db === 'error') return;
  degradedAt = Date.now();
  readinessState = {
    ready: readinessState.ready,
    db: readinessState.ready ? 'degraded' : 'waking',
  };
}

export function markDbHealthy() {
  degradedAt = 0;
  if (readinessState.ready && readinessState.db === 'ready') return;
  readinessState = { ready: true, db: 'ready' };
}

export function getReadinessState(now = Date.now()) {
  if (readinessState.db === 'degraded' && degradedAt > 0 && now - degradedAt >= DB_DEGRADED_TTL_MS) {
    degradedAt = 0;
    readinessState = { ready: readinessState.ready, db: 'ready' };
  }
  return readinessState;
}

/** Requests that never touch the database and can be answered before it is ready. */
export const isInstant = (req) => req.method === 'OPTIONS' || PASS_THROUGH_PATHS.has(String(req.url || '').split('?')[0]);

/**
 * @param {(req, res) => void} app  the Express app
 * @param {Promise<unknown>} ready  resolves when the database is connected
 * @param {{ waitMs?: number }} [opts]  longest a request waits (default 90 s, longer than any cold start)
 */
export function createGatedServer(app, ready, { waitMs = 90000 } = {}) {
  let isReady = false;
  let failed = false;
  degradedAt = 0;
  readinessState = { ready: false, db: 'waking' };
  ready.then(
    () => {
      isReady = true;
      degradedAt = 0;
      readinessState = { ready: true, db: 'ready' };
    },
    () => {
      failed = true;
      degradedAt = 0;
      readinessState = { ready: false, db: 'error' };
    }
  );
  return http.createServer((req, res) => {
    if (isInstant(req)) {
      const state = getReadinessState();
      res.setHeader('X-Server-Ready', isReady ? '1' : '0');
      res.setHeader('X-Db-State', failed ? 'error' : state.db);
      return app(req, res);
    }
    if (isReady) return app(req, res);
    const unavailable = () => {
      if (res.headersSent) return;
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Retry-After', '5');
      res.end(JSON.stringify({
        success: false,
        code: 'SERVER_STARTING',
        message: 'The server is starting. Try again in a few seconds.'
      }));
    };
    if (failed) return unavailable();
    const timer = setTimeout(unavailable, waitMs);
    ready.then(() => { clearTimeout(timer); if (!res.writableEnded && !res.destroyed) app(req, res); }, () => { clearTimeout(timer); unavailable(); });
    return undefined;
  });
}
