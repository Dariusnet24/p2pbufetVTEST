// backend/services/storage/index.js
// Fachada única de almacenamiento. El resto de la app NO conoce rutas ni
// proveedores: solo llama save/open/read/remove con una "key" opaca.

const crypto = require('crypto');
const { DRIVER, isS3Configured } = require('../../config/storage');
const { extensionForMime } = require('../../utils/fileSignature');
const logger = require('../../utils/logger');

const SAFE_KINDS = new Set(['documents', 'avatars', 'receipts', 'intake', 'kyc']);
const KEY_RE = /^(documents|avatars|receipts|intake|kyc)\/\d{4}\/\d{2}\/[0-9a-f-]{36}(\.[a-z0-9]{2,5})?$/;

let driver = null;

function getDriver() {
  if (driver) return driver;

  if (DRIVER === 's3') {
    if (!isS3Configured()) {
      throw Object.assign(
        new Error('STORAGE_DRIVER=s3 pero faltan variables S3_*'),
        { status: 503 }
      );
    }
    driver = require('./s3.driver');
  } else if (DRIVER === 'local') {
    driver = require('./local.driver');
  } else {
    throw Object.assign(
      new Error(`STORAGE_DRIVER no soportado: ${DRIVER}`),
      { status: 503 }
    );
  }

  logger.info({ driver: driver.name }, 'Storage driver inicializado');
  return driver;
}

function buildKey(kind, mimeType) {
  const safeKind = SAFE_KINDS.has(kind) ? kind : 'documents';
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const ext = extensionForMime(mimeType);
  return `${safeKind}/${y}/${m}/${crypto.randomUUID()}${ext ? `.${ext}` : ''}`;
}

function assertKey(key) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) {
    throw Object.assign(new Error('Clave de archivo inválida'), { status: 400 });
  }
}

/**
 * Guarda un buffer y devuelve metadatos opacos.
 * @param {{buffer: Buffer, mimeType: string, kind?: string}} input
 */
async function save({ buffer, mimeType, kind = 'documents' }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error('Archivo vacío'), { status: 400 });
  }

  const key = buildKey(kind, mimeType);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  const active = getDriver();
  await active.put(key, buffer, { contentType: mimeType });

  return {
    driver: active.name,
    key,
    size: buffer.length,
    sha256,
    mimeType
  };
}

async function open(key) {
  assertKey(key);
  return getDriver().get(key);
}

async function read(key) {
  assertKey(key);
  return getDriver().read(key);
}

async function remove(key) {
  if (!key) return { removed: false };
  assertKey(key);
  try {
    return await getDriver().remove(key);
  } catch (err) {
    logger.warn({ err: err.message, key }, 'No se pudo eliminar el archivo');
    return { removed: false };
  }
}

async function health() {
  return getDriver().health();
}

module.exports = { save, open, read, remove, health, buildKey, getDriver };
