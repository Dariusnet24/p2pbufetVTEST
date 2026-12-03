// backend/services/storageQuota.service.js
// Cuota de almacenamiento por expediente.
// El límite se guarda en `cases.storage_limit_mb` y el consumo se calcula
// sumando los documentos vinculados al caso.

const { pool } = require('../config/db');

const DEFAULT_LIMIT_MB = 100;
const MAX_LIMIT_MB = 10240; // 10 GB por caso, configurable por admin

function httpError(status, message, code, details) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  if (details) err.details = details;
  return err;
}

function toMb(bytes) {
  return Math.round((Number(bytes) / (1024 * 1024)) * 100) / 100;
}

async function getCaseUsage(caseId) {
  const [rows] = await pool.execute(
    `SELECT c.id, c.storage_limit_mb,
            COALESCE((
              SELECT SUM(COALESCE(d.file_size_bytes, d.file_size_kb * 1024, 0))
                FROM documents d
               WHERE d.case_id = c.id
            ), 0) AS used_bytes
       FROM cases c
      WHERE c.id = ? LIMIT 1`,
    [caseId]
  );

  if (!rows.length) throw httpError(404, 'Expediente no encontrado');

  const limitMb = Number(rows[0].storage_limit_mb || DEFAULT_LIMIT_MB);
  const usedBytes = Number(rows[0].used_bytes || 0);
  const limitBytes = limitMb * 1024 * 1024;

  return {
    case_id: Number(caseId),
    limit_mb: limitMb,
    used_bytes: usedBytes,
    used_mb: toMb(usedBytes),
    remaining_mb: Math.max(0, toMb(limitBytes - usedBytes)),
    percent: limitBytes > 0
      ? Math.min(100, Math.round((usedBytes / limitBytes) * 1000) / 10)
      : 0
  };
}

/**
 * Bloquea la subida si el cliente/abogado supera la cuota de su caso.
 * El admin puede subir sin límite (soporte/evidencia).
 */
async function assertCanStore({ caseId, bytes, role }) {
  const usage = await getCaseUsage(caseId);

  if (role === 'admin') return usage;

  const incoming = Number(bytes) || 0;
  const limitBytes = usage.limit_mb * 1024 * 1024;

  if (usage.used_bytes + incoming > limitBytes) {
    const incomingMb = toMb(incoming);
    throw httpError(
      413,
      `El expediente alcanzó su límite de almacenamiento (${usage.limit_mb} MB). ` +
      `Usado: ${usage.used_mb} MB; este archivo: ${incomingMb} MB. ` +
      'Contacta al bufete para ampliar la capacidad de tu caso.',
      'STORAGE_QUOTA_EXCEEDED',
      {
        limit_mb: usage.limit_mb,
        used_mb: usage.used_mb,
        incoming_mb: incomingMb,
        remaining_mb: usage.remaining_mb
      }
    );
  }

  return usage;
}

async function setCaseLimit(caseId, limitMb) {
  const limit = Number(limitMb);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT_MB) {
    throw httpError(
      400,
      `El límite debe ser un entero entre 1 y ${MAX_LIMIT_MB} MB`
    );
  }

  const [rows] = await pool.execute(
    `SELECT id FROM cases WHERE id = ? LIMIT 1`,
    [caseId]
  );
  if (!rows.length) throw httpError(404, 'Expediente no encontrado');

  await pool.execute(
    `UPDATE cases SET storage_limit_mb = ? WHERE id = ?`,
    [limit, caseId]
  );

  return getCaseUsage(caseId);
}

module.exports = {
  DEFAULT_LIMIT_MB,
  MAX_LIMIT_MB,
  getCaseUsage,
  assertCanStore,
  setCaseLimit
};
