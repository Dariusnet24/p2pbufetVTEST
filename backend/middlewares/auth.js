// backend/middlewares/auth.js
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const logger = require('../utils/logger');

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Token requerido' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);

    const [rows] = await pool.execute(
      `SELECT id, email, role, is_active, totp_enabled
         FROM users WHERE id = ? LIMIT 1`,
      [payload.sub]
    );
    if (!rows.length || !rows[0].is_active) {
      return res.status(401).json({ error: 'Usuario inválido o inactivo' });
    }

    req.user = {
      id: rows[0].id,
      email: rows[0].email,
      role: rows[0].role,
      totpEnabled: !!rows[0].totp_enabled
    };
    next();
  } catch (err) {
    logger.warn({ err: err.message }, 'auth failed');
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

module.exports = { auth };