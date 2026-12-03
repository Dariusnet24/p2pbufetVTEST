// backend/config/db.js
const mysql = require('mysql2/promise');
const logger = require('../utils/logger');

const sslConfig = process.env.DB_SSL === 'true'
  ? { rejectUnauthorized: false }
  : undefined;

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_MAX || 10),
  queueLimit: 0,
  charset: 'utf8mb4_unicode_ci',
  timezone: 'Z',
  ssl: sslConfig,
  namedPlaceholders: true
});

// 🔥 No usamos await aquí para no bloquear el arranque del servidor
pool.getConnection()
  .then(conn => {
    logger.info('✅ MySQL conectado exitosamente');
    conn.release();
  })
  .catch(err => {
    logger.error({ err: err.message }, '❌ Error conectando a MySQL (El servidor seguirá funcionando, pero las consultas fallarán)');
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
