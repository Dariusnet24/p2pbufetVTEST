// backend/services/case.service.js
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const { signMediaUrl } = require('../utils/signedUrl');
const docSvc = require('./document.service');
const storage = require('./storage');
const quotaSvc = require('./storageQuota.service');
const logger = require('../utils/logger');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function generateCaseCode() {
  const year = new Date().getFullYear();
  const [rows] = await pool.execute(
    `SELECT MAX(CAST(SUBSTRING_INDEX(case_code, '-', -1) AS UNSIGNED)) AS n
       FROM cases WHERE case_code LIKE ?`,
    [`CRIP-${year}-%`]
  );
  const next = (Number(rows[0]?.n) || 0) + 1;
  return `CRIP-${year}-${String(next).padStart(4, '0')}`;
}

async function createCase({
  clientId,
  title,
  description,
  caseType,
  priority = 'medium',
  referralLawyerId = null,
  referralCode = null,
  source = 'COLA'
}) {
  const cleanTitle = cleanText(title, 200);
  const cleanDescription = cleanText(description, 5000);
  const cleanSource = ['DIRECTO', 'REFERIDO', 'COLA'].includes(source) ? source : 'COLA';

  // Reintenta si dos requests generan el mismo código a la vez.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const caseCode = await generateCaseCode();
    try {
      const [r] = await pool.execute(
        `INSERT INTO cases
          (case_code, client_id, title, description, case_type, priority, status,
           referral_lawyer_id, referral_code, source)
         VALUES (?,?,?,?,?,?, 'PENDIENTE_ASIGNACION', ?, ?, ?)`,
        [caseCode, clientId, cleanTitle, cleanDescription || null, caseType, priority,
          referralLawyerId || null, referralCode || null, cleanSource]
      );
      return { id: r.insertId, case_code: caseCode };
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }
  }

  throw httpError(503, 'No se pudo generar el código del expediente. Intenta de nuevo.');
}

async function listCases(scope) {
  const sql = `
    SELECT c.id, c.case_code, c.title, c.case_type, c.priority, c.status,
           c.storage_limit_mb, c.opened_at, c.updated_at,
           c.source, c.referral_lawyer_id, c.referral_code,
           (SELECT p.status FROM case_preacceptances p
             WHERE p.case_id = c.id ORDER BY p.created_at DESC LIMIT 1) AS preaccept_status,
           (SELECT p.expires_at FROM case_preacceptances p
             WHERE p.case_id = c.id ORDER BY p.created_at DESC LIMIT 1) AS preaccept_expires_at,
           cl.full_name AS client_name, cl.email AS client_email,
           COALESCE((
             SELECT SUM(COALESCE(d.file_size_bytes, d.file_size_kb * 1024, 0))
               FROM documents d WHERE d.case_id = c.id
           ), 0) AS storage_used_bytes,
           (SELECT COUNT(*) FROM case_lawyer_access cla
             WHERE cla.case_id = c.id AND cla.is_active = 1) AS lawyers_count
      FROM cases c
      JOIN users cl ON cl.id = c.client_id
     WHERE ${scope.clause}
     ORDER BY
       FIELD(c.status,'PENDIENTE_ASIGNACION','EN_REVISION','ASIGNADO',
             'EN_PROGRESO','ESPERANDO_CLIENTE','CONCLUIDO','ARCHIVADO'),
       FIELD(c.priority,'critical','high','medium','low'),
       c.updated_at DESC`;
  const [rows] = await pool.execute(sql, scope.params);
  return rows;
}

async function listAppointments(scope) {
  const sql = `
    SELECT a.*, c.case_code, c.title AS case_title,
           cl.full_name AS client_name, lw.full_name AS lawyer_name
      FROM appointments a
      LEFT JOIN cases c ON c.id = a.case_id
      JOIN users cl ON cl.id = a.client_id
      LEFT JOIN users lw ON lw.id = a.lawyer_id
     WHERE ${scope.clause}
     ORDER BY a.scheduled_at ASC`;
  const [rows] = await pool.execute(sql, scope.params);
  return rows;
}

async function addCaseUpdate({ caseId, authorId, updateType, content, isInternal }) {
  const cleanContent = cleanText(content, 5000);
  if (cleanContent.length < 2) {
    throw httpError(400, 'Contenido requerido');
  }

  const [r] = await pool.execute(
    `INSERT INTO case_updates
      (case_id, author_id, update_type, content, is_internal)
     VALUES (?,?,?,?,?)`,
    [caseId, authorId, updateType || 'NOTA', cleanContent, isInternal ? 1 : 0]
  );
  return { id: r.insertId };
}

async function assignLawyer({ caseId, lawyerId, grantedBy, isLead = false }) {
  const [lawyer] = await pool.execute(
    `SELECT id, role FROM users WHERE id = ? AND role = 'lawyer' AND is_active = 1`,
    [lawyerId]
  );
  if (!lawyer.length) {
    throw httpError(400, 'El usuario no es un abogado activo');
  }

  await pool.execute(
    `INSERT INTO case_lawyer_access
      (case_id, lawyer_id, granted_by, is_lead, is_active)
     VALUES (?,?,?,?,1)
     ON DUPLICATE KEY UPDATE
       is_active = 1,
       revoked_at = NULL,
       granted_by = VALUES(granted_by),
       granted_at = UTC_TIMESTAMP()`,
    [caseId, lawyerId, grantedBy, isLead ? 1 : 0]
  );

  await pool.execute(
    `UPDATE cases SET status = 'ASIGNADO'
      WHERE id = ? AND status IN ('PENDIENTE_ASIGNACION','EN_REVISION')`,
    [caseId]
  );

  await addCaseUpdate({
    caseId,
    authorId: grantedBy,
    updateType: 'ASIGNACION',
    content: `Abogado asignado (ID: ${lawyerId})${isLead ? ' como principal' : ''}`,
    isInternal: true
  });

  return { assigned: true };
}

async function revokeLawyer({ caseId, lawyerId, revokedBy }) {
  await pool.execute(
    `UPDATE case_lawyer_access
        SET is_active = 0, revoked_at = UTC_TIMESTAMP()
      WHERE case_id = ? AND lawyer_id = ? AND is_active = 1`,
    [caseId, lawyerId]
  );

  await addCaseUpdate({
    caseId,
    authorId: revokedBy,
    updateType: 'ASIGNACION',
    content: `Acceso revocado al abogado (ID: ${lawyerId})`,
    isInternal: true
  });

  return { revoked: true };
}

async function listAssignedLawyers(caseId) {
  const [rows] = await pool.execute(
    `SELECT cla.id, cla.lawyer_id, cla.is_lead, cla.granted_at,
            u.full_name, u.email, u.phone
       FROM case_lawyer_access cla
       JOIN users u ON u.id = cla.lawyer_id
      WHERE cla.case_id = ? AND cla.is_active = 1
      ORDER BY cla.is_lead DESC, cla.granted_at ASC`,
    [caseId]
  );
  return rows;
}

async function updateCaseStatus({ caseId, newStatus, adminId }) {
  const VALID = [
    'PENDIENTE_ASIGNACION', 'EN_REVISION', 'ASIGNADO',
    'EN_PROGRESO', 'ESPERANDO_CLIENTE', 'CONCLUIDO', 'ARCHIVADO'
  ];
  if (!VALID.includes(newStatus)) throw httpError(400, 'Estado inválido');

  const closed = ['CONCLUIDO', 'ARCHIVADO'].includes(newStatus);

  await pool.execute(
    `UPDATE cases
        SET status = ?, closed_at = ${closed ? 'UTC_TIMESTAMP()' : 'NULL'}
      WHERE id = ?`,
    [newStatus, caseId]
  );

  await addCaseUpdate({
    caseId,
    authorId: adminId,
    updateType: 'CAMBIO_ESTATUS',
    content: `Estado cambiado a ${newStatus}`,
    isInternal: false
  });

  return { updated: true, status: newStatus };
}

/**
 * Borrado definitivo de un expediente y toda su data relacionada.
 * Solo se invoca desde una ruta de administrador.
 * Los archivos del storage se eliminan después del commit; si uno falla,
 * se registra pero no se revierte la base de datos.
 */
async function deleteCase(caseId, adminId) {
  const id = Number(caseId);
  if (!Number.isInteger(id) || id <= 0) {
    throw httpError(400, 'ID de expediente inválido');
  }

  const conn = await pool.getConnection();
  let caseRow = null;
  let documents = [];

  try {
    await conn.beginTransaction();

    const [caseRows] = await conn.execute(
      `SELECT id, case_code, client_id FROM cases WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (!caseRows.length) throw httpError(404, 'Expediente no encontrado');
    caseRow = caseRows[0];

    const [docs] = await conn.execute(
      `SELECT id, storage_key FROM documents WHERE case_id = ?`,
      [id]
    );
    documents = docs;

    // Orden explícito por claves foráneas.
    await conn.execute(`DELETE FROM lawyer_payouts WHERE case_id = ?`, [id]);
    await conn.execute(`DELETE FROM lawyer_commissions WHERE case_id = ?`, [id]);
    await conn.execute(`DELETE FROM payment_orders WHERE case_id = ?`, [id]);
    await conn.execute(
      `UPDATE payment_orders
          SET proof_document_id = NULL
        WHERE proof_document_id IN (SELECT id FROM documents WHERE case_id = ?)`,
      [id]
    );
    await conn.execute(`DELETE FROM documents WHERE case_id = ?`, [id]);
    await conn.execute(`DELETE FROM case_updates WHERE case_id = ?`, [id]);
    await conn.execute(`DELETE FROM appointments WHERE case_id = ?`, [id]);
    await conn.execute(`DELETE FROM case_lawyer_access WHERE case_id = ?`, [id]);
    await conn.execute(`DELETE FROM cases WHERE id = ?`, [id]);

    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  // Limpieza best-effort de archivos (fuera de la transacción).
  for (const doc of documents) {
    if (doc.storage_key) {
      await storage.remove(doc.storage_key).catch(() => {});
    }
  }

  logger.warn(
    {
      caseId: id,
      caseCode: caseRow.case_code,
      adminId,
      documentsDeleted: documents.length
    },
    'Expediente eliminado definitivamente'
  );

  return {
    deleted: true,
    case_id: id,
    case_code: caseRow.case_code,
    documents_deleted: documents.length
  };
}

/**
 * Detalle completo del expediente. Solo devuelve metadatos de documentos
 * (nunca storage_key ni URLs públicas).
 */
async function getCaseFullDetail(caseId, requester) {
  const [caseRows] = await pool.execute(
    `SELECT c.*,
            cl.full_name AS client_name, cl.email AS client_email,
            cl.phone AS client_phone, cl.document_id AS client_document_id,
            cl.avatar_storage_key AS client_avatar_key
       FROM cases c
       JOIN users cl ON cl.id = c.client_id
      WHERE c.id = ? LIMIT 1`,
    [caseId]
  );
  if (!caseRows.length) throw httpError(404, 'Caso no encontrado');
  const caseRow = caseRows[0];

  const usage = await quotaSvc.getCaseUsage(caseId);
  caseRow.storage_limit_mb = usage.limit_mb;
  caseRow.storage_used_bytes = usage.used_bytes;
  caseRow.storage_used_mb = usage.used_mb;
  caseRow.storage_remaining_mb = usage.remaining_mb;
  caseRow.storage_percent = usage.percent;

  caseRow.client_avatar_url = caseRow.client_avatar_key
    ? signMediaUrl('avatar', caseRow.client_id).url
    : null;
  delete caseRow.client_avatar_key;

  const [lawyers] = await pool.execute(
    `SELECT cla.id AS access_id, cla.lawyer_id, cla.is_lead, cla.granted_at,
            u.full_name, u.email, u.phone, u.avatar_storage_key AS avatar_key
       FROM case_lawyer_access cla
       JOIN users u ON u.id = cla.lawyer_id
      WHERE cla.case_id = ? AND cla.is_active = 1
      ORDER BY cla.is_lead DESC, cla.granted_at ASC`,
    [caseId]
  );

  for (const lawyer of lawyers) {
    lawyer.avatar_url = lawyer.avatar_key
      ? signMediaUrl('avatar', lawyer.lawyer_id).url
      : null;
    delete lawyer.avatar_key;
  }

  const showInternal = ['lawyer', 'admin'].includes(requester.role);
  const [updates] = await pool.execute(
    `SELECT cu.*, u.full_name AS author_name, u.role AS author_role
       FROM case_updates cu
       JOIN users u ON u.id = cu.author_id
      WHERE cu.case_id = ?
        ${showInternal ? '' : 'AND cu.is_internal = 0'}
      ORDER BY cu.created_at DESC`,
    [caseId]
  );

  const [documents] = await pool.execute(
    `SELECT d.*, u.full_name AS uploaded_by_name
       FROM documents d
       JOIN users u ON u.id = d.uploaded_by
      WHERE d.case_id = ?
        ${showInternal ? '' : 'AND d.is_visible_to_client = 1'}
      ORDER BY d.created_at DESC`,
    [caseId]
  );

  const [appointments] = await pool.execute(
    `SELECT a.id, a.case_id, a.client_id, a.lawyer_id, a.appointment_type,
            a.title, a.zoom_url, a.agency_name, a.agency_address, a.agency_city,
            a.scheduled_at, a.duration_min, a.status, a.notes, a.created_at,
            lw.full_name AS lawyer_name
       FROM appointments a
       LEFT JOIN users lw ON lw.id = a.lawyer_id
      WHERE a.case_id = ?
      ORDER BY a.scheduled_at ASC`,
    [caseId]
  );

  const [payments] = await pool.execute(
    `SELECT po.id, po.concept, po.method, po.amount_usd, po.amount_bs,
            po.status, po.is_opening_fee, po.created_at, po.reference,
            po.proof_document_id, po.reported_at, po.reviewed_at, po.review_note,
            po.service_id, po.lawyer_id, po.service_name,
            po.lawyer_amount_usd, po.platform_fee_usd
       FROM payment_orders po
      WHERE po.case_id = ?
      ORDER BY po.created_at DESC`,
    [caseId]
  );

  const [preacceptRows] = await pool.execute(
    `SELECT p.id, p.status, p.expires_at, p.responded_at, p.reason,
            p.created_at, u.full_name AS lawyer_name, u.lawyer_public_id
       FROM case_preacceptances p
       JOIN users u ON u.id = p.lawyer_id
      WHERE p.case_id = ?
      ORDER BY p.created_at DESC LIMIT 1`,
    [caseId]
  );

  return {
    case: caseRow,
    lawyers,
    updates,
    documents: documents.map((d) => {
      const serialized = docSvc.serializeDocument(d);
      serialized.uploaded_by_name = d.uploaded_by_name;
      return serialized;
    }),
    appointments,
    payments,
    preacceptance: preacceptRows[0] || null
  };
}

module.exports = {
  createCase,
  listCases,
  listAppointments,
  addCaseUpdate,
  generateCaseCode,
  assignLawyer,
  revokeLawyer,
  listAssignedLawyers,
  updateCaseStatus,
  deleteCase,
  getCaseFullDetail
};
