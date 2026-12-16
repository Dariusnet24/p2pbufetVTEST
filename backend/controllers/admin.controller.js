// backend/controllers/admin.controller.js
const { pool } = require('../config/db');
const settings = require('../services/settings.service');
const caseSvc = require('../services/case.service');
const quotaSvc = require('../services/storageQuota.service');
const platformSvc = require('../services/platform.service');
const { hashPassword } = require('../services/auth.service');
const { body, validationResult } = require('express-validator');
const { cleanText } = require('../utils/sanitize');
const logger = require('../utils/logger');

async function metrics(_req, res, next) {
  try {
    const [rows] = await pool.execute(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE role='client') AS clients,
        (SELECT COUNT(*) FROM users WHERE role='lawyer') AS lawyers,
        (SELECT COUNT(*) FROM cases) AS total_cases,
        (SELECT COUNT(*) FROM cases WHERE status='PENDIENTE_ASIGNACION') AS cases_pending,
        (SELECT COUNT(*) FROM cases WHERE status='EN_PROGRESO') AS cases_progress,
        (SELECT COUNT(*) FROM cases WHERE status='CONCLUIDO') AS cases_done,
        (SELECT COUNT(*) FROM appointments WHERE status='PROGRAMADA') AS appt_pending,
        (SELECT COUNT(*) FROM payment_orders WHERE status='REPORTADO') AS payments_pending,
        (SELECT COUNT(*) FROM documents) AS docs_total
    `);
    return res.json({ success: true, metrics: rows[0] });
  } catch (err) {
    return next(err);
  }
}

async function listUsers(_req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, email, full_name, phone, role, is_active,
              totp_enabled, plan_code, kyc_status, lawyer_public_id,
              corporate_email, membership_expires_at,
              created_at, last_login_at
         FROM users ORDER BY created_at DESC LIMIT 500`
    );
    return res.json({ success: true, users: rows });
  } catch (err) {
    return next(err);
  }
}

async function listLawyers(_req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, email, full_name, is_active, plan_code, kyc_status,
              lawyer_public_id, specialties, firm_name
         FROM users WHERE role = 'lawyer' AND is_active = 1
         ORDER BY full_name ASC`
    );
    return res.json({ success: true, lawyers: rows });
  } catch (err) {
    return next(err);
  }
}

const createUserValidators = [
  body('email').isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 10, max: 200 }),
  body('full_name').isString().trim().isLength({ min: 3, max: 150 }),
  body('role').isIn(['client', 'lawyer', 'admin']),
  body('phone').optional({ values: 'falsy' }).isString().isLength({ max: 30 })
];

async function createUser(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }

    const email = String(req.body.email || '').trim().toLowerCase();
    const fullName = cleanText(req.body.full_name, 150);
    const phone = cleanText(req.body.phone, 30) || null;
    const role = req.body.role;
    const hash = await hashPassword(req.body.password);

    const [r] = await pool.execute(
      `INSERT INTO users (email, password_hash, full_name, phone, role, is_active)
       VALUES (?,?,?,?,?,1)`,
      [email, hash, fullName, phone, role]
    );

    logger.info(
      { adminId: req.user.id, userId: r.insertId, role },
      'Usuario creado por admin'
    );
    if (role === 'lawyer') await platformSvc.ensureLawyerPublicId(r.insertId);

    return res.status(201).json({ success: true, user_id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Email ya registrado' });
    }
    return next(err);
  }
}

async function toggleUserActive(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    if (id === Number(req.user.id)) {
      return res.status(400).json({
        error: 'No puedes desactivar tu propia cuenta de administrador'
      });
    }

    const [rows] = await pool.execute(
      `SELECT id, role, is_active FROM users WHERE id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'No existe' });

    const target = rows[0];

    // No dejar el sistema sin administradores activos.
    if (target.role === 'admin' && target.is_active) {
      const [admins] = await pool.execute(
        `SELECT COUNT(*) AS n FROM users WHERE role='admin' AND is_active=1`
      );
      if (Number(admins[0].n) <= 1) {
        return res.status(409).json({
          error: 'Debe existir al menos un administrador activo'
        });
      }
    }

    await pool.execute(
      `UPDATE users SET is_active = ? WHERE id = ?`,
      [target.is_active ? 0 : 1, id]
    );

    logger.info(
      { adminId: req.user.id, userId: id, active: !target.is_active },
      'Estado de usuario cambiado'
    );

    return res.json({ success: true, user_id: id, active: !target.is_active });
  } catch (err) {
    return next(err);
  }
}

// ------------------------------------------------------------------
// Administración de expedientes
// ------------------------------------------------------------------
async function deleteCase(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de expediente inválido' });
    }

    const result = await caseSvc.deleteCase(id, req.user.id);
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function archiveCase(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de expediente inválido' });
    }

    const result = await caseSvc.updateCaseStatus({
      caseId: id,
      newStatus: 'ARCHIVADO',
      adminId: req.user.id
    });

    return res.json({ success: true, archived: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function setCaseStorageLimit(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de expediente inválido' });
    }

    const raw = req.body.limit_mb ?? req.body.storage_limit_mb;
    const limit = Number(raw);
    const usage = await quotaSvc.setCaseLimit(id, limit);

    logger.info(
      { adminId: req.user.id, caseId: id, limitMb: usage.limit_mb },
      'Límite de almacenamiento de expediente actualizado'
    );

    return res.json({ success: true, storage: usage });
  } catch (err) {
    return next(err);
  }
}

async function listSettings(_req, res, next) {
  try {
    const data = await settings.listSettings();
    return res.json({ success: true, settings: data });
  } catch (err) {
    return next(err);
  }
}

async function getSetting(req, res, next) {
  try {
    const key = String(req.params.key || '');
    if (!/^[a-z0-9_]{3,40}$/.test(key)) {
      return res.status(400).json({ error: 'Clave inválida' });
    }

    const value = await settings.getSetting(key, { bypassCache: true });
    if (value === null) return res.status(404).json({ error: 'No existe' });
    return res.json({ success: true, key, value });
  } catch (err) {
    return next(err);
  }
}

async function upsertSetting(req, res, next) {
  try {
    const key = String(req.params.key || '');
    if (!/^[a-z0-9_]{3,40}$/.test(key)) {
      return res.status(400).json({ error: 'Clave inválida' });
    }

    const { value, sensitive = false } = req.body;
    if (typeof value === 'undefined') {
      return res.status(400).json({ error: 'value es requerido' });
    }
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 64 * 1024) {
      return res.status(413).json({ error: 'Configuración demasiado grande' });
    }

    await settings.setSetting(key, value, {
      sensitive: sensitive === true,
      adminId: req.user.id
    });

    logger.info(
      { adminId: req.user.id, key, sensitive: sensitive === true },
      'Configuración actualizada'
    );

    return res.json({ success: true, key });
  } catch (err) {
    return next(err);
  }
}

async function listAuditLog(req, res, next) {
  try {
    const limit = Math.max(
      1,
      Math.min(Number.parseInt(req.query.limit, 10) || 200, 500)
    );

    const [rows] = await pool.execute(
      `SELECT a.id, a.user_id, a.action, a.entity, a.entity_id,
              a.ip_address, a.created_at, u.email
         FROM audit_log a
         LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.created_at DESC
        LIMIT ${limit}`
    );
    return res.json({ success: true, audit: rows });
  } catch (err) {
    return next(err);
  }
}

async function triggerBackup(req, res, next) {
  try {
    const tables = [
      'users', 'cases', 'case_updates', 'case_lawyer_access',
      'appointments', 'documents', 'payment_orders', 'app_settings'
    ];
    const counts = {};

    for (const t of tables) {
      const [r] = await pool.execute(`SELECT COUNT(*) AS c FROM \`${t}\``);
      counts[t] = r[0].c;
    }

    logger.info({ adminId: req.user.id, counts }, 'Snapshot de backup solicitado');

    return res.json({
      success: true,
      message: 'Snapshot generado. Usar Railway Backups para restauración.',
      counts,
      ts: new Date().toISOString()
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  metrics,
  listUsers,
  listLawyers,
  createUser,
  toggleUserActive,
  deleteCase,
  archiveCase,
  setCaseStorageLimit,
  listSettings,
  getSetting,
  upsertSetting,
  listAuditLog,
  triggerBackup,
  createUserValidators
};
