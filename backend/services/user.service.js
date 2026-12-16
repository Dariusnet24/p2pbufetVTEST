// backend/services/user.service.js
// Perfil de usuario + avatar almacenado en el storage propio (sin ImgBB).

const { pool } = require('../config/db');
const storage = require('./storage');
const authSvc = require('./auth.service');
const { signMediaUrl } = require('../utils/signedUrl');
const { cleanText } = require('../utils/sanitize');
const { toMysqlDate } = require('../utils/datetime');
const logger = require('../utils/logger');

const PUBLIC_FIELDS = [
  'id', 'email', 'full_name', 'phone', 'document_id', 'birth_date',
  'role', 'is_active', 'totp_enabled', 'created_at', 'last_login_at',
  'plan_code', 'kyc_status', 'lawyer_public_id', 'specialties', 'firm_name',
  'corporate_email', 'membership_expires_at', 'preferred_lawyer_id'
];

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Convierte una fila de users en objeto seguro para el frontend.
 * No expone hash, secretos TOTP ni claves de almacenamiento.
 */
function serializeUser(row) {
  if (!row) return null;

  const out = {};
  for (const field of PUBLIC_FIELDS) out[field] = row[field];

  // Solo se sirven avatares del almacenamiento propio mediante URL firmada.
  out.avatar_url = row.avatar_storage_key
    ? signMediaUrl('avatar', row.id).url
    : null;

  return out;
}

async function getProfile(userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  if (!rows.length) throw httpError(404, 'Usuario no encontrado');
  return serializeUser(rows[0]);
}

/**
 * Actualiza el perfil con campos permitidos y validados.
 */
async function updateProfile(userId, payload = {}) {
  const updates = [];
  const params = [];

  if (payload.full_name !== undefined) {
    const fullName = cleanText(payload.full_name, 150);
    if (fullName.length < 3) throw httpError(400, 'Nombre inválido');
    updates.push('full_name = ?');
    params.push(fullName);
  }

  if (payload.phone !== undefined) {
    const phone = cleanText(payload.phone, 30).replace(/[^\d+\s()-]/g, '');
    if (phone && !/^\+?[\d\s()-]{7,25}$/.test(phone)) {
      throw httpError(400, 'Teléfono inválido');
    }
    updates.push('phone = ?');
    params.push(phone || null);
  }

  if (payload.document_id !== undefined) {
    const doc = cleanText(payload.document_id, 40).replace(/[^\w-]/g, '');
    if (doc && !/^[VEJPGvejpg]-?\d{6,9}$/.test(doc)) {
      throw httpError(400, 'Cédula/RIF inválido');
    }
    updates.push('document_id = ?');
    params.push(doc || null);
  }

  if (payload.birth_date !== undefined) {
    updates.push('birth_date = ?');
    params.push(toMysqlDate(payload.birth_date));
  }

  if (!updates.length) throw httpError(400, 'Nada que actualizar');

  params.push(userId);
  await pool.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

  return getProfile(userId);
}

/**
 * Reemplaza el avatar. Solo imágenes raster (sin SVG).
 */
async function updateAvatar(userId, buffer, mimeType) {
  const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
  if (!ALLOWED.includes(mimeType)) {
    throw Object.assign(new Error('Formato no permitido (JPG, PNG o WEBP)'), {
      status: 415
    });
  }
  if (!buffer || buffer.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error('La imagen supera 5MB'), { status: 413 });
  }

  const [current] = await pool.execute(
    `SELECT avatar_storage_key FROM users WHERE id = ?`,
    [userId]
  );

  const saved = await storage.save({ buffer, mimeType, kind: 'avatars' });

  try {
    await pool.execute(
      `UPDATE users SET avatar_storage_key = ?, avatar_url = NULL WHERE id = ?`,
      [saved.key, userId]
    );
  } catch (err) {
    await storage.remove(saved.key);
    throw err;
  }

  if (current[0]?.avatar_storage_key) {
    await storage.remove(current[0].avatar_storage_key);
  }

  logger.info({ userId }, 'Avatar actualizado');

  return {
    avatar_url: signMediaUrl('avatar', userId).url,
    thumb_url: signMediaUrl('avatar', userId).url
  };
}

async function deleteAvatar(userId) {
  const [rows] = await pool.execute(
    `SELECT avatar_storage_key FROM users WHERE id = ?`,
    [userId]
  );

  await pool.execute(
    `UPDATE users SET avatar_storage_key = NULL, avatar_url = NULL WHERE id = ?`,
    [userId]
  );

  if (rows[0]?.avatar_storage_key) {
    await storage.remove(rows[0].avatar_storage_key);
  }

  return { deleted: true };
}

async function changePassword(userId, { currentPassword, newPassword }) {
  const bcrypt = require('bcrypt');

  if (!currentPassword || !newPassword) {
    throw httpError(400, 'Contraseñas requeridas');
  }
  if (newPassword.length < 10 || newPassword.length > 200) {
    throw httpError(400, 'La nueva contraseña debe tener al menos 10 caracteres');
  }

  const [rows] = await pool.execute(
    `SELECT password_hash FROM users WHERE id = ?`, [userId]
  );
  if (!rows.length) throw httpError(404, 'Usuario no encontrado');

  const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
  if (!ok) throw httpError(401, 'Contraseña actual incorrecta');

  const newHash = await authSvc.hashPassword(newPassword);
  await pool.execute(
    `UPDATE users SET password_hash = ? WHERE id = ?`,
    [newHash, userId]
  );

  // Invalida tokens emitidos antes del cambio de contraseña.
  await authSvc.revokeSessions(userId);

  logger.info({ userId }, 'Contraseña cambiada');
  return { success: true, sessions_revoked: true };
}

module.exports = {
  serializeUser,
  getProfile,
  updateProfile,
  updateAvatar,
  deleteAvatar,
  changePassword,
  httpError
};
