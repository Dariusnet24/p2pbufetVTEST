// backend/middlewares/auditLog.js
const { pool } = require('../config/db');
const logger = require('../utils/logger');

const SENSITIVE_PATHS = [
  { re: /^\/api\/auth\/login/,     action: 'LOGIN' },
  { re: /^\/api\/cases\/\d+$/,     action: 'VIEW_CASE' },
  { re: /^\/api\/documents\/upload/, action: 'UPLOAD_DOC' },
  { re: /^\/api\/appointments/,    action: 'VIEW_APPT' },
  { re: /^\/api\/payments/,        action: 'PAYMENT' },
  { re: /^\/api\/admin\//,         action: 'ADMIN_ACTION' }
];

function auditLog(req, res, next) {
  const match = SENSITIVE_PATHS.find(p => p.re.test(req.originalUrl));
  if (!match) return next();

  // Capturar la respuesta para saber si tuvo éxito
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    const entityId = Number(req.params.id) || null;
    pool.execute(
      `INSERT INTO audit_log
        (user_id, action, entity, entity_id, ip_address, user_agent)
       VALUES (?,?,?,?,?,?)`,
      [
        req.user?.id || null,
        match.action,
        req.baseUrl.split('/')[2] || null,
        entityId,
        req.ip,
        (req.headers['user-agent'] || '').slice(0, 255)
      ]
    ).catch(e => logger.warn({ e: e.message }, 'auditLog insert failed'));
    return originalJson(body);
  };
  next();
}

module.exports = { auditLog };