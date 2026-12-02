import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../http/errors.js';
import { enqueueOutbox, recordRevision } from '../../db/write-helpers.js';

const versionInput = z.object({ version: z.number().int().positive() }).strict();
const entryInput = z.object({
  title: z.string().trim().min(1).max(160),
  url: z.string().trim().min(1).max(2048),
  description: z.string().trim().max(1000).default('')
}).strict();
const listInput = z.object({ q: z.string().trim().max(180).default(''), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0) }).strict();

function validate(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu link chưa hợp lệ.', 'Backend', parsed.error.issues.map(issue => ({
    field: issue.path.join('.'), message: issue.message
  })));
  return parsed.data;
}

function normalizeUrl(value) {
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(value);
  let url;
  try { url = new URL(hasScheme ? value : `https://${value}`); } catch {}
  if (!url || /\s/.test(value) || url.href.length > 2048 || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Nhập URL HTTP hoặc HTTPS hợp lệ, không chứa thông tin đăng nhập.', 'Backend', [{ field: 'url', message: 'URL không hợp lệ.' }]);
  }
  return url.href;
}

function toLink(row) {
  return {
    id: row.id, title: row.title, url: row.url, description: row.description,
    createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
    version: Number(row.version), archivedAt: row.archived_at
  };
}

export function createSharedLinksRouter({ pool }) {
  const router = Router();
  router.get('/', async (req, res, next) => {
    try {
      const { q, limit, offset } = validate(listInput, req.query);
      const pattern = `%${q.replace(/[!%_]/g, char => `!${char}`)}%`;
      const predicate = "archived_at IS NULL AND (title LIKE ? ESCAPE '!' OR url COLLATE utf8mb4_0900_ai_ci LIKE ? ESCAPE '!' OR description LIKE ? ESCAPE '!')";
      const args = [pattern, pattern, pattern];
      const [[[count]], [rows]] = await Promise.all([
        pool.execute(`SELECT COUNT(*) AS total FROM shared_links WHERE ${predicate}`, args),
        pool.execute(`SELECT * FROM shared_links WHERE ${predicate} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, [...args, limit, offset])
      ]);
      res.json({ data: rows.map(toLink), page: { total: Number(count.total), limit, offset } });
    } catch (error) { next(error); }
  });

  const write = action => async (req, res, next) => {
    let connection;
    try {
      const created = action === 'created', archived = action === 'archived';
      const input = validate(created ? entryInput : archived ? versionInput : entryInput.extend(versionInput.shape), req.body);
      const id = created ? randomUUID() : validate(z.object({ id: z.string().uuid() }), req.params).id;
      const actorId = req.auth.userId;
      const url = archived ? null : normalizeUrl(input.url);
      connection = await pool.getConnection();
      await connection.beginTransaction();
      if (created) {
        await connection.execute('INSERT INTO shared_links (id, title, url, description, created_by) VALUES (?, ?, ?, ?, ?)',
          [id, input.title, url, input.description, actorId]);
      } else {
        const [[current]] = await connection.execute('SELECT * FROM shared_links WHERE id = ? FOR UPDATE', [id]);
        if (!current || current.archived_at) throw new AppError(404, 'NOT_FOUND', 'Link không còn trong danh sách.');
        if (req.auth.role !== 'admin' && current.created_by !== actorId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền sửa hoặc xóa link này.');
        if (Number(current.version) !== input.version) throw new AppError(409, 'STALE_VERSION', 'Link đã thay đổi. Kiểm tra bản mới trước khi lưu.', 'Backend', { current: toLink(current) });
        if (archived) await connection.execute('UPDATE shared_links SET archived_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ?', [id]);
        else await connection.execute('UPDATE shared_links SET title = ?, url = ?, description = ?, version = version + 1 WHERE id = ?',
          [input.title, url, input.description, id]);
      }

      const [[row]] = await connection.execute('SELECT * FROM shared_links WHERE id = ?', [id]);
      const link = toLink(row);
      const [audience] = await connection.execute("SELECT id FROM app_users WHERE status = 'active' AND archived_at IS NULL AND must_change_password = 0");
      await recordRevision(connection, { entityType: 'shared_link', entityId: id, actorId, action, snapshot: link });
      await enqueueOutbox(connection, { eventType: `shared-link.${action}`, aggregateType: 'shared_link', aggregateId: id, version: link.version,
        payload: { id }, requestId: req.id, recipients: audience.map(user => user.id) });
      await connection.commit();
      res.status(created ? 201 : 200).json({ data: link });
    } catch (error) {
      if (connection) await connection.rollback();
      next(error.code === 'ER_DUP_ENTRY' && String(error.sqlMessage).includes('uq_shared_links_active_url')
        ? new AppError(409, 'DUPLICATE_URL', 'URL này đã có trong danh sách.') : error);
    } finally { connection?.release(); }
  };

  router.post('/', write('created'));
  router.patch('/:id', write('updated'));
  router.post('/:id/archive', write('archived'));
  return router;
}
