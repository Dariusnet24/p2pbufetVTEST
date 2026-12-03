// backend/utils/crypto.js
const crypto = require('crypto');
const logger = require('./logger');

const KEY_HEX = process.env.APP_ENCRYPTION_KEY;
let KEY = null;

if (!KEY_HEX || KEY_HEX.length !== 64) {
  logger.warn(
    '⚠️  APP_ENCRYPTION_KEY no definida o mal formada. ' +
    'Los settings cifrados no funcionarán hasta que se configure.'
  );
} else {
  KEY = Buffer.from(KEY_HEX, 'hex');
}

function ensureKey() {
  if (!KEY) {
    throw Object.assign(
      new Error('Servicio de cifrado no configurado'),
      { status: 503 }
    );
  }
}

function encryptJSON(obj) {
  ensureKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decryptJSON(b64) {
  ensureKey();
  const buf = Buffer.from(b64, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

module.exports = { encryptJSON, decryptJSON };
