// backend/services/storage/local.driver.js
// Driver de almacenamiento en disco para Railway Volume.
// - Escribe de forma atómica (tmp + rename) para evitar archivos corruptos.
// - Resuelve rutas SIEMPRE dentro de STORAGE_DIR (anti path-traversal).
// - Permisos 0600 (solo el proceso puede leer).

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { STORAGE_DIR } = require('../../config/storage');

const KEY_RE = /^(documents|avatars|receipts|intake|kyc)\/\d{4}\/\d{2}\/[0-9a-f-]{36}(\.[a-z0-9]{2,5})?$/;

function assertKey(key) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) {
    const err = new Error('Clave de almacenamiento inválida');
    err.status = 400;
    throw err;
  }
}

function resolveKey(key) {
  assertKey(key);
  const full = path.resolve(STORAGE_DIR, key);
  const root = path.resolve(STORAGE_DIR);
  if (full !== root && !full.startsWith(root + path.sep)) {
    const err = new Error('Ruta de almacenamiento inválida');
    err.status = 400;
    throw err;
  }
  return full;
}

async function put(key, buffer) {
  const full = resolveKey(key);
  await fsp.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });

  const tmp = `${full}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(tmp, buffer, { mode: 0o600, flag: 'wx' });
    await fsp.rename(tmp, full);
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {});
    throw Object.assign(new Error('No se pudo guardar el archivo'), {
      status: 500,
      cause: err
    });
  }
  return { key, size: buffer.length };
}

async function get(key) {
  const full = resolveKey(key);
  let stat;
  try {
    stat = await fsp.stat(full);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw Object.assign(new Error('Archivo no encontrado'), { status: 404 });
    }
    throw err;
  }
  if (!stat.isFile()) {
    throw Object.assign(new Error('Archivo no encontrado'), { status: 404 });
  }
  return { stream: fs.createReadStream(full), size: stat.size };
}

async function read(key) {
  const full = resolveKey(key);
  try {
    return await fsp.readFile(full);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw Object.assign(new Error('Archivo no encontrado'), { status: 404 });
    }
    throw err;
  }
}

async function remove(key) {
  const full = resolveKey(key);
  try {
    await fsp.unlink(full);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return { removed: true };
}

async function health() {
  await fsp.mkdir(STORAGE_DIR, { recursive: true, mode: 0o700 });
  await fsp.access(STORAGE_DIR, fs.constants.W_OK);
  return { driver: 'local', root: STORAGE_DIR, ok: true };
}

module.exports = { name: 'local', put, get, read, remove, health, resolveKey };
