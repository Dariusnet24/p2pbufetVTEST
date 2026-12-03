// backend/test/sanitize.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanText,
  sanitizeFilename,
  sanitizeDeep
} = require('../utils/sanitize');

test('cleanText elimina HTML y limita longitud', () => {
  assert.equal(cleanText('<script>alert(1)</script>Hola'), 'alert(1)Hola');
  assert.equal(cleanText('<b>Texto</b> legal'), 'Texto legal');
  assert.equal(cleanText('  hola  '), 'hola');
  assert.equal(cleanText('x'.repeat(30), 10).length, 10);
  assert.equal(cleanText(null), '');
});

test('sanitizeFilename neutraliza rutas y caracteres raros', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFilename('C:\\evil\\x.pdf'), 'x.pdf');
  assert.equal(sanitizeFilename('mi archivo (1).pdf'), 'mi archivo (1).pdf');
  assert.ok(sanitizeFilename('a'.repeat(500)).length <= 200);
});

test('sanitizeDeep elimina claves peligrosas y strings con HTML', () => {
  const out = sanitizeDeep({
    bank: '<script>x</script>BDV',
    __proto__: 'x',
    'bad key!': 'y',
    nested: { phone: '0412', enabled: true }
  });
  assert.equal(out.bank, 'xBDV');
  assert.equal(out.nested.phone, '0412');
  assert.equal(out.nested.enabled, true);
  assert.equal(Object.prototype.hasOwnProperty.call(out, 'bad key!'), false);
});
