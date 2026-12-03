// backend/services/auth.service.js
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const { pool } = require('../config/db');

async function hashPassword(plain) {
  const rounds = Number(process.env.BCRYPT_ROUNDS || 12);
  return bcrypt.hash(plain, rounds);
}

async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { sub: user.id, type: 'refresh' },
    process.env.REFRESH_TOKEN_SECRET,
    { expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '30d' }
  );
}

async function login(email, password) {
  const [rows] = await pool.execute(
    `SELECT id, email, password_hash, role, is_active, totp_enabled
       FROM users WHERE email = ? LIMIT 1`,
    [email]
  );
  if (!rows.length || !rows[0].is_active) return null;

  const ok = await verifyPassword(password, rows[0].password_hash);
  if (!ok) return null;

  await pool.execute(
    `UPDATE users SET last_login_at = NOW() WHERE id = ?`,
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

  // Guardamos temporalmente el secret (aún no activo)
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
  if (!verified) throw Object.assign(new Error('Código inválido'),
    { status: 400 });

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

module.exports = {
  hashPassword, verifyPassword,
  signAccessToken, signRefreshToken,
  login,
  setupTOTP, enableTOTP, verifyTOTP
};