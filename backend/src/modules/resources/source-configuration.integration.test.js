import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';
import ExcelJS from 'exceljs';
import { createApp } from '../../app.js';
import { createPool } from '../../db/pool.js';
import { runMigrations } from '../../db/migrate.js';
import { readConfig } from '../../config/env.js';
import { relayOutboxOnce } from '../../realtime/socket.js';

import { sourceReport, sourceTypes } from './source-configuration.js';
import { openapi } from '../../openapi.js';

test('Source reports ignore ambiguous legacy columns and detached allocations', () => {
  const configuration = {
    version: 1,
    types: Object.entries(sourceTypes).map(([key, fields]) => ({ ...fields, key, enabled: true, limit: key === 'ram' ? 50 : null }))
  };
  const appendix = {
    columns: ['RAM (GB)', 'RAM', 'vGPU', 'Disk / Block (TB)'],
    sharedRows: [{ 'RAM (GB)': '25,5', RAM: 90, vGPU: 200, 'Disk / Block (TB)': 32 }],
    privateRows: [{ 'RAM (GB)': 3 }],
    rowIds: { 'shared:0': 'active', 'private:0': 'private' },
    actualRows: [{ rowId: 'active', actual: { 'RAM (GB)': 60 } }, { rowId: 'deleted', actual: { 'RAM (GB)': 999 } }]
  };
  const resource = {
    id: 'resource', unitName: 'Đơn vị', managingAgency: 'Cơ quan', systemName: 'Hệ thống',
    registeredDocuments: [{ id: 'selected' }, { id: 'other' }], appendices: { selected: appendix, other: appendix }
  };
  const { totals, rows } = sourceReport([resource], configuration, ['selected'], 'ram');
  const ram = totals.find(type => type.key === 'ram');
  assert.equal(rows.length, 2);
  assert.deepEqual([ram.registered, ram.used, ram.documentBalance, ram.sourceBalance], [28.5, 60, -31.5, -10]);
  assert.ok(totals.filter(type => type.key !== 'ram').every(type => type.registered === 0));
  assert.equal(sourceReport([resource], configuration, [], 'ram').rows.length, 4);
  assert.equal(openapi.paths['/resources/source/configuration'].put.requestBody.content['application/json'].schema.$ref,
    '#/components/schemas/SourceConfigurationInput');
});

test('Resource source API and outbox on isolated MySQL', { skip: !process.env.MYSQL_TEST_PORT }, async t => {
  assert.equal(process.env.MYSQL_TEST_DATABASE, 'c12_integration_test');
  const config = readConfig({
    NODE_ENV: 'test', MYSQL_HOST: '127.0.0.1', MYSQL_PORT: process.env.MYSQL_TEST_PORT,
    MYSQL_USER: process.env.MYSQL_TEST_USER, MYSQL_PASSWORD: process.env.MYSQL_TEST_PASSWORD,
    MYSQL_DATABASE: process.env.MYSQL_TEST_DATABASE
  });
  const pool = createPool(config);
  t.after(() => pool.end());
  await runMigrations(pool);
  const server = createServer(createApp({ pool, config })).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const root = `http://127.0.0.1:${server.address().port}`;
  let token;
  async function call(path, status, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(root + '/api/v1' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body && JSON.stringify(body)
    });
    const payload = await response.json();
    assert.equal(response.status, status, JSON.stringify(payload));
    return payload.data ?? payload.error;
  }
  const source = '/resources/source';
  await call(source + '/configuration', 401);
  const password = (await readFile(process.env.ADMIN_PASSWORD_FILE, 'utf8')).trim();
  const admin = await call('/auth/login', 200, { identifier: 'admin', password });
  token = admin.accessToken;
  await call(source + '/configuration', 403);
  const changedPassword = 'Temporary-QA-' + randomUUID();
  await call('/auth/password', 200, { currentPassword: password, newPassword: changedPassword }, 'PUT');
  token = (await call('/auth/login', 200, { identifier: 'admin', password: changedPassword })).accessToken;
  const adminToken = token;
  const legacy = await call('/documents', 201, { documentType: 'Công văn', documentNumber: '952' });
  const getColumns = id => call('/resources/appendix-defaults/' + id, 200);
  const oldColumns = (await getColumns(legacy.id)).columns;
  const baseline = await call(source + '/configuration', 200);
  assert.equal(baseline.version, 0);
  const user = randomUUID();
  await pool.execute(`INSERT INTO app_users (id, username, normalized_username, display_name, password_hash, status)
    SELECT ?, ?, ?, ?, password_hash, 'active' FROM app_users WHERE id = ?`, [user, 'qa-source', 'qa-source', 'QA', admin.user.id]);
  token = (await call('/auth/login', 200, { identifier: 'qa-source', password: changedPassword })).accessToken;
  const input = { version: baseline.version, types: baseline.types.map(({ key }) => ({ key, enabled: ['ram', 'blockHdd'].includes(key), limit: key === 'ram' ? 100 : null })) };
  assert.equal((await call(source + '/configuration', 422, { ...input, types: input.types.slice(1) }, 'PUT')).code, 'VALIDATION_ERROR');
  const saved = await call(source + '/configuration', 200, input, 'PUT');
  assert.equal(saved.version, 1);
  assert.equal((await call(source + '/configuration', 409, input, 'PUT')).code, 'STALE_VERSION');
  const events = [];
  await relayOutboxOnce({ to: room => ({ emit: (name, event) => {
    if (name === 'resource.source.updated') events.push({ room, version: event.entity.version });
  } }) }, pool);
  assert.deepEqual(events.sort((a, b) => a.room.localeCompare(b.room)), [admin.user.id, user].sort((a, b) => a.localeCompare(b)).map(id => ({ room: 'user:' + id, version: 1 })));
  const [[revision]] = await pool.execute("SELECT snapshot_json FROM entity_revisions WHERE entity_type = 'resource_source'");
  assert.equal(revision.snapshot_json.version, 1);
  await pool.query(`CREATE TRIGGER qa_fail_source_outbox BEFORE INSERT ON outbox_events FOR EACH ROW
    BEGIN
      IF NEW.event_type = 'resource.source.updated' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Phase 4 rollback check';
      END IF;
    END`);
  try {
    const change = { ...input, version: 1, types: input.types.map(type => type.key === 'ram' ? { ...type, limit: 101.75 } : type) };
    assert.equal((await call(source + '/configuration', 500, change, 'PUT')).scope, 'Database');
    assert.deepEqual(await call(source + '/configuration', 200), saved);
    const [[counts]] = await pool.execute(`SELECT
      (SELECT COUNT(*) FROM entity_revisions WHERE entity_type = 'resource_source') AS revisions,
      (SELECT COUNT(*) FROM outbox_events WHERE event_type = 'resource.source.updated') AS events`);
    assert.equal(Number(counts.revisions), 1);
    assert.equal(Number(counts.events), 1);
    const rollbackEvents = [];
    await relayOutboxOnce({ to: () => ({ emit: name => rollbackEvents.push(name) }) }, pool);
    assert.ok(!rollbackEvents.includes('resource.source.updated'));
  } finally {
    await pool.query('DROP TRIGGER qa_fail_source_outbox');
  }
  token = adminToken;
  const current = await call('/documents', 201, { documentType: 'Công văn', documentNumber: '4651' });
  assert.deepEqual((await getColumns(current.id)).columns, ['RAM (GB)', 'Disk / Block HDD (TB)', 'License']);
  assert.deepEqual((await getColumns(legacy.id)).columns, oldColumns);
  const groupId = randomUUID();
  await pool.execute('INSERT INTO org_groups (id, name, code, created_by) VALUES (?, ?, ?, ?)', [groupId, 'QA nguồn', 'QA', admin.user.id]);
  await call('/tasks', 201, {
    type: 'document', title: 'QA nguồn', workflowStatus: 'init', managementGroupId: groupId,
    assigneeIds: [admin.user.id], document: { documentType: 'Công văn', documentNumber: 'QA-TASK-SOURCE' }
  });
  const [[taskDoc]] = await pool.execute('SELECT id FROM documents WHERE document_number = ?', ['QA-TASK-SOURCE']);
  assert.deepEqual((await getColumns(taskDoc.id)).columns, (await getColumns(current.id)).columns);
  const resource = await call('/resources', 201, {
    unitName: 'QA đơn vị', managingAgency: 'QA cơ quan', systemName: 'QA hệ thống',
    registeredDocumentIds: [legacy.id, current.id],
    appendices: {
      [legacy.id]: { columns: oldColumns, sharedRows: [{ 'RAM (GB)': 5, 'Disk / Block (TB)': 9 }], privateRows: [] },
      [current.id]: { columns: (await getColumns(current.id)).columns, sharedRows: [{ 'RAM (GB)': '40,5' }], privateRows: [] }
    }
  });
  const detail = await call('/resources/' + resource.id, 200);
  await call('/resources/' + resource.id + '/actual-allocations/' + current.id, 200, {
    version: detail.version, schemaVersion: detail.appendices[current.id].schemaVersion,
    rows: [{ sourceKey: 'shared:0', actual: { 'RAM (GB)': 125 }, remaining: { License: 'Ghi chú cũ' } }]
  }, 'PATCH');
  const filtered = await call(source + '/details/ram?documentId=' + current.id, 200);
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0].documentBalance, -84.5);
  const ram = (await call(source + '/summary', 200)).totals.find(type => type.key === 'ram');
  assert.deepEqual([ram.registered, ram.used, ram.documentBalance, ram.sourceBalance], [45.5, 125, -79.5, -25]);
  assert.equal((await call(source + '/details/blockHdd', 200)).rows.length, 0);
  assert.equal((await call(source + '/details/ram?assignedToMe=mine', 200)).rows.length, 0);
  const listed = (await call('/documents?type=' + encodeURIComponent('Công văn'), 200)).find(doc => doc.id === current.id);
  assert.deepEqual(listed.appendixColumns, ['RAM (GB)', 'Disk / Block HDD (TB)', 'License']);
  const exportResponse = await fetch(root + '/api/v1/resources/export.xlsx?documentId=' + current.id, {
    headers: { Authorization: 'Bearer ' + token }
  });
  assert.equal(exportResponse.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await exportResponse.arrayBuffer()));
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.views[0].ySplit, 4);
  assert.deepEqual([sheet.getCell('H1').value, sheet.getCell('I2').value, sheet.getCell('I3').value, sheet.getCell('I4').value],
    ['Công văn 4651', 'Disk (TB)', 'Block Storage', 'HDD']);
  assert.equal(sheet.getCell('H5').value, '40,5');
  assert.equal(sheet.columnCount, 10);
  await runMigrations(pool);
  assert.equal((await call(source + '/configuration', 200)).version, 1);
  assert.equal((await call('/resources/' + resource.id, 200)).appendices[current.id].actualRows[0].remaining.License, 'Ghi chú cũ');
});
