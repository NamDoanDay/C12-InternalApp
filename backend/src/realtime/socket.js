import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';
import { verifyAccessToken } from '../modules/auth/tokens.js';

export const OUTBOX_MAX_ATTEMPTS = 8;
const OUTBOX_BATCH_SIZE = 50;
const OUTBOX_LEASE_SECONDS = 30;
const OUTBOX_RETRY_CAP_SECONDS = 300;

export function attachRealtime(httpServer, { pool, config, intervalMs = 500 }) {
  const io = new Server(httpServer, { path: '/socket.io', serveClient: true, transports: ['websocket', 'polling'] });
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const claims = typeof token === 'string' ? verifyAccessToken(token, config.JWT_SECRET) : null;
      if (!claims?.sessionId || !Number.isInteger(claims.sessionExpiresAt)) return next(new Error('AUTH_REQUIRED'));
      const [rows] = await pool.execute(`SELECT id, status, archived_at, must_change_password FROM app_users WHERE id = ?
        AND EXISTS (SELECT 1 FROM refresh_tokens WHERE session_id = ? AND user_id = app_users.id AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3))
        LIMIT 1`, [claims.userId, claims.sessionId]);
      const user = rows[0];
      if (!user || user.status !== 'active' || user.archived_at || user.must_change_password) return next(new Error('AUTH_REQUIRED'));
      socket.data.userId = user.id;
      socket.data.sessionId = claims.sessionId;
      socket.data.sessionExpiresAt = claims.sessionExpiresAt * 1000;
      next();
    } catch { next(new Error('AUTH_UNAVAILABLE')); }
  });
  // Rooms are assigned only from the authenticated database identity. There is no client room-join API.
  io.on('connection', socket => {
    socket.join([`user:${socket.data.userId}`, `login-session:${socket.data.sessionId}`]);
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.sessionExpiresAt - Date.now()));
    expiry.unref?.();
    socket.once('disconnect', () => clearTimeout(expiry));
  });

  let running = false;
  const workerId = randomUUID();
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try { await relayOutboxOnce(io, pool, { workerId }); }
    finally { running = false; }
  }, intervalMs);
  timer.unref?.();

  return {
    io,
    async close() {
      clearInterval(timer);
      await new Promise(resolve => io.close(resolve));
    }
  };
}

/** Claim and persist an attempt before emitting; a process crash after emit may redeliver the same eventId. */
export async function relayOutboxOnce(io, pool, {
  workerId = randomUUID(), batchSize = OUTBOX_BATCH_SIZE,
  leaseSeconds = OUTBOX_LEASE_SECONDS, maxAttempts = OUTBOX_MAX_ATTEMPTS
} = {}) {
  let events;
  try { events = await claimOutbox(pool, { workerId, batchSize, leaseSeconds, maxAttempts }); }
  catch (error) { logRelayError(error); return { claimed: 0, published: 0, failed: 0 }; }

  let published = 0, failed = 0;
  for (const event of events) {
    const envelope = {
      eventId: event.id, type: event.event_type,
      entity: { type: event.aggregate_type, id: event.aggregate_id, version: event.aggregate_version == null ? null : Number(event.aggregate_version) },
      occurredAt: new Date(event.occurred_at).toISOString(), requestId: event.request_id,
      payload: event.payload_json || {}
    };
    try {
      for (const userId of event.recipients) io.to(`user:${userId}`).emit(event.event_type, envelope);
      const [result] = await pool.execute(`UPDATE outbox_events SET published_at = CURRENT_TIMESTAMP(3), lease_owner = NULL, leased_until = NULL
        WHERE id = ? AND published_at IS NULL AND lease_owner = ?`, [event.id, workerId]);
      if (result.affectedRows) published++;
      else logRelayNotice('socket.outbox_lease_lost', { eventId: event.id, workerId });
    } catch (error) {
      failed++;
      const attempt = Number(event.attempts) + 1;
      const dead = attempt >= maxAttempts;
      const delaySeconds = Math.min(OUTBOX_RETRY_CAP_SECONDS, 2 ** Math.max(0, attempt - 1));
      const code = String(error?.code || 'RELAY_FAILED').slice(0, 80);
      try {
        await pool.execute(`UPDATE outbox_events SET
          available_at = IF(? = 1, available_at, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ? SECOND)),
          last_error_code = ?, dead_lettered_at = IF(? = 1, CURRENT_TIMESTAMP(3), NULL),
          lease_owner = NULL, leased_until = NULL
          WHERE id = ? AND published_at IS NULL AND lease_owner = ?`,
        [dead ? 1 : 0, delaySeconds, code, dead ? 1 : 0, event.id, workerId]);
      } catch (saveError) { logRelayError(saveError, { eventId: event.id, workerId }); }
      logRelayNotice(dead ? 'socket.outbox_dead_lettered' : 'socket.outbox_retry_scheduled', {
        eventId: event.id, eventType: event.event_type, attempt, maxAttempts,
        retryInSeconds: dead ? null : delaySeconds, code
      });
    }
  }
  return { claimed: events.length, published, failed };
}

async function claimOutbox(pool, { workerId, batchSize, leaseSeconds, maxAttempts }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(`UPDATE outbox_events SET dead_lettered_at = CURRENT_TIMESTAMP(3),
        last_error_code = COALESCE(last_error_code, 'ATTEMPTS_EXHAUSTED'), lease_owner = NULL, leased_until = NULL
      WHERE published_at IS NULL AND dead_lettered_at IS NULL AND attempts >= ?
        AND (leased_until IS NULL OR leased_until <= CURRENT_TIMESTAMP(3))`, [maxAttempts]);
    const [events] = await connection.execute(`SELECT id, event_type, aggregate_type, aggregate_id, aggregate_version,
        payload_json, request_id, occurred_at, attempts
      FROM outbox_events
      WHERE published_at IS NULL AND dead_lettered_at IS NULL AND attempts < ?
        AND available_at <= CURRENT_TIMESTAMP(3) AND (leased_until IS NULL OR leased_until <= CURRENT_TIMESTAMP(3))
      ORDER BY occurred_at LIMIT ? FOR UPDATE SKIP LOCKED`, [maxAttempts, batchSize]);
    for (const event of events) {
      const [recipients] = await connection.execute('SELECT user_id FROM outbox_recipients WHERE event_id = ? ORDER BY user_id', [event.id]);
      event.recipients = recipients.map(row => row.user_id);
      await connection.execute(`UPDATE outbox_events SET lease_owner = ?, leased_until = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ? SECOND),
        attempts = attempts + 1 WHERE id = ? AND published_at IS NULL`, [workerId, leaseSeconds, event.id]);
    }
    await connection.commit();
    return events;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally { connection.release(); }
}

function logRelayError(error, context = {}) {
  console.error(JSON.stringify({ level: 'error', event: 'socket.outbox_relay_failed', code: error.code || 'RELAY_FAILED', ...context }));
}

function logRelayNotice(event, details) {
  console.warn(JSON.stringify({ level: 'warn', event, ...details }));
}
