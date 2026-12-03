// backend/test/cors.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeOrigin,
  parseAllowedOrigins,
  createOriginChecker
} = require('../middlewares/cors');

test('normaliza orígenes (minúsculas, sin slash final, sin path)', () => {
  assert.equal(normalizeOrigin('https://WWW.GDLEGALCORP.COM/'), 'https://www.gdlegalcorp.com');
  assert.equal(normalizeOrigin('https://foo.com/path?x=1'), 'https://foo.com');
  assert.equal(normalizeOrigin('javascript:alert(1)'), '');
  assert.equal(normalizeOrigin(''), '');
});

test('siempre permite el dominio del bufete y el frontend de Railway', () => {
  const { isAllowed } = createOriginChecker('');
  assert.equal(isAllowed('https://www.gdlegalcorp.com'), true);
  assert.equal(isAllowed('https://gdlegalcorp.com'), true);
  assert.equal(isAllowed('https://frontend-production-c295.up.railway.app'), true);
  assert.equal(isAllowed('http://localhost:5173'), true);
  assert.equal(isAllowed('https://evil.example.com'), false);
  assert.equal(isAllowed(undefined), true); // curl/SSR
});

test('ALLOWED_ORIGINS se suma a la allowlist base (no la reemplaza)', () => {
  const { isAllowed } = createOriginChecker('https://otro-dominio.com, https://www.gdlegalcorp.com/');
  assert.equal(isAllowed('https://otro-dominio.com'), true);
  assert.equal(isAllowed('https://www.gdlegalcorp.com'), true);
  assert.equal(isAllowed('https://evil.example.com'), false);
});

test('parseAllowedOrigins ignora valores inválidos', () => {
  const allowed = parseAllowedOrigins('no-es-url, javascript:alert(1), https://ok.com');
  assert.equal(allowed.has('https://ok.com'), true);
  assert.equal(allowed.has('no-es-url'), false);
});
