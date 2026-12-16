// backend/services/kyc.service.js
// Verificación KYC de clientes y abogados con archivos privados.
const storage = require('./storage');
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const platformSvc = require('./platform.service');

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function publicSubmission(row) {
  if (!row) return null;
  const docs = parseJson(row.document_keys, []);
  return {
    id: row.id,
    user_id: row.user_id,
    role: row.role,
    status: row.status,
    full_name: row.full_name,
    document_type: row.document_type,
    document_number: row.document_number,
    phone: row.phone,
    address: row.address,
    professional_data: parseJson(row.professional_data, null),
    notes: row.notes,
    review_note: row.review_note,
    submitted_at: row.submitted_at,
    reviewed_at: row.reviewed_at,
    reviewer_id: row.reviewer_id,
    documents_count: Array.isArray(docs) ? docs.length : 0,
    document_names: Array.isArray(docs) ? docs.map((d) => d.original_name || 'documento') : [],
    has_video: Boolean(row.video_key),
    has_photo: Boolean(row.photo_key),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function getSubmissionByUser(userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM kyc_submissions WHERE user_id = ? LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function getMyKyc(userId) {
  const [u] = await pool.execute(
    'SELECT kyc_status FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  const row = await getSubmissionByUser(userId);
  return {
    kyc_status: u[0]?.kyc_status || 'NO_INICIADO',
    submission: publicSubmission(row)
  };
}

async function saveFiles(files) {
  const saved = [];
  try {
    const docs = [];
    for (const file of files.documents || []) {
      const s = await storage.save({
        buffer: file.buffer,
        mimeType: file.mimetype,
        kind: 'kyc'
      });
      saved.push(s.key);
      docs.push({
        key: s.key,
        original_name: file.originalname,
        mime_type: file.mimetype,
        size: s.size
      });
    }
    let videoKey = null;
    if (files.video && files.video[0]) {
      const s = await storage.save({
        buffer: files.video[0].buffer,
        mimeType: files.video[0].mimetype,
        kind: 'kyc'
      });
      saved.push(s.key);
      videoKey = s.key;
    }
    let photoKey = null;
    if (files.photo && files.photo[0]) {
      const s = await storage.save({
        buffer: files.photo[0].buffer,
        mimeType: files.photo[0].mimetype,
        kind: 'kyc'
      });
      saved.push(s.key);
      photoKey = s.key;
    }
    return { docs, videoKey, photoKey, saved };
  } catch (err) {
    for (const key of saved) await storage.remove(key).catch(() => {});
    throw err;
  }
}

async function submitKyc(user, fields = {}, files = {}) {
  if (!['client', 'lawyer'].includes(user.role)) {
    throw httpError(403, 'Solo clientes y abogados pueden enviar KYC');
  }

  const existing = await getSubmissionByUser(user.id);
  const documents = files.documents || [];
  if (!documents.length) {
    throw httpError(400, 'Debes subir al menos un documento de identidad');
  }
  if (!files.video || !files.video[0]) {
    throw httpError(400, 'Debes subir tu video KYC');
  }

  const fullName = cleanText(fields.full_name, 150) || '';
  const documentType = cleanText(fields.document_type, 30) || '';
  const documentNumber = cleanText(fields.document_number, 50) || '';
  const phone = cleanText(fields.phone, 30) || '';
  const address = cleanText(fields.address, 300) || '';
  if (fullName.length < 3 || !documentNumber || !phone || !address) {
    throw httpError(400, 'Completa nombre, documento, teléfono y dirección');
  }
  if (user.role === 'lawyer') {
    const p = fields.professional_data || {};
    if (!p.bar_license || !p.specialties) {
      throw httpError(400, 'Completa tu licencia profesional y especialidades');
    }
  }

  const savedFiles = await saveFiles(files);
  const oldDocs = parseJson(existing?.document_keys, []);
  let result;
  try {
    const professionalData = fields.professional_data
      ? JSON.stringify(fields.professional_data)
      : null;
    if (existing) {
      await pool.execute(
        `UPDATE kyc_submissions
            SET role = ?, status = 'PENDIENTE', full_name = ?, document_type = ?,
                document_number = ?, phone = ?, address = ?, professional_data = ?,
                document_keys = ?, video_key = ?, photo_key = ?, notes = ?,
                submitted_at = UTC_TIMESTAMP(), reviewed_at = NULL, reviewer_id = NULL
          WHERE user_id = ?`,
        [user.role, fullName, documentType, documentNumber, phone, address,
          professionalData, JSON.stringify(savedFiles.docs), savedFiles.videoKey,
          savedFiles.photoKey, cleanText(fields.notes, 1000) || null, user.id]
      );
      result = { id: existing.id, user_id: user.id, status: 'PENDIENTE' };
    } else {
      const [r] = await pool.execute(
        `INSERT INTO kyc_submissions
          (user_id, role, status, full_name, document_type, document_number, phone,
           address, professional_data, document_keys, video_key, photo_key, notes)
         VALUES (?,?, 'PENDIENTE', ?,?,?,?,?,?,?,?,?,?)`,
        [user.id, user.role, fullName, documentType, documentNumber, phone,
          address, professionalData, JSON.stringify(savedFiles.docs),
          savedFiles.videoKey, savedFiles.photoKey, cleanText(fields.notes, 1000) || null]
      );
      result = { id: r.insertId, user_id: user.id, status: 'PENDIENTE' };
    }

    const userUpdates = ['kyc_status = ?', 'phone = COALESCE(?, phone)', 'document_id = COALESCE(?, document_id)'];
    const userParams = ['PENDIENTE', phone || null, documentNumber || null];
    if (user.role === 'lawyer' && fields.professional_data) {
      const p = fields.professional_data;
      userUpdates.push('specialties = COALESCE(?, specialties)', 'firm_name = COALESCE(?, firm_name)',
        'bar_license = COALESCE(?, bar_license)', 'bio = COALESCE(?, bio)');
      userParams.push(cleanText(p.specialties, 255) || null, cleanText(p.firm_name, 150) || null,
        cleanText(p.bar_license, 80) || null, cleanText(p.bio, 2000) || null);
    }
    userParams.push(user.id);
    await pool.execute(`UPDATE users SET ${userUpdates.join(', ')} WHERE id = ?`, userParams);
  } catch (err) {
    for (const key of savedFiles.saved) await storage.remove(key).catch(() => {});
    throw err;
  }

  // Limpia archivos anteriores solo después de guardar la nueva versión.
  if (existing) {
    for (const d of oldDocs) if (d.key) await storage.remove(d.key).catch(() => {});
    if (existing.video_key && existing.video_key !== savedFiles.videoKey) {
      await storage.remove(existing.video_key).catch(() => {});
    }
    if (existing.photo_key && existing.photo_key !== savedFiles.photoKey) {
      await storage.remove(existing.photo_key).catch(() => {});
    }
  }

  await platformSvc.notifyAdmins({
    type: 'kyc',
    title: 'Nuevo KYC pendiente',
    body: `${fullName} (${user.role}) envió su verificación.`,
    link: '/dashboard-admin.html#kyc'
  });

  return result;
}

async function listKyc({ status, role, search } = {}) {
  const where = [];
  const params = [];
  if (status) { where.push('k.status = ?'); params.push(status); }
  if (role) { where.push('k.role = ?'); params.push(role); }
  if (search) {
    where.push('(u.email LIKE ? OR k.full_name LIKE ? OR k.document_number LIKE ?)');
    const q = `%${String(search).slice(0, 80)}%`;
    params.push(q, q, q);
  }
  const [rows] = await pool.execute(
    `SELECT k.*, u.email, u.full_name AS user_name, u.role AS user_role,
            u.lawyer_public_id, u.plan_code, u.kyc_status AS current_kyc_status
       FROM kyc_submissions k
       JOIN users u ON u.id = k.user_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY k.submitted_at DESC LIMIT 200`,
    params
  );
  return rows.map((r) => ({
    ...publicSubmission(r),
    email: r.email,
    user_name: r.user_name,
    user_role: r.user_role,
    lawyer_public_id: r.lawyer_public_id,
    plan_code: r.plan_code,
    current_kyc_status: r.current_kyc_status
  }));
}

async function getKycById(id) {
  const [rows] = await pool.execute(
    `SELECT k.*, u.email, u.full_name AS user_name, u.role AS user_role
       FROM kyc_submissions k JOIN users u ON u.id = k.user_id
      WHERE k.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Solicitud KYC no encontrada');
  return { ...publicSubmission(rows[0]), email: rows[0].email, user_name: rows[0].user_name, user_role: rows[0].user_role };
}

async function openKycFile(id, kind, index = 0) {
  const [rows] = await pool.execute(
    `SELECT k.*, u.email FROM kyc_submissions k JOIN users u ON u.id = k.user_id
      WHERE k.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Solicitud KYC no encontrada');
  const row = rows[0];
  const docs = parseJson(row.document_keys, []);
  let file;
  if (kind === 'video') {
    file = row.video_key ? { key: row.video_key, original_name: 'video-kyc', mime_type: 'video/*' } : null;
  } else if (kind === 'photo') {
    file = row.photo_key ? { key: row.photo_key, original_name: 'foto-kyc', mime_type: 'image/jpeg' } : null;
  } else {
    const idx = Number(index) || 0;
    file = docs[idx] || null;
  }
  if (!file || !file.key) throw httpError(404, 'Archivo KYC no encontrado');
  const opened = await storage.open(file.key);
  const stream = opened.stream;
  const ext = String(file.key || '').split('.').pop().toLowerCase();
  const mimeByExt = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
    mp4: 'video/mp4', webm: 'video/webm'
  };
  return {
    stream,
    mime: file.mime_type && file.mime_type !== 'video/*'
      ? file.mime_type
      : (mimeByExt[ext] || 'application/octet-stream'),
    name: file.original_name || 'archivo-kyc'
  };
}

async function reviewKyc(id, adminId, { status, note }) {
  const allowed = ['EN_REVISION', 'REQUIERE_INFO', 'APROBADO', 'RECHAZADO'];
  if (!allowed.includes(status)) throw httpError(400, 'Estado KYC inválido');
  const kycId = Number(id);
  const [rows] = await pool.execute('SELECT * FROM kyc_submissions WHERE id = ? LIMIT 1', [kycId]);
  if (!rows.length) throw httpError(404, 'Solicitud KYC no encontrada');
  const row = rows[0];

  await pool.execute(
    `UPDATE kyc_submissions
        SET status = ?, review_note = ?, reviewer_id = ?, reviewed_at = UTC_TIMESTAMP()
      WHERE id = ?`,
    [status, cleanText(note, 2000) || null, adminId, kycId]
  );
  const userStatus = status === 'EN_REVISION' ? 'EN_REVISION' : status;
  await pool.execute('UPDATE users SET kyc_status = ? WHERE id = ?', [userStatus, row.user_id]);

  if (status === 'APROBADO' && row.role === 'lawyer') {
    await platformSvc.ensureLawyerPublicId(row.user_id);
  }

  const messages = {
    APROBADO: 'Tu verificación KYC fue aprobada.',
    RECHAZADO: 'Tu verificación KYC fue rechazada.',
    REQUIERE_INFO: 'Necesitamos información adicional para tu KYC.',
    EN_REVISION: 'Tu verificación KYC está en revisión.'
  };
  await platformSvc.notifyUser(row.user_id, {
    type: 'kyc',
    title: 'Actualización de KYC',
    body: `${messages[status]}${note ? ' Nota: ' + cleanText(note, 500) : ''}`,
    link: '/app.html#perfil'
  });

  return { updated: true, id: kycId, status };
}

async function deleteKyc(id) {
  const kycId = Number(id);
  const [rows] = await pool.execute('SELECT * FROM kyc_submissions WHERE id = ? LIMIT 1', [kycId]);
  if (!rows.length) throw httpError(404, 'Solicitud KYC no encontrada');
  const row = rows[0];
  const docs = parseJson(row.document_keys, []);
  await pool.execute('DELETE FROM kyc_submissions WHERE id = ?', [kycId]);
  await pool.execute("UPDATE users SET kyc_status = 'NO_INICIADO' WHERE id = ?", [row.user_id]);
  for (const d of docs) if (d.key) await storage.remove(d.key).catch(() => {});
  if (row.video_key) await storage.remove(row.video_key).catch(() => {});
  if (row.photo_key) await storage.remove(row.photo_key).catch(() => {});
  return { deleted: true, id: kycId, user_id: row.user_id };
}

module.exports = {
  getMyKyc,
  submitKyc,
  listKyc,
  getKycById,
  openKycFile,
  reviewKyc,
  deleteKyc
};
