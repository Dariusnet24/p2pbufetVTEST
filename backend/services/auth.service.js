// backend/services/auth.service.js
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const { pool } = require('../config/db');

const JWT_ISSUER = process.env.JWT_ISSUER || 'bufete-cripto-api';
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || 'bufete-cripto-web';

function accessSecret() {
  if (!process.env.JWT_SECRET) {
    throw Object.assign(new Error('JWT_SECRET no configurado'), { status: 503 });
  }
  return process.env.JWT_SECRET;
}

function refreshSecret() {
  if (!process.env.REFRESH_TOKEN_SECRET) {
    throw Object.assign(
      new Error('REFRESH_TOKEN_SECRET no configurado'),
      { status: 503 }
    );
  }
  return process.env.REFRESH_TOKEN_SECRET;
}

async function hashPassword(plain) {
  const rounds = Number(process.env.BCRYPT_ROUNDS || 12);
  return bcrypt.hash(plain, rounds);
}

async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      type: 'access',
      ver: Number(user.token_version || 0)
    },
    accessSecret(),
    {
      algorithm: 'HS256',
      expiresIn: process.env.JWT_EXPIRES_IN || '8h',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      type: 'refresh',
      ver: Number(user.token_version || 0)
    },
    refreshSecret(),
    {
      algorithm: 'HS256',
      expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '30d',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, accessSecret(), {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE
  });
}

function verifyRefreshToken(token) {
  return jwt.verify(token, refreshSecret(), {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE
  });
}

async function login(email, password) {
  const [rows] = await pool.execute(
    `SELECT id, email, password_hash, role, is_active, totp_enabled, token_version
       FROM users WHERE email = ? LIMIT 1`,
    [email]
  );
  if (!rows.length || !rows[0].is_active) return null;

  const ok = await verifyPassword(password, rows[0].password_hash);
  if (!ok) return null;

  await pool.execute(
    `UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?`,
    [rows[0].id]
  );

  // Limpia el enlace de activación una vez que la cuenta ya puede iniciar sesión.
  await pool.execute(
    `UPDATE users
        SET activation_token = NULL, activation_expires_at = NULL
      WHERE id = ? AND activation_token IS NOT NULL AND password_set_at IS NOT NULL`,
    [rows[0].id]
  );

  return rows[0];
}

// === TOTP (2FA) ===
async function setupTOTP(userId, email) {
  const secret = speakeasy.generateSecret({
    name: `BufeteCripto (${email})`,
    issuer: 'Bufete Legal Cripto'
  });

  await pool.execute(
    `UPDATE users SET totp_secret = ? WHERE id = ?`,
    [secret.base32, userId]
  );

  const qr = await QRCode.toDataURL(secret.otpauth_url);
  return { base32: secret.base32, qr };
}

async function enableTOTP(userId, token) {
  const [rows] = await pool.execute(
    `SELECT totp_secret FROM users WHERE id = ?`, [userId]
  );
  if (!rows.length || !rows[0].totp_secret) {
    throw Object.assign(new Error('TOTP no iniciado'), { status: 400 });
  }

  const verified = speakeasy.totp.verify({
    secret: rows[0].totp_secret,
    encoding: 'base32',
    token,
    window: 1
  });
  if (!verified) {
    throw Object.assign(new Error('Código inválido'), { status: 400 });
  }

  await pool.execute(
    `UPDATE users SET totp_enabled = 1 WHERE id = ?`, [userId]
  );
  return { enabled: true };
}

function verifyTOTP(secret, token) {
  return speakeasy.totp.verify({
    secret, encoding: 'base32', token, window: 1
  });
}

async function revokeSessions(userId) {
  await pool.execute(
    `UPDATE users SET token_version = token_version + 1 WHERE id = ?`,
    [userId]
  );
}

module.exports = {
  JWT_ISSUER,
  JWT_AUDIENCE,
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  login,
  setupTOTP,
  enableTOTP,
  verifyTOTP,
  revokeSessions
};
