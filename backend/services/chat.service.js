// backend/services/chat.service.js
// Chat por expediente + alertas cuando se detecta intento de contacto externo.
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const platformSvc = require('./platform.service');

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

const RULES = [
  {
    reason: 'Correo electrónico',
    re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
  },
  {
    reason: 'WhatsApp / Telegram',
    re: /\b(whatsapp|telegram|wa\.me|t\.me|signal)\b/i
  },
  {
    reason: 'Teléfono venezolano',
    re: /(?:\+?58|0)?\s?4(?:12|14|16|24|26)\s?-?\d{3}\s?-?\d{4}\b/
  },
  {
    reason: 'Posible número de contacto',
    re: /\b(?:\+?\d[\d\s().-]{8,}\d)\b/
  },
  {
    reason: 'Contacto fuera de la plataforma',
    re: /\b(llámame|llamame|escríbeme|escribeme|mi número|mi numero|mi correo|mi whatsapp|contacto directo|fuera de la plataforma|por fuera|pago directo|transferencia directa|efectivo|págame|pagame|te pago por fuera|cobrar por fuera)\b/i
  }
];

function detectExternalContact(content) {
  const text = String(content || '');
  const matches = [];
  for (const rule of RULES) {
    const m = text.match(rule.re);
    if (m) {
      matches.push({ reason: rule.reason, text: String(m[0]).slice(0, 500) });
    }
  }
  return matches;
}

async function listMessages(caseId) {
  const [rows] = await pool.execute(
    `SELECT m.id, m.case_id, m.sender_id, m.content, m.flagged, m.created_at,
            u.full_name AS sender_name, u.role AS sender_role
       FROM case_messages m
       JOIN users u ON u.id = m.sender_id
      WHERE m.case_id = ?
      ORDER BY m.created_at ASC, m.id ASC
      LIMIT 500`,
    [caseId]
  );
  return rows;
}

async function sendMessage({ caseId, senderId, content }) {
  const clean = cleanText(content, 4000);
  if (clean.length < 1) throw httpError(400, 'Mensaje vacío');
  const matches = detectExternalContact(clean);
  const flagged = matches.length ? 1 : 0;

  const [r] = await pool.execute(
    `INSERT INTO case_messages (case_id, sender_id, content, flagged)
     VALUES (?,?,?,?)`,
    [caseId, senderId, clean, flagged]
  );
  const messageId = r.insertId;

  if (flagged) {
    const reason = [...new Set(matches.map((m) => m.reason))].join(', ');
    const matched = matches.map((m) => m.text).join(' | ').slice(0, 500);
    await pool.execute(
      `INSERT INTO chat_alerts (case_id, message_id, sender_id, reason, matched_text)
       VALUES (?,?,?,?,?)`,
      [caseId, messageId, senderId, reason.slice(0, 255), matched]
    );
    await platformSvc.notifyAdmins({
      type: 'chat_alert',
      title: 'Posible contacto fuera de la plataforma',
      body: `Se detectó un posible intento en el chat del caso #${caseId}: ${reason}`,
      link: '/dashboard-admin.html#alerts'
    });
  }

  return {
    id: messageId,
    case_id: Number(caseId),
    sender_id: Number(senderId),
    content: clean,
    flagged: Boolean(flagged),
    created_at: new Date().toISOString()
  };
}

async function listAlerts({ status } = {}) {
  const params = [];
  let where = '';
  if (status) { where = 'WHERE a.status = ?'; params.push(status); }
  const [rows] = await pool.execute(
    `SELECT a.*, c.case_code, m.content AS message_content,
            u.full_name AS sender_name, u.role AS sender_role, u.email AS sender_email
       FROM chat_alerts a
       JOIN cases c ON c.id = a.case_id
       JOIN case_messages m ON m.id = a.message_id
       JOIN users u ON u.id = a.sender_id
       ${where}
      ORDER BY a.created_at DESC LIMIT 200`,
    params
  );
  return rows;
}

async function reviewAlert(id, adminId) {
  const alertId = Number(id);
  const [rows] = await pool.execute('SELECT id FROM chat_alerts WHERE id = ? LIMIT 1', [alertId]);
  if (!rows.length) throw httpError(404, 'Alerta no encontrada');
  await pool.execute(
    `UPDATE chat_alerts SET status = 'REVISADO', reviewed_by = ?, reviewed_at = UTC_TIMESTAMP()
      WHERE id = ?`,
    [adminId, alertId]
  );
  return { reviewed: true, id: alertId };
}

module.exports = {
  detectExternalContact,
  listMessages,
  sendMessage,
  listAlerts,
  reviewAlert
};
