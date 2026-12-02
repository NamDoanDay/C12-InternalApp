import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import http from 'node:http';
import https from 'node:https';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Client } from 'minio';
import { AppError } from '../../http/errors.js';

export function createFileStorage(config) {
  const root = resolve(config.FILE_STORAGE_DIR || '../storage/uploads');
  const provider = config.FILE_STORAGE_PROVIDER || 'filesystem';
  let client;
  const transfer = new AsyncLocalStorage();
  if (config.MINIO_ENDPOINT) {
    const endpoint = new URL(config.MINIO_ENDPOINT);
    const protocol = endpoint.protocol === 'https:' ? https : http;
    const transport = {
      request(options, callback) {
        const request = protocol.request({ ...options, signal: transfer.getStore() }, callback);
        request.setTimeout(60_000, () => request.destroy(new Error('Storage request timeout')));
        return request;
      }
    };
    client = new Client({
      endPoint: endpoint.hostname, port: Number(endpoint.port) || (endpoint.protocol === 'https:' ? 443 : 80),
      useSSL: endpoint.protocol === 'https:', accessKey: config.MINIO_ACCESS_KEY, secretKey: config.MINIO_SECRET_KEY,
      transport, region: config.MINIO_REGION || 'us-east-1', partSize: 8 * 1024 * 1024,
      retryOptions: { maximumRetryCount: 1 }
    });
  }
  const bucket = config.MINIO_BUCKET || 'c12-attachments';
  const localPath = key => join(root, basename(key));
  const missing = new Set(['ENOENT', 'NoSuchKey', 'NotFound']);
  async function storageCall(operation) {
    try { return await operation(); }
    catch (error) {
      if (missing.has(error.code)) throw new AppError(404, 'FILE_MISSING', 'Không tìm thấy nội dung tệp trên bộ lưu trữ.');
      throw new AppError(503, 'FILE_STORAGE_UNAVAILABLE', 'Bộ lưu trữ tệp tạm thời không sẵn sàng.');
    }
  }
  const s3 = () => {
    if (!client) throw new Error('MinIO configuration required');
    return client;
  };
  return {
    provider,
    put(key, stagedPath, mediaType, signal) {
      return storageCall(async () => {
        if (provider === 'minio') {
          try { await transfer.run(signal, () => s3().fPutObject(bucket, key, stagedPath, { 'Content-Type': mediaType })); }
          catch (error) {
            await s3().removeIncompleteUpload(bucket, key).catch(() => {
              console.error(JSON.stringify({ code: 'FILE_MULTIPART_RECONCILIATION_REQUIRED', storageKey: key }));
            });
            throw error;
          }
          return;
        }
        await mkdir(root, { recursive: true });
        await pipeline(createReadStream(stagedPath), createWriteStream(localPath(key), { flags: 'wx', mode: 0o600 }), { signal });
      });
    },
    remove(key) {
      return storageCall(() => provider === 'minio' ? s3().removeObject(bucket, key) : rm(localPath(key), { force: true }));
    },
    open(storageProvider, key) {
      return storageCall(async () => {
        if (storageProvider === 'minio') return s3().getObject(bucket, key);
        await stat(localPath(key));
        return createReadStream(localPath(key));
      });
    }
  };
}
