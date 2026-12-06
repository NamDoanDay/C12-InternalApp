import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const minioMain = require.resolve('minio');
const minioRequire = createRequire(minioMain);

async function replace(file, oldText, newText) {
  const source = await readFile(file, 'utf8');
  if (source.includes(newText)) return;
  if (!source.includes(oldText)) throw new Error(`MinIO compatibility patch no longer matches ${file}`);
  await writeFile(file, source.replace(oldText, newText));
}

// MinIO 8.0.7 still imports the stream-json v1 path and factory.
const esm = join(dirname(minioMain), '../esm/notification.mjs');
const cjs = join(dirname(minioMain), 'notification.js');
for (const file of [esm, cjs]) {
  await replace(file, 'stream-json/jsonl/Parser.js', 'stream-json/jsonl/parser.js');
}
await replace(esm, 'jsonLineParser.make()', 'jsonLineParser.asStream()');
await replace(cjs, '_Parser.make()', '_Parser.default.asStream()');

// The patched decoder is ESM. query-string 7 reads it from CommonJS.
await replace(minioRequire.resolve('query-string'),
  "require('decode-uri-component');", "require('decode-uri-component').default;");
