// backend/services/case.service.js
const { pool } = require('../config/db');

async function generateCaseCode() {
  const year = new Date().getFullYear();
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS c FROM cases WHERE YEAR(created_at) = ?`,
    [year]
  );
  const n = (rows[0].c + 1).toString().padStart(4, '0');
  return `CRIP-${year}-${n}`;
}

async function createCase({
  clientId, title, description, caseType, priority = 'medium'
}) {
  const caseCode = await generateCaseCode();
  const [r] = await pool.execute(
    `INSERT INTO cases
      (case_code, client_id, title, description, case_type, priority, status)
     VALUES (?,?,?,?,?,?, 'PENDIENTE_ASIGNACION')`,
    [caseCode, clientId, title, description || null, caseType, priority]
  );
  return { id: r.insertId, case_code: caseCode };
}

async function listCases(scope) {
  const sql = `
    SELECT c.id, c.case_code, c.title, c.case_type, c.priority, c.status,
           c.opened_at, c.updated_at,
           cl.full_name AS client_name, cl.email AS client_email,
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
  const [r] = await pool.execute(
    `INSERT INTO case_updates
      (case_id, author_id, update_type, content, is_internal)
     VALUES (?,?,?,?,?)`,
    [caseId, authorId, updateType || 'NOTA', content, isInternal ? 1 : 0]
  );
  return { id: r.insertId };
}

async function assignLawyer({ caseId, lawyerId, grantedBy, isLead = false }) {
  const [lawyer] = await pool.execute(
    `SELECT id, role FROM users WHERE id = ? AND role = 'lawyer' AND is_active = 1`,
    [lawyerId]
  );
  if (!lawyer.length) {
    throw Object.assign(new Error('El usuario no es un abogado activo'),
      { status: 400 });
  }

  await pool.execute(
    `INSERT INTO case_lawyer_access
      (case_id, lawyer_id, granted_by, is_lead, is_active)
     VALUES (?,?,?,?,1)
     ON DUPLICATE KEY UPDATE
       is_active = 1,
       revoked_at = NULL,
       granted_by = VALUES(granted_by),
       granted_at = NOW()`,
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
        SET is_active = 0, revoked_at = NOW()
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
            u.full_name, u.email, u.avatar_url, u.phone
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
  if (!VALID.includes(newStatus)) {
    throw Object.assign(new Error('Estado inválido'), { status: 400 });
  }

  const closed = ['CONCLUIDO', 'ARCHIVADO'].includes(newStatus);

  await pool.execute(
    `UPDATE cases 
        SET status = ?, closed_at = ${closed ? 'NOW()' : 'NULL'}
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
 * Detalle COMPLETO de un caso (para la vista de expediente).
 * Devuelve toda la información relacionada con el caso.
 */
async function getCaseFullDetail(caseId, requester) {
  // 1. Datos del caso + cliente
  const [caseRows] = await pool.execute(
    `SELECT c.*, 
            cl.full_name AS client_name, cl.email AS client_email,
            cl.phone AS client_phone, cl.document_id AS client_document_id,
            cl.avatar_url AS client_avatar_url, cl.birth_date AS client_birth_date
       FROM cases c
       JOIN users cl ON cl.id = c.client_id
      WHERE c.id = ? LIMIT 1`,
    [caseId]
  );
  if (!caseRows.length) {
    throw Object.assign(new Error('Caso no encontrado'), { status: 404 });
  }
  const caseRow = caseRows[0];

  // 2. Abogados asignados
  const [lawyers] = await pool.execute(
    `SELECT cla.id AS access_id, cla.lawyer_id, cla.is_lead, cla.granted_at,
            u.full_name, u.email, u.avatar_url, u.phone
       FROM case_lawyer_access cla
       JOIN users u ON u.id = cla.lawyer_id
      WHERE cla.case_id = ? AND cla.is_active = 1
      ORDER BY cla.is_lead DESC, cla.granted_at ASC`,
    [caseId]
  );

  // 3. Timeline de actuaciones
  const showInternal = ['lawyer', 'admin'].includes(requester.role);
  const [updates] = await pool.execute(
    `SELECT cu.*, 
            u.full_name AS author_name, u.role AS author_role,
            u.avatar_url AS author_avatar
       FROM case_updates cu
       JOIN users u ON u.id = cu.author_id
      WHERE cu.case_id = ?
        ${showInternal ? '' : 'AND cu.is_internal = 0'}
      ORDER BY cu.created_at DESC`,
    [caseId]
  );

  // 4. Documentos
  const [documents] = await pool.execute(
    `SELECT d.*, u.full_name AS uploaded_by_name
       FROM documents d
       JOIN users u ON u.id = d.uploaded_by
      WHERE d.case_id = ?
        ${showInternal ? '' : 'AND d.is_visible_to_client = 1'}
      ORDER BY d.created_at DESC`,
    [caseId]
  );

  // 5. Citas
  const [appointments] = await pool.execute(
    `SELECT a.*, lw.full_name AS lawyer_name
       FROM appointments a
       LEFT JOIN users lw ON lw.id = a.lawyer_id
      WHERE a.case_id = ?
      ORDER BY a.scheduled_at ASC`,
    [caseId]
  );

  // 6. Órdenes de pago
  const [payments] = await pool.execute(
    `SELECT po.id, po.concept, po.method, po.amount_usd, po.amount_bs,
            po.status, po.is_opening_fee, po.created_at,
            po.reference, po.reported_at, po.reviewed_at
       FROM payment_orders po
      WHERE po.case_id = ?
      ORDER BY po.created_at DESC`,
    [caseId]
  );

  return {
    case: caseRow,
    lawyers,
    updates,
    documents,
    appointments,
    payments
  };
}

module.exports = {
  createCase, listCases, listAppointments,
  addCaseUpdate, generateCaseCode,
  assignLawyer, revokeLawyer, listAssignedLawyers,
  updateCaseStatus,
  getCaseFullDetail
};
