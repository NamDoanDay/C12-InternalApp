import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { readConfig } from '../../config/env.js';
import { createPool } from '../../db/pool.js';
import { createFileStorage } from './storage.js';

const args = process.argv.slice(2);
const mode = args[0] || '--dry-run';
if (args.length > 1 || !['--dry-run', '--apply', '--verify'].includes(mode)) {
  throw new Error('Usage: node src/modules/files/migrate-to-minio.js [--dry-run|--apply|--verify]');
}
const config = readConfig();
if (!config.MINIO_ENDPOINT && mode !== '--dry-run') throw new Error('MINIO_ENDPOINT is required');
const pool = createPool(config);
const storage = createFileStorage({ ...config, FILE_STORAGE_PROVIDER: config.MINIO_ENDPOINT ? 'minio' : 'filesystem' });

async function verify(stream, file) {
  let size = 0;
  const hash = createHash('sha256');
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > Number(file.byte_size)) throw new Error('SIZE_MISMATCH');
    hash.update(chunk);
  }
  if (size !== Number(file.byte_size) || hash.digest('hex') !== file.sha256) throw new Error('CHECKSUM_MISMATCH');
}

let failures = 0;
const counts = { filesystem: 0, minio: 0, archived: 0, bytes: 0 };
try {
  const [files] = await pool.execute('SELECT id, storage_key, storage_provider, byte_size, sha256, media_type, archived_at FROM stored_files ORDER BY id');
  for (const file of files) {
    try {
      const key = file.storage_key;
      if (!/^[0-9a-f-]{36}\.bin$/i.test(key)) throw new Error('UNEXPECTED_STORAGE_KEY');
      const source = join(config.FILE_STORAGE_DIR, key);
      if (file.storage_provider === 'filesystem') {
        if (mode === '--verify') throw new Error('FILESYSTEM_ROW_REMAINS');
        await verify(createReadStream(source), file);
        if (mode === '--apply') {
          let existing;
          try { existing = await storage.open('minio', key); }
          catch (error) { if (error.code !== 'FILE_MISSING') throw error; }
          if (existing) await verify(existing, file);
          else {
            await storage.put(key, source, file.media_type, AbortSignal.timeout(300_000));
            await verify(await storage.open('minio', key), file);
          }
          const [update] = await pool.execute(
            "UPDATE stored_files SET storage_provider='minio' WHERE id=? AND storage_provider='filesystem' AND storage_key=? AND byte_size=? AND sha256=?",
            [file.id, key, file.byte_size, file.sha256]);
          if (update.affectedRows !== 1) throw new Error('METADATA_CHANGED');
          file.storage_provider = 'minio';
        }
      } else {
        await verify(await storage.open('minio', key), file);
      }
      counts[file.storage_provider]++;
      counts.archived += Number(Boolean(file.archived_at));
      counts.bytes += Number(file.byte_size);
      console.log(JSON.stringify({ id: file.id, storageKey: key, provider: file.storage_provider, bytes: Number(file.byte_size), sha256: file.sha256, archived: Boolean(file.archived_at), status: 'verified' }));
    } catch (error) {
      failures++;
      console.error(JSON.stringify({ id: file.id, storageKey: file.storage_key, status: 'error', error: error.code || error.message }));
    }
  }
  console.log(JSON.stringify({ mode, ...counts, failures }));
  process.exitCode = failures ? 1 : 0;
} finally {
  await pool.end();
}
