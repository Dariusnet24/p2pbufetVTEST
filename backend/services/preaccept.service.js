// backend/services/preaccept.service.js
// Referidos, pre-aceptación con tiempo límite y cola de asignación.
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const platformSvc = require('./platform.service');

const PREACCEPT_HOURS = Math.min(72, Math.max(24, Number(process.env.PREACCEPT_HOURS || 48)));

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

function redactContact(value) {
  return String(value || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[contacto oculto]')
    .replace(/(?:\+?58|0)?\s?4(?:12|14|16|24|26)\s?-?\d{3}\s?-?\d{4}\b/g, '[teléfono oculto]')
    .replace(/\b(?:\+?\d[\d\s().-]{8,}\d)\b/g, '[número oculto]');
}

function serialize(row) {
  return {
    id: row.id,
    case_id: row.case_id,
    lawyer_id: row.lawyer_id,
    status: row.status,
    summary: parseJson(row.summary, {}),
    expires_at: row.expires_at,
    responded_at: row.responded_at,
    reason: row.reason,
    created_at: row.created_at
  };
}

async function expireStale() {
  const [expired] = await pool.execute(
    `SELECT p.id, p.case_id, p.lawyer_id, c.case_code
       FROM case_preacceptances p
       JOIN cases c ON c.id = p.case_id
      WHERE p.status = 'PENDIENTE' AND p.expires_at < UTC_TIMESTAMP()`
  );
  if (!expired.length) return 0;
  for (const row of expired) {
    await pool.execute(
      `UPDATE case_preacceptances
          SET status = 'EXPIRADO', responded_at = UTC_TIMESTAMP(),
              reason = COALESCE(reason, 'Tiempo límite vencido')
        WHERE id = ? AND status = 'PENDIENTE'`,
      [row.id]
    );
    await pool.execute(
      `UPDATE cases SET status = 'PENDIENTE_ASIGNACION'
        WHERE id = ? AND status = 'EN_REVISION'`,
      [row.case_id]
    );
    await platformSvc.notifyAdmins({
      type: 'preacceptance',
      title: 'Pre-aceptación vencida',
      body: `El abogado no respondió el caso ${row.case_code}. Vuelve a la cola.`,
      link: '/dashboard-admin.html#cases'
    });
  }
  return expired.length;
}

async function createPreacceptance({ caseId, lawyerId, createdBy }) {
  const id = Number(caseId);
  const lid = Number(lawyerId);
  if (!Number.isInteger(id) || !Number.isInteger(lid)) {
    throw httpError(400, 'Expediente o abogado inválido');
  }

  const [caseRows] = await pool.execute(
    `SELECT c.id, c.case_code, c.title, c.description, c.case_type, c.priority,
            c.status, c.storage_limit_mb, c.referral_lawyer_id, c.source,
            (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id) AS documents_count
       FROM cases c WHERE c.id = ? LIMIT 1`,
    [id]
  );
  if (!caseRows.length) throw httpError(404, 'Expediente no encontrado');
  const caseRow = caseRows[0];

  const [lawyers] = await pool.execute(
    `SELECT id, full_name, email, role, is_active, kyc_status, lawyer_public_id
       FROM users WHERE id = ? AND role = 'lawyer' LIMIT 1`,
    [lid]
  );
  if (!lawyers.length || !lawyers[0].is_active) {
    throw httpError(400, 'El abogado no está activo');
  }
  if (lawyers[0].kyc_status !== 'APROBADO') {
    throw httpError(400, 'El abogado debe tener su KYC aprobado para recibir casos');
  }

  const [access] = await pool.execute(
    `SELECT 1 FROM case_lawyer_access
      WHERE case_id = ? AND lawyer_id = ? AND is_active = 1 AND revoked_at IS NULL LIMIT 1`,
    [id, lid]
  );
  if (access.length) throw httpError(409, 'El abogado ya tiene acceso a este expediente');

  const [existing] = await pool.execute(
    `SELECT id, lawyer_id, status FROM case_preacceptances
      WHERE case_id = ? AND status = 'PENDIENTE' LIMIT 1`,
    [id]
  );
  if (existing.length) {
    if (Number(existing[0].lawyer_id) === lid) {
      return { id: existing[0].id, case_id: id, lawyer_id: lid, status: 'PENDIENTE', reuse: true };
    }
    throw httpError(409, 'Ya hay una pre-aceptación pendiente para este caso');
  }

  const summary = {
    case_code: caseRow.case_code,
    title: redactContact(cleanText(caseRow.title, 200)),
    case_type: caseRow.case_type,
    priority: caseRow.priority,
    description: redactContact(cleanText(caseRow.description || '', 500)),
    documents_count: Number(caseRow.documents_count || 0),
    client_kyc: 'Verificado',
    note: 'No verás nombre, contacto, documentos ni dirección del cliente hasta aceptar.'
  };

  const [r] = await pool.execute(
    `INSERT INTO case_preacceptances
      (case_id, lawyer_id, status, summary, expires_at, created_by)
     VALUES (?,?, 'PENDIENTE', ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR), ?)`,
    [id, lid, JSON.stringify(summary), PREACCEPT_HOURS, createdBy || null]
  );

  await pool.execute(
    `UPDATE cases SET status = 'EN_REVISION',
            referral_lawyer_id = COALESCE(referral_lawyer_id, ?)
      WHERE id = ? AND status IN ('PENDIENTE_ASIGNACION','EN_REVISION')`,
    [lid, id]
  );

  await platformSvc.notifyUser(lid, {
    type: 'preacceptance',
    title: 'Nuevo caso para pre-aceptar',
    body: `Tienes ${PREACCEPT_HOURS} horas para aceptar o rechazar el caso ${caseRow.case_code}.`,
    link: '/dashboard-lawyer.html#preacceptance'
  });

  return {
    id: r.insertId,
    case_id: id,
    lawyer_id: lid,
    status: 'PENDIENTE',
    expires_at: new Date(Date.now() + PREACCEPT_HOURS * 3600 * 1000).toISOString(),
    summary
  };
}

async function listForLawyer(lawyerId) {
  await expireStale();
  const [rows] = await pool.execute(
    `SELECT p.*, c.case_code
       FROM case_preacceptances p
       JOIN cases c ON c.id = p.case_id
      WHERE p.lawyer_id = ?
      ORDER BY FIELD(p.status,'PENDIENTE','ACEPTADO','RECHAZADO','EXPIRADO'), p.created_at DESC
      LIMIT 100`,
    [lawyerId]
  );
  return rows.map((r) => ({ ...serialize(r), case_code: r.case_code }));
}

async function acceptPreacceptance(id, lawyerId) {
  await expireStale();
  const preId = Number(id);
  const conn = await pool.getConnection();
  let pre;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT p.*, c.client_id, c.case_code, c.status AS case_status
         FROM case_preacceptances p JOIN cases c ON c.id = p.case_id
        WHERE p.id = ? AND p.lawyer_id = ? FOR UPDATE`,
      [preId, lawyerId]
    );
    if (!rows.length) throw httpError(404, 'Solicitud de pre-aceptación no encontrada');
    pre = rows[0];
    if (pre.status !== 'PENDIENTE') {
      throw httpError(409, `Esta solicitud ya fue respondida (${pre.status})`);
    }
    if (new Date(pre.expires_at).getTime() < Date.now()) {
      await conn.execute(
        `UPDATE case_preacceptances SET status='EXPIRADO', responded_at=UTC_TIMESTAMP() WHERE id=?`,
        [preId]
      );
      await conn.commit();
      throw httpError(410, 'El tiempo límite para aceptar venció', 'PREACCEPT_EXPIRED');
    }

    const [admins] = await conn.execute(
      `SELECT id FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY id ASC LIMIT 1`
    );
    const grantedBy = admins[0]?.id || lawyerId;

    await conn.execute(
      `UPDATE case_preacceptances
          SET status = 'ACEPTADO', responded_at = UTC_TIMESTAMP()
        WHERE id = ?`,
      [preId]
    );
    await conn.execute(
      `INSERT INTO case_lawyer_access
        (case_id, lawyer_id, granted_by, is_lead, is_active)
       VALUES (?,?,?,1,1)
       ON DUPLICATE KEY UPDATE is_active = 1, revoked_at = NULL, granted_by = VALUES(granted_by)`,
      [pre.case_id, lawyerId, grantedBy]
    );
    await conn.execute(
      `UPDATE cases SET status = 'ASIGNADO' WHERE id = ? AND status <> 'ARCHIVADO'`,
      [pre.case_id]
    );
    await conn.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
       VALUES (?,?, 'ASIGNACION', ?, 0)`,
      [pre.case_id, lawyerId, `Caso aceptado por el abogado (pre-aceptación ${preId})`]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  await platformSvc.notifyUser(pre.client_id, {
    type: 'preacceptance',
    title: 'Tu abogado aceptó el caso',
    body: `El caso ${pre.case_code} fue aceptado. Ya puedes comunicarte dentro de la plataforma.`,
    link: `/case-detail.html?id=${pre.case_id}`
  });
  await platformSvc.notifyAdmins({
    type: 'preacceptance',
    title: 'Caso aceptado',
    body: `El abogado aceptó el caso ${pre.case_code}.`,
    link: '/dashboard-admin.html#cases'
  });

  return { accepted: true, preacceptance_id: preId, case_id: pre.case_id };
}

async function rejectPreacceptance(id, lawyerId, reason) {
  const preId = Number(id);
  const cleanReason = cleanText(reason, 600);
  if (cleanReason.length < 3) throw httpError(400, 'Indica el motivo del rechazo');
  const [rows] = await pool.execute(
    `SELECT p.*, c.case_code, c.client_id
       FROM case_preacceptances p JOIN cases c ON c.id = p.case_id
      WHERE p.id = ? AND p.lawyer_id = ? LIMIT 1`,
    [preId, lawyerId]
  );
  if (!rows.length) throw httpError(404, 'Solicitud no encontrada');
  const pre = rows[0];
  if (pre.status !== 'PENDIENTE') {
    throw httpError(409, `La solicitud ya fue respondida (${pre.status})`);
  }
  await pool.execute(
    `UPDATE case_preacceptances
        SET status = 'RECHAZADO', responded_at = UTC_TIMESTAMP(), reason = ?
      WHERE id = ?`,
    [cleanReason, preId]
  );
  await pool.execute(
    `UPDATE cases SET status = 'PENDIENTE_ASIGNACION'
      WHERE id = ? AND status IN ('EN_REVISION','PENDIENTE_ASIGNACION')`,
    [pre.case_id]
  );
  await platformSvc.notifyAdmins({
    type: 'preacceptance',
    title: 'Caso rechazado por abogado',
    body: `${pre.case_code}: ${cleanReason}`,
    link: '/dashboard-admin.html#cases'
  });
  await platformSvc.notifyUser(pre.client_id, {
    type: 'preacceptance',
    title: 'El abogado no aceptó el caso',
    body: 'La plataforma revisará tu caso y asignará otro abogado especializado.',
    link: `/case-detail.html?id=${pre.case_id}`
  });
  return { rejected: true, preacceptance_id: preId };
}

async function getLatestForCase(caseId) {
  const [rows] = await pool.execute(
    `SELECT p.*, u.full_name AS lawyer_name, u.lawyer_public_id
       FROM case_preacceptances p
       JOIN users u ON u.id = p.lawyer_id
      WHERE p.case_id = ?
      ORDER BY p.created_at DESC LIMIT 1`,
    [caseId]
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    ...serialize(r),
    lawyer_name: r.lawyer_name,
    lawyer_public_id: r.lawyer_public_id
  };
}

async function adminList({ status } = {}) {
  await expireStale();
  const params = [];
  let where = '';
  if (status) { where = 'WHERE p.status = ?'; params.push(status); }
  const [rows] = await pool.execute(
    `SELECT p.*, c.case_code, c.title AS case_title, c.status AS case_status,
            u.full_name AS lawyer_name, u.email AS lawyer_email,
            cl.full_name AS client_name, cl.email AS client_email
       FROM case_preacceptances p
       JOIN cases c ON c.id = p.case_id
       JOIN users u ON u.id = p.lawyer_id
       JOIN users cl ON cl.id = c.client_id
       ${where}
      ORDER BY FIELD(p.status,'PENDIENTE','ACEPTADO','RECHAZADO','EXPIRADO'),
               p.created_at DESC LIMIT 200`,
    params
  );
  return rows.map((r) => ({
    ...serialize(r),
    case_code: r.case_code,
    case_title: r.case_title,
    case_status: r.case_status,
    lawyer_name: r.lawyer_name,
    lawyer_email: r.lawyer_email,
    client_name: r.client_name,
    client_email: r.client_email
  }));
}

async function queueCases() {
  const [rows] = await pool.execute(
    `SELECT c.id, c.case_code, c.title, c.case_type, c.priority, c.status,
            c.source, c.created_at, u.full_name AS client_name, u.email AS client_email,
            (SELECT COUNT(*) FROM case_preacceptances p
              WHERE p.case_id = c.id AND p.status = 'PENDIENTE') AS pending_preacceptances
       FROM cases c JOIN users u ON u.id = c.client_id
      WHERE c.status IN ('PENDIENTE_ASIGNACION','EN_REVISION')
        AND NOT EXISTS (
          SELECT 1 FROM case_lawyer_access cla
           WHERE cla.case_id = c.id AND cla.is_active = 1 AND cla.revoked_at IS NULL
        )
      ORDER BY c.created_at ASC`
  );
  return rows;
}

module.exports = {
  PREACCEPT_HOURS,
  expireStale,
  createPreacceptance,
  listForLawyer,
  acceptPreacceptance,
  rejectPreacceptance,
  getLatestForCase,
  adminList,
  queueCases
};
