import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { dirname, resolve, sep } from 'node:path';
import { io } from 'socket.io-client';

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

async function runMigrationSet(migrationsPath) {
  const source = resolve(migrationsPath).replaceAll('\\', '/');
  await docker(['run', '--build', '--rm', '--no-deps', '--volume', `${source}:/app/database/migrations:ro`, 'backend', 'node', 'src/db/migrate.js']);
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
  if (priorNames.length !== 5 || migration006.length !== 1 || names.length !== 6) {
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
  const expectedLedger = names.map(name => name.replace(/\.(sql|mjs)$/, '')).join(',');
  if (upgradedLedger !== expectedLedger) throw new Error(`Migration 006 did not append cleanly: ${upgradedLedger}`);
  const preservedGroup = await mysqlQuery(`SELECT name, code FROM org_groups WHERE id = '${groupId}'`);
  const preservedEvent = await mysqlQuery(`SELECT event_type, aggregate_type, aggregate_id, request_id, JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.migrationMarker')), attempts, IF(available_at IS NOT NULL, 1, 0), IF(lease_owner IS NULL, 1, 0), IF(leased_until IS NULL, 1, 0), IF(dead_lettered_at IS NULL, 1, 0) FROM outbox_events WHERE id = '${eventId}'`);
  if (preservedGroup !== oldGroup || preservedEvent !== `${oldEvent}\t1\t1\t1\t1`) {
    throw new Error('Migration 006 did not preserve prior group/outbox data or initialize delivery metadata safely.');
  }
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
