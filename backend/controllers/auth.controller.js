// backend/controllers/auth.controller.js
const { body, validationResult } = require('express-validator');
const auth = require('../services/auth.service');
const { pool } = require('../config/db');
const logger = require('../utils/logger');

const loginValidators = [
  body('email').isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 8, max: 200 })
];

async function login(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password, totp } = req.body;
    const user = await auth.login(email, password);
    if (!user) {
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
      const ok = auth.verifyTOTP(rows[0].totp_secret, totp);
      if (!ok) {
        return res.status(401).json({ error: 'Código 2FA inválido' });
      }
    }

    const accessToken = auth.signAccessToken(user);
    const refreshToken = auth.signRefreshToken(user);

    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 30 * 24 * 3600 * 1000
    });

    // Obtener perfil completo para devolver al frontend
    const [profiles] = await pool.execute(
      `SELECT id, email, full_name, phone, document_id, birth_date,
              avatar_url, role, totp_enabled
         FROM users WHERE id = ? LIMIT 1`,
      [user.id]
    );

    logger.info({ userId: user.id, role: user.role }, 'Login OK');

    res.json({
      success: true,
      access_token: accessToken,
      user: profiles[0]
    });
  } catch (err) { next(err); }
}

async function me(req, res) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, email, full_name, phone, document_id, birth_date,
              avatar_url, role, totp_enabled
         FROM users WHERE id = ? LIMIT 1`,
      [req.user.id]
    );
    res.json({ user: rows[0] || req.user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function setupTOTPHandler(req, res, next) {
  try {
    const result = await auth.setupTOTP(req.user.id, req.user.email);
    res.json(result);
  } catch (err) { next(err); }
}

async function enableTOTPHandler(req, res, next) {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Token requerido' });
    const result = await auth.enableTOTP(req.user.id, token);
    res.json(result);
  } catch (err) { next(err); }
}

async function disableTOTPHandler(req, res, next) {
  try {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Contraseña requerida' });

    const bcrypt = require('bcrypt');
    const [rows] = await pool.execute(
      `SELECT password_hash FROM users WHERE id = ?`, [req.user.id]
    );
    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: 'Contraseña incorrecta' });

    await pool.execute(
      `UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?`,
      [req.user.id]
    );
    res.json({ disabled: true });
  } catch (err) { next(err); }
}

async function verifyActivationToken(req, res, next) {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: 'Token requerido' });

    const [rows] = await pool.execute(
      `SELECT id, email, full_name, activation_expires_at
         FROM users
        WHERE activation_token = ?
          AND activation_expires_at > NOW()
        LIMIT 1`,
      [token]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }

    res.json({
      success: true,
      user: {
        id: rows[0].id,
        email: rows[0].email,
        full_name: rows[0].full_name
      }
    });
  } catch (err) { next(err); }
}

async function activateAccount(req, res, next) {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ error: 'Token y contraseña requeridos' });
    }
    if (password.length < 10) {
      return res.status(400).json({
        error: 'La contraseña debe tener al menos 10 caracteres'
      });
    }

    const [rows] = await pool.execute(
      `SELECT id, email FROM users
        WHERE activation_token = ?
          AND activation_expires_at > NOW()
        LIMIT 1`,
      [token]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Token inválido o expirado' });
    }

    const hash = await auth.hashPassword(password);
    await pool.execute(
      `UPDATE users
          SET password_hash = ?,
              activation_token = NULL,
              activation_expires_at = NULL
        WHERE id = ?`,
      [hash, rows[0].id]
    );

    logger.info({ userId: rows[0].id }, 'Cuenta activada (pendiente aprobación de pago)');

    res.json({
      success: true,
      message: 'Contraseña establecida. Tu cuenta se activará cuando se apruebe el pago.',
      user_id: rows[0].id,
      email: rows[0].email
    });
  } catch (err) { next(err); }
}

async function getPendingPayment(req, res, next) {
  try {
    const { token } = req.params;
    const [userRows] = await pool.execute(
      `SELECT id FROM users WHERE activation_token = ? LIMIT 1`,
      [token]
    );
    if (!userRows.length) {
      return res.status(404).json({ error: 'Token inválido' });
    }

    const [orders] = await pool.execute(
      `SELECT po.*, c.case_code
         FROM payment_orders po
         LEFT JOIN cases c ON c.id = po.case_id
        WHERE po.user_id = ?
          AND po.is_opening_fee = 1
          AND po.status = 'PENDIENTE'
        ORDER BY po.created_at DESC LIMIT 1`,
      [userRows[0].id]
    );
    if (!orders.length) {
      return res.status(404).json({ error: 'No hay pago pendiente' });
    }
    res.json({ success: true, order: orders[0] });
  } catch (err) { next(err); }
}

async function reportActivationPayment(req, res, next) {
  try {
    const { token, reference } = req.body;
    if (!token || !reference) {
      return res.status(400).json({ error: 'Token y referencia requeridos' });
    }

    const [userRows] = await pool.execute(
      `SELECT id FROM users WHERE activation_token = ? LIMIT 1`, [token]
    );
    if (!userRows.length) {
      return res.status(404).json({ error: 'Token inválido' });
    }

    await pool.execute(
      `UPDATE payment_orders
          SET status = 'REPORTADO', reference = ?, reported_at = NOW()
        WHERE user_id = ?
          AND is_opening_fee = 1
          AND status = 'PENDIENTE'`,
      [reference, userRows[0].id]
    );

    res.json({ success: true, message: 'Pago reportado' });
  } catch (err) { next(err); }
}

module.exports = {
  login, me,
  setupTOTPHandler, enableTOTPHandler, disableTOTPHandler,
  verifyActivationToken, activateAccount,
  getPendingPayment, reportActivationPayment,
  loginValidators
};
