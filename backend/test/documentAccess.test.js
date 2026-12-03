// backend/test/documentAccess.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const docSvc = require('../services/document.service');
const { pool } = require('../config/db');

const client = { id: 10, role: 'client' };
const otherClient = { id: 11, role: 'client' };
const admin = { id: 1, role: 'admin' };

function doc(overrides = {}) {
  return {
    id: 100,
    case_id: 5,
    uploaded_by: 10,
    case_client_id: 10,
    is_visible_to_client: 1,
    storage_key: 'documents/2026/12/abc.pdf',
    imgbb_url: null,
    ...overrides
  };
}

test('cliente accede solo a documentos de su caso visibles o propios', async () => {
  assert.equal(await docSvc.canAccess(client, doc()), true);
  assert.equal(await docSvc.canAccess(client, doc({ is_visible_to_client: 0 })), true); // es su upload
  assert.equal(await docSvc.canAccess(otherClient, doc()), false);
  assert.equal(await docSvc.canAccess(otherClient, doc({ uploaded_by: 11, case_client_id: 10, is_visible_to_client: 0 })), true);
  assert.equal(await docSvc.canAccess(otherClient, doc({ uploaded_by: 12, case_client_id: 10, is_visible_to_client: 0 })), false);
});

test('admin accede a todo', async () => {
  assert.equal(await docSvc.canAccess(admin, doc({ case_client_id: 99 })), true);
});

test('documento sin caso solo lo ve quien lo subió', async () => {
  assert.equal(await docSvc.canAccess(client, doc({ case_id: null })), true);
  assert.equal(await docSvc.canAccess(otherClient, doc({ case_id: null })), false);
});

test('borrado: dueño del caso o uploader; otros no', async () => {
  assert.equal(await docSvc.canDelete(client, doc()), true);
  assert.equal(await docSvc.canDelete(otherClient, doc()), false);
  assert.equal(await docSvc.canDelete(otherClient, doc({ uploaded_by: 11, case_client_id: 10 })), true);
  assert.equal(await docSvc.canDelete(admin, doc()), true);
});

test('serializeDocument no filtra claves ni URLs de almacenamiento', () => {
  const serialized = docSvc.serializeDocument(doc({
    original_name: 'prueba.pdf',
    mime_type: 'application/pdf',
    storage_driver: 'local',
    sha256: 'a'.repeat(64),
    imgbb_url: 'https://i.ibb.co/xyz'
  }));

  const json = JSON.stringify(serialized);
  assert.equal(json.includes('storage_key'), false);
  assert.equal(json.includes('i.ibb.co'), false);
  assert.equal(json.includes('sha256'), false);
  assert.equal(serialized.has_file, true);
  assert.equal(serialized.legacy, false);
});

test.after(async () => {
  await pool.end().catch(() => {});
});
