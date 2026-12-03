// backend/config/db.js
// Pool MySQL con tolerancia a servidores que dejan de soportar SSL.
//
// Contexto real: el MySQL gestionado puede responder
// "HANDSHAKE_NO_SSL_SUPPORT" aunque DB_SSL=true (por ejemplo, tras un
// mantenimiento o un proxy del proveedor). Antes eso tumbaba TODAS las
// consultas (login 500, health db:down). Ahora:
//   1. Si DB_SSL=true, se intenta SSL.
//   2. Si el servidor responde que no soporta SSL y DB_SSL_FALLBACK=true,
//      se usa una conexión sin cifrar y se registra una advertencia.
//   3. Si DB_SSL=false, nunca se intenta SSL.

const mysql = require('mysql2/promise');
const fs = require('fs');
const logger = require('../utils/logger');

function buildSslConfig() {
  if (String(process.env.DB_SSL).toLowerCase() !== 'true') return undefined;

  // Si se provee una CA (PEM o ruta) se valida el certificado del servidor.
  const caRaw = process.env.DB_SSL_CA;
  if (caRaw) {
    try {
      const pem = caRaw.includes('BEGIN CERTIFICATE')
        ? caRaw.replace(/\\n/g, '\n')
        : fs.readFileSync(caRaw, 'utf8');
      return { ca: pem, rejectUnauthorized: true };
    } catch (err) {
      logger.warn(
        { err: err.message },
        'No se pudo cargar DB_SSL_CA; se continúa sin verificación de CA'
      );
    }
  }

  return { rejectUnauthorized: false };
}

const baseConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: Math.max(2, Number(process.env.DB_POOL_MAX || 10)),
  queueLimit: 0,
  charset: 'utf8mb4_unicode_ci',
  timezone: 'Z',
  connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT_MS || 10_000),
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  namedPlaceholders: true,
  // MySQL 8 usa caching_sha2_password; en redes privadas sin TLS esto permite
  // obtener la clave pública del servidor (Railway interno).
  allowPublicKeyRetrieval: true
};

const sslConfig = buildSslConfig();
const allowFallback = String(process.env.DB_SSL_FALLBACK || 'true') === 'true';

const sslPool = sslConfig ? mysql.createPool({ ...baseConfig, ssl: sslConfig }) : null;
const plainPool = mysql.createPool(baseConfig);

let usingPlain = !sslPool;

function isNoSslSupport(err) {
  return Boolean(
    err &&
    (err.code === 'HANDSHAKE_NO_SSL_SUPPORT' ||
      /does not support secure connection/i.test(err.message || ''))
  );
}

async function getConnection() {
  if (usingPlain || !sslPool) {
    return plainPool.getConnection();
  }

  try {
    return await sslPool.getConnection();
  } catch (err) {
    if (isNoSslSupport(err) && allowFallback) {
      usingPlain = true;
      logger.warn(
        { err: err.message },
        '⚠️ MySQL no soporta SSL en este momento. Se usará conexión sin ' +
        'cifrar (DB_SSL_FALLBACK=true). Revisa DB_SSL/el proveedor de BD.'
      );
      return plainPool.getConnection();
    }
    throw err;
  }
}

async function execute(sql, params = []) {
  const conn = await getConnection();
  try {
    return await conn.execute(sql, params);
  } finally {
    conn.release();
  }
}

async function query(sql, params = []) {
  const conn = await getConnection();
  try {
    return await conn.query(sql, params);
  } finally {
    conn.release();
  }
}

async function end() {
  await Promise.allSettled([
    sslPool ? sslPool.end() : Promise.resolve(),
    plainPool.end()
  ]);
}

// Objeto compatible con `pool.execute`, `pool.query`, `pool.getConnection`.
const pool = { execute, query, getConnection, end };

// No bloquea el arranque: si la BD está caída el healthcheck lo reporta.
pool.getConnection()
  .then((conn) => {
    logger.info('✅ MySQL conectado exitosamente');
    conn.release();
  })
  .catch((err) => {
    logger.error(
      { err: err.message },
      '❌ Error conectando a MySQL (el servidor sigue arriba; las consultas fallarán)'
    );
  });

async function healthCheck() {
  try {
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    return true;
  } catch (err) {
    logger.error({ err: err.message }, '❌ MySQL no disponible en healthcheck');
    return false;
  }
}

module.exports = { pool, healthCheck };
