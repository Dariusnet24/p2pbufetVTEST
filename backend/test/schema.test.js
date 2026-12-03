// backend/test/schema.test.js
// Coherencia entre el esquema SQL y los tipos de documento del código.

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const docSvc = require('../services/document.service');

test('schema.sql incluye todos los doc_type del código', () => {
  const schema = fs.readFileSync(
    path.join(__dirname, '..', 'schema.sql'),
    'utf8'
  );

  for (const type of docSvc.DOC_TYPES) {
    assert.ok(
      schema.includes(`'${type}'`),
      `Falta '${type}' en schema.sql (documents.doc_type)`
    );
  }
});

test('normalizeDocType respeta los valores válidos y cae a OTRO', () => {
  for (const type of docSvc.DOC_TYPES) {
    assert.equal(docSvc.normalizeDocType(type.toLowerCase()), type);
  }
  assert.equal(docSvc.normalizeDocType('NO_EXISTE'), 'OTRO');
  assert.equal(docSvc.normalizeDocType(''), 'OTRO');
  assert.equal(docSvc.normalizeDocType(null), 'OTRO');
});
