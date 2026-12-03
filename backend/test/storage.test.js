// backend/test/storage.test.js
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');

const tmpRoot = path.join(os.tmpdir(), `bufete-storage-test-${process.pid}`);
process.env.STORAGE_DIR = tmpRoot;
process.env.STORAGE_DRIVER = 'local';

const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../services/storage');

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24, 1)
]);

test('guarda, lee, abre y elimina un archivo local', async () => {
  const saved = await storage.save({ buffer: PNG, mimeType: 'image/png', kind: 'documents' });

  assert.match(saved.key, /^documents\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/);
  assert.equal(saved.sha256.length, 64);
  assert.equal(saved.size, PNG.length);

  const read = await storage.read(saved.key);
  assert.deepEqual(read, PNG);

  const { stream } = await storage.open(saved.key);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), PNG);

  await storage.remove(saved.key);
  await assert.rejects(() => storage.read(saved.key), (err) => err.status === 404);
});

test('rechaza claves con path traversal', async () => {
  await assert.rejects(
    () => storage.read('../../etc/passwd'),
    (err) => err.status === 400
  );
  await assert.rejects(
    () => storage.save({ buffer: Buffer.alloc(0), mimeType: 'image/png' }),
    (err) => err.status === 400
  );
});

test('healthcheck del storage local', async () => {
  const health = await storage.health();
  assert.equal(health.ok, true);
  assert.equal(health.driver, 'local');
});

test.after(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
});
