// backend/middlewares/caseAccess.js
const { pool } = require('../config/db');

/**
 * Filtro de scope para listados.
 * - admin: ve todo
 * - lawyer: solo casos donde tiene acceso activo en case_lawyer_access
 * - client: solo sus propios casos
 */
function scopeFilter(tableName) {
  return async (req, res, next) => {
    try {
      const role = req.user.role;
      const userId = req.user.id;

      if (role === 'admin') {
        req.scope = { clause: '1=1', params: [] };
        return next();
      }

      if (role === 'lawyer') {
        // Lista de case_ids donde el abogado tiene acceso activo
        const [rows] = await pool.execute(
          `SELECT case_id FROM case_lawyer_access 
            WHERE lawyer_id = ? AND is_active = 1 AND revoked_at IS NULL`,
          [userId]
        );
        const caseIds = rows.map(r => r.case_id);

        if (!caseIds.length) {
          req.scope = { clause: '1=0', params: [] };
          return next();
        }

        const placeholders = caseIds.map(() => '?').join(',');
        if (tableName === 'cases') {
          req.scope = {
            clause: `c.id IN (${placeholders})`,
            params: caseIds
          };
        } else if (tableName === 'appointments') {
          req.scope = {
            clause: `a.case_id IN (${placeholders})`,
            params: caseIds
          };
        } else if (tableName === 'documents') {
          req.scope = {
            clause: `d.case_id IN (${placeholders})`,
            params: caseIds
          };
        }
        return next();
      }

      // Cliente
      if (tableName === 'cases') {
        req.scope = { clause: 'c.client_id = ?', params: [userId] };
      } else if (tableName === 'appointments') {
        req.scope = { clause: 'a.client_id = ?', params: [userId] };
      } else if (tableName === 'documents') {
        req.scope = { clause: 'd.uploaded_by = ?', params: [userId] };
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Verificación de acceso a un caso específico.
 * Aplica a TODOS los roles.
 */
async function assertCaseAccess(req, res, next) {
  try {
    const caseId = Number(req.params.id || req.params.caseId);
    if (!Number.isInteger(caseId)) {
      return res.status(400).json({ error: 'ID inválido' });
    }

    const role = req.user.role;
    const userId = req.user.id;

    let hasAccess = false;
    let caseRow = null;

    if (role === 'admin') {
      const [rows] = await pool.execute(
        `SELECT id, client_id, status FROM cases WHERE id = ? LIMIT 1`,
        [caseId]
      );
      if (rows.length) {
        hasAccess = true;
        caseRow = rows[0];
      }
    } else if (role === 'lawyer') {
      const [rows] = await pool.execute(
        `SELECT c.id, c.client_id, c.status
           FROM cases c
           JOIN case_lawyer_access cla ON cla.case_id = c.id
          WHERE c.id = ?
            AND cla.lawyer_id = ?
            AND cla.is_active = 1
            AND cla.revoked_at IS NULL
          LIMIT 1`,
        [caseId, userId]
      );
      if (rows.length) {
        hasAccess = true;
        caseRow = rows[0];
      }
    } else {
      // Cliente
      const [rows] = await pool.execute(
        `SELECT id, client_id, status FROM cases 
          WHERE id = ? AND client_id = ? LIMIT 1`,
        [caseId, userId]
      );
      if (rows.length) {
        hasAccess = true;
        caseRow = rows[0];
      }
    }

    if (!hasAccess) {
      return res.status(404).json({ error: 'Expediente no encontrado' });
    }

    req.case = caseRow;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { scopeFilter, assertCaseAccess };
