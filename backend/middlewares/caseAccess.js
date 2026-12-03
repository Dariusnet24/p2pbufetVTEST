// backend/middlewares/caseAccess.js
// Control de acceso a expedientes. Se aplica a TODAS las rutas que reciben
// un case_id (params o body). Un recurso ajeno responde 404 para no revelar
// su existencia (anti-IDOR / enumeración).

const { pool } = require('../config/db');

/**
 * Filtro de scope para listados.
 * - admin: ve todo
 * - lawyer: solo casos con acceso activo en case_lawyer_access
 * - client: solo sus propios casos
 */
function scopeFilter(tableName) {
  return async (req, res, next) => {
    try {
      const { role, id: userId } = req.user;

      if (role === 'admin') {
        req.scope = { clause: '1=1', params: [] };
        return next();
      }

      if (role === 'lawyer') {
        const [rows] = await pool.execute(
          `SELECT case_id FROM case_lawyer_access
            WHERE lawyer_id = ? AND is_active = 1 AND revoked_at IS NULL`,
          [userId]
        );
        const caseIds = rows.map((r) => r.case_id);

        if (!caseIds.length) {
          req.scope = { clause: '1=0', params: [] };
          return next();
        }

        const placeholders = caseIds.map(() => '?').join(',');
        const column = {
          cases: 'c.id',
          appointments: 'a.case_id',
          documents: 'd.case_id',
          payments: 'po.case_id'
        }[tableName];

        if (!column) {
          return res.status(500).json({ error: 'Scope no soportado' });
        }

        req.scope = {
          clause: `${column} IN (${placeholders})`,
          params: caseIds
        };
        return next();
      }

      // Cliente
      if (tableName === 'cases') {
        req.scope = { clause: 'c.client_id = ?', params: [userId] };
      } else if (tableName === 'appointments') {
        req.scope = { clause: 'a.client_id = ?', params: [userId] };
      } else if (tableName === 'documents') {
        req.scope = {
          clause: 'd.case_id IN (SELECT id FROM cases WHERE client_id = ?)',
          params: [userId]
        };
      } else if (tableName === 'payments') {
        req.scope = { clause: 'po.user_id = ?', params: [userId] };
      } else {
        req.scope = { clause: '1=0', params: [] };
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

async function loadCaseForUser(caseId, user) {
  const { role, id: userId } = user;

  if (role === 'admin') {
    const [rows] = await pool.execute(
      `SELECT id, client_id, status, case_code FROM cases WHERE id = ? LIMIT 1`,
      [caseId]
    );
    return rows[0] || null;
  }

  if (role === 'lawyer') {
    const [rows] = await pool.execute(
      `SELECT c.id, c.client_id, c.status, c.case_code
         FROM cases c
         JOIN case_lawyer_access cla ON cla.case_id = c.id
        WHERE c.id = ?
          AND cla.lawyer_id = ?
          AND cla.is_active = 1
          AND cla.revoked_at IS NULL
        LIMIT 1`,
      [caseId, userId]
    );
    return rows[0] || null;
  }

  const [rows] = await pool.execute(
    `SELECT id, client_id, status, case_code
       FROM cases WHERE id = ? AND client_id = ? LIMIT 1`,
    [caseId, userId]
  );
  return rows[0] || null;
}

/**
 * Verificación de acceso a un caso específico (req.params.id / caseId).
 */
async function assertCaseAccess(req, res, next) {
  try {
    const raw = req.params.id ?? req.params.caseId;
    const caseId = Number(raw);

    if (!Number.isInteger(caseId) || caseId <= 0) {
      return res.status(400).json({ error: 'ID de expediente inválido' });
    }

    const caseRow = await loadCaseForUser(caseId, req.user);
    if (!caseRow) {
      return res.status(404).json({ error: 'Expediente no encontrado' });
    }

    req.case = caseRow;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Igual que assertCaseAccess pero toma el case_id del body (multipart/JSON).
 */
async function assertCaseAccessFromBody(req, res, next) {
  const raw = req.body?.case_id ?? req.body?.caseId;
  if (raw === undefined || raw === null || raw === '') {
    return res.status(400).json({
      error: 'Debes indicar el expediente (case_id) al que pertenece el recurso'
    });
  }

  req.params.caseId = String(raw);
  return assertCaseAccess(req, res, next);
}

module.exports = {
  scopeFilter,
  assertCaseAccess,
  assertCaseAccessFromBody,
  loadCaseForUser
};
