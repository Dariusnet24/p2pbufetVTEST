// backend/services/imgbb.service.js
const FormData = require('form-data');
const { imgbbClient, IMGBB_API_KEY } = require('../config/imgbb');
const { pool } = require('../config/db');
const logger = require('../utils/logger');

async function uploadDocumentToImgBB({
  buffer, originalName, mimeType, uploadedBy,
  caseId = null, appointmentId = null, docType = 'OTRO'
}) {
  const ALLOWED = [
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'application/pdf'
  ];
  if (!ALLOWED.includes(mimeType)) {
    throw Object.assign(new Error('MIME no permitido'), { status: 415 });
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw Object.assign(new Error('Archivo supera 10MB'), { status: 413 });
  }

  const form = new FormData();
  form.append('key', IMGBB_API_KEY);
  form.append('image', buffer.toString('base64'));
  form.append('name', originalName.replace(/\.[^.]+$/, ''));
  if (process.env.IMGBB_EXPIRATION) {
    form.append('expiration', process.env.IMGBB_EXPIRATION);
  }

  let imgbbData;
  try {
    const resp = await imgbbClient.post('', form, {
      headers: form.getHeaders()
    });
    if (!resp.data?.success) {
      throw new Error(resp.data?.error?.message || 'ImgBB rechazó el archivo');
    }
    imgbbData = resp.data.data;
    logger.info({ imgbbId: imgbbData.id }, 'ImgBB upload OK');
  } catch (err) {
    logger.error({ err: err.message }, 'Error subiendo a ImgBB');
    throw Object.assign(new Error('Fallo al subir a ImgBB'),
      { status: 502, cause: err });
  }

  const sql = `
    INSERT INTO documents
      (case_id, appointment_id, uploaded_by, doc_type,
       original_name, mime_type, file_size_kb,
       imgbb_id, imgbb_url, imgbb_display_url, imgbb_delete_url, imgbb_thumb_url)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`;

  const params = [
    caseId, appointmentId, uploadedBy, docType,
    originalName, mimeType, Math.ceil(buffer.length / 1024),
    imgbbData.id, imgbbData.url, imgbbData.url_viewer,
    imgbbData.delete_url, imgbbData.thumb?.url || imgbbData.url
  ];

  const [result] = await pool.execute(sql, params);

  return {
    id: result.insertId,
    imgbb_id: imgbbData.id,
    imgbb_url: imgbbData.url,
    imgbb_display_url: imgbbData.url_viewer,
    imgbb_delete_url: imgbbData.delete_url,
    thumb_url: imgbbData.thumb?.url || imgbbData.url,
    mime_type: mimeType,
    original_name: originalName
  };
}

async function deleteDocument(documentId, requesterId, requesterRole) {
  const [rows] = await pool.execute(
    `SELECT d.*, c.client_id, c.lawyer_id
       FROM documents d
       LEFT JOIN cases c ON c.id = d.case_id
      WHERE d.id = ?`,
    [documentId]
  );
  if (!rows.length) throw Object.assign(new Error('No encontrado'),
    { status: 404 });
  const doc = rows[0];

  const canDelete =
    requesterRole === 'admin' ||
    doc.uploaded_by === requesterId ||
    doc.client_id === requesterId ||
    doc.lawyer_id === requesterId;

  if (!canDelete) throw Object.assign(new Error('Prohibido'), { status: 403 });

  if (doc.imgbb_delete_url) {
    try { await imgbbClient.get(doc.imgbb_delete_url); }
    catch { logger.warn({ docId: documentId }, 'No se pudo borrar en ImgBB'); }
  }

  await pool.execute('DELETE FROM documents WHERE id = ?', [documentId]);
  return { deleted: true };
}

module.exports = { uploadDocumentToImgBB, deleteDocument };