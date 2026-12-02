import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { dirname, resolve, sep } from 'node:path';
import { io } from 'socket.io-client';
import ExcelJS from 'exceljs';

const execFileAsync = promisify(execFile);
const baseUrl = process.env.QA_BASE_URL;
const project = process.env.QA_PROJECT_NAME;
const envFile = process.env.QA_COMPOSE_ENV;
const runId = process.env.QA_RUN_ID;
const initialPassword = process.env.QA_ADMIN_PASSWORD;
const nextPassword = process.env.QA_ROTATED_PASSWORD;
const composeFile = 'deploy/qa.compose.yml';

if (!baseUrl || !project?.startsWith('c12-e2e-') || !envFile || !runId || !initialPassword || !nextPassword) {
  throw new Error('Missing QA lifecycle inputs or unsafe Compose project name.');
}

const envText = (await (await import('node:fs/promises')).readFile(envFile, 'utf8')).replace(/^\uFEFF/, '');
if (!envText.split(/\r?\n/).includes(`QA_PROJECT_NAME=${project}`)) {
  throw new Error('QA env file does not match the unique project name.');
}

async function api(path, { method = 'GET', token, headers = {}, body, binary = false } = {}) {
  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers
    },
    body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body))
  });
  if (binary) return { response, bytes: Buffer.from(await response.arrayBuffer()) };
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${path} failed (${response.status}): ${JSON.stringify(json)}`);
  return json.data;
}

async function login(password) {
  const result = await api('/auth/login', { method: 'POST', body: { identifier: 'admin', password } });
  return result.accessToken;
}

async function verifyFixedSession() {
  const send = (route, body, cookies = [], csrf = '') => fetch(`${baseUrl}/api/v1/auth/${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: cookies.map(item => item.split(';')[0]).join('; '), 'x-csrf-token': csrf },
    body: JSON.stringify(body)
  });
  const loginResponse = await send('login', { identifier: 'admin', password: nextPassword });
  const { data: original } = await loginResponse.json();
  const initialRemaining = Date.parse(original.sessionExpiresAt) - Date.now();
  if (initialRemaining > 7200000 || initialRemaining < 7190000 || original.expiresIn > 900) throw new Error('Unexpected login lifetime');
  const refreshResponse = await send('refresh', {}, loginResponse.headers.getSetCookie(), original.csrfToken);
  const { data: rotated } = await refreshResponse.json();
  if (rotated.sessionId !== original.sessionId || rotated.sessionExpiresAt !== original.sessionExpiresAt) throw new Error('Rotation extended the session');
  const logoutResponse = await send('logout', {}, refreshResponse.headers.getSetCookie(), rotated.csrfToken);
  if (!logoutResponse.ok) throw new Error('Logout failed');
  for (const accessToken of [original.accessToken, rotated.accessToken]) {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { authorization: `Bearer ${accessToken}` } });
    if (response.status !== 401) throw new Error('Logged-out access token remained usable');
  }
  console.log('Fixed session passed: 120 minutes, unchanged expiry after refresh, logout revokes both access tokens');
}

async function waitFor(predicate, label, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function docker(args, { capture = false } = {}) {
  const composeArgs = ['compose', '--project-name', project, '--env-file', envFile, '-f', composeFile, ...args];
  const result = await execFileAsync('docker', composeArgs, { windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
  return capture ? result.stdout.trim() : undefined;
}

async function dockerInput(args, input) {
  const composeArgs = ['compose', '--project-name', project, '--env-file', envFile, '-f', composeFile, ...args];
  return new Promise((resolvePromise, reject) => {
    const child = spawn('docker', composeArgs, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [], stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.once('error', reject);
    child.once('close', code => code === 0
      ? resolvePromise(Buffer.concat(stdout).toString('utf8').trim())
      : reject(new Error(`docker compose ${args.join(' ')} exited ${code}: ${Buffer.concat(stderr).toString('utf8')}`)));
    child.stdin.end(input);
  });
}

async function migrationLedger() {
  return dockerInput(['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B c12_e2e'], 'SELECT GROUP_CONCAT(version ORDER BY version SEPARATOR ",") FROM schema_migrations;\n');
}

async function mysqlQuery(sql) {
  return dockerInput(['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B c12_e2e'], `${sql.trim()}\n`);
}

async function runMigrationSet(migrationsPath, schema = 'c12_e2e') {
  const source = resolve(migrationsPath).replaceAll('\\', '/');
  await docker(['run', '--build', '--rm', '--no-deps', '-e', `MYSQL_DATABASE=${schema}`, '--volume', `${source}:/app/database/migrations:ro`, 'backend', 'node', 'src/db/migrate.js']);
}

async function waitForMysql() {
  await waitFor(async () => {
    try {
      const containerId = await docker(['ps', '-q', 'mysql'], { capture: true });
      return containerId && (await execFileAsync('docker', ['inspect', '--format', '{{.State.Health.Status}}', containerId], { windowsHide: true })).stdout.trim() === 'healthy';
    } catch { return false; }
  }, 'isolated QA MySQL health');
}

async function verifyPriorMigrationUpgrade() {
  const sourceDir = resolve('database/migrations');
  const names = (await readdir(sourceDir)).filter(name => /^\d+_.+\.(sql|mjs)$/.test(name)).sort();
  const priorNames = names.filter(name => Number(name.slice(0, 3)) < 6);
  const migration006 = names.filter(name => name.startsWith('006_'));
  if (priorNames.length !== 5 || migration006.length !== 1) {
    throw new Error(`Expected migrations 001–005 plus one 006 migration; found ${names.join(', ')}`);
  }

  const scratch = resolve(dirname(envFile), `migration-upgrade-${runId}`);
  migrationScratch = scratch;
  const priorDir = resolve(scratch, 'prior');
  const upgradeDir = resolve(scratch, 'upgrade');
  await mkdir(priorDir, { recursive: true });
  await mkdir(upgradeDir, { recursive: true });
  for (const name of priorNames) await copyFile(resolve(sourceDir, name), resolve(priorDir, name));
  await copyFile(resolve(sourceDir, migration006[0]), resolve(upgradeDir, migration006[0]));

  await docker(['up', '-d', 'mysql']);
  await waitForMysql();
  await runMigrationSet(priorDir);
  const priorLedger = await migrationLedger();
  const expectedPriorLedger = priorNames.map(name => name.replace(/\.(sql|mjs)$/, '')).join(',');
  if (priorLedger !== expectedPriorLedger) throw new Error(`Expected only migrations 001–005 before upgrade; got ${priorLedger}`);

  const suffix = runId.slice(0, 10);
  const groupId = randomUUID();
  const eventId = randomUUID();
  const groupName = `Migration upgrade ${suffix}`;
  const groupCode = `MU${suffix}`;
  const requestId = `migration-upgrade-${suffix}`;
  const marker = `before-006-${suffix}`;
  await dockerInput(['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot c12_e2e'],
    `INSERT INTO org_groups (id, name, code, group_type, created_by)\n` +
    `SELECT '${groupId}', '${groupName}', '${groupCode}', 'specialty', id FROM app_users WHERE username = 'admin';\n` +
    `INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, aggregate_version, payload_json, request_id, published_at, attempts)\n` +
    `VALUES ('${eventId}', 'group.created', 'group', '${groupId}', 1, JSON_OBJECT('migrationMarker', '${marker}'), '${requestId}', CURRENT_TIMESTAMP(3), 0);\n`);

  const oldGroup = await mysqlQuery(`SELECT name, code FROM org_groups WHERE id = '${groupId}'`);
  const oldEvent = await mysqlQuery(`SELECT event_type, aggregate_type, aggregate_id, request_id, JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.migrationMarker')), attempts FROM outbox_events WHERE id = '${eventId}'`);
  if (oldGroup !== `${groupName}\t${groupCode}` || oldEvent !== `group.created\tgroup\t${groupId}\t${requestId}\t${marker}\t0`) {
    throw new Error('Could not establish prior-schema sentinel rows before migration 006.');
  }

  await runMigrationSet(upgradeDir);
  const upgradedLedger = await migrationLedger();
  const expectedLedger = [...priorNames, ...migration006].map(name => name.replace(/\.(sql|mjs)$/, '')).join(',');
  if (upgradedLedger !== expectedLedger) throw new Error(`Migration 006 did not append cleanly: ${upgradedLedger}`);
  const preservedGroup = await mysqlQuery(`SELECT name, code FROM org_groups WHERE id = '${groupId}'`);
  const preservedEvent = await mysqlQuery(`SELECT event_type, aggregate_type, aggregate_id, request_id, JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.migrationMarker')), attempts, IF(available_at IS NOT NULL, 1, 0), IF(lease_owner IS NULL, 1, 0), IF(leased_until IS NULL, 1, 0), IF(dead_lettered_at IS NULL, 1, 0) FROM outbox_events WHERE id = '${eventId}'`);
  if (preservedGroup !== oldGroup || preservedEvent !== `${oldEvent}\t1\t1\t1\t1`) {
    throw new Error('Migration 006 did not preserve prior group/outbox data or initialize delivery metadata safely.');
  }
  const migration007 = names.find(name => name.startsWith('007_'));
  await copyFile(resolve(sourceDir, migration007), resolve(upgradeDir, migration007));
  await runMigrationSet(upgradeDir);
  const documentId = randomUUID(), resourceId = randomUUID(), linkId = randomUUID();
  const identity = createHash('sha256').update(resourceId).digest('hex');
  await dockerInput(['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot c12_e2e'],
    `INSERT INTO documents (id, document_type, created_by) SELECT '${documentId}', CONVERT(0x43C3B46E672076C4836E USING utf8mb4), id FROM app_users WHERE username='admin';
     INSERT INTO resources (id,identity_key,unit_name,managing_agency,system_name,direct_columns,direct_rows,custom_fields,created_by)
     SELECT '${resourceId}','${identity}','QA','QA','Migration sentinel',JSON_ARRAY(),JSON_ARRAY(),JSON_ARRAY(),id FROM app_users WHERE username='admin';
     INSERT INTO resource_document_links (id,resource_id,document_id,link_type,linked_by) SELECT '${linkId}','${resourceId}','${documentId}','registration',id FROM app_users WHERE username='admin';
     INSERT INTO resource_appendices (resource_id,document_id,shared_hardware_row_count,shared_rows,private_rows)
       VALUES ('${resourceId}','${documentId}',1,JSON_ARRAY(JSON_OBJECT('RAM',100)),JSON_ARRAY(JSON_OBJECT('RAM',50)));
     INSERT INTO resource_actual_allocations (resource_id,document_id,rows_json) VALUES ('${resourceId}','${documentId}',
       JSON_ARRAY(JSON_OBJECT('sourceKey','private:0','actual',JSON_OBJECT('RAM',60)),JSON_OBJECT('original',JSON_OBJECT('RAM',20))));`);
  const adminFingerprint = () => mysqlQuery("SELECT SHA2(CONCAT_WS('|',id,password_hash,status,must_change_password),256) FROM app_users WHERE username='admin'");
  const before = await adminFingerprint();
  await runMigrationSet(sourceDir);
  await runMigrationSet(sourceDir);
  if (!before || await adminFingerprint() !== before) throw new Error('Existing admin changed on upgrade');
  const result = await mysqlQuery(`SELECT COUNT(*), SUM(row_kind='private') FROM resource_appendix_row_ids WHERE resource_id='${resourceId}'`);
  const values = await mysqlQuery(`SELECT JSON_EXTRACT(rows_json,'$[0].actual.RAM'), JSON_CONTAINS_PATH(rows_json,'one','$[0].rowId'), JSON_EXTRACT(rows_json,'$[1].original.RAM'), JSON_CONTAINS_PATH(rows_json,'one','$[1].rowId') FROM resource_actual_allocations WHERE resource_id='${resourceId}'`);
  if (result !== '2\t1' || values !== '60\t1\t20\t0') throw new Error(`Allocation identity or legacy values were not preserved: positions=${JSON.stringify(result)}, values=${JSON.stringify(values)}`);
  await mysqlQuery("CREATE DATABASE c12_e2e_clean; GRANT ALL ON c12_e2e_clean.* TO 'c12_e2e'@'%';");
  await runMigrationSet(sourceDir, 'c12_e2e_clean');
  const clean = await mysqlQuery(`SELECT
    (SELECT COUNT(*) FROM c12_e2e_clean.app_users WHERE username='admin' AND must_change_password=1),
    (SELECT COUNT(*) FROM c12_e2e_clean.app_users),
    (SELECT COUNT(*) FROM c12_e2e_clean.resources),
    (SELECT COUNT(*) FROM c12_e2e_clean.shared_links),
    (SELECT COUNT(*) FROM c12_e2e_clean.schema_migrations)`);
  if (clean !== `1\t1\t0\t0\t${names.length}`) throw new Error(`Unexpected clean installation state: ${JSON.stringify(clean)}`);
  const uniqueUrl = await mysqlQuery(`
    INSERT INTO c12_e2e_clean.shared_links (id,title,url,created_by)
      SELECT UUID(),'QA','https://example.test/Path?q=A',id FROM c12_e2e_clean.app_users;
    INSERT IGNORE INTO c12_e2e_clean.shared_links (id,title,url,created_by)
      SELECT UUID(),'QA duplicate','https://example.test/Path?q=A',id FROM c12_e2e_clean.app_users;
    SELECT ROW_COUNT();
    INSERT INTO c12_e2e_clean.shared_links (id,title,url,created_by)
      SELECT UUID(),'QA path case','https://example.test/path?q=A',id FROM c12_e2e_clean.app_users;
    UPDATE c12_e2e_clean.shared_links SET archived_at=CURRENT_TIMESTAMP(3) WHERE title='QA';
    INSERT INTO c12_e2e_clean.shared_links (id,title,url,created_by)
      SELECT UUID(),'QA re-added','https://example.test/Path?q=A',id FROM c12_e2e_clean.app_users;
    SELECT COUNT(*), SUM(archived_at IS NULL) FROM c12_e2e_clean.shared_links;`);
  if (uniqueUrl.replaceAll('\r','') !== '0\n3\t2') throw new Error('Shared link active URL uniqueness regression');
  console.log('Phase 1 upgrade passed: admin fingerprint, row identities and unmatched allocations preserved');
  return { priorLedger, upgradedLedger, groupId, eventId, preservedGroup: true, preservedOutboxEvent: true };
}

function waitSocket(socket, event, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, onEvent); reject(new Error(`Timed out waiting for Socket.IO ${event}.`)); }, timeoutMs);
    const onEvent = value => { clearTimeout(timer); resolve(value); };
    socket.once(event, onEvent);
  });
}

function waitSocketConnected(socket, timeoutMs = 45_000) {
  return socket.connected ? Promise.resolve() : waitSocket(socket, 'connect', timeoutMs);
}

async function verifyLinkApi(token, socket) {
  const fields = { title: 'QA Shared Link', url: 'https://example.test/Path?q=A', description: 'QA' };
  const anonymous = await fetch(`${baseUrl}/api/v1/shared-links`);
  if (anonymous.status !== 401) throw new Error('Shared links allowed anonymous read');
  const signal = waitSocket(socket, 'shared-link.created');
  const link = await api('/shared-links', { token, method: 'POST', body: fields });
  if ((await signal).entity?.id !== link.id) throw new Error('Missing committed link event');
  const before = await mysqlQuery("SELECT COUNT(*) FROM outbox_events WHERE event_type='shared-link.created'");
  const writes = { token, method: 'POST', body: fields };
  await api('/shared-links', writes).then(() => { throw new Error('Duplicate link unexpectedly saved'); }, error => {
    if (!error.message.includes('DUPLICATE_URL')) throw error;
  });
  if (before !== await mysqlQuery("SELECT COUNT(*) FROM outbox_events WHERE event_type='shared-link.created'")) throw new Error('Duplicate write added an outbox event');
  const person = await api('/organization/people', { token, method: 'POST', body: { name: 'QA Link User' } });
  const account = await api('/admin/users', { token, method: 'POST', body: {
    username: 'qa_link_user', displayName: 'QA Link User', role: 'user', personId: person.id
  } });
  const first = await api('/auth/login', { method: 'POST', body: { identifier: 'qa_link_user', password: account.temporaryPassword } });
  await api('/auth/password', { method: 'PUT', token: first.accessToken, body: { currentPassword: account.temporaryPassword, newPassword: nextPassword } });
  const user = await api('/auth/login', { method: 'POST', body: { identifier: 'qa_link_user', password: nextPassword } });
  await api(`/shared-links/${link.id}`, { token: user.accessToken, method: 'PATCH', body: { ...fields, version: 1 } })
    .then(() => { throw new Error('Non-owner updated link'); }, error => { if (!error.message.includes('FORBIDDEN')) throw error; });
  const own = await api('/shared-links', { token: user.accessToken, method: 'POST', body: { ...fields, url: 'https://example.test/path?q=A' } });
  const updated = await api(`/shared-links/${own.id}`, { token: user.accessToken, method: 'PATCH', body: { ...fields, url: own.url, version: own.version } });
  await api(`/shared-links/${own.id}/archive`, { token, method: 'POST', body: { version: own.version } })
    .then(() => { throw new Error('Stale archive saved'); }, error => { if (!error.message.includes('STALE_VERSION')) throw error; });
  await api(`/shared-links/${own.id}/archive`, { token, method: 'POST', body: { version: updated.version } });
  const visible = await api('/shared-links?q=QA%20Shared%20Link', { token: user.accessToken });
  if (visible.length !== 1 || visible[0].id !== link.id) throw new Error('Archive was visible in filtered list');
  console.log('Phase 2 shared link API passed: JWT, owner/admin, validation conflict, archive and commit/rollback outbox');
}

async function verifyAllocationIdentityApi(token) {
  const document = await api('/documents', { token, method: 'POST', body: { documentType: 'Công văn', documentNumber: 'QA-ROW-IDENTITY' } });
  const resource = await api('/resources', { token, method: 'POST', body: {
    unitName: 'QA', managingAgency: 'QA', systemName: 'QA Row identity', registeredDocumentIds: [document.id],
    appendices: { [document.id]: { columns: ['RAM (GB)'], sharedRows: [{ 'RAM (GB)': 100 }], privateRows: [] } }
  } });
  const detail = await api(`/resources/${resource.id}`, { token });
  const appendix = detail.appendices[document.id];
  const path = `/resources/${resource.id}/actual-allocations/${document.id}`;
  const row = { sourceKey: 'shared:0', actual: { 'RAM (GB)': 110 }, remaining: {} };
  const saved = await api(path, { method: 'PATCH', token, body: { version: detail.version, schemaVersion: appendix.schemaVersion, rows: [row] } });
  const updated = await api(`/resources/${resource.id}`, { token });
  const current = updated.appendices[document.id];
  if (!saved.rows[0].rowId || current.rowIds['shared:0'] !== saved.rows[0].rowId ||
      current.sharedRows[0]['RAM (GB)'] !== 100 || current.actualRows[0].actual['RAM (GB)'] !== 110) throw new Error('Allocation identity round-trip or source preservation failed');
  await api(path, { method: 'PATCH', token, body: { version: updated.version, schemaVersion: current.schemaVersion, rows: [{ ...row, rowId: randomUUID() }] } })
    .then(() => { throw new Error('Wrong row ID accepted'); }, error => { if (!error.message.includes('STALE_ROW')) throw error; });
  const { response, bytes } = await api(`/resources/export.xlsx?documentId=${document.id}&q=QA%20Row%20identity`, { token, binary: true });
  if (!response.ok) throw new Error('Resource export failed');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const cells = workbook.worksheets.flatMap(sheet => sheet.getSheetValues().flat()).map(String);
  if (!cells.includes('QA Row identity') || !cells.includes('100') || cells.includes('110') || cells.includes('Migration sentinel')) {
    throw new Error('Filtered Excel did not preserve registration values');
  }
  console.log('Phase 2 resource API passed: UUID round-trip, stale-row rejection and source preservation');
}

let socket;
let migrationScratch;
try {
  const upgradeEvidence = await verifyPriorMigrationUpgrade();
  await docker(['up', '-d', 'backend', 'frontend']);
  await waitFor(async () => {
    try { return (await fetch(`${baseUrl}/api/v1/tasks`)).status === 401; } catch { return false; }
  }, 'API readiness after 001–005 to 006 migration upgrade');

  const firstLogin = await api('/auth/login', { method: 'POST', body: { identifier: 'admin', password: initialPassword } });
  if (!firstLogin.user?.mustChangePassword) throw new Error('Fresh QA bootstrap admin did not require initial password change.');
  await api('/auth/password', {
    method: 'PUT', token: firstLogin.accessToken,
    body: { currentPassword: initialPassword, newPassword: nextPassword }
  });
  let token = await login(nextPassword);
  await verifyFixedSession();

  const ledgerAtColdStart = await migrationLedger();
  const appliedMigrations = ledgerAtColdStart ? ledgerAtColdStart.split(',') : [];
  const expectedMigrations = (await readdir('database/migrations'))
    .filter(name => /^\d+_.+\.(sql|mjs)$/.test(name))
    .map(name => name.replace(/\.(sql|mjs)$/, ''))
    .sort();
  if (JSON.stringify(appliedMigrations) !== JSON.stringify(expectedMigrations)) {
    throw new Error(`Cold-start migration ledger does not match source migrations: applied=${appliedMigrations.join(',')}; expected=${expectedMigrations.join(',')}`);
  }

  const suffix = runId.slice(0, 8);
  const groupCode = `LC${suffix}`;
  const group = await api('/organization/groups', {
    method: 'POST', token,
    body: { name: `Lifecycle ${runId}`, code: groupCode, groupType: 'specialty' }
  });
  const fileContent = Buffer.from(`C12 lifecycle upload sentinel ${runId}\n`, 'utf8');
  const file = await api('/files', {
    method: 'POST', token,
    headers: { 'content-type': 'application/octet-stream', 'x-file-name': `lifecycle-${suffix}.txt`, 'x-file-media-type': 'text/plain' },
    body: fileContent
  });
  const expectedHash = createHash('sha256').update(fileContent).digest('hex');
  if (file.sha256 !== expectedHash) throw new Error('Uploaded-file SHA-256 does not match the source bytes.');

  await docker(['restart', 'mysql']);
  await waitFor(async () => {
    try { return (await fetch(`${baseUrl}/api/v1/tasks`)).status === 401; } catch { return false; }
  }, 'Nginx-proxied API readiness after MySQL restart');
  await waitFor(async () => {
    try {
      const groups = await api('/organization/groups', { token });
      return groups.some(item => item.id === group.id);
    } catch { return false; }
  }, 'authenticated database readiness and group sentinel after MySQL restart');
  const afterDbRestartFile = await api(`/files/${encodeURIComponent(file.id)}/content`, { token, binary: true });
  if (!afterDbRestartFile.response.ok || createHash('sha256').update(afterDbRestartFile.bytes).digest('hex') !== expectedHash) {
    throw new Error('Uploaded file or its content hash changed after MySQL container restart.');
  }
  const ledgerAfterDbRestart = await migrationLedger();
  if (ledgerAfterDbRestart !== ledgerAtColdStart) throw new Error(`Migration ledger changed after MySQL restart: ${ledgerAtColdStart} -> ${ledgerAfterDbRestart}`);

  socket = io(baseUrl, { path: '/socket.io', transports: ['websocket'], auth: { token }, reconnection: true, reconnectionAttempts: 20, reconnectionDelay: 300, reconnectionDelayMax: 1500 });
  await waitSocketConnected(socket);
  await verifyLinkApi(token, socket);
  await verifyAllocationIdentityApi(token);
  const groupEvents = [];
  socket.on('group.created', event => groupEvents.push(event));
  const eventGroup = await api('/organization/groups', {
    method: 'POST', token,
    body: { name: `Realtime before recreate ${runId}`, code: `RB${suffix}`, groupType: 'specialty' }
  });
  await waitFor(() => groupEvents.some(event => event.entity?.id === eventGroup.id), 'pre-recreate group event through Nginx Socket.IO');
  const firstEvent = groupEvents.find(event => event.entity?.id === eventGroup.id);

  const disconnected = new Promise(resolve => socket.once('disconnect', resolve));
  await docker(['up', '-d', '--force-recreate', 'backend', 'frontend']);
  await disconnected;
  await waitFor(async () => {
    try {
      const response = await fetch(`${baseUrl}/api/v1/tasks`);
      return response.status === 401;
    } catch { return false; }
  }, 'Nginx-proxied API readiness after container recreation');
  await waitSocketConnected(socket, 45_000);

  const postRestartGroup = await api('/organization/groups', {
    method: 'POST', token,
    body: { name: `Realtime after recreate ${runId}`, code: `RA${suffix}`, groupType: 'specialty' }
  });
  await waitFor(() => groupEvents.some(event => event.entity?.id === postRestartGroup.id), 'post-recreate group event through Nginx Socket.IO');
  const secondEvent = groupEvents.find(event => event.entity?.id === postRestartGroup.id);

  const groups = await api('/organization/groups', { token });
  if (!groups.some(item => item.id === group.id) || !groups.some(item => item.id === eventGroup.id)) {
    throw new Error('Database sentinel groups did not survive backend/frontend container recreation.');
  }
  const downloaded = await api(`/files/${encodeURIComponent(file.id)}/content`, { token, binary: true });
  if (!downloaded.response.ok) throw new Error(`Uploaded file download failed after recreation (${downloaded.response.status}).`);
  const actualHash = createHash('sha256').update(downloaded.bytes).digest('hex');
  if (actualHash !== expectedHash) throw new Error(`Uploaded-file volume hash changed after recreation: ${actualHash} != ${expectedHash}`);

  const ledgerAfterRecreate = await migrationLedger();
  if (ledgerAfterRecreate !== ledgerAtColdStart) throw new Error(`Migration ledger changed on restart: ${ledgerAtColdStart} -> ${ledgerAfterRecreate}`);

  console.log(JSON.stringify({
    status: 'passed', project, groupId: group.id, fileId: file.id, uploadedBytes: fileContent.length,
    uploadedSha256: actualHash, migrationVersions: ledgerAfterRecreate.split(','),
    socketInitialEvent: firstEvent.type, socketReconnectEvent: secondEvent.type,
    mysqlRestarted: true, backendFrontendRecreated: true, databaseAndUploadVolumesPreserved: true,
    priorSchemaUpgrade: upgradeEvidence
  }, null, 2));
} finally {
  socket?.disconnect();
  if (migrationScratch && dirname(migrationScratch) === resolve(dirname(envFile))) await rm(migrationScratch, { recursive: true, force: true });
}
