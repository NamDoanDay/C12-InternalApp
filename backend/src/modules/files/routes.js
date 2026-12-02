import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { basename, join } from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../http/errors.js';
import { enqueueOutbox, recordRevision } from '../../db/write-helpers.js';
import { requireAdmin } from '../../middleware/auth.js';
import { taskScopeSql } from '../tasks/domain.js';

import { createFileStorage } from './storage.js';

const MAX_BYTES = 60_000_000;
const tooLarge = () => new AppError(413, 'FILE_TOO_LARGE', 'Mỗi tệp tối đa 60 MB.');
const SAFE_MEDIA = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

export function createFilesRouter({ pool, config }) {
  const router = Router();
  const storage = createFileStorage(config);
  router.post('/', async (req, res, next) => {
    const id = randomUUID(), storageKey = `${id}.bin`;
    let directory, connection, storing = false, commitAttempted = false;
    const deadline = AbortSignal.timeout(300_000);
    const disconnected = new AbortController();
    const abort = AbortSignal.any([deadline, disconnected.signal]);
    const onClose = () => { if (!res.writableFinished) disconnected.abort(); };
    const onTimeout = () => { if (!req.complete) req.destroy(); };
    res.once('close', onClose);
    deadline.addEventListener('abort', onTimeout, { once: true });
    try {
      if (!req.is('application/octet-stream')) throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Yêu cầu tải tệp dạng binary.');
      if (Number(req.get('content-length')) > MAX_BYTES) throw tooLarge();
      const originalName = safeFileName(req.get('x-file-name'));
      const mediaType = String(req.get('x-file-media-type') || '').split(';')[0].toLowerCase();
      if (!SAFE_MEDIA.has(mediaType)) throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Định dạng tệp này chưa được hỗ trợ.');
      directory = await mkdtemp(join(tmpdir(), 'c12-upload-'));
      const stagedPath = join(directory, 'content');
      const hash = createHash('sha256');
      let size = 0;
      await pipeline(async function* () {
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > MAX_BYTES) throw tooLarge();
          hash.update(chunk);
          yield chunk;
        }
      }, createWriteStream(stagedPath, { flags: 'wx', mode: 0o600 }), { signal: abort });
      if (!size) throw new AppError(422, 'EMPTY_FILE', 'Tệp tải lên đang trống.');
      const sha256 = hash.digest('hex');
      storing = true;
      await storage.put(storageKey, stagedPath, mediaType, abort);
      if (res.destroyed) throw new Error('Upload connection closed');
      connection = await pool.getConnection();
      await connection.beginTransaction();
      await connection.execute(`INSERT INTO stored_files (id, storage_key, storage_provider, original_name, media_type, byte_size, sha256, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, storageKey, storage.provider, originalName, mediaType, size, sha256, req.auth.userId]);
      await recordRevision(connection, { entityType: 'file', entityId: id, actorId: req.auth.userId, action: 'uploaded', changes: ['originalName', 'mediaType', 'byteSize'], snapshot: { originalName, mediaType, byteSize: size } });
      const recipients = await fileEventRecipients(connection, id, req.auth.userId);
      await enqueueOutbox(connection, { eventType: 'file.uploaded', aggregateType: 'file', aggregateId: id, payload: { id }, requestId: req.id, recipients });
      commitAttempted = true;
      await connection.commit();
      res.status(201).json({ data: { id, name: originalName, mediaType, size, sha256 } });
    } catch (error) {
      if (connection) { await connection.rollback().catch(() => {}); connection.release(); connection = undefined; }
      if (storing) {
        try {
          const committed = commitAttempted && (await pool.execute('SELECT id FROM stored_files WHERE id = ?', [id]))[0].length;
          if (!committed) await storage.remove(storageKey);
        } catch { console.error(JSON.stringify({ code: 'FILE_STORAGE_RECONCILIATION_REQUIRED', storageKey, provider: storage.provider })); }
      }
      if (!res.destroyed) {
        if (!req.complete) { res.setHeader('Connection', 'close'); req.resume(); }
        next(deadline.aborted || error.name === 'AbortError' ? new AppError(408, 'UPLOAD_TIMEOUT', 'Tải tệp quá thời gian cho phép.') : error);
      }
    } finally {
      res.off('close', onClose);
      deadline.removeEventListener('abort', onTimeout);
      connection?.release();
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  });

  router.get('/:id/content', async (req, res, next) => {
    try {
      const id = uuid(req.params.id), file = await authorizedFile(pool, req.auth, id);
      const content = await storage.open(file.storage_provider, file.storage_key);
      res.setHeader('content-type', file.media_type);
      res.setHeader('content-length', String(file.byte_size));
      res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.original_name)}`);
      res.setHeader('x-content-type-options', 'nosniff');
      await pipeline(content, res);
    } catch (error) { if (!res.destroyed) next(error); }
  });
  router.post('/:id/archive', archiveFile(pool, false));
  router.post('/:id/restore', requireAdmin, archiveFile(pool, true));
  return router;
}

async function authorizedFile(pool, auth, id) {
  const [rows] = await pool.execute('SELECT * FROM stored_files WHERE id = ? AND archived_at IS NULL', [id]);
  const file = rows[0]; if (!file) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tệp đang hoạt động.');
  if (auth.role === 'admin' || file.uploaded_by === auth.userId) return file;
  const scope = taskScopeSql(auth.role, auth.userId, auth.personId);
  const [links] = await pool.execute(`SELECT 1 FROM resource_file_links rf WHERE rf.file_id = ? AND rf.ended_at IS NULL
    UNION ALL SELECT 1 FROM document_file_links df WHERE df.file_id = ? AND df.ended_at IS NULL
    UNION ALL SELECT 1 FROM knowledge_file_links kf WHERE kf.file_id = ? AND kf.ended_at IS NULL
    UNION ALL SELECT 1 FROM task_file_links tf JOIN tasks t ON t.id = tf.task_id WHERE tf.file_id = ? AND tf.ended_at IS NULL AND t.archived_at IS NULL AND (${scope.sql}) LIMIT 1`,
    [id, id, id, id, ...scope.values]);
  if (!links.length) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tệp hoặc bạn không có quyền xem.');
  return file;
}
function archiveFile(pool, restore) { return async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const id = uuid(req.params.id); await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT uploaded_by, archived_at FROM stored_files WHERE id = ? FOR UPDATE', [id]);
    if (!rows[0] || (restore ? !rows[0].archived_at : Boolean(rows[0].archived_at))) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tệp phù hợp.');
    if (restore && req.auth.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Chỉ admin được khôi phục tệp.');
    if (!restore && req.auth.role !== 'admin' && rows[0].uploaded_by !== req.auth.userId) throw new AppError(403, 'FORBIDDEN', 'Chỉ người tải lên hoặc admin được lưu trữ tệp.');
    await connection.execute(restore ? 'UPDATE stored_files SET archived_at = NULL WHERE id = ?' : 'UPDATE stored_files SET archived_at = CURRENT_TIMESTAMP(3) WHERE id = ?', [id]);
    await recordRevision(connection, { entityType: 'file', entityId: id, actorId: req.auth.userId, action: restore ? 'restored' : 'archived' });
    const recipients = await fileEventRecipients(connection, id, rows[0].uploaded_by);
    await enqueueOutbox(connection, { eventType: restore ? 'file.restored' : 'file.archived', aggregateType: 'file', aggregateId: id, payload: { id }, requestId: req.id, recipients });
    await connection.commit(); res.json({ data: { id, archived: !restore } });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
}; }

async function fileEventRecipients(connection, fileId, uploaderId) {
  const [users] = await connection.execute(`SELECT id, role, person_id FROM app_users WHERE status = 'active' AND archived_at IS NULL`);
  const recipients = new Set(users.filter(user => user.role === 'admin' || user.id === uploaderId).map(user => user.id));
  const [[globalLink]] = await connection.execute(`SELECT
    (EXISTS(SELECT 1 FROM resource_file_links WHERE file_id = ? AND ended_at IS NULL)
      OR EXISTS(SELECT 1 FROM document_file_links WHERE file_id = ? AND ended_at IS NULL)
      OR EXISTS(SELECT 1 FROM knowledge_file_links WHERE file_id = ? AND ended_at IS NULL)) AS linked_globally`, [fileId, fileId, fileId]);
  if (globalLink.linked_globally) {
    for (const user of users) recipients.add(user.id);
    return [...recipients];
  }

  const [taskLinks] = await connection.execute(`SELECT DISTINCT task_id FROM task_file_links WHERE file_id = ? AND ended_at IS NULL`, [fileId]);
  if (!taskLinks.length) return [...recipients];
  const taskIds = taskLinks.map(link => link.task_id);
  for (const user of users) {
    if (user.role === 'admin' || recipients.has(user.id)) continue;
    const scope = taskScopeSql(user.role, user.id, user.person_id);
    const [visible] = await connection.execute(
      `SELECT 1 FROM tasks t JOIN task_file_links tf ON tf.task_id = t.id AND tf.ended_at IS NULL
       WHERE tf.file_id = ? AND t.id IN (${taskIds.map(() => '?').join(',')}) AND t.archived_at IS NULL AND (${scope.sql}) LIMIT 1`,
      [fileId, ...taskIds, ...scope.values]
    );
    if (visible.length) recipients.add(user.id);
  }
  return [...recipients];
}
function safeFileName(value) {
  let decoded = '';
  try { decoded = decodeURIComponent(String(value || 'tai-lieu').slice(0, 500)); } catch { decoded = 'tai-lieu'; }
  const name = basename(decoded).replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim().slice(0, 255);
  return name || 'tai-lieu';
}
function uuid(value) { const result = z.string().uuid().safeParse(value); if (!result.success) throw new AppError(400, 'BAD_REQUEST', 'Mã tệp không hợp lệ.'); return result.data; }
