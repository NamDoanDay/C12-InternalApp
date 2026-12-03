import resourceHeader from '../../../../frontend/js/core/resource-header.js';
import { formatActivityTitle, activityFields } from '../activity/format.js';
import { isDeepStrictEqual } from 'node:util';
import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { AppError } from '../../http/errors.js';
import { enqueueOutbox, recordRevision } from '../../db/write-helpers.js';
import { createTaskInTransaction, validateTaskInput, taskAudience } from '../tasks/routes.js';
import { defaultAppendixColumns, ensureDefaultAppendixSchema } from './appendix-schema.js';
import { loadSourceConfiguration, sourceReport, sourceTypes } from './source-configuration.js';
import { taskScopeSql } from '../tasks/domain.js';
import { quickAssetDocumentInput, resolveQuickAssetDocument } from '../documents/routes.js';

const jsonRecord = z.record(z.string().max(120), z.unknown());
const appendixSchema = z.object({
  columns: z.array(z.string().trim().min(1).max(120)).max(100),
  sharedHardwareRowCount: z.number().int().min(0).max(500).optional(),
  sharedRows: z.array(jsonRecord).max(500), privateRows: z.array(jsonRecord).max(500)
}).strict();
const appendixUpdateSchema = appendixSchema.extend({ version: z.number().int().positive() }).strict();
const columnNames = z.array(z.string().trim().min(1).max(120)).max(100);
const appendixSchemaInput = z.object({ columns: columnNames, numericColumns: columnNames.optional() }).strict();
const allocationValues = z.record(z.string().min(1).max(120), z.union([z.number().min(0).max(Number.MAX_SAFE_INTEGER), z.string().max(2000)]));
const allocationInput = z.object({
  version: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  rows: z.array(z.object({
    sourceKey: z.string().regex(/^(shared|private):(?:0|[1-9]\d{0,3})$/),
    rowId: z.string().uuid().optional(),
    actual: allocationValues,
    remaining: allocationValues
  }).strict()).max(1000)
}).strict();
const numericAllocationColumn = (name, numericColumns) => numericColumns.includes(name) || /^(v?cpu|v?gpu|ram|disk)(\b|\s)/i.test(name);
const privateColumnInput = z.object({
  name: z.string().trim().min(1).max(120).refine(name => !['STT', 'Tên tài nguyên', 'Văn bản nguồn'].includes(name)),
  resources: z.array(z.object({ id: z.string().uuid(), version: z.number().int().positive() }).strict()).min(1)
}).strict();
const resourceInput = z.object({
  unitName: z.string().trim().min(1).max(255), managingAgency: z.string().trim().min(1).max(255), systemName: z.string().trim().min(1).max(255),
  levelName: z.string().trim().max(80).nullable().optional(), directColumns: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  directRows: z.array(jsonRecord).max(500).default([]), customFields: z.array(z.object({ id: z.string().max(80).optional(), label: z.string().trim().min(1).max(120), value: z.unknown().optional() }).strict()).max(100).default([]),
  registeredDocumentIds: z.array(z.string().uuid()).max(100).default([]), assetDocumentIds: z.array(z.string().uuid()).max(100).default([]),
  createTask: z.boolean().default(false), task: z.unknown().optional(), taskIds: z.array(z.string().uuid()).max(100).default([]),
  appendices: z.record(z.string().uuid(), appendixSchema).default({}), fileIds: z.array(z.string().uuid()).max(100).default([]),
  quickAssetDocument: quickAssetDocumentInput.optional()
}).strict().superRefine((value, context) => {
  if (value.createTask && !value.task) context.addIssue({ code: 'custom', path: ['task'], message: 'Cần nhập thông tin công việc đi kèm.' });
  if (!value.createTask && value.task) context.addIssue({ code: 'custom', path: ['task'], message: 'Chỉ gửi công việc khi bật tạo kèm công việc.' });
});

const sourceTypeKey = z.enum(Object.keys(sourceTypes));
const sourceConfigurationInput = z.object({
  version: z.number().int().min(0).max(4294967294),
  types: z.array(z.object({
    key: sourceTypeKey,
    enabled: z.boolean(),
    limit: z.number().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional()
  }).strict()).length(Object.keys(sourceTypes).length)
    .refine(types => new Set(types.map(type => type.key)).size === types.length, 'Mỗi loại tài nguyên phải xuất hiện đúng một lần.')
}).strict();
const sourceFilters = z.object({
  q: z.string().trim().max(180).optional(),
  documentId: z.union([z.string().max(3700), z.array(z.string().uuid()).max(100)]).optional(),
  assignedToMe: z.enum(['mine', 'all', 'true', 'false']).optional()
}).strict();
const sourceAggregateId = '00000000-0000-4000-8000-000000000001';

export function createResourcesRouter({ pool }) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const filters = buildResourceFilters(req);
      const limit = pageNumber(req.query.limit ?? 50, 1, 200), offset = pageNumber(req.query.offset ?? 0, 0, Number.MAX_SAFE_INTEGER);
      const [[counts], [rows]] = await Promise.all([
        pool.execute(`SELECT COUNT(*) total FROM resources r WHERE ${filters.sql}`, filters.values),
        pool.execute(`SELECT r.* FROM resources r WHERE ${filters.sql} ORDER BY r.unit_name, r.managing_agency, r.system_name LIMIT ? OFFSET ?`, [...filters.values, limit, offset])
      ]);
      const records = await hydrateResources(pool, rows);
      res.json({ data: records, page: { limit, offset, total: Number(counts[0].total) } });
    } catch (error) { next(error); }
  });

  router.get('/source/configuration', async (_req, res, next) => {
    try { res.json({ data: await loadSourceConfiguration(pool) }); }
    catch (error) { next(error); }
  });

  router.put('/source/configuration', async (req, res, next) => {
    let connection;
    try {
      const input = parse(sourceConfigurationInput, req.body);
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const before = await loadSourceConfiguration(connection, true);
      if (input.version !== before.version) throw new AppError(409, 'STALE_VERSION', 'Cấu hình tài nguyên nguồn đã thay đổi. Hãy tải lại trước khi lưu.');
      const types = Object.fromEntries(input.types.map(type => {
        const previous = before.types.find(item => item.key === type.key);
        return [type.key, { enabled: type.enabled, limit: type.enabled && type.limit !== undefined ? type.limit : previous.limit }];
      }));
      const changes = before.types.filter(type => !isDeepStrictEqual(types[type.key], { enabled: type.enabled, limit: type.limit })).map(type => type.key);
      if (changes.length || before.version === 0) {
        await connection.execute('UPDATE resource_source_configuration SET types_json = ?, version = version + 1, updated_by = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = 1',
          [JSON.stringify(types), req.auth.userId]);
        const after = await loadSourceConfiguration(connection);
        await recordRevision(connection, { entityType: 'resource_source', entityId: sourceAggregateId, actorId: req.auth.userId, action: 'updated', changes, snapshot: after });
        await enqueueOutbox(connection, {
          eventType: 'resource.source.updated', aggregateType: 'resource_source', aggregateId: sourceAggregateId, version: after.version,
          payload: { id: sourceAggregateId }, requestId: req.id, recipients: await resourceAudience(connection)
        });
        await connection.commit();
        return res.json({ data: after });
      }
      await connection.commit();
      res.json({ data: before });
    } catch (error) {
      await connection?.rollback().catch(() => {});
      next(error);
    } finally { connection?.release(); }
  });

  router.get(['/source/summary', '/source/details/:type'], async (req, res, next) => {
    let connection;
    try {
      const query = parse(sourceFilters, req.query);
      const type = req.params.type ? parse(sourceTypeKey, req.params.type) : undefined;
      const documentIds = query.documentId ? uuidList(query.documentId) : [];
      const filters = buildResourceFilters({ query, auth: req.auth }, true);
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const configuration = await loadSourceConfiguration(connection);
      const [rows] = await connection.execute(
        `SELECT r.* FROM resources r WHERE ${filters.sql} ORDER BY r.unit_name, r.managing_agency, r.system_name, r.id`, filters.values
      );
      const records = [];
      for (let i = 0; i < rows.length; i += 200) {
        records.push(...await hydrateResources(connection, rows.slice(i, i + 200)));
      }
      const report = sourceReport(records, configuration, documentIds, type);
      await connection.commit();
      res.json({ data: report });
    } catch (error) {
      await connection?.rollback().catch(() => {});
      next(error);
    } finally { connection?.release(); }
  });

  router.get('/export.xlsx', async (req, res, next) => {
    try {
      const filters = buildResourceFilters(req, true);
      const [rows] = await pool.execute(`SELECT r.* FROM resources r WHERE ${filters.sql} ORDER BY r.unit_name, r.managing_agency, r.system_name`, filters.values);
      const records = await hydrateResources(pool, rows);
      const workbook = new ExcelJS.Workbook();
      const documentIds = req.query.documentId ? new Set(uuidList(req.query.documentId)) : null;
      const [documents] = await pool.execute(`SELECT d.id, d.document_type, d.document_number, s.columns_json
        FROM documents d LEFT JOIN resource_appendix_schemas s ON d.id = s.document_id
        WHERE d.archived_at IS NULL AND d.document_type = 'Công văn' ORDER BY d.issue_date DESC, d.created_at DESC, d.id`);
      const appendixDocs = documents.filter(doc => !documentIds || documentIds.has(doc.id)).map(doc => ({
        id: doc.id, label: `${doc.document_type} ${doc.document_number || ''}`.trim(),
        columns: doc.columns_json ?? defaultAppendixColumns(doc.document_number)
      }));
      const header = resourceHeader(appendixDocs);
      const sheet = workbook.addWorksheet('Dữ liệu tài nguyên', { views: [{ state: 'frozen', ySplit: header.depth }] });
      const directColumns = [...new Set(records.flatMap(record => record.directColumns || []))];
      const customFieldNames = [...new Set(records.flatMap(record => (record.customFields || []).map(field => field.label)))];
      const fixed = [
        ['STT', (resource, row) => row.kind === 'private' ? (row.recordIndex + 1) : (resource.stt || row.recordIndex + 1)],
        ['Tên đơn vị', (resource, row) => row.kind === 'private' ? row.privateData?.unit || '' : resource.unitName],
        ['Cơ quan quản lý', (resource, row) => row.kind === 'private' ? row.privateData?.agency || '' : resource.managingAgency],
        ['Hệ thống', (resource, row) => row.kind === 'private' ? row.privateData?.system || '' : resource.systemName],
        ['Công văn đăng ký', resource => resource.registeredDocuments.map(doc => doc.documentNumber || doc.documentType).join(', ')],
        ['Văn bản cấp tài nguyên', resource => resource.assetDocuments.map(doc => doc.documentNumber || doc.documentType).join(', ')],
        ['Công việc (Task)', resource => resource.tasks.map(task => task.code).join(', ')]
      ];
      const columnSpecs = fixed.map(([header, getValue]) => ({ header, getValue, verticallyMerged: true }));
      for (const name of directColumns) columnSpecs.push({ header: `Thông tin chung · ${name}`, getValue: (resource, row) => row.kind === 'shared' ? resource.directRows?.[row.sharedIndex]?.[name] : row.privateData?.[name], key: `direct:${name}`, verticallyMerged: true });
      for (const name of customFieldNames) columnSpecs.push({ header: `Trường tùy chỉnh · ${name}`, getValue: resource => resource.customFields.find(field => field.label === name)?.value, key: `custom:${name}`, verticallyMerged: true });

      const appendixGroups = appendixDocs.map(doc => ({
        doc,
        columns: (doc.columns || []).map(name => ({
          header: name,
          getValue: (resource, row) => {
            if (!resource.registeredDocuments.some(link => link.id === doc.id) || (row.kind === 'private' && row.documentId !== doc.id)) return '';
            const appendix = resource.appendices[doc.id];
            return row.kind === 'private' ? row.privateData?.[name] : appendix?.sharedRows?.[row.sharedIndex]?.[name];
          }
        }))
      }));
      const totalColumns = columnSpecs.length + appendixGroups.reduce((total, group) => total + group.columns.length, 0);
      for (let index = 0; index < header.depth; index++) sheet.addRow([]);
      columnSpecs.forEach((spec, index) => {
        sheet.getCell(1, index + 1).value = spec.header;
        sheet.mergeCells(1, index + 1, header.depth, index + 1);
      });
      header.rows.forEach((cells, index) => {
        for (const cell of cells) {
          const row = index + 1, column = columnSpecs.length + cell.column + 1;
          sheet.getCell(row, column).value = cell.label;
          if (cell.rowSpan > 1 || cell.colSpan > 1) {
            sheet.mergeCells(row, column, row + cell.rowSpan - 1, column + cell.colSpan - 1);
          }
        }
      });

      const flatRows = records.flatMap((resource, recordIndex) => {
        const sharedCount = Math.max(1, resource.directRows?.length || 0, ...resource.registeredDocuments.map(doc => {
          const appendix = resource.appendices[doc.id]; return Math.max(appendix?.sharedHardwareRowCount || 0, appendix?.sharedRows?.length || 0);
        }));
        const shared = Array.from({ length: sharedCount }, (_, sharedIndex) => ({ resource, recordIndex, kind: 'shared', sharedIndex }));
        const privateRows = appendixGroups.flatMap(({ doc }) => resource.registeredDocuments.some(link => link.id === doc.id)
          ? (resource.appendices[doc.id]?.privateRows || []).map(privateData => ({ resource, recordIndex, kind: 'private', privateData, documentId: doc.id })) : []);
        return [...shared, ...privateRows];
      });
      const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
      const startRow = header.depth + 1;
      const seenResourceIds = new Set();
      for (const rowData of flatRows) {
        const resource = rowData.resource;
        const firstForResource = !seenResourceIds.has(resource.id);
        seenResourceIds.add(resource.id);
        const values = columnSpecs.map((spec, index) => {
          if ([0, 1, 2].includes(index) && rowData.kind === 'shared') return spec.getValue(resource, rowData);
          if ([4, 5, 6].includes(index)) return firstForResource ? spec.getValue(resource) : '';
          return spec.getValue(resource, rowData);
        });
        for (const group of appendixGroups) for (const spec of group.columns) values.push(cleanCell(spec.getValue(resource, rowData)));
        sheet.addRow(values.map(cleanCell));
      }

      // Match the visible table's vertical grouping while retaining one worksheet row
      // for each shared hardware row and each document-specific private row.
      const rowFor = index => flatRows[index];
      for (let start = 0; start < flatRows.length;) {
        if (rowFor(start).kind === 'private') { start++; continue; }
        let unitEnd = start + 1;
        while (unitEnd < flatRows.length && rowFor(unitEnd).kind === 'shared' && normalize(rowFor(unitEnd).resource.unitName) === normalize(rowFor(start).resource.unitName)) unitEnd++;
        if (unitEnd - start > 1) for (const index of [0, 1]) sheet.mergeCells(startRow + start, index + 1, startRow + unitEnd - 1, index + 1);
        for (let agencyStart = start; agencyStart < unitEnd;) {
          let agencyEnd = agencyStart + 1;
          while (agencyEnd < unitEnd && normalize(rowFor(agencyEnd).resource.managingAgency) === normalize(rowFor(agencyStart).resource.managingAgency)) agencyEnd++;
          if (agencyEnd - agencyStart > 1) sheet.mergeCells(startRow + agencyStart, 3, startRow + agencyEnd - 1, 3);
          agencyStart = agencyEnd;
        }
        start = unitEnd;
      }
      for (let start = 0; start < flatRows.length;) {
        const resource = flatRows[start].resource;
        let end = start + 1;
        while (end < flatRows.length && flatRows[end].resource.id === resource.id) end++;
        let sharedEnd = start;
        while (sharedEnd < end && flatRows[sharedEnd].kind === 'shared') sharedEnd++;
        if (sharedEnd - start > 1) sheet.mergeCells(startRow + start, 4, startRow + sharedEnd - 1, 4);
        if (end - start > 1) for (const index of [4, 5, 6]) sheet.mergeCells(startRow + start, index + 1, startRow + end - 1, index + 1);
        start = end;
      }

      const headerRows = Array.from({ length: header.depth }, (_, index) => sheet.getRow(index + 1));
      for (const row of headerRows) {
        row.font = { bold: true, color: { argb: 'FF172033' } };
        row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        row.height = row.number === 1 ? 24 : 36;
      }
      sheet.getRow(1).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EEF8' } }; });
      headerRows.slice(1).forEach(row => row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F6FC' } }; }));
      for (let index = 1; index <= totalColumns; index++) {
        const values = [...headerRows.map(row => row.getCell(index).value), ...flatRows.map((_, rowIndex) => sheet.getRow(startRow + rowIndex).getCell(index).value)].map(value => String(value ?? ''));
        const widths = values.map(value => Math.min(46, value.split('\n').reduce((max, part) => Math.max(max, part.length), 0) + 2));
        sheet.getColumn(index).width = Math.min(48, Math.max(10, ...widths));
      }
      const buffer = await workbook.xlsx.writeBuffer();
      const date = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''Du_lieu_tai_nguyen_${date}.xlsx`);
      res.send(Buffer.from(buffer));
    } catch (error) { next(error); }
  });

  router.post('/private-columns', async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const { name, resources } = parse(privateColumnInput, req.body);
      const targets = resources.map(item => ({ ...item, id: item.id.toLowerCase() })).sort((a, b) => a.id.localeCompare(b.id));
      if (new Set(targets.map(item => item.id)).size !== targets.length) throw new AppError(422, 'VALIDATION_ERROR', 'Danh sách tài nguyên bị trùng.');
      await connection.beginTransaction();
      const pending = [];
      for (const { id, version } of targets) {
        const current = await lockResource(connection, id);
        await assertResourceEditable(connection, req.auth, id, current.created_by);
        if (Number(current.version) !== version) throw new AppError(409, 'STALE_VERSION', 'Một tài nguyên đã thay đổi. Hãy tải lại bảng trước khi thêm cột.');
        const columns = asArray(current.direct_columns);
        if (columns.includes(name)) continue;
        if (columns.length >= 100) throw new AppError(422, 'VALIDATION_ERROR', 'Một tài nguyên đã có 100 cột riêng.');
        pending.push({ ...current, direct_columns: [...columns, name],
          direct_rows: asArray(current.direct_rows).map(row => Object.hasOwn(row ?? {}, name) ? row : { ...row, [name]: '' }), version: version + 1 });
      }
      if (pending.length) {
        const records = await hydrateResources(connection, pending);
        const activityGroupId = randomUUID();
        for (const record of records) {
          await connection.execute('UPDATE resources SET direct_columns = ?, direct_rows = ?, version = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
            [JSON.stringify(record.directColumns), JSON.stringify(record.directRows), record.version, record.id]);
          await recordRevision(connection, { entityType: 'resource', entityId: record.id, actorId: req.auth.userId, action: 'private_column_added', changes: ['directColumns', name],
            snapshot: { ...resourceSnapshot(record), activityGroupId, registeredDocumentIds: record.registeredDocuments.map(doc => doc.id), assetDocumentIds: record.assetDocuments.map(doc => doc.id) } });
          await enqueueResourceEvent(connection, { id: record.id, version: record.version, eventType: 'resource.updated', req, actorId: req.auth.userId });
        }
      }
      await connection.commit();
      res.json({ data: { updatedCount: pending.length } });
    } catch (error) { await connection.rollback(); next(validationError(error)); }
    finally { connection.release(); }
  });

  router.post('/', async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const input = parse(resourceInput, req.body);
      const taskInput = input.createTask ? validateTaskInput({ ...input.task, type: 'resource', resource: { unitName: input.unitName, managingAgency: input.managingAgency, systemName: input.systemName } }) : null;
      await connection.beginTransaction();
      const identity = identityKey(input), [matches] = await connection.execute('SELECT * FROM resources WHERE identity_key = ? AND archived_at IS NULL FOR UPDATE', [identity]);
      const existing = matches[0] || null;
      const before = existing ? (await hydrateResources(connection, [existing]))[0] : null;
      const id = existing?.id || randomUUID();
      const current = existing ? await mergeExistingResource(connection, existing, input, req.auth) : input;
      if (input.quickAssetDocument) {
        const documentId = await resolveQuickAssetDocument(connection, input.quickAssetDocument, req.auth, req.id);
        current.assetDocumentIds = unique([...current.assetDocumentIds, documentId]);
      }
      if (!existing) await insertResource(connection, id, identity, current, req.auth.userId);
      else await connection.execute(
        `UPDATE resources SET level_name = ?, direct_columns = ?, direct_rows = ?, custom_fields = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?`,
        [current.levelName || null, JSON.stringify(current.directColumns), JSON.stringify(current.directRows), JSON.stringify(current.customFields), id]
      );
      for (const [type, nextIds] of [['registration', current.registeredDocumentIds], ['asset', current.assetDocumentIds]]) {
        const [links] = await connection.execute('SELECT document_id FROM resource_document_links WHERE resource_id = ? AND link_type = ? AND ended_at IS NULL', [id, type]);
        await replaceDocumentLinks(connection, id, links.map(link => link.document_id), nextIds, type, req.auth.userId);
      }
      await saveAppendices(connection, id, current.appendices, req.auth.userId);
      const [fileLinks] = await connection.execute('SELECT file_id FROM resource_file_links WHERE resource_id = ? AND ended_at IS NULL', [id]);
      await replaceResourceFiles(connection, id, fileLinks.map(link => link.file_id), current.fileIds, req.auth.userId);
      let task = null;
      if (taskInput) {
        task = await createTaskInTransaction(connection, { ...taskInput, customFields: current.customFields, resource: { resourceId: id } }, req.auth, req.id);
        await replaceTaskFiles(connection, task.id, [], current.fileIds, req.auth.userId);
      }
      const [taskLinks] = await connection.execute('SELECT task_id FROM task_resource_links WHERE resource_id = ? AND ended_at IS NULL', [id]);
      const currentTaskIds = taskLinks.map(link => link.task_id);
      for (const taskId of current.taskIds) if (!currentTaskIds.includes(taskId)) await linkExistingTask(connection, id, taskId, req.auth.userId, req.auth);
      const version = existing ? Number(existing.version) + 1 : 1;
      const snapshot = { id, ...resourceSnapshot(current), taskId: task?.id || null, merged: Boolean(existing), version };
      const changes = existing ? [...diffSnapshot(existing, current), ...relationChanges(before, (await hydrateResources(connection, [existing]))[0])] : Object.keys(resourceSnapshot(current));
      if (existing && !changes.length) {
        await connection.rollback();
        return res.json({ data: { ...snapshot, version: Number(existing.version) } });
      }
      await recordRevision(connection, { entityType: 'resource', entityId: id, actorId: req.auth.userId, action: existing ? 'merged_by_identity' : 'created', changes, snapshot });
      await enqueueResourceEvent(connection, { id, version, eventType: existing ? 'resource.updated' : 'resource.created', req, actorId: req.auth.userId });
      await connection.commit();
      res.status(existing ? 200 : 201).json({ data: snapshot });
    } catch (error) { await connection.rollback(); next(mapConflict(error) || validationError(error)); }
    finally { connection.release(); }
  });

  router.get('/appendix-defaults/:documentId', async (req, res, next) => {
    try {
      const docId = uuid(req.params.documentId);
      const [docs] = await pool.execute(`SELECT id, document_type, document_number FROM documents WHERE id = ? AND document_type = 'Công văn' AND archived_at IS NULL`, [docId]);
      if (!docs[0]) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy Công văn đăng ký.');
      const columns = await ensureDefaultAppendixSchema(pool, docId, docs[0].document_number, req.auth.userId);
      res.json({ data: { documentId: docId, columns } });
    } catch (error) { next(error); }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const id = uuid(req.params.id);
      await assertResourceVisible(pool, req.auth, id);
      const [rows] = await pool.execute('SELECT * FROM resources WHERE id = ? AND archived_at IS NULL', [id]);
      const [data] = await hydrateResources(pool, rows);
      res.json({ data });
    } catch (error) { next(error); }
  });

  router.get('/:id/history', async (req, res, next) => {
    try {
      const id = uuid(req.params.id);
      await assertResourceVisible(pool, req.auth, id);
      const scope = taskRevisionScope(req.auth);
      const [rows] = await pool.execute(
        `SELECT r.id, r.entity_type, r.entity_id, r.action, r.changes_json, r.snapshot_json, r.created_at, COALESCE(r.actor_name_at_write,u.display_name) actor_name,t0.task_code,rs.unit_name,rs.system_name
         FROM entity_revisions r JOIN app_users u ON u.id = r.actor_id
         LEFT JOIN tasks t0 ON r.entity_type='task' AND t0.id=r.entity_id
         LEFT JOIN resources rs ON r.entity_type='resource' AND rs.id=r.entity_id
         WHERE (r.entity_type = 'resource' AND r.entity_id = ?) OR (r.entity_type = 'task' AND r.entity_id IN (
           SELECT tr.task_id FROM task_resource_links tr JOIN tasks t ON t.id = tr.task_id
           WHERE tr.resource_id = ? AND t.archived_at IS NULL AND (${scope.sql})
         )) ORDER BY r.created_at DESC`, [id, id, ...scope.values]
      );
      res.json({ data: rows.map(row => ({ id: row.id, entityType: row.entity_type, entityId: row.entity_id, title: formatActivityTitle({ entityType:row.entity_type, taskCode:row.task_code, unitName:row.snapshot_json?.unitName || row.unit_name, systemName:row.snapshot_json?.systemName || row.system_name, action:row.action, changes:row.changes_json }), fields:activityFields(row.changes_json), action: row.action, changes: row.changes_json, snapshot: row.snapshot_json, createdAt: row.created_at, actorName: row.actor_name })) });
    } catch (error) { next(error); }
  });

  router.patch('/:id/appendices/:documentId/schema', async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const id = uuid(req.params.id), documentId = uuid(req.params.documentId), version = positiveVersion(req.body?.version);
      const { columns, numericColumns } = parse(appendixSchemaInput, { columns: req.body?.columns, numericColumns: req.body?.numericColumns });
      if (new Set(columns).size !== columns.length) throw new AppError(422, 'VALIDATION_ERROR', 'Tên cột trong phụ lục không được trùng nhau.');
      await connection.beginTransaction();
      const resource = await lockResource(connection, id);
      if (Number(resource.version) !== version) throw new AppError(409, 'STALE_VERSION', 'Tài nguyên đã thay đổi. Hãy tải lại trước khi lưu.');
      await assertResourceEditable(connection, req.auth, id, resource.created_by);
      const [linked] = await connection.execute(`SELECT id FROM resource_document_links WHERE resource_id = ? AND document_id = ? AND link_type = 'registration' AND ended_at IS NULL`, [id, documentId]);
      if (!linked[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Công văn chưa được liên kết với tài nguyên này.');
      const [schemaRows] = await connection.execute('SELECT columns_json, numeric_columns, version FROM resource_appendix_schemas WHERE document_id = ? FOR UPDATE', [documentId]);
      if (!schemaRows[0]) throw new AppError(404, 'NOT_FOUND', 'Chưa có cấu trúc cột cho Công văn.');
      const schemaVersion = positiveVersion(req.body?.schemaVersion);
      if (Number(schemaRows[0].version) !== schemaVersion) throw new AppError(409, 'STALE_SCHEMA_VERSION', 'Cấu trúc cột đã được người khác thay đổi. Hãy tải lại bảng.');
      const previous = schemaRows[0].columns_json || [];
      if (isDeepStrictEqual(previous, columns)) {
        await connection.commit();
        return res.json({ data: { id, documentId, columns, version, schemaVersion } });
      }
      const newNumeric = (numericColumns || []).filter(name => !previous.includes(name));
      const numeric = [...new Set([...(schemaRows[0].numeric_columns || []), ...newNumeric])].filter(name => columns.includes(name));
      await connection.execute('UPDATE resource_appendix_schemas SET columns_json = ?, numeric_columns = ?, version = version + 1, updated_by = ? WHERE document_id = ? AND version = ?', [JSON.stringify(columns), JSON.stringify(numeric), req.auth.userId, documentId, schemaVersion]);
      await connection.execute('UPDATE resources SET version = version + 1 WHERE id = ? AND version = ?', [id, version]);
      await recordRevision(connection, { entityType: 'resource', entityId: id, actorId: req.auth.userId, action: 'appendix_schema_updated', changes: [...new Set(['appendixColumns', ...previous.filter(c => !columns.includes(c)), ...columns.filter(c => !previous.includes(c))])], snapshot: columns });
      await enqueueResourceEvent(connection, { id, version: version + 1, eventType: 'resource.updated', req, actorId: req.auth.userId });
      await connection.commit();
      res.json({ data: { id, documentId, columns, version: version + 1, schemaVersion: schemaVersion + 1 } });
    } catch (error) { await connection.rollback(); next(validationError(error)); }
    finally { connection.release(); }
  });

  router.patch('/:id/actual-allocations/:documentId', async (req, res, next) => {
    let connection;
    try {
      const id = uuid(req.params.id), documentId = uuid(req.params.documentId);
      const input = parse(allocationInput, req.body);
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const resource = await lockResource(connection, id);
      await assertResourceEditable(connection, req.auth, id, resource.created_by);
      if (Number(resource.version) !== input.version) throw new AppError(409, 'STALE_VERSION', 'Tài nguyên đã thay đổi. Mở lại ô sau khi xem dữ liệu mới.');
      const [links] = await connection.execute(`SELECT l.id FROM resource_document_links l JOIN documents d ON d.id = l.document_id
        WHERE l.resource_id = ? AND l.document_id = ? AND l.link_type = 'registration' AND l.ended_at IS NULL
          AND d.document_type = 'Công văn' AND d.archived_at IS NULL`, [id, documentId]);
      if (!links.length) throw new AppError(422, 'VALIDATION_ERROR', 'Công văn chưa được đăng ký cho hệ thống này.');
      const [[schema]] = await connection.execute('SELECT columns_json, numeric_columns, version FROM resource_appendix_schemas WHERE document_id = ? FOR UPDATE', [documentId]);
      if (!schema || Number(schema.version) !== input.schemaVersion) throw new AppError(409, 'STALE_SCHEMA_VERSION', 'Cấu trúc cột đã thay đổi.');
      const names = new Set(schema.columns_json);
      const [[source]] = await connection.execute('SELECT private_rows FROM resource_appendices WHERE resource_id = ? AND document_id = ?', [id, documentId]);
      const [[count]] = await connection.execute(`SELECT MAX(GREATEST(a.shared_hardware_row_count, JSON_LENGTH(a.shared_rows))) AS total
        FROM resource_appendices a JOIN resource_document_links l ON l.resource_id = a.resource_id AND l.document_id = a.document_id
        WHERE a.resource_id = ? AND l.link_type = 'registration' AND l.ended_at IS NULL`, [id]);
      const sharedCount = Math.max(1, asArray(resource.direct_rows).length, Number(count.total || 0));
      const [registeredRows] = await connection.execute('SELECT id,row_kind,position FROM resource_appendix_row_ids WHERE resource_id = ? AND document_id = ? AND position IS NOT NULL', [id, documentId]);
      const rowIds = new Map(registeredRows.map(row => [`${row.row_kind}:${row.position}`, row.id]));
      const keys = new Set();
      const linked = [];
      for (const row of input.rows) {
        const [kind, index] = row.sourceKey.split(':');
        if (keys.has(row.sourceKey) || Number(index) >= (kind === 'shared' ? sharedCount : asArray(source?.private_rows).length)) {
          throw new AppError(422, 'VALIDATION_ERROR', 'Hàng nguồn không tồn tại hoặc bị trùng.');
        }
        keys.add(row.sourceKey);
        let rowId = rowIds.get(row.sourceKey);
        if (row.rowId && row.rowId !== rowId) throw new AppError(409, 'STALE_ROW', 'Hàng nguồn đã thay đổi.');
        if (!rowId) {
          rowId = randomUUID();
          await connection.execute('INSERT INTO resource_appendix_row_ids (id,resource_id,document_id,row_kind,position) VALUES (?,?,?,?,?)',
            [rowId, id, documentId, kind, Number(index)]);
          rowIds.set(row.sourceKey, rowId);
        }
        for (const [kind, cells] of [['actual', row.actual], ['remaining', row.remaining]]) {
          for (const [column, value] of Object.entries(cells)) {
            const numeric = numericAllocationColumn(column, schema.numeric_columns || []);
            if (!names.has(column) || typeof value !== (numeric ? 'number' : 'string') || (numeric && kind === 'remaining')) {
              throw new AppError(422, 'VALIDATION_ERROR', 'Giá trị hoặc kiểu cột tài nguyên không hợp lệ.');
            }
          }
        }
        linked.push({ ...row, rowId });
      }
      const [[previous]] = await connection.execute('SELECT rows_json FROM resource_actual_allocations WHERE resource_id = ? AND document_id = ?', [id, documentId]);
      const currentIds = new Set(rowIds.values());
      const legacy = asArray(previous?.rows_json).filter(row => !row.rowId || !currentIds.has(row.rowId));
      const rows = [...legacy, ...linked];
      const oldRows = new Map(asArray(previous?.rows_json).filter(row => !legacy.includes(row)).map(row => [row.sourceKey, row]));
      const newRows = new Map(linked.map(row => [row.sourceKey, row]));
      const changed = new Set();
      for (const key of new Set([...oldRows.keys(), ...newRows.keys()])) {
        for (const section of ['actual', 'remaining']) {
          const before = oldRows.get(key)?.[section] || {}, after = newRows.get(key)?.[section] || {};
          for (const column of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (before[column] !== after[column]) changed.add(column);
          }
        }
      }
      if (!changed.size) {
        await connection.rollback();
        return res.json({ data: { id, documentId, version: input.version, rows: asArray(previous?.rows_json) } });
      }
      await connection.execute('INSERT INTO resource_actual_allocations (resource_id, document_id, rows_json) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE rows_json = ?', [id, documentId, JSON.stringify(rows), JSON.stringify(rows)]);
      const version = input.version + 1;
      await connection.execute('UPDATE resources SET version = ? WHERE id = ?', [version, id]);
      await recordRevision(connection, { entityType: 'resource', entityId: id, actorId: req.auth.userId, action: 'actual_allocation_updated', changes: changed.size ? [...changed] : ['actualAllocation'], snapshot: { documentId, rows: linked } });
      await enqueueResourceEvent(connection, { id, version, eventType: 'resource.updated', req, actorId: req.auth.userId });
      await connection.commit();
      res.json({ data: { id, documentId, version, rows: linked } });
    } catch (error) {
      if (connection) await connection.rollback();
      next(validationError(error));
    } finally { connection?.release(); }
  });

  router.patch('/:id', async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const id = uuid(req.params.id), version = positiveVersion(req.body?.version);
      const { version: _version, ...body } = req.body || {};
      const input = parse(resourceInput, body);
      const taskInput = input.createTask ? validateTaskInput({ ...input.task, type: 'resource', resource: { resourceId: id } }) : null;
      await connection.beginTransaction();
      const current = await lockResource(connection, id);
      if (Number(current.version) !== version) throw new AppError(409, 'STALE_VERSION', 'Tài nguyên đã thay đổi. Hãy tải lại trước khi lưu.');
      await assertResourceEditable(connection, req.auth, id, current.created_by);
      const [before] = await hydrateResources(connection, [current]);
      const nextIdentity = identityKey(input);
      const [dupes] = await connection.execute('SELECT id FROM resources WHERE identity_key = ? AND id <> ? AND archived_at IS NULL', [nextIdentity, id]);
      if (dupes[0]) throw new AppError(409, 'RESOURCE_IDENTITY_EXISTS', 'Đơn vị, cơ quan quản lý và hệ thống này đã có trong danh mục tài nguyên.');
      if (input.quickAssetDocument) {
        const documentId = await resolveQuickAssetDocument(connection, input.quickAssetDocument, req.auth, req.id);
        input.assetDocumentIds = unique([...input.assetDocumentIds, documentId]);
      }
      await connection.execute(
        `UPDATE resources SET identity_key = ?, unit_name = ?, managing_agency = ?, system_name = ?, level_name = ?, direct_columns = ?, direct_rows = ?, custom_fields = ?, version = version + 1 WHERE id = ? AND version = ?`,
        [nextIdentity, input.unitName, input.managingAgency, input.systemName, input.levelName || null, JSON.stringify(input.directColumns), JSON.stringify(input.directRows), JSON.stringify(input.customFields), id, version]
      );
      const [oldLinks] = await connection.execute(`SELECT document_id, link_type FROM resource_document_links WHERE resource_id = ? AND ended_at IS NULL`, [id]);
      await replaceDocumentLinks(connection, id, oldLinks.filter(x => x.link_type === 'registration').map(x => x.document_id), input.registeredDocumentIds, 'registration', req.auth.userId);
      await replaceDocumentLinks(connection, id, oldLinks.filter(x => x.link_type === 'asset').map(x => x.document_id), input.assetDocumentIds, 'asset', req.auth.userId);
      await saveAppendices(connection, id, input.appendices, req.auth.userId);
      const [oldFiles] = await connection.execute(`SELECT file_id FROM resource_file_links WHERE resource_id = ? AND ended_at IS NULL`, [id]);
      await replaceResourceFiles(connection, id, oldFiles.map(x => x.file_id), input.fileIds, req.auth.userId);
      await replaceResourceTasks(connection, id, input.taskIds, req.auth.userId, req.auth);
      let createdTask = null;
      if (taskInput) createdTask = await createTaskInTransaction(connection, {
        ...taskInput, customFields: input.customFields,
        fileIds: [...new Set([...taskInput.fileIds, ...input.fileIds])], resource: { resourceId: id }
      }, req.auth, req.id);
      await syncSharedTaskData(connection, id, input, req.auth.userId, req.id);
      const [after] = await hydrateResources(connection, [current]);
      const changes = diffSnapshot(current, input);
      changes.push(...relationChanges(before, after));
      if (!changes.length && !taskInput && !input.quickAssetDocument) {
        await connection.rollback();
        return res.json({ data: { id, changes, version, taskId: null, assetDocumentIds: input.assetDocumentIds } });
      }
      await recordRevision(connection, { entityType: 'resource', entityId: id, actorId: req.auth.userId, action: 'updated', changes, snapshot: resourceSnapshot(input) });
      const versionNext = version + 1;
      await enqueueResourceEvent(connection, { id, version: versionNext, eventType: 'resource.updated', req, actorId: req.auth.userId });
      await connection.commit();
      res.json({ data: { id, changes, version: versionNext, taskId: createdTask?.id || null, assetDocumentIds: input.assetDocumentIds } });
    } catch (error) { await connection.rollback(); next(mapConflict(error) || validationError(error)); }
    finally { connection.release(); }
  });

  router.patch('/:id/appendices/:documentId', async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const id = uuid(req.params.id), documentId = uuid(req.params.documentId), version = positiveVersion(req.body?.version);
      const input = parse(appendixUpdateSchema, req.body);
      await connection.beginTransaction();
      const resource = await lockResource(connection, id);
      if (Number(resource.version) !== version) throw new AppError(409, 'STALE_VERSION', 'Tài nguyên đã thay đổi. Hãy tải lại trước khi lưu.');
      await assertResourceEditable(connection, req.auth, id, resource.created_by);
      const [docs] = await connection.execute(`SELECT id, document_number FROM documents WHERE id = ? AND document_type = 'Công văn' AND archived_at IS NULL`, [documentId]);
      if (!docs[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Phụ lục chỉ được gắn với Công văn đăng ký đang hoạt động.');
      const [linked] = await connection.execute(`SELECT id FROM resource_document_links WHERE resource_id = ? AND document_id = ? AND link_type = 'registration' AND ended_at IS NULL`, [id, documentId]);
      if (!linked[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Công văn này chưa được liên kết với tài nguyên.');
      const [[before]] = await connection.execute('SELECT shared_rows, private_rows, shared_hardware_row_count FROM resource_appendices WHERE resource_id = ? AND document_id = ?', [id, documentId]);
      await saveAppendix(connection, id, documentId, input);
      const [[after]] = await connection.execute('SELECT shared_rows, private_rows, shared_hardware_row_count FROM resource_appendices WHERE resource_id = ? AND document_id = ?', [id, documentId]);
      if (isDeepStrictEqual(before, after)) {
        await connection.rollback();
        return res.json({ data: { id, documentId, version } });
      }
      const fields = new Set();
      for (const section of ['shared_rows', 'private_rows']) {
        const previous = before?.[section] || [], current = after[section] || [];
        if (previous.length !== current.length) fields.add('appendixRows');
        current.forEach((row, index) => {
          const old = previous[index] || {};
          for (const key of new Set([...Object.keys(row), ...Object.keys(old)])) {
            if (!isDeepStrictEqual(row[key], old[key])) fields.add(key);
          }
        });
      }
      await connection.execute('UPDATE resources SET version = version + 1 WHERE id = ? AND version = ?', [id, version]);
      await recordRevision(connection, { entityType: 'resource', entityId: id, actorId: req.auth.userId, action: 'appendix_updated', changes: fields.size ? [...fields] : ['appendixRows'], snapshot: input });
      await enqueueResourceEvent(connection, { id, version: version + 1, eventType: 'resource.updated', req, actorId: req.auth.userId });
      await connection.commit();
      res.json({ data: { id, documentId, version: version + 1 } });
    } catch (error) { await connection.rollback(); next(validationError(error)); }
    finally { connection.release(); }
  });

  router.post('/:id/archive', archiveResource(pool, true));
  router.post('/:id/restore', archiveResource(pool, false));
  return router;
}

function buildResourceFilters(req, registrationOnly = false) {
  const where = ['r.archived_at IS NULL']; const values = [];
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 180) : '';
  if (q) {
    where.push("(r.unit_name LIKE ? ESCAPE '!' OR r.managing_agency LIKE ? ESCAPE '!' OR r.system_name LIKE ? ESCAPE '!')");
    const term = q.replace(/[!%_]/g, '!$&');
    values.push(...Array(3).fill(`%${term}%`));
  }
  if (req.query.documentId) {
    const ids = uuidList(req.query.documentId);
    where.push(`EXISTS (SELECT 1 FROM resource_document_links l WHERE l.resource_id = r.id AND l.ended_at IS NULL ${registrationOnly ? "AND l.link_type = 'registration'" : ''} AND l.document_id IN (${ids.map(() => '?').join(',')}))`); values.push(...ids);
  }
  if (req.query.assignedToMe === 'true' || req.query.assignedToMe === 'mine') {
    where.push(`EXISTS (SELECT 1 FROM task_resource_links tr JOIN task_assignees ta ON ta.task_id = tr.task_id AND ta.ended_at IS NULL WHERE tr.resource_id = r.id AND tr.ended_at IS NULL AND ta.user_id = ? ${registrationOnly ? 'AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = tr.task_id AND t.archived_at IS NULL)' : ''})`); values.push(req.auth.userId);
  } else if (req.query.assignedToMe && !['false', 'all'].includes(req.query.assignedToMe)) throw new AppError(400, 'BAD_REQUEST', 'Bộ lọc phạm vi không hợp lệ.');
  return { sql: where.join(' AND '), values };
}

async function hydrateResources(executor, rows) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.id), placeholders = ids.map(() => '?').join(',');
  const [[docRows], [taskRows], [fileRows], [appendixRows], [identityRows]] = await Promise.all([
    executor.execute(`SELECT l.resource_id, l.document_id, l.link_type, d.document_type, d.document_number, d.issue_date, d.summary FROM resource_document_links l JOIN documents d ON d.id = l.document_id WHERE l.resource_id IN (${placeholders}) AND l.ended_at IS NULL AND d.archived_at IS NULL ORDER BY d.document_type, d.document_number`, ids),
    executor.execute(`SELECT l.resource_id, t.id, t.task_code, t.title, t.workflow_status, t.due_at, t.version FROM task_resource_links l JOIN tasks t ON t.id = l.task_id WHERE l.resource_id IN (${placeholders}) AND l.ended_at IS NULL AND t.archived_at IS NULL ORDER BY t.created_at DESC`, ids),
    executor.execute(`SELECT l.resource_id, f.id, f.original_name, f.media_type, f.byte_size FROM resource_file_links l JOIN stored_files f ON f.id = l.file_id WHERE l.resource_id IN (${placeholders}) AND l.ended_at IS NULL AND f.archived_at IS NULL`, ids),
    executor.execute(`SELECT l.resource_id, l.document_id, COALESCE(a.shared_hardware_row_count, 0) shared_hardware_row_count, a.shared_rows, a.private_rows, COALESCE(a.version, 1) version, COALESCE(s.version, 1) schema_version, s.columns_json, s.numeric_columns, aa.rows_json actual_rows
      FROM resource_document_links l JOIN documents d ON d.id = l.document_id AND d.archived_at IS NULL AND d.document_type = 'Công văn'
      LEFT JOIN resource_appendix_schemas s ON s.document_id = l.document_id
      LEFT JOIN resource_actual_allocations aa ON aa.resource_id = l.resource_id AND aa.document_id = l.document_id
      LEFT JOIN resource_appendices a ON a.resource_id = l.resource_id AND a.document_id = l.document_id
      WHERE l.resource_id IN (${placeholders}) AND l.link_type = 'registration' AND l.ended_at IS NULL`, ids),
    executor.execute(`SELECT id, resource_id, document_id, row_kind, position FROM resource_appendix_row_ids WHERE resource_id IN (${placeholders}) AND position IS NOT NULL`, ids)
  ]);
  return rows.map(row => {
    const docs = docRows.filter(doc => doc.resource_id === row.id);
    const appendices = Object.fromEntries(appendixRows.filter(app => app.resource_id === row.id).map(app => [app.document_id, { columns: app.columns_json || [], numericColumns: app.numeric_columns || [], actualRows: app.actual_rows || [], sharedHardwareRowCount: app.shared_hardware_row_count, sharedRows: app.shared_rows || [], privateRows: app.private_rows || [], version: Number(app.version), schemaVersion: Number(app.schema_version) }]));
    for (const appendix of Object.values(appendices)) appendix.rowIds = {};
    for (const identity of identityRows.filter(identity => identity.resource_id === row.id)) {
      if (appendices[identity.document_id]) appendices[identity.document_id].rowIds[`${identity.row_kind}:${identity.position}`] = identity.id;
    }
    return {
      ...mapResource(row), registeredDocuments: docs.filter(doc => doc.link_type === 'registration').map(mapLinkedDocument), assetDocuments: docs.filter(doc => doc.link_type === 'asset').map(mapLinkedDocument),
      tasks: taskRows.filter(task => task.resource_id === row.id).map(task => ({ id: task.id, code: task.task_code, title: task.title, workflowStatus: task.workflow_status, dueAt: task.due_at, version: Number(task.version) })),
      files: fileRows.filter(file => file.resource_id === row.id).map(file => ({ id: file.id, name: file.original_name, mediaType: file.media_type, size: Number(file.byte_size) })), appendices
    };
  });
}

function mapResource(row) { return { id: row.id, identityKey: row.identity_key, unitName: row.unit_name, managingAgency: row.managing_agency, systemName: row.system_name, levelName: row.level_name, directColumns: row.direct_columns || [], directRows: row.direct_rows || [], customFields: row.custom_fields || [], createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at, version: Number(row.version), archivedAt: row.archived_at }; }
function mapLinkedDocument(row) { return { id: row.document_id, documentType: row.document_type, documentNumber: row.document_number, issueDate: row.issue_date, summary: row.summary }; }

async function insertResource(connection, id, identity, input, actorId) {
  await connection.execute(`INSERT INTO resources (id, identity_key, unit_name, managing_agency, system_name, level_name, direct_columns, direct_rows, custom_fields, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, identity, input.unitName, input.managingAgency, input.systemName, input.levelName || null, JSON.stringify(input.directColumns), JSON.stringify(input.directRows), JSON.stringify(input.customFields), actorId]);
}
async function mergeExistingResource(connection, existing, input, auth) {
  await assertResourceEditable(connection, auth, existing.id, existing.created_by);
  const [registrations] = await connection.execute("SELECT document_id FROM resource_document_links WHERE resource_id = ? AND link_type = 'registration' AND ended_at IS NULL", [existing.id]);
  const [assets] = await connection.execute("SELECT document_id FROM resource_document_links WHERE resource_id = ? AND link_type = 'asset' AND ended_at IS NULL", [existing.id]);
  const [files] = await connection.execute('SELECT file_id FROM resource_file_links WHERE resource_id = ? AND ended_at IS NULL', [existing.id]);
  const [tasks] = await connection.execute('SELECT task_id FROM task_resource_links WHERE resource_id = ? AND ended_at IS NULL', [existing.id]);
  const current = {
    ...input,
    levelName: input.levelName || existing.level_name || null,
    directColumns: unique([...asArray(existing.direct_columns), ...input.directColumns]),
    directRows: mergeRowsByIndex(asArray(existing.direct_rows), input.directRows),
    customFields: mergeCustomFields(asArray(existing.custom_fields), input.customFields),
    registeredDocumentIds: unique([...registrations.map(row => row.document_id), ...input.registeredDocumentIds]),
    assetDocumentIds: unique([...assets.map(row => row.document_id), ...input.assetDocumentIds]),
    fileIds: unique([...files.map(row => row.file_id), ...input.fileIds]),
    taskIds: unique([...tasks.map(row => row.task_id), ...input.taskIds]),
    appendices: {}
  };
  for (const [documentId, appendix] of Object.entries(input.appendices)) {
    const [rows] = await connection.execute('SELECT shared_hardware_row_count, shared_rows, private_rows FROM resource_appendices WHERE resource_id = ? AND document_id = ?', [existing.id, documentId]);
    const [schemaRows] = await connection.execute('SELECT columns_json FROM resource_appendix_schemas WHERE document_id = ?', [documentId]);
    const previous = rows[0];
    current.appendices[documentId] = {
      columns: unique([...asArray(schemaRows[0]?.columns_json), ...appendix.columns]),
      sharedHardwareRowCount: Math.max(Number(previous?.shared_hardware_row_count || 0), appendix.sharedHardwareRowCount ?? appendix.sharedRows.length),
      sharedRows: mergeRowsByIndex(asArray(previous?.shared_rows), appendix.sharedRows),
      privateRows: mergeRowsByIndex(asArray(previous?.private_rows), appendix.privateRows)
    };
  }
  return current;
}
function asArray(value) { return Array.isArray(value) ? value : []; }
function unique(values) { return [...new Set(values.filter(value => value != null && value !== ''))]; }
function mergeRowsByIndex(existing, incoming) {
  const result = existing.map(row => ({ ...row }));
  incoming.forEach((row, index) => {
    if (!result[index]) result[index] = {};
    for (const [key, value] of Object.entries(row || {})) if (value != null && value !== '') result[index][key] = value;
  });
  return result;
}
function mergeCustomFields(existing, incoming) {
  const result = existing.map(field => ({ ...field }));
  for (const field of incoming) {
    const key = field.id ? `id:${field.id}` : `label:${String(field.label).trim().toLocaleLowerCase('vi')}`;
    const index = result.findIndex(item => (item.id ? `id:${item.id}` : `label:${String(item.label).trim().toLocaleLowerCase('vi')}`) === key);
    if (index < 0) result.push({ ...field });
    else if (field.value != null && field.value !== '') result[index] = { ...result[index], ...field };
  }
  return result;
}
function resourceSnapshot(input) { return { unitName: input.unitName, managingAgency: input.managingAgency, systemName: input.systemName, levelName: input.levelName || null, directColumns: input.directColumns, directRows: input.directRows, customFields: input.customFields, registeredDocumentIds: input.registeredDocumentIds, assetDocumentIds: input.assetDocumentIds, appendices: input.appendices }; }
function identityKey(input) { return createHash('sha256').update([input.unitName, input.managingAgency, input.systemName].map(value => value.trim().toLocaleLowerCase('vi').replace(/\s+/g, ' ')).join('\u001f')).digest('hex'); }

async function replaceDocumentLinks(connection, resourceId, currentIds, nextIds, type, actorId) {
  const current = new Set(currentIds), next = new Set(nextIds);
  const removed = [...current].filter(id => !next.has(id)), added = [...next].filter(id => !current.has(id));
  for (const id of removed) await connection.execute(`UPDATE resource_document_links SET ended_at = CURRENT_TIMESTAMP(3) WHERE resource_id = ? AND document_id = ? AND link_type = ? AND ended_at IS NULL`, [resourceId, id, type]);
  if (!next.size) return;
  const ids = [...next], [docs] = await connection.execute(`SELECT id, document_type FROM documents WHERE id IN (${ids.map(() => '?').join(',')}) AND archived_at IS NULL`, ids);
  if (docs.length !== ids.length) throw new AppError(422, 'VALIDATION_ERROR', 'Một hoặc nhiều văn bản liên kết không hợp lệ.');
  if (type === 'registration' && docs.some(doc => doc.document_type !== 'Công văn')) throw new AppError(422, 'VALIDATION_ERROR', 'Công văn đăng ký chỉ nhận loại Công văn.');
  if (type === 'asset' && docs.some(doc => doc.document_type !== 'Văn bản cấp tài nguyên')) throw new AppError(422, 'VALIDATION_ERROR', 'Văn bản cấp tài nguyên chỉ nhận đúng loại văn bản này.');
  for (const id of added) await connection.execute(`INSERT INTO resource_document_links (id, resource_id, document_id, link_type, linked_by) VALUES (?, ?, ?, ?, ?)`, [randomUUID(), resourceId, id, type, actorId]);
  if (type === 'registration') {
    for (const doc of docs) await ensureDefaultAppendixSchema(connection, doc.id, doc.document_number, actorId);
  }
}

async function saveAppendices(connection, resourceId, appendices, actorId) {
  for (const [documentId, input] of Object.entries(appendices)) {
    const [linked] = await connection.execute(`SELECT d.id, d.document_number FROM documents d JOIN resource_document_links l ON l.document_id = d.id AND l.resource_id = ? AND l.link_type = 'registration' AND l.ended_at IS NULL WHERE d.id = ? AND d.document_type = 'Công văn' AND d.archived_at IS NULL`, [resourceId, documentId]);
    if (!linked[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Phụ lục phải thuộc Công văn đăng ký đã liên kết.');
    const schemaColumns = await ensureDefaultAppendixSchema(connection, documentId, linked[0].document_number, actorId);
    const mergedColumns = [...new Set([...schemaColumns, ...input.columns])];
    if (mergedColumns.length !== schemaColumns.length) await connection.execute('UPDATE resource_appendix_schemas SET columns_json = ?, version = version + 1, updated_by = ? WHERE document_id = ?', [JSON.stringify(mergedColumns), actorId, documentId]);
    await saveAppendix(connection, resourceId, documentId, { ...input, columns: mergedColumns });
  }
}

async function saveAppendix(connection, resourceId, documentId, input) {
  const normalizedRows = input.sharedRows.map(row => pickColumns(row, input.columns));
  const privateRows = input.privateRows.map(row => ({
    ...pickColumns(row, input.columns),
    ...Object.fromEntries(['unit', 'agency', 'system']
      .filter(key => typeof row[key] === 'string')
      .map(key => [key, row[key].trim().slice(0, 255)]))
  }));
  await connection.execute(`INSERT INTO resource_appendices (resource_id, document_id, shared_hardware_row_count, shared_rows, private_rows) VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE shared_hardware_row_count = VALUES(shared_hardware_row_count), shared_rows = VALUES(shared_rows), private_rows = VALUES(private_rows), version = version + 1`,
    [resourceId, documentId, input.sharedHardwareRowCount ?? normalizedRows.length, JSON.stringify(normalizedRows), JSON.stringify(privateRows)]);
}

async function replaceResourceFiles(connection, resourceId, currentIds, nextIds, actorId) {
  const current = new Set(currentIds), next = new Set(nextIds);
  for (const id of current) if (!next.has(id)) await connection.execute(`UPDATE resource_file_links SET ended_at = CURRENT_TIMESTAMP(3) WHERE resource_id = ? AND file_id = ? AND ended_at IS NULL`, [resourceId, id]);
  for (const id of next) if (!current.has(id)) {
    const [files] = await connection.execute(`SELECT id FROM stored_files WHERE id = ? AND archived_at IS NULL`, [id]);
    if (!files[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Tệp đính kèm không tồn tại hoặc đã lưu trữ.');
    await connection.execute(`INSERT INTO resource_file_links (id, resource_id, file_id, linked_by) VALUES (?, ?, ?, ?)`, [randomUUID(), resourceId, id, actorId]);
  }
}

async function replaceTaskFiles(connection, taskId, currentIds, nextIds, actorId) {
  const current = new Set(currentIds), next = new Set(nextIds);
  for (const id of current) if (!next.has(id)) await connection.execute(`UPDATE task_file_links SET ended_at = CURRENT_TIMESTAMP(3) WHERE task_id = ? AND file_id = ? AND ended_at IS NULL`, [taskId, id]);
  for (const id of next) if (!current.has(id)) {
    const [files] = await connection.execute('SELECT id FROM stored_files WHERE id = ? AND archived_at IS NULL', [id]);
    if (!files[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Tệp đính kèm không tồn tại hoặc đã lưu trữ.');
    await connection.execute(`INSERT INTO task_file_links (id, task_id, file_id, linked_by) VALUES (?, ?, ?, ?)`, [randomUUID(), taskId, id, actorId]);
  }
}

async function linkExistingTask(connection, resourceId, taskId, actorId, auth) {
  const [rows] = await connection.execute(`SELECT t.id, t.task_type FROM tasks t WHERE t.id = ? AND t.archived_at IS NULL FOR UPDATE`, [taskId]);
  if (!rows[0]) throw new AppError(422, 'VALIDATION_ERROR', 'Công việc liên kết không tồn tại hoặc đã lưu trữ.');
  if (rows[0].task_type !== 'resource') throw new AppError(422, 'VALIDATION_ERROR', 'Chỉ task loại Quản lý tài nguyên được liên kết với resource.');
  await assertTaskCreationAllowed(connection, auth, taskId);
  await connection.execute(`INSERT INTO task_resource_links (id, task_id, resource_id, linked_by) VALUES (?, ?, ?, ?)`, [randomUUID(), taskId, resourceId, actorId]);
}
async function replaceResourceTasks(connection, resourceId, nextIds, actorId, auth) {
  const [rows] = await connection.execute('SELECT task_id FROM task_resource_links WHERE resource_id = ? AND ended_at IS NULL FOR UPDATE', [resourceId]);
  const current = new Set(rows.map(row => row.task_id)), next = new Set(nextIds);
  for (const taskId of current) if (!next.has(taskId)) await connection.execute('UPDATE task_resource_links SET ended_at = CURRENT_TIMESTAMP(3) WHERE resource_id = ? AND task_id = ? AND ended_at IS NULL', [resourceId, taskId]);
  for (const taskId of next) if (!current.has(taskId)) await linkExistingTask(connection, resourceId, taskId, actorId, auth);
}
async function syncSharedTaskData(connection, resourceId, input, actorId, requestId) {
  const [rows] = await connection.execute(`SELECT t.id, t.version, t.custom_fields FROM task_resource_links l JOIN tasks t ON t.id = l.task_id WHERE l.resource_id = ? AND l.ended_at IS NULL AND t.archived_at IS NULL FOR UPDATE`, [resourceId]);
  for (const task of rows) {
    const [existingFiles] = await connection.execute('SELECT file_id FROM task_file_links WHERE task_id = ? AND ended_at IS NULL', [task.id]);
    const changes = [];
    if (!isDeepStrictEqual(task.custom_fields || [], input.customFields)) changes.push('customFields');
    if (existingFiles.length !== input.fileIds.length || existingFiles.some(file => !input.fileIds.includes(file.file_id))) changes.push('fileIds');
    if (!changes.length) continue;
    await connection.execute('UPDATE tasks SET custom_fields = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?', [JSON.stringify(input.customFields), task.id]);
    await replaceTaskFiles(connection, task.id, existingFiles.map(row => row.file_id), input.fileIds, actorId);
    await recordRevision(connection, { entityType: 'task', entityId: task.id, actorId, action: 'resource_shared_data_updated', changes, snapshot: { customFields: input.customFields, fileIds: input.fileIds } });
    await enqueueOutbox(connection, { eventType: 'task.updated', aggregateType: 'task', aggregateId: task.id, version: Number(task.version) + 1, payload: { id: task.id }, requestId, recipients: await taskAudience(connection, task.id, actorId) });
  }
}
async function assertTaskCreationAllowed(connection, auth, taskId) {
  if (auth.role === 'admin') return;
  const [rows] = await connection.execute(`SELECT id FROM tasks WHERE id = ? AND created_by = ?`, [taskId, auth.userId]);
  if (!rows[0]) throw new AppError(403, 'FORBIDDEN', 'Chỉ admin hoặc người tạo task được liên kết task này.');
}

async function assertResourceVisible(executor, auth, id) {
  const [rows] = await executor.execute(`SELECT r.id FROM resources r WHERE r.id = ? AND r.archived_at IS NULL`, [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài nguyên.');
}
function taskRevisionScope(auth) {
  return taskScopeSql(auth.role, auth.userId, auth.personId);
}
async function assertResourceEditable(executor, auth, id, createdBy) {
  if (auth.role === 'admin' || createdBy === auth.userId) return;
  const [rows] = await executor.execute(`SELECT l.id FROM task_resource_links l JOIN tasks t ON t.id = l.task_id WHERE l.resource_id = ? AND l.ended_at IS NULL AND (t.created_by = ? OR EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ? AND a.ended_at IS NULL)) LIMIT 1`, [id, auth.userId, auth.userId]);
  if (!rows[0]) throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ được sửa tài nguyên do mình tạo hoặc có task liên kết do mình tạo/được giao.');
}
async function lockResource(connection, id) {
  const [rows] = await connection.execute('SELECT * FROM resources WHERE id = ? AND archived_at IS NULL FOR UPDATE', [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài nguyên đang hoạt động.');
  return rows[0];
}

function archiveResource(pool, archived) {
  return async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const id = uuid(req.params.id); await connection.beginTransaction();
      let current;
      if (archived) current = await lockResource(connection, id);
      else {
        const [rows] = await connection.execute('SELECT * FROM resources WHERE id = ? AND archived_at IS NOT NULL FOR UPDATE', [id]);
        if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài nguyên đã lưu trữ.');
        current = rows[0];
      }
      await assertResourceEditable(connection, req.auth, id, current.created_by);
      if (!archived && req.auth.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Chỉ admin được khôi phục tài nguyên.');
      await connection.execute(archived ? `UPDATE resources SET archived_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = ?` : `UPDATE resources SET archived_at = NULL, version = version + 1 WHERE id = ?`, [id]);
      await recordRevision(connection, { entityType: 'resource', entityId: id, actorId: req.auth.userId, action: archived ? 'archived' : 'restored', snapshot: resourceSnapshot((await hydrateResources(connection, [current]))[0]), deletionAudience: archived ? await resourceAudience(connection) : null });
      await enqueueResourceEvent(connection, { id, version: Number(current.version) + 1, eventType: archived ? 'resource.archived' : 'resource.restored', req, actorId: req.auth.userId });
      await connection.commit(); res.json({ data: { id, archived } });
    } catch (error) { await connection.rollback(); next(error); }
    finally { connection.release(); }
  };
}

async function enqueueResourceEvent(connection, { id, version, eventType, req, actorId }) {
  // Resource reads are available to every active role, so every such client
  // must receive changes to keep its visible resource list consistent.
  await enqueueOutbox(connection, { eventType, aggregateType: 'resource', aggregateId: id, version, payload: { id }, requestId: req.id, recipients: await resourceAudience(connection) });
}

async function resourceAudience(connection) {
  const [rows] = await connection.execute(`SELECT id FROM app_users WHERE status = 'active' AND archived_at IS NULL`);
  return rows.map(row => row.id);
}

function pickColumns(row, columns) { return Object.fromEntries(columns.map(column => [column, row[column] ?? ''])); }
function cleanCell(value) { if (value == null || value === '—') return ''; if (typeof value === 'object') return JSON.stringify(value); return String(value).replace(/<[^>]*>/g, '').trim(); }
function relationChanges(before, after) {
  const changes = [];
  for (const [field, key] of [['registeredDocumentIds','registeredDocuments'], ['assetDocumentIds','assetDocuments'], ['taskIds','tasks'], ['fileIds','files']]) {
    if (!isDeepStrictEqual(before[key].map(item => item.id).sort(), after[key].map(item => item.id).sort())) changes.push(field);
  }
  const rowsOnly = apps => Object.fromEntries(Object.entries(apps).map(([key, app]) => [key, [app.columns, app.sharedRows, app.privateRows, app.sharedHardwareRowCount]]));
  if (!isDeepStrictEqual(rowsOnly(before.appendices), rowsOnly(after.appendices))) changes.push('appendices');
  return changes;
}
function diffSnapshot(current, next) { const before = { unitName: current.unit_name, managingAgency: current.managing_agency, systemName: current.system_name, levelName: current.level_name, directColumns: current.direct_columns, directRows: current.direct_rows, customFields: current.custom_fields }; return Object.keys(before).filter(key => !isDeepStrictEqual(before[key] ?? null, next[key] ?? null)); }
function parse(schema, value) { const result = schema.safeParse(value); if (!result.success) throw new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu gửi lên chưa hợp lệ.', 'Backend', result.error.issues.map(issue => ({ field: issue.path.join('.'), code: issue.code, message: issue.message }))); return result.data; }
function validationError(error) { return error instanceof z.ZodError ? new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu gửi lên chưa hợp lệ.', 'Backend', error.issues) : error; }
function mapConflict(error) { return error.code === 'ER_DUP_ENTRY' ? new AppError(409, 'CONFLICT', 'Tài nguyên hoặc liên kết bị trùng.') : null; }
function uuid(value) { const parsed = z.string().uuid().safeParse(value); if (!parsed.success) throw new AppError(400, 'BAD_REQUEST', 'Mã tài nguyên hoặc văn bản không hợp lệ.'); return parsed.data; }
function uuidList(value) { const list = Array.isArray(value) ? value : String(value).split(','); const parsed = z.array(z.string().uuid()).max(100).safeParse(list); if (!parsed.success || !parsed.data.length) throw new AppError(400, 'BAD_REQUEST', 'Danh sách văn bản không hợp lệ.'); return [...new Set(parsed.data)]; }
function pageNumber(value, min, max) { const parsed = z.coerce.number().int().min(min).max(max).safeParse(value); if (!parsed.success) throw new AppError(400, 'BAD_REQUEST', 'Tham số phân trang không hợp lệ.'); return parsed.data; }
function positiveVersion(value) { const parsed = z.coerce.number().int().positive().safeParse(value); if (!parsed.success) throw new AppError(400, 'BAD_REQUEST', 'Thiếu hoặc sai version của tài nguyên.'); return parsed.data; }
