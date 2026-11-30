import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const project = process.env.QA_PROJECT_NAME;
const envFile = process.env.QA_COMPOSE_ENV;
const baseUrl = process.env.QA_BASE_URL;
const backupDir = process.env.QA_BACKUP_DIR;
const runId = process.env.QA_RUN_ID;
const initialPassword = process.env.QA_ADMIN_PASSWORD;
const rotatedPassword = process.env.QA_ROTATED_PASSWORD;
const composeFile = 'deploy/qa.compose.yml';

if (!project?.startsWith('c12-e2e-') || !envFile || !baseUrl || !backupDir || !runId || !initialPassword || !rotatedPassword) {
  throw new Error('Missing isolated backup/restore QA inputs.');
}
const envContents = (await readFile(envFile, 'utf8')).replace(/^\uFEFF/, '');
if (!envContents.split(/\r?\n/).includes(`QA_PROJECT_NAME=${project}`)) throw new Error('QA env file does not match project name.');

async function docker(args, options = {}) {
  return execFileAsync('docker', args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...options });
}
async function dockerBuffer(args) {
  const { stdout } = await execFileAsync('docker', args, { windowsHide: true, maxBuffer: 128 * 1024 * 1024, encoding: 'buffer' });
  return stdout;
}
async function compose(args, options = {}) {
  return docker(['compose', '--project-name', project, '--env-file', envFile, '-f', composeFile, ...args], options);
}
async function dockerInput(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [], stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.once('error', reject);
    child.once('close', code => code === 0
      ? resolve(Buffer.concat(stdout))
      : reject(new Error(`docker ${args.join(' ')} exited ${code}: ${Buffer.concat(stderr).toString('utf8')}`)));
    child.stdin.end(input);
  });
}

async function api(path, { method = 'GET', token, headers = {}, body, binary = false } = {}) {
  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body))
  });
  if (binary) return { response, bytes: Buffer.from(await response.arrayBuffer()) };
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${path} failed (${response.status}): ${JSON.stringify(payload)}`);
  return payload.data;
}

async function query(sql) {
  const command = `MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B -e '${sql}'`;
  const { stdout } = await compose(['exec', '-T', 'mysql', 'sh', '-c', command]);
  return stdout.trim();
}

async function waitReady() {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(`${baseUrl}/api/v1/tasks`)).status === 401) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('QA API did not become ready after database restore.');
}

const init = await api('/auth/login', { method: 'POST', body: { identifier: 'admin', password: initialPassword } });
if (!init.user?.mustChangePassword) throw new Error('Fresh QA admin did not require password rotation.');
await api('/auth/password', { method: 'PUT', token: init.accessToken, body: { currentPassword: initialPassword, newPassword: rotatedPassword } });
const login = await api('/auth/login', { method: 'POST', body: { identifier: 'admin', password: rotatedPassword } });
const token = login.accessToken;

const group = await api('/organization/groups', {
  method: 'POST', token,
  body: { name: `Backup restore ${runId}`, code: `BR${runId.slice(0, 8)}`, groupType: 'specialty' }
});
const content = Buffer.from(`backup-restore-sentinel:${runId}\n`, 'utf8');
const file = await api('/files', {
  method: 'POST', token, body: content,
  headers: { 'content-type': 'application/octet-stream', 'x-file-name': `backup-${runId.slice(0, 8)}.txt`, 'x-file-media-type': 'text/plain' }
});
const expectedHash = createHash('sha256').update(content).digest('hex');
if (file.sha256 !== expectedHash) throw new Error('Source upload SHA-256 mismatch before backup.');

const mysqlContainer = (await compose(['ps', '-q', 'mysql'])).stdout.trim();
if (!mysqlContainer) throw new Error('QA MySQL container not found.');
const { stdout: uploadVolumes } = await docker(['volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${project}`, '--filter', 'label=com.docker.compose.volume=qa-uploaded-files']);
const volumes = uploadVolumes.trim().split(/\r?\n/).filter(Boolean);
if (volumes.length !== 1 || !volumes[0].startsWith(`${project}_`)) throw new Error(`Expected exactly one QA uploaded-files volume for ${project}.`);
const uploadVolume = volumes[0];

const databaseDump = await dockerBuffer(['compose', '--project-name', project, '--env-file', envFile, '-f', composeFile, 'exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --routines --triggers c12_e2e']);
if (databaseDump.length < 100) throw new Error('MySQL dump is unexpectedly small.');
await writeFile(`${backupDir}/database.sql`, databaseDump);
const backupMount = backupDir.replaceAll('\\', '/');
await docker(['run', '--rm', '--mount', `type=volume,src=${uploadVolume},dst=/data,readonly`, '--mount', `type=bind,src=${backupMount},dst=/backup`, 'alpine:3.20', 'tar', '-czf', '/backup/uploads.tar.gz', '-C', '/data', '.']);
const { stdout: archiveCheck } = await docker(['run', '--rm', '--mount', `type=bind,src=${backupMount},dst=/backup,readonly`, 'alpine:3.20', 'tar', '-tzf', '/backup/uploads.tar.gz']);
if (!archiveCheck.split(/\r?\n/).some(path => path.replace(/^\.\//, '') === `${file.id}.bin`)) throw new Error('Upload archive is readable but does not contain the sentinel file.');

const migrationBefore = await query('SELECT GROUP_CONCAT(version ORDER BY version SEPARATOR ",") FROM c12_e2e.schema_migrations');
await compose(['stop', 'backend']);
await dockerInput(['compose', '--project-name', project, '--env-file', envFile, '-f', composeFile, 'exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot'], Buffer.from('DROP DATABASE c12_e2e; CREATE DATABASE c12_e2e CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; GRANT ALL PRIVILEGES ON c12_e2e.* TO \'c12_e2e\'@\'%\';\n'));
await dockerInput(['compose', '--project-name', project, '--env-file', envFile, '-f', composeFile, 'exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot c12_e2e'], databaseDump);

// Simulate a lost QA upload volume, then follow the runbook's staged replacement flow.
await docker(['run', '--rm', '--mount', `type=volume,src=${uploadVolume},dst=/data`, 'alpine:3.20', 'sh', '-c', 'for item in /data/* /data/.[!.]* /data/..?*; do [ -e "$item" ] || continue; rm -rf "$item" || exit 1; done']);
const restoreId = randomUUID().replaceAll('-', '');
const stage = `.restore-staging-${restoreId}`;
const previous = `.restore-previous-${restoreId}`;
await docker(['run', '--rm', '--mount', `type=volume,src=${uploadVolume},dst=/data,readonly`, 'alpine:3.20', 'sh', '-c', `test ! -e '/data/${stage}' && test ! -e '/data/${previous}'`]);
await docker(['run', '--rm', '--mount', `type=volume,src=${uploadVolume},dst=/data`, '--mount', `type=bind,src=${backupMount},dst=/backup,readonly`, 'alpine:3.20', 'sh', '-c', `mkdir -p '/data/${stage}' && tar -xzf /backup/uploads.tar.gz -C '/data/${stage}' && sha256sum '/data/${stage}/${file.id}.bin'`]);
const swapScript = `mkdir -p /data/${previous}
for item in /data/* /data/.[!.]* /data/..?*; do
  [ -e "$item" ] || continue
  case "$item" in /data/${stage}|/data/${previous}) continue ;; esac
  mv "$item" /data/${previous}/ || {
    for saved in /data/${previous}/* /data/${previous}/.[!.]* /data/${previous}/..?*; do
      [ -e "$saved" ] || continue
      mv "$saved" /data/ || exit 22
    done
    exit 21
  }
done
if ! cp -a /data/${stage}/. /data/; then
  for item in /data/* /data/.[!.]* /data/..?*; do
    [ -e "$item" ] || continue
    case "$item" in /data/${stage}|/data/${previous}) continue ;; esac
    rm -rf "$item" || exit 23
  done
  for saved in /data/${previous}/* /data/${previous}/.[!.]* /data/${previous}/..?*; do
    [ -e "$saved" ] || continue
    mv "$saved" /data/ || exit 24
  done
  exit 22
fi`;
await docker(['run', '--rm', '--mount', `type=volume,src=${uploadVolume},dst=/data`, 'alpine:3.20', 'sh', '-c', swapScript]);
await compose(['start', 'backend']);
await waitReady();

const groups = await api('/organization/groups', { token: (await api('/auth/login', { method: 'POST', body: { identifier: 'admin', password: rotatedPassword } })).accessToken });
if (!groups.some(item => item.id === group.id)) throw new Error('Database sentinel group missing after SQL restore.');
const restored = await api(`/files/${encodeURIComponent(file.id)}/content`, { token: (await api('/auth/login', { method: 'POST', body: { identifier: 'admin', password: rotatedPassword } })).accessToken, binary: true });
const restoredHash = createHash('sha256').update(restored.bytes).digest('hex');
if (!restored.response.ok || restoredHash !== expectedHash) throw new Error(`Restored upload verification failed: status=${restored.response.status}, hash=${restoredHash}`);
const migrationAfter = await query('SELECT GROUP_CONCAT(version ORDER BY version SEPARATOR ",") FROM c12_e2e.schema_migrations');
if (migrationAfter !== migrationBefore) throw new Error(`Migration ledger changed during restore: ${migrationBefore} -> ${migrationAfter}`);
await docker(['run', '--rm', '--mount', `type=volume,src=${uploadVolume},dst=/data`, 'alpine:3.20', 'sh', '-c', `rm -rf '/data/${stage}' '/data/${previous}'`]);

console.log(JSON.stringify({
  status: 'passed', project, groupId: group.id, fileId: file.id, uploadSha256: restoredHash,
  sqlDumpBytes: databaseDump.length, archiveBytes: (await (await import('node:fs/promises')).stat(`${backupDir}/uploads.tar.gz`)).size,
  migrationLedgerPreserved: true, bothDatabaseAndUploadRestored: true
}, null, 2));
