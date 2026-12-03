// backend/controllers/admin.controller.js
const { pool } = require('../config/db');
const settings = require('../services/settings.service');
const { hashPassword } = require('../services/auth.service');
const { body, validationResult } = require('express-validator');
const logger = require('../utils/logger');

async function metrics(req, res, next) {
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
    res.json({ success: true, metrics: rows[0] });
  } catch (err) { next(err); }
}

async function listUsers(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, email, full_name, phone, role, is_active,
              totp_enabled, created_at, last_login_at
         FROM users ORDER BY created_at DESC LIMIT 500`
    );
    res.json({ success: true, users: rows });
  } catch (err) { next(err); }
}

async function listLawyers(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, email, full_name, is_active
         FROM users WHERE role = 'lawyer' AND is_active = 1
         ORDER BY full_name ASC`
    );
    res.json({ success: true, lawyers: rows });
  } catch (err) { next(err); }
}

const createUserValidators = [
  body('email').isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 10, max: 200 }),
  body('full_name').isString().isLength({ min: 3, max: 150 }),
  body('role').isIn(['client', 'lawyer', 'admin'])
];

async function createUser(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, password, full_name, role, phone } = req.body;
    const hash = await hashPassword(password);

    const [r] = await pool.execute(
      `INSERT INTO users (email, password_hash, full_name, phone, role)
       VALUES (?,?,?,?,?)`,
      [email, hash, full_name, phone || null, role]
    );
    res.status(201).json({ success: true, user_id: r.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Email ya registrado' });
    }
    next(err);
  }
}

async function toggleUserActive(req, res, next) {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT is_active FROM users WHERE id = ?`, [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'No existe' });

    await pool.execute(
      `UPDATE users SET is_active = ? WHERE id = ?`,
      [rows[0].is_active ? 0 : 1, id]
    );
    res.json({ success: true, user_id: id, active: !rows[0].is_active });
  } catch (err) { next(err); }
}

async function listSettings(_req, res, next) {
  try {
    const data = await settings.listSettings();
    res.json({ success: true, settings: data });
  } catch (err) { next(err); }
}

async function getSetting(req, res, next) {
  try {
    const value = await settings.getSetting(req.params.key, { bypassCache: true });
    if (value === null) return res.status(404).json({ error: 'No existe' });
    res.json({ success: true, key: req.params.key, value });
  } catch (err) { next(err); }
}

async function upsertSetting(req, res, next) {
  try {
    const key = req.params.key;
    const { value, sensitive = false } = req.body;
    if (typeof value === 'undefined') {
      return res.status(400).json({ error: 'value es requerido' });
    }
    await settings.setSetting(key, value, { sensitive, adminId: req.user.id });
    res.json({ success: true, key });
  } catch (err) { next(err); }
}

async function listAuditLog(req, res, next) {
  try {
    const limit = Math.min(Number(req.query.limit) || 200, 500);
    const [rows] = await pool.execute(
      `SELECT a.*, u.email
         FROM audit_log a
         LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.created_at DESC
        LIMIT ${limit}`
    );
    res.json({ success: true, audit: rows });
  } catch (err) { next(err); }
}

async function triggerBackup(req, res, next) {
  try {
    const tables = ['users', 'cases', 'case_updates', 'case_lawyer_access',
      'appointments', 'documents', 'payment_orders', 'app_settings'];
    const dump = {};
    for (const t of tables) {
      const [r] = await pool.execute(`SELECT COUNT(*) AS c FROM \`${t}\``);
      dump[t] = r[0].c;
    }
    logger.info({ adminId: req.user.id, dump }, 'Backup snapshot solicitado');
    res.json({
      success: true,
      message: 'Snapshot generado. Usar Railway Backups para restauración.',
      counts: dump,
      ts: new Date().toISOString()
    });
  } catch (err) { next(err); }
}

module.exports = {
  metrics, listUsers, listLawyers, createUser, toggleUserActive,
  listSettings, getSetting, upsertSetting,
  listAuditLog, triggerBackup,
  createUserValidators
};
