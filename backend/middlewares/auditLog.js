// backend/middlewares/auditLog.js
const { pool } = require('../config/db');
const logger = require('../utils/logger');

const SENSITIVE_PATHS = [
  { re: /^\/api\/auth\/login/, action: 'LOGIN' },
  { re: /^\/api\/auth\/refresh/, action: 'TOKEN_REFRESH' },
  { re: /^\/api\/documents\/[^/]+\/download/, action: 'DOWNLOAD_DOC' },
  { re: /^\/api\/documents\/upload/, action: 'UPLOAD_DOC' },
  { re: /^\/api\/documents\/[^/]+\/move/, action: 'MOVE_DOC' },
  { re: /^\/api\/cases\/\d+$/, action: 'VIEW_CASE' },
  { re: /^\/api\/payments\/\d+\/report/, action: 'REPORT_PAYMENT' },
  { re: /^\/api\/payments\/\d+\/review/, action: 'REVIEW_PAYMENT' },
  { re: /^\/api\/payments/, action: 'PAYMENT' },
  { re: /^\/api\/appointments/, action: 'VIEW_APPT' },
  { re: /^\/api\/admin\//, action: 'ADMIN_ACTION' }
];

function auditLog(req, res, next) {
  if (req.method === 'OPTIONS') return next();

  const match = SENSITIVE_PATHS.find((p) => p.re.test(req.originalUrl));
  if (!match) return next();

  const originalJson = res.json.bind(res);

  res.json = (body) => {
    // Solo audita respuestas exitosas.
    if (res.statusCode < 400) {
      const segments = req.originalUrl.split('?')[0].split('/').filter(Boolean);
      const entity = segments[1] || null;
      const entityId = Number(req.params.id || req.params.caseId) || null;

      pool.execute(
        `INSERT INTO audit_log
          (user_id, action, entity, entity_id, ip_address, user_agent)
         VALUES (?,?,?,?,?,?)`,
        [
          req.user?.id || null,
          match.action,
          entity,
          entityId,
          req.ip ? String(req.ip).slice(0, 45) : null,
          (req.headers['user-agent'] || '').slice(0, 255)
        ]
      ).catch((e) => logger.warn({ e: e.message }, 'auditLog insert failed'));
    }

    return originalJson(body);
  };

  return next();
}

module.exports = { auditLog };
