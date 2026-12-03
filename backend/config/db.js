// backend/config/db.js
const mysql = require('mysql2/promise');
const fs = require('fs');
const logger = require('../utils/logger');

function buildSslConfig() {
  if (String(process.env.DB_SSL).toLowerCase() !== 'true') return undefined;

  // Si se provee una CA (PEM o base64) se valida el certificado del servidor.
  const caRaw = process.env.DB_SSL_CA;
  if (caRaw) {
    try {
      const pem = caRaw.includes('BEGIN CERTIFICATE')
        ? caRaw.replace(/\\n/g, '\n')
        : fs.readFileSync(caRaw, 'utf8');
      return { ca: pem, rejectUnauthorized: true };
    } catch (err) {
      logger.warn({ err: err.message }, 'No se pudo cargar DB_SSL_CA; se continúa sin verificación de CA');
    }
  }

  // Compatibilidad con el MySQL gestionado actual.
  return { rejectUnauthorized: false };
}

const pool = mysql.createPool({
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
  ssl: buildSslConfig(),
  namedPlaceholders: true
});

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
