// backend/controllers/auth.controller.js
const { body, validationResult } = require('express-validator');
const authSvc = require('../services/auth.service');
const paySvc = require('../services/payment.service');
const userSvc = require('../services/user.service');
const { pool } = require('../config/db');
const { setRefreshCookie, clearRefreshCookie } = require('../utils/cookies');
const { createOriginChecker } = require('../middlewares/cors');
const logger = require('../utils/logger');

const loginValidators = [
  body('email').isEmail().normalizeEmail().withMessage('Email inválido'),
  body('password').isString().isLength({ min: 8, max: 200 })
    .withMessage('Contraseña inválida'),
  body('totp').optional({ values: 'falsy' }).isString().trim()
    .isLength({ min: 6, max: 6 }).withMessage('Código 2FA inválido')
];

const TOKEN_RE = /^[a-f0-9]{64}$/i;

function issueRefreshCookie(res, user) {
  try {
    const refreshToken = authSvc.signRefreshToken(user);
    setRefreshCookie(res, refreshToken);
    return true;
  } catch (err) {
    logger.warn({ err: err.message }, 'No se pudo emitir refresh token');
    return false;
  }
}

async function login(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }

    const { email, password, totp } = req.body;
    const user = await authSvc.login(email, password);
    if (!user) {
      // Mensaje genérico: no revelar si el email existe.
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    if (user.totp_enabled) {
      if (!totp) {
        return res.status(401).json({
          error: 'Código 2FA requerido',
          code: 'TOTP_REQUIRED'
        });
      }
      const [rows] = await pool.execute(
        `SELECT totp_secret FROM users WHERE id = ?`, [user.id]
      );
      const ok = rows.length && authSvc.verifyTOTP(rows[0].totp_secret, totp);
      if (!ok) {
        return res.status(401).json({ error: 'Código 2FA inválido' });
      }
    }

    const accessToken = authSvc.signAccessToken(user);
    issueRefreshCookie(res, user);

    const profile = await userSvc.getProfile(user.id);

    logger.info({ userId: user.id, role: user.role }, 'Login OK');

    return res.json({
      success: true,
      token_type: 'Bearer',
      access_token: accessToken,
      user: profile
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Renueva el access token usando la cookie HttpOnly de refresh.
 * Rota el refresh token en cada uso (detección de reutilización básica).
 */
async function refresh(req, res, next) {
  try {
    const checker = createOriginChecker();
    if (req.headers.origin && !checker.isAllowed(req.headers.origin)) {
      return res.status(403).json({ error: 'Origen no permitido' });
    }

    const token = req.cookies?.refresh_token || req.body?.refresh_token;
    if (!token) {
      return res.status(401).json({ error: 'Sesión no encontrada', code: 'NO_REFRESH' });
    }

    let payload;
    try {
      payload = authSvc.verifyRefreshToken(token);
    } catch {
      clearRefreshCookie(res);
      return res.status(401).json({ error: 'Sesión expirada', code: 'TOKEN_EXPIRED' });
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      clearRefreshCookie(res);
      return res.status(401).json({ error: 'Token inválido', code: 'TOKEN_INVALID' });
    }

    const [rows] = await pool.execute(
      `SELECT id, email, role, is_active, totp_enabled, token_version
         FROM users WHERE id = ? LIMIT 1`,
      [payload.sub]
    );

    if (!rows.length || !rows[0].is_active) {
      clearRefreshCookie(res);
      return res.status(401).json({ error: 'Usuario inactivo', code: 'USER_INACTIVE' });
    }

    const user = rows[0];
    if (Number(payload.ver || 0) !== Number(user.token_version || 0)) {
      clearRefreshCookie(res);
      return res.status(401).json({ error: 'Sesión revocada', code: 'SESSION_REVOKED' });
    }

    const accessToken = authSvc.signAccessToken(user);
    issueRefreshCookie(res, user);

    return res.json({
      success: true,
      token_type: 'Bearer',
      access_token: accessToken,
      user: await userSvc.getProfile(user.id)
    });
  } catch (err) {
    return next(err);
  }
}

function logout(_req, res) {
  clearRefreshCookie(res);
  return res.json({ success: true });
}

async function me(req, res, next) {
  try {
    const profile = await userSvc.getProfile(req.user.id);
    return res.json({ user: profile });
  } catch (err) {
    return next(err);
  }
}

async function setupTOTPHandler(req, res, next) {
  try {
    const result = await authSvc.setupTOTP(req.user.id, req.user.email);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

async function enableTOTPHandler(req, res, next) {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Token requerido' });
    const result = await authSvc.enableTOTP(req.user.id, String(token).trim());
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

async function disableTOTPHandler(req, res, next) {
  try {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Contraseña requerida' });

    const bcrypt = require('bcrypt');
    const [rows] = await pool.execute(
      `SELECT password_hash FROM users WHERE id = ?`, [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Usuario no encontrado' });

    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: 'Contraseña incorrecta' });

    await pool.execute(
      `UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?`,
      [req.user.id]
    );
    await authSvc.revokeSessions(req.user.id);
    clearRefreshCookie(res);

    return res.json({ disabled: true, sessions_revoked: true });
  } catch (err) {
    return next(err);
  }
}

async function verifyActivationToken(req, res, next) {
  try {
    const token = String(req.params.token || '').trim();
    if (!TOKEN_RE.test(token)) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }

    const [rows] = await pool.execute(
      `SELECT id, email, full_name, activation_expires_at
         FROM users
        WHERE activation_token = ?
          AND activation_expires_at > UTC_TIMESTAMP()
        LIMIT 1`,
      [token]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }

    return res.json({
      success: true,
      user: {
        id: rows[0].id,
        email: rows[0].email,
        full_name: rows[0].full_name
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function activateAccount(req, res, next) {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ error: 'Token y contraseña requeridos' });
    }
    if (!TOKEN_RE.test(String(token).trim())) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
      return res.status(400).json({
        error: 'La contraseña debe tener al menos 10 caracteres'
      });
    }

    const [rows] = await pool.execute(
      `SELECT id, email FROM users
        WHERE activation_token = ?
          AND activation_expires_at > UTC_TIMESTAMP()
        LIMIT 1`,
      [String(token).trim()]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }

    const hash = await authSvc.hashPassword(password);
    await pool.execute(
      `UPDATE users
          SET password_hash = ?,
              password_set_at = UTC_TIMESTAMP(),
              token_version = token_version + 1
        WHERE id = ?`,
      [hash, rows[0].id]
    );

    logger.info(
      { userId: rows[0].id },
      'Cuenta activada (pendiente aprobación de pago)'
    );

    return res.json({
      success: true,
      message: 'Contraseña establecida. Tu cuenta se activará cuando se apruebe el pago.',
      user_id: rows[0].id,
      email: rows[0].email
    });
  } catch (err) {
    return next(err);
  }
}

async function getPendingPayment(req, res, next) {
  try {
    const token = String(req.params.token || '').trim();
    if (!TOKEN_RE.test(token)) {
      return res.status(404).json({ error: 'Token inválido' });
    }

    const [userRows] = await pool.execute(
      `SELECT id FROM users
        WHERE activation_token = ?
          AND activation_expires_at > UTC_TIMESTAMP()
        LIMIT 1`,
      [token]
    );
    if (!userRows.length) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }

    const [orders] = await pool.execute(
      `SELECT po.id, po.concept, po.method, po.amount_usd, po.amount_bs,
              po.payment_instructions, po.status, po.expires_at,
              c.case_code
         FROM payment_orders po
         LEFT JOIN cases c ON c.id = po.case_id
        WHERE po.user_id = ?
          AND po.is_opening_fee = 1
          AND po.status = 'PENDIENTE'
        ORDER BY po.created_at DESC
        LIMIT 1`,
      [userRows[0].id]
    );

    if (!orders.length) {
      return res.status(404).json({ error: 'No hay pago pendiente' });
    }

    const order = orders[0];
    let instructions = order.payment_instructions;
    if (typeof instructions === 'string') {
      try {
        instructions = JSON.parse(instructions);
      } catch {
        instructions = null;
      }
    }

    return res.json({ success: true, order: { ...order, payment_instructions: instructions } });
  } catch (err) {
    return next(err);
  }
}

/**
 * Reportar pago de apertura desde /activate.html (sin sesión).
 * multipart: token, reference, paid_at, [binance_pay_id], [proof]
 */
async function reportActivationPayment(req, res, next) {
  try {
    const { token, reference } = req.body;
    if (!token || !reference) {
      return res.status(400).json({ error: 'Token y referencia requeridos' });
    }

    const proof = req.file
      ? {
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype
        }
      : null;

    const result = await paySvc.reportActivationPayment({
      token,
      reference,
      paidAt: req.body.paid_at,
      proof
    });

    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  login,
  refresh,
  logout,
  me,
  setupTOTPHandler,
  enableTOTPHandler,
  disableTOTPHandler,
  verifyActivationToken,
  activateAccount,
  getPendingPayment,
  reportActivationPayment,
  loginValidators
};
