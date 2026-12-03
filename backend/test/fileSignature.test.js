// backend/test/fileSignature.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  detectMime,
  assertRealFileType
} = require('../utils/fileSignature');

function buf(bytes) {
  const b = Buffer.alloc(32);
  Buffer.from(bytes).copy(b, 0);
  return b;
}

const PNG = buf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = buf([0xff, 0xd8, 0xff, 0xe0]);
const PDF = Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n');
const GIF = Buffer.from('GIF89a' + '\0'.repeat(20));
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from('WEBP'),
  Buffer.alloc(16)
]);

test('detecta PNG, JPEG, PDF, GIF y WEBP', () => {
  assert.equal(detectMime(PNG), 'image/png');
  assert.equal(detectMime(JPEG), 'image/jpeg');
  assert.equal(detectMime(PDF), 'application/pdf');
  assert.equal(detectMime(GIF), 'image/gif');
  assert.equal(detectMime(WEBP), 'image/webp');
});

test('rechaza HTML/SVG disfrazados', () => {
  assert.equal(detectMime(Buffer.from('<html><script>alert(1)</script>')), null);
  assert.equal(detectMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectMime(Buffer.alloc(0)), null);
});

test('assertRealFileType acepta coincidencia y rechaza spoofing', () => {
  assert.equal(
    assertRealFileType({ buffer: PNG, mimetype: 'image/png' }),
    'image/png'
  );

  assert.throws(
    () => assertRealFileType({ buffer: PNG, mimetype: 'application/pdf' }),
    (err) => err.status === 415 && err.code === 'MIME_MISMATCH'
  );

  assert.throws(
    () => assertRealFileType({ buffer: Buffer.from('<html>'), mimetype: 'image/png' }),
    (err) => err.status === 415
  );
});
