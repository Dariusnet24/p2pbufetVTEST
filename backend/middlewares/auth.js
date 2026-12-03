// backend/middlewares/auth.js
// Autenticación Bearer con verificación de:
//  - firma/emisor/audiencia del access token (HS256)
//  - tipo de token (access, no refresh)
//  - usuario activo
//  - versión de sesión (token_version) para revocación global

const { pool } = require('../config/db');
const authSvc = require('../services/auth.service');
const logger = require('../utils/logger');

async function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: 'Token requerido', code: 'TOKEN_REQUIRED' });
  }

  let payload;
  try {
    payload = authSvc.verifyAccessToken(token);
  } catch (err) {
    logger.warn({ err: err.message, ip: req.ip, path: req.originalUrl }, 'auth failed');
    const expired = err.name === 'TokenExpiredError';
    return res.status(401).json({
      error: expired ? 'Sesión expirada' : 'Token inválido',
      code: expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID'
    });
  }

  if (payload.type !== 'access' || !payload.sub) {
    return res.status(401).json({ error: 'Token inválido', code: 'TOKEN_INVALID' });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT id, email, role, is_active, totp_enabled, token_version
         FROM users WHERE id = ? LIMIT 1`,
      [payload.sub]
    );

    if (!rows.length || !rows[0].is_active) {
      return res.status(401).json({
        error: 'Usuario inválido o inactivo',
        code: 'USER_INACTIVE'
      });
    }

    const user = rows[0];
    if (Number(payload.ver || 0) !== Number(user.token_version || 0)) {
      return res.status(401).json({
        error: 'Sesión revocada. Inicia sesión de nuevo.',
        code: 'SESSION_REVOKED'
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      totpEnabled: Boolean(user.totp_enabled),
      tokenVersion: Number(user.token_version || 0)
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { auth };
