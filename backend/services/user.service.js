// backend/services/user.service.js
const { pool } = require('../config/db');
const { imgbbClient, IMGBB_API_KEY } = require('../config/imgbb');
const FormData = require('form-data');
const logger = require('../utils/logger');

/**
 * Obtiene el perfil completo de un usuario.
 */
async function getProfile(userId) {
  const [rows] = await pool.execute(
    `SELECT id, email, full_name, phone, document_id, birth_date,
            avatar_url, role, is_active, totp_enabled, created_at,
            last_login_at
       FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  if (!rows.length) {
    throw Object.assign(new Error('Usuario no encontrado'), { status: 404 });
  }
  return rows[0];
}

/**
 * Actualiza el perfil (campos permitidos).
 */
async function updateProfile(userId, { full_name, phone, document_id, birth_date }) {
  const updates = [];
  const params = [];

  if (full_name !== undefined) {
    if (full_name.length < 3 || full_name.length > 150) {
      throw Object.assign(new Error('Nombre inválido'), { status: 400 });
    }
    updates.push('full_name = ?');
    params.push(full_name.trim());
  }
  if (phone !== undefined) {
    updates.push('phone = ?');
    params.push(phone ? phone.trim() : null);
  }
  if (document_id !== undefined) {
    updates.push('document_id = ?');
    params.push(document_id ? document_id.trim() : null);
  }
  if (birth_date !== undefined) {
    updates.push('birth_date = ?');
    params.push(birth_date || null);
  }

  if (!updates.length) {
    throw Object.assign(new Error('Nada que actualizar'), { status: 400 });
  }

  params.push(userId);
  await pool.execute(
    `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
    params
  );

  return getProfile(userId);
}

/**
 * Sube una foto de perfil a ImgBB y la guarda en el usuario.
 */
async function updateAvatar(userId, buffer, mimeType, originalName) {
  if (!IMGBB_API_KEY) {
    throw Object.assign(new Error('Servicio de imágenes no configurado'),
      { status: 503 });
  }

  const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
  if (!ALLOWED.includes(mimeType)) {
    throw Object.assign(new Error('Formato no permitido'), { status: 415 });
  }
  if (buffer.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error('La imagen supera 5MB'), { status: 413 });
  }

  // Obtener avatar actual para borrarlo después
  const [current] = await pool.execute(
    `SELECT avatar_delete_url FROM users WHERE id = ?`, [userId]
  );

  const form = new FormData();
  form.append('key', IMGBB_API_KEY);
  form.append('image', buffer.toString('base64'));
  form.append('name', `avatar_${userId}_${Date.now()}`);

  const resp = await imgbbClient.post('', form, {
    headers: form.getHeaders()
  });

  if (!resp.data?.success) {
    throw Object.assign(new Error('Error subiendo avatar'),
      { status: 502 });
  }

  const data = resp.data.data;

  await pool.execute(
    `UPDATE users
        SET avatar_url = ?, avatar_delete_url = ?
      WHERE id = ?`,
    [data.url, data.delete_url, userId]
  );

  // Borrar el avatar anterior en ImgBB (best-effort)
  if (current[0]?.avatar_delete_url) {
    imgbbClient.get(current[0].avatar_delete_url).catch(() => {});
  }

  return { avatar_url: data.url, thumb_url: data.thumb?.url || data.url };
}

/**
 * Elimina el avatar actual.
 */
async function deleteAvatar(userId) {
  const [rows] = await pool.execute(
    `SELECT avatar_delete_url FROM users WHERE id = ?`, [userId]
  );
  if (rows[0]?.avatar_delete_url) {
    imgbbClient.get(rows[0].avatar_delete_url).catch(() => {});
  }
  await pool.execute(
    `UPDATE users SET avatar_url = NULL, avatar_delete_url = NULL WHERE id = ?`,
    [userId]
  );
  return { deleted: true };
}

/**
 * Cambia la contraseña del usuario.
 */
async function changePassword(userId, { currentPassword, newPassword }) {
  const bcrypt = require('bcrypt');

  if (!currentPassword || !newPassword) {
    throw Object.assign(new Error('Contraseñas requeridas'), { status: 400 });
  }
  if (newPassword.length < 10) {
    throw Object.assign(new Error('La nueva contraseña debe tener al menos 10 caracteres'),
      { status: 400 });
  }

  const [rows] = await pool.execute(
    `SELECT password_hash FROM users WHERE id = ?`, [userId]
  );
  if (!rows.length) {
    throw Object.assign(new Error('Usuario no encontrado'), { status: 404 });
  }

  const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
  if (!ok) {
    throw Object.assign(new Error('Contraseña actual incorrecta'), { status: 401 });
  }

  const newHash = await bcrypt.hash(newPassword, 12);
  await pool.execute(
    `UPDATE users SET password_hash = ? WHERE id = ?`,
    [newHash, userId]
  );

  logger.info({ userId }, 'Contraseña cambiada');
  return { success: true };
}

module.exports = {
  getProfile, updateProfile, updateAvatar, deleteAvatar, changePassword
};
