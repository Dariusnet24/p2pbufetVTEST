// backend/services/document.service.js
// Bóveda documental con control de acceso por recurso (anti-IDOR).
// Reglas:
//  - admin: acceso total
//  - cliente: solo documentos de SUS casos (y visibles) o subidos por él
//  - abogado: solo documentos de casos con acceso activo en case_lawyer_access
// Los archivos viven en el storage (Railway Volume / S3); la BD solo guarda
// una key opaca. Nunca se expone la key ni URLs públicas al frontend.

const { pool } = require('../config/db');
const storage = require('./storage');
const logger = require('../utils/logger');
const { sanitizeFilename } = require('../utils/sanitize');

const DOC_TYPES = Object.freeze([
  'CITACION_CICPC',
  'CITACION_FISCALIA',
  'COMPROBANTE_BANCARIO',
  'CONTRATO',
  'NDA',
  'ESCRITO',
  'EVIDENCIA_P2P',
  'PRUEBA_CLIENTE',
  'DOCUMENTO_ABOGADO',
  'OTRO'
]);

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function normalizeDocType(value, fallback = 'OTRO') {
  const type = String(value || '').toUpperCase();
  return DOC_TYPES.includes(type) ? type : fallback;
}

async function hasLawyerAccess(caseId, lawyerId) {
  const [rows] = await pool.execute(
    `SELECT 1 FROM case_lawyer_access
      WHERE case_id = ? AND lawyer_id = ?
        AND is_active = 1 AND revoked_at IS NULL
      LIMIT 1`,
    [caseId, lawyerId]
  );
  return rows.length > 0;
}

/**
 * ¿Puede el usuario ver/descargar este documento?
 * @param {{id:number, role:string}} user
 * @param {object} doc fila con case_client_id
 */
async function canAccess(user, doc) {
  if (!user || !doc) return false;
  if (user.role === 'admin') return true;

  if (!doc.case_id) {
    return Number(doc.uploaded_by) === Number(user.id);
  }

  if (user.role === 'lawyer') {
    // Un abogado con acceso revocado pierde acceso incluso a lo que subió.
    return hasLawyerAccess(doc.case_id, user.id);
  }

  if (Number(doc.uploaded_by) === Number(user.id)) return true;

  if (user.role === 'client') {
    return (
      Number(doc.case_client_id) === Number(user.id) &&
      Number(doc.is_visible_to_client) === 1
    );
  }

  return false;
}

/**
 * Puede borrar: admin, el dueño del caso o quien lo subió (abogado con acceso).
 */
async function canDelete(user, doc) {
  if (!user) return false;
  if (user.role === 'admin') return true;

  if (user.role === 'lawyer') {
    return (
      Number(doc.uploaded_by) === Number(user.id) &&
      Boolean(doc.case_id) &&
      (await hasLawyerAccess(doc.case_id, user.id))
    );
  }

  if (Number(doc.uploaded_by) === Number(user.id)) return true;
  if (user.role === 'client' && Number(doc.case_client_id) === Number(user.id)) {
    return true;
  }

  return false;
}

/**
 * Puede mover de carpeta: admin, quien lo subió o el dueño del caso.
 */
async function canManage(user, doc) {
  return canDelete(user, doc);
}

const SELECT_DOC = `
  SELECT d.*, c.client_id AS case_client_id, c.case_code AS case_code
    FROM documents d
    LEFT JOIN cases c ON c.id = d.case_id
   WHERE d.id = ? LIMIT 1`;

async function getDocumentById(id, { conn = null } = {}) {
  const runner = conn || pool;
  const [rows] = await runner.execute(SELECT_DOC, [id]);
  return rows[0] || null;
}

async function getDocumentForUser(id, user, { conn = null } = {}) {
  const doc = await getDocumentById(id, { conn });
  if (!doc) throw httpError(404, 'Documento no encontrado');
  if (!(await canAccess(user, doc))) {
    // 404 intencional: no revelar la existencia de recursos ajenos.
    throw httpError(404, 'Documento no encontrado');
  }
  return doc;
}

/**
 * Serializa un documento para el frontend SIN datos sensibles.
 */
function serializeDocument(doc) {
  return {
    id: doc.id,
    case_id: doc.case_id,
    appointment_id: doc.appointment_id,
    uploaded_by: doc.uploaded_by,
    uploaded_by_name: doc.uploaded_by_name || null,
    doc_type: doc.doc_type,
    original_name: doc.original_name,
    mime_type: doc.mime_type,
    file_size_kb: doc.file_size_kb,
    file_size_bytes: doc.file_size_bytes || null,
    is_visible_to_client: Number(doc.is_visible_to_client) === 1,
    has_file: Boolean(doc.storage_key),
    created_at: doc.created_at
  };
}

/**
 * Persiste un documento vinculado (opcionalmente) a un caso/pago.
 * @param {object} input
 * @param {Buffer} input.buffer
 * @param {string} input.originalName
 * @param {string} input.mimeType MIME ya validado por firma binaria
 * @param {number} input.uploadedBy
 * @param {?number} input.caseId
 * @param {?number} input.appointmentId
 * @param {string} input.docType
 * @param {boolean} input.isVisibleToClient
 * @param {?object} input.conn conexión en transacción
 */
async function createDocument({
  buffer,
  originalName,
  mimeType,
  uploadedBy,
  actorRole = 'client',
  caseId = null,
  appointmentId = null,
  docType = 'OTRO',
  isVisibleToClient = true,
  conn = null
}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw httpError(400, 'Archivo vacío');
  }

  const numericCaseId = caseId ? Number(caseId) : null;
  const numericAppointmentId = appointmentId ? Number(appointmentId) : null;
  if (numericCaseId && !Number.isInteger(numericCaseId)) {
    throw httpError(400, 'case_id inválido');
  }
  if (numericAppointmentId && !Number.isInteger(numericAppointmentId)) {
    throw httpError(400, 'appointment_id inválido');
  }

  // La cita (si viene) debe pertenecer al mismo caso. Solo el propio cliente
  // debe ser el titular de la cita; el personal puede subir a citas del caso.
  if (numericAppointmentId) {
    const [appts] = await pool.execute(
      `SELECT id, case_id, client_id FROM appointments WHERE id = ? LIMIT 1`,
      [numericAppointmentId]
    );
    if (!appts.length) throw httpError(404, 'Cita no encontrada');
    if (numericCaseId && Number(appts[0].case_id) !== numericCaseId) {
      throw httpError(400, 'La cita no pertenece al expediente indicado');
    }
    if (
      actorRole === 'client' &&
      Number(appts[0].client_id) !== Number(uploadedBy)
    ) {
      throw httpError(403, 'Sin acceso a esta cita');
    }
  }

  const saved = await storage.save({ buffer, mimeType, kind: 'documents' });
  const runner = conn || pool;

  try {
    const [result] = await runner.execute(
      `INSERT INTO documents
        (case_id, appointment_id, uploaded_by, doc_type, original_name,
         mime_type, file_size_kb, file_size_bytes, storage_driver, storage_key,
         sha256, is_visible_to_client)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        numericCaseId,
        numericAppointmentId,
        uploadedBy,
        normalizeDocType(docType),
        sanitizeFilename(originalName),
        mimeType,
        Math.max(1, Math.ceil(buffer.length / 1024)),
        buffer.length,
        saved.driver,
        saved.key,
        saved.sha256,
        isVisibleToClient ? 1 : 0
      ]
    );

    const doc = await getDocumentById(result.insertId, { conn });
    return serializeDocument(doc || { id: result.insertId });
  } catch (err) {
    // Evita archivos huérfanos si falla la inserción/transacción.
    await storage.remove(saved.key);
    throw err;
  }
}

async function listDocumentsForCase(caseId, user) {
  const id = Number(caseId);
  if (!Number.isInteger(id)) throw httpError(400, 'case_id inválido');

  const [cases] = await pool.execute(
    `SELECT id, client_id FROM cases WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!cases.length) throw httpError(404, 'Expediente no encontrado');

  const isOwner = Number(cases[0].client_id) === Number(user.id);
  const isAdmin = user.role === 'admin';
  const isLawyer = user.role === 'lawyer' && (await hasLawyerAccess(id, user.id));

  if (!isAdmin && !isOwner && !isLawyer) {
    throw httpError(404, 'Expediente no encontrado');
  }

  const params = [id];
  let visibility = '';
  if (!isAdmin && !isLawyer) {
    // El cliente ve lo marcado como visible y, siempre, lo que él subió.
    visibility = 'AND (d.is_visible_to_client = 1 OR d.uploaded_by = ?)';
    params.push(user.id);
  }

  const [rows] = await pool.execute(
    `SELECT d.*, u.full_name AS uploaded_by_name
       FROM documents d
       JOIN users u ON u.id = d.uploaded_by
      WHERE d.case_id = ? ${visibility}
      ORDER BY d.created_at DESC`,
    params
  );

  return rows.map(serializeDocument);
}

async function listAccessibleDocuments(user) {
  let where;
  const params = [];
  if (user.role === 'admin') {
    where = '1=1';
  } else if (user.role === 'lawyer') {
    where = `(d.uploaded_by = ? OR EXISTS (
      SELECT 1 FROM case_lawyer_access cla
       WHERE cla.case_id = d.case_id AND cla.lawyer_id = ?
         AND cla.is_active = 1 AND cla.revoked_at IS NULL))`;
    params.push(user.id, user.id);
  } else {
    where = `(d.uploaded_by = ? OR (c.client_id = ? AND d.is_visible_to_client = 1))`;
    params.push(user.id, user.id);
  }
  const [rows] = await pool.execute(
    `SELECT d.*, u.full_name AS uploaded_by_name, c.case_code
       FROM documents d
       JOIN users u ON u.id = d.uploaded_by
       LEFT JOIN cases c ON c.id = d.case_id
      WHERE ${where}
      ORDER BY d.created_at DESC LIMIT 500`,
    params
  );
  return rows.map((d) => {
    const out = serializeDocument(d);
    out.uploaded_by_name = d.uploaded_by_name;
    out.case_code = d.case_code || null;
    return out;
  });
}

async function deleteDocument(documentId, user) {
  const doc = await getDocumentById(documentId);
  if (!doc) throw httpError(404, 'Documento no encontrado');
  if (!(await canDelete(user, doc))) {
    throw httpError(403, 'No tienes permiso para eliminar este documento');
  }

  await pool.execute('DELETE FROM documents WHERE id = ?', [documentId]);

  if (doc.storage_key) {
    await storage.remove(doc.storage_key);
  }

  logger.info(
    { documentId, userId: user.id, role: user.role },
    'Documento eliminado'
  );
  return { deleted: true, id: Number(documentId) };
}

async function moveDocument(documentId, user, newType) {
  const doc = await getDocumentById(documentId);
  if (!doc) throw httpError(404, 'Documento no encontrado');
  if (!(await canManage(user, doc))) {
    throw httpError(403, 'No tienes permiso para modificar este documento');
  }

  const type = String(newType || '').toUpperCase();
  if (!DOC_TYPES.includes(type)) {
    throw httpError(400, 'Carpeta de destino inválida');
  }

  await pool.execute('UPDATE documents SET doc_type = ? WHERE id = ?', [type, documentId]);
  return { success: true, id: Number(documentId), doc_type: type };
}

/**
 * Abre el stream del archivo para descarga autenticada.
 */
async function openDocumentStream(doc) {
  if (!doc.storage_key) {
    throw httpError(
      404,
      'El archivo no está disponible en el almacenamiento del bufete.'
    );
  }
  return storage.open(doc.storage_key);
}

function contentDisposition(filename, disposition = 'attachment') {
  const safe = sanitizeFilename(filename).replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(safe).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${disposition}; filename="${safe}"; filename*=UTF-8''${encoded}`;
}

module.exports = {
  DOC_TYPES,
  normalizeDocType,
  hasLawyerAccess,
  canAccess,
  canDelete,
  canManage,
  getDocumentById,
  getDocumentForUser,
  serializeDocument,
  createDocument,
  listDocumentsForCase,
  listAccessibleDocuments,
  deleteDocument,
  moveDocument,
  openDocumentStream,
  contentDisposition,
  httpError
};
