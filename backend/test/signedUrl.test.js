// backend/test/signedUrl.test.js
process.env.MEDIA_URL_SECRET = 'x'.repeat(48);

const test = require('node:test');
const assert = require('node:assert/strict');
const { signMediaUrl, verifyMediaSignature } = require('../utils/signedUrl');

function parse(url) {
  const u = new URL(url, 'https://example.test');
  return {
    exp: u.searchParams.get('exp'),
    sig: u.searchParams.get('sig')
  };
}

test('firma y verifica una URL de avatar', () => {
  const { url } = signMediaUrl('avatar', 42, 60);
  const { exp, sig } = parse(url);
  assert.equal(verifyMediaSignature('avatar', '42', exp, sig), true);
});

test('rechaza firma manipulada, otro id u otro tipo', () => {
  const { url } = signMediaUrl('avatar', 42, 60);
  const { exp, sig } = parse(url);
  assert.equal(verifyMediaSignature('avatar', '43', exp, sig), false);
  assert.equal(verifyMediaSignature('document', '42', exp, sig), false);
  assert.equal(verifyMediaSignature('avatar', '42', exp, sig.slice(0, -2) + 'aa'), false);
});

test('rechaza URL expirada', () => {
  const { url } = signMediaUrl('avatar', 7, 1);
  const { exp, sig } = parse(url);
  assert.equal(verifyMediaSignature('avatar', '7', String(Number(exp) - 10), sig), false);
});
