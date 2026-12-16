// backend/services/platform.service.js
// Planes, membresías, políticas, IDs públicos de abogados y notificaciones.
const crypto = require('crypto');
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const { signMediaUrl } = require('../utils/signedUrl');

const SERVICE_TYPES = Object.freeze({
  CONSULTA: { label: 'Consulta / asesoría', min: 1, max: 40, suggested: 20 },
  TRAMITE: { label: 'Trámite / escrito', min: 5, max: 25, suggested: 10 },
  PRESENCIAL: { label: 'Servicio presencial', min: 5, max: 20, suggested: 10 },
  LITIGIO: { label: 'Litigio / alta cuantía', min: 5, max: 8, suggested: 8 },
  URGENCIA: { label: 'Urgencia', min: 5, max: 15, suggested: 10 },
  OTRO: { label: 'Otro', min: 1, max: 40, suggested: 10 }
});

const MAX_MARKUP = 1000;
const MAX_PRICE = 1000000;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function money(n) {
  const v = Number(n || 0);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

function normalizeServiceType(value) {
  const key = String(value || 'OTRO').toUpperCase();
  return SERVICE_TYPES[key] ? key : 'OTRO';
}

// ------------------------------------------------------------------
// Planes
// ------------------------------------------------------------------
async function listPlans({ includeInactive = false } = {}) {
  const [rows] = await pool.execute(
    `SELECT * FROM plans ${includeInactive ? '' : 'WHERE is_active = 1'}
      ORDER BY sort_order ASC, monthly_price ASC`
  );
  return rows.map((p) => ({
    ...p,
    monthly_price: money(p.monthly_price),
    quarterly_price: money(p.quarterly_price),
    annual_price: money(p.annual_price),
    max_markup_pct: money(p.max_markup_pct),
    features: typeof p.features === 'string' ? safeJson(p.features) : p.features
  }));
}

function safeJson(value) {
  try { return JSON.parse(value); } catch { return null; }
}

async function getPlanByCode(code) {
  const [rows] = await pool.execute(
    `SELECT * FROM plans WHERE code = ? LIMIT 1`,
    [String(code || '').toUpperCase()]
  );
  if (!rows.length) throw httpError(404, 'Plan no encontrado');
  return rows[0];
}

async function getLawyerPlan(lawyerId) {
  const [rows] = await pool.execute(
    `SELECT u.plan_code, p.*
       FROM users u
       LEFT JOIN plans p ON p.code = u.plan_code
      WHERE u.id = ? LIMIT 1`,
    [lawyerId]
  );
  if (!rows.length) throw httpError(404, 'Abogado no encontrado');
  const plan = rows[0];
  if (!plan.id) return getPlanByCode('BRONCE');
  return plan;
}

async function createPlan(input) {
  const code = cleanText(input.code, 30).toUpperCase().replace(/[^A-Z0-9_]/g, '');
  if (code.length < 3) throw httpError(400, 'Código de plan inválido');
  const name = cleanText(input.name, 80);
  if (name.length < 3) throw httpError(400, 'Nombre de plan inválido');
  const prices = {
    monthly: money(input.monthly_price),
    quarterly: money(input.quarterly_price),
    annual: money(input.annual_price)
  };
  if (prices.monthly < 0 || prices.quarterly < 0 || prices.annual < 0) {
    throw httpError(400, 'Precios inválidos');
  }
  const maxMarkup = money(input.max_markup_pct);
  if (maxMarkup < 0 || maxMarkup > MAX_MARKUP) throw httpError(400, 'Recargo máximo inválido');

  const [r] = await pool.execute(
    `INSERT INTO plans
      (code, name, monthly_price, quarterly_price, annual_price, max_markup_pct,
       email_accounts, storage_limit_mb, features, is_active, sort_order)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [code, name, prices.monthly, prices.quarterly, prices.annual, maxMarkup,
      Math.max(0, Number(input.email_accounts) || 0),
      Math.max(0, Number(input.storage_limit_mb) || 30),
      JSON.stringify(input.features || {}),
      input.is_active === false ? 0 : 1,
      Number(input.sort_order) || 0]
  );
  return { id: r.insertId, code, ...prices, max_markup_pct: maxMarkup };
}

async function updatePlan(id, input) {
  const planId = Number(id);
  const [rows] = await pool.execute('SELECT * FROM plans WHERE id = ? LIMIT 1', [planId]);
  if (!rows.length) throw httpError(404, 'Plan no encontrado');
  const current = rows[0];
  const name = input.name !== undefined ? cleanText(input.name, 80) : current.name;
  const monthly = input.monthly_price !== undefined ? money(input.monthly_price) : money(current.monthly_price);
  const quarterly = input.quarterly_price !== undefined ? money(input.quarterly_price) : money(current.quarterly_price);
  const annual = input.annual_price !== undefined ? money(input.annual_price) : money(current.annual_price);
  const maxMarkup = input.max_markup_pct !== undefined ? money(input.max_markup_pct) : money(current.max_markup_pct);
  if (maxMarkup < 0 || maxMarkup > MAX_MARKUP) throw httpError(400, 'Recargo máximo inválido');

  await pool.execute(
    `UPDATE plans SET name=?, monthly_price=?, quarterly_price=?, annual_price=?,
       max_markup_pct=?, email_accounts=?, storage_limit_mb=?, features=?,
       is_active=?, sort_order=? WHERE id=?`,
    [
      name, monthly, quarterly, annual, maxMarkup,
      input.email_accounts !== undefined ? Math.max(0, Number(input.email_accounts) || 0) : current.email_accounts,
      input.storage_limit_mb !== undefined ? Math.max(0, Number(input.storage_limit_mb) || 30) : current.storage_limit_mb,
      JSON.stringify(input.features !== undefined ? input.features : (safeJson(current.features) || {})),
      input.is_active !== undefined ? (input.is_active ? 1 : 0) : current.is_active,
      input.sort_order !== undefined ? Number(input.sort_order) || 0 : current.sort_order,
      planId
    ]
  );
  return { id: planId, updated: true };
}

async function deletePlan(id) {
  const [rows] = await pool.execute('SELECT id, code FROM plans WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) throw httpError(404, 'Plan no encontrado');
  const [used] = await pool.execute('SELECT COUNT(*) AS n FROM users WHERE plan_code = ?', [rows[0].code]);
  if (Number(used[0].n) > 0) {
    await pool.execute('UPDATE plans SET is_active = 0 WHERE id = ?', [id]);
    return { deleted: true, id: Number(id), deactivated: true };
  }
  await pool.execute('DELETE FROM plans WHERE id = ?', [id]);
  return { deleted: true, id: Number(id), deactivated: false };
}

// ------------------------------------------------------------------
// Cálculo de precio (base del abogado + recargo de la plataforma)
// ------------------------------------------------------------------
async function computeServicePricing({
  basePriceUsd,
  serviceType,
  planCode,
  markupPct = null
}) {
  const base = money(basePriceUsd);
  if (base <= 0 || base > MAX_PRICE) {
    throw httpError(400, `El precio base debe estar entre 0.01 y ${MAX_PRICE} USD`);
  }
  const type = normalizeServiceType(serviceType);
  const typeCfg = SERVICE_TYPES[type];
  const plan = await getPlanByCode(planCode || 'BRONCE');
  const planMax = money(plan.max_markup_pct);

  let min;
  let max;
  if (planMax <= 0) {
    min = 0;
    max = 0;
  } else {
    max = Math.min(planMax, typeCfg.max);
    if (max < 0) max = 0;
    min = Math.min(max, Math.max(1, typeCfg.min));
    if (planMax < typeCfg.min) min = planMax;
  }

  let applied = typeCfg.suggested;
  if (markupPct !== null && markupPct !== undefined && markupPct !== '') {
    applied = money(markupPct);
    if (applied < min || applied > max) {
      throw httpError(
        400,
        `El recargo debe estar entre ${min}% y ${max}% para este plan y tipo de servicio`
      );
    }
  } else {
    applied = Math.min(max, Math.max(min, typeCfg.suggested));
  }

  const platformFee = money(base * applied / 100);
  const clientPrice = money(base + platformFee);

  return {
    base_price_usd: base,
    service_type: type,
    plan_code: plan.code,
    plan_max_markup_pct: planMax,
    min_markup_pct: min,
    max_markup_pct: max,
    markup_pct: applied,
    platform_fee_usd: platformFee,
    price_usd: clientPrice
  };
}

// ------------------------------------------------------------------
// ID público de abogado
// ------------------------------------------------------------------
async function ensureLawyerPublicId(userId) {
  const [rows] = await pool.execute(
    `SELECT lawyer_public_id, role FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  if (!rows.length) throw httpError(404, 'Usuario no encontrado');
  if (rows[0].lawyer_public_id) return rows[0].lawyer_public_id;
  if (rows[0].role !== 'lawyer') return null;

  for (let i = 0; i < 20; i += 1) {
    const code = 'ABG-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const [dup] = await pool.execute(
      'SELECT 1 FROM users WHERE lawyer_public_id = ? LIMIT 1',
      [code]
    );
    if (!dup.length) {
      await pool.execute('UPDATE users SET lawyer_public_id = ? WHERE id = ?', [code, userId]);
      return code;
    }
  }
  throw httpError(503, 'No se pudo generar el ID público del abogado');
}

async function lookupLawyer(publicId) {
  const code = String(publicId || '').trim().toUpperCase();
  if (!/^ABG-[A-Z0-9]{4,16}$/.test(code)) return null;
  const [rows] = await pool.execute(
    `SELECT id, full_name, avatar_storage_key, specialties, firm_name, bio,
            kyc_status, is_active, plan_code, lawyer_public_id
       FROM users WHERE lawyer_public_id = ? AND role = 'lawyer' LIMIT 1`,
    [code]
  );
  if (!rows.length) return null;
  const l = rows[0];
  return {
    id: l.id,
    full_name: l.full_name,
    public_id: l.lawyer_public_id,
    specialties: l.specialties || null,
    firm_name: l.firm_name || null,
    bio: l.bio || null,
    kyc_status: l.kyc_status,
    is_active: Boolean(l.is_active),
    plan_code: l.plan_code,
    avatar_url: l.avatar_storage_key ? signMediaUrl('avatar', l.id).url : null
  };
}

async function getLawyerById(lawyerId) {
  const [rows] = await pool.execute(
    `SELECT id, email, full_name, lawyer_public_id, plan_code, kyc_status,
            is_active, specialties, firm_name, avatar_storage_key
       FROM users WHERE id = ? AND role = 'lawyer' LIMIT 1`,
    [lawyerId]
  );
  return rows[0] || null;
}

async function setPreferredLawyer(clientId, publicId) {
  if (!publicId) {
    await pool.execute('UPDATE users SET preferred_lawyer_id = NULL WHERE id = ?', [clientId]);
    return { preferred_lawyer: null };
  }
  const lawyer = await lookupLawyer(publicId);
  if (!lawyer || !lawyer.is_active) throw httpError(404, 'ID de abogado no válido o inactivo');
  await pool.execute(
    'UPDATE users SET preferred_lawyer_id = ? WHERE id = ?',
    [lawyer.id, clientId]
  );
  return { preferred_lawyer: lawyer };
}

// ------------------------------------------------------------------
// KYC gate
// ------------------------------------------------------------------
async function assertKycApproved(user) {
  if (!user || user.role === 'admin') return;
  const [rows] = await pool.execute(
    'SELECT kyc_status FROM users WHERE id = ? LIMIT 1',
    [user.id]
  );
  if (!rows.length || rows[0].kyc_status !== 'APROBADO') {
    throw httpError(
      403,
      'Debes completar y aprobar tu verificación KYC antes de continuar.',
      'KYC_REQUIRED'
    );
  }
}

// ------------------------------------------------------------------
// Membresías
// ------------------------------------------------------------------
function cycleDays(cycle) {
  return cycle === 'ANNUAL' ? 365 : cycle === 'QUARTERLY' ? 90 : 30;
}

async function createMembership({ userId, planCode, cycle = 'MONTHLY', createdBy, reference }) {
  const [user] = await pool.execute(
    `SELECT id, role, full_name, email FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  if (!user.length) throw httpError(404, 'Usuario no encontrado');
  const plan = await getPlanByCode(planCode);
  const normalizedCycle = ['MONTHLY', 'QUARTERLY', 'ANNUAL'].includes(cycle) ? cycle : 'MONTHLY';
  const amount = normalizedCycle === 'ANNUAL'
    ? money(plan.annual_price)
    : normalizedCycle === 'QUARTERLY'
      ? money(plan.quarterly_price)
      : money(plan.monthly_price);

  const [r] = await pool.execute(
    `INSERT INTO memberships
      (user_id, plan_code, cycle, amount_usd, status, reference, created_by)
     VALUES (?,?,?,?, 'PENDIENTE', ?, ?)`,
    [userId, plan.code, normalizedCycle, amount, reference || null, createdBy || null]
  );
  return {
    id: r.insertId,
    user_id: Number(userId),
    plan_code: plan.code,
    cycle: normalizedCycle,
    amount_usd: amount,
    status: 'PENDIENTE'
  };
}

async function payMembership(id, adminId, reference) {
  const membershipId = Number(id);
  const [rows] = await pool.execute(
    'SELECT * FROM memberships WHERE id = ? LIMIT 1',
    [membershipId]
  );
  if (!rows.length) throw httpError(404, 'Membresía no encontrada');
  const m = rows[0];
  if (m.status === 'PAGADA') return { paid: true, id: membershipId, already: true };

  const days = cycleDays(m.cycle);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `UPDATE memberships
          SET status = 'PAGADA', paid_at = UTC_TIMESTAMP(),
              starts_at = UTC_TIMESTAMP(),
              expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY),
              reference = COALESCE(?, reference)
        WHERE id = ?`,
      [days, reference || null, membershipId]
    );
    await conn.execute(
      `UPDATE users
          SET plan_code = ?,
              membership_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY)
        WHERE id = ?`,
      [m.plan_code, days, m.user_id]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  await notifyUser(m.user_id, {
    type: 'membership',
    title: 'Membresía activada',
    body: `Tu plan ${m.plan_code} quedó activo por ${days} días.`,
    link: '/dashboard-lawyer.html'
  });
  return { paid: true, id: membershipId, plan_code: m.plan_code, days };
}

async function getMembershipSummary(userId) {
  const [rows] = await pool.execute(
    `SELECT u.plan_code, u.membership_expires_at, u.corporate_email, u.email_accounts,
            p.name AS plan_name, p.max_markup_pct, p.email_accounts AS plan_email_accounts,
            p.storage_limit_mb, p.features
       FROM users u
       LEFT JOIN plans p ON p.code = u.plan_code
      WHERE u.id = ? LIMIT 1`,
    [userId]
  );
  if (!rows.length) return null;
  const row = rows[0];
  let features = row.features;
  if (typeof features === 'string') features = safeJson(features);
  const [pending] = await pool.execute(
    `SELECT id, plan_code, cycle, amount_usd, status, created_at
       FROM memberships WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );
  return {
    plan_code: row.plan_code,
    plan_name: row.plan_name,
    max_markup_pct: money(row.max_markup_pct),
    email_accounts: row.plan_email_accounts,
    storage_limit_mb: row.storage_limit_mb,
    corporate_email: row.corporate_email,
    email_accounts_active: Number(row.email_accounts || 0),
    membership_expires_at: row.membership_expires_at,
    active: row.membership_expires_at
      ? new Date(row.membership_expires_at).getTime() > Date.now()
      : false,
    features: features || {},
    latest_membership: pending[0] || null
  };
}

async function listMemberships({ status } = {}) {
  const params = [];
  let where = '';
  if (status) { where = 'WHERE m.status = ?'; params.push(status); }
  const [rows] = await pool.execute(
    `SELECT m.*, u.full_name, u.email, u.role
       FROM memberships m JOIN users u ON u.id = m.user_id
       ${where}
      ORDER BY m.created_at DESC LIMIT 200`,
    params
  );
  return rows;
}

// ------------------------------------------------------------------
// Políticas
// ------------------------------------------------------------------
function cleanAudience(audience) {
  const a = String(audience || 'ALL').toUpperCase();
  return ['ALL', 'CLIENT', 'LAWYER'].includes(a) ? a : 'ALL';
}

async function listPolicies({ publishedOnly = false, audience } = {}) {
  const params = [];
  const where = [];
  if (publishedOnly) where.push('is_published = 1');
  if (audience) { where.push('(audience = ? OR audience = \'ALL\')'); params.push(audience); }
  const [rows] = await pool.execute(
    `SELECT * FROM policies ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY title ASC`,
    params
  );
  return rows;
}

async function getPolicyBySlug(slug) {
  const [rows] = await pool.execute('SELECT * FROM policies WHERE slug = ? LIMIT 1', [slug]);
  return rows[0] || null;
}

async function createPolicy(input, adminId) {
  const slug = cleanText(input.slug, 80).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const title = cleanText(input.title, 200);
  const content = String(input.content || '').trim();
  if (slug.length < 3 || title.length < 3 || content.length < 20) {
    throw httpError(400, 'Slug, título y contenido son obligatorios');
  }
  const [r] = await pool.execute(
    `INSERT INTO policies (slug, title, audience, content, version, is_published, updated_by)
     VALUES (?,?,?,?,?,?,?)`,
    [slug, title, cleanAudience(input.audience), content,
      cleanText(input.version, 20) || '1', input.is_published === false ? 0 : 1, adminId]
  );
  return { id: r.insertId, slug, title };
}

async function updatePolicy(id, input, adminId) {
  const policyId = Number(id);
  const [rows] = await pool.execute('SELECT * FROM policies WHERE id = ? LIMIT 1', [policyId]);
  if (!rows.length) throw httpError(404, 'Política no encontrada');
  const p = rows[0];
  const title = input.title !== undefined ? cleanText(input.title, 200) : p.title;
  const content = input.content !== undefined ? String(input.content).trim() : p.content;
  const audience = input.audience !== undefined ? cleanAudience(input.audience) : p.audience;
  const version = input.version !== undefined ? (cleanText(input.version, 20) || p.version) : p.version;
  const published = input.is_published !== undefined ? (input.is_published ? 1 : 0) : p.is_published;
  if (content.length < 20) throw httpError(400, 'Contenido demasiado corto');
  await pool.execute(
    `UPDATE policies SET title=?, content=?, audience=?, version=?, is_published=?, updated_by=? WHERE id=?`,
    [title, content, audience, version, published, adminId, policyId]
  );
  return { id: policyId, updated: true, version };
}

async function deletePolicy(id) {
  const policyId = Number(id);
  const [rows] = await pool.execute('SELECT id FROM policies WHERE id = ? LIMIT 1', [policyId]);
  if (!rows.length) throw httpError(404, 'Política no encontrada');
  await pool.execute('DELETE FROM policies WHERE id = ?', [policyId]);
  return { deleted: true, id: policyId };
}

async function acceptPolicy(userId, policyId, ip) {
  const id = Number(policyId);
  const [rows] = await pool.execute('SELECT * FROM policies WHERE id = ? AND is_published = 1 LIMIT 1', [id]);
  if (!rows.length) throw httpError(404, 'Política no encontrada');
  await pool.execute(
    `INSERT INTO policy_acceptances (user_id, policy_id, version, ip_address)
     VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE accepted_at = UTC_TIMESTAMP(), ip_address = VALUES(ip_address)`,
    [userId, id, rows[0].version, ip || null]
  );
  return { accepted: true, policy_id: id, version: rows[0].version };
}

async function getPendingPolicies(user) {
  const [rows] = await pool.execute(
    `SELECT p.id, p.slug, p.title, p.version, p.audience
       FROM policies p
       LEFT JOIN policy_acceptances pa
         ON pa.policy_id = p.id AND pa.user_id = ? AND pa.version = p.version
      WHERE p.is_published = 1
        AND (p.audience = 'ALL' OR p.audience = ?)
        AND pa.id IS NULL
      ORDER BY p.title ASC`,
    [user.id, String(user.role || 'client').toUpperCase()]
  );
  return rows;
}

async function acceptAllRequiredPolicies(user, ip) {
  const pending = await getPendingPolicies(user);
  for (const p of pending) await acceptPolicy(user.id, p.id, ip);
  return { accepted: pending.length };
}

// ------------------------------------------------------------------
// Notificaciones
// ------------------------------------------------------------------
async function notifyUser(userId, { type, title, body, link }) {
  if (!userId) return;
  await pool.execute(
    `INSERT INTO notifications (user_id, type, title, body, link)
     VALUES (?,?,?,?,?)`,
    [userId, cleanText(type, 50) || 'info', cleanText(title, 200) || 'Notificación',
      cleanText(body, 1000) || null, cleanText(link, 300) || null]
  );
}

async function notifyAdmins({ type, title, body, link }) {
  const [admins] = await pool.execute(
    `SELECT id FROM users WHERE role = 'admin' AND is_active = 1`
  );
  for (const a of admins) {
    await notifyUser(a.id, { type, title, body, link });
  }
}

async function listNotifications(userId, { limit = 50 } = {}) {
  const [rows] = await pool.execute(
    `SELECT id, type, title, body, link, is_read, created_at
       FROM notifications WHERE user_id = ?
      ORDER BY created_at DESC LIMIT ?`,
    [userId, Number(limit) || 50]
  );
  const [[count]] = await pool.execute(
    `SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0`,
    [userId]
  );
  return { notifications: rows, unread: Number(count.n || 0) };
}

async function markNotificationRead(id, userId) {
  await pool.execute(
    'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  return { read: true };
}

async function markAllNotificationsRead(userId) {
  await pool.execute('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [userId]);
  return { read: true };
}

module.exports = {
  SERVICE_TYPES,
  normalizeServiceType,
  listPlans,
  getPlanByCode,
  getLawyerPlan,
  createPlan,
  updatePlan,
  deletePlan,
  computeServicePricing,
  ensureLawyerPublicId,
  lookupLawyer,
  getLawyerById,
  setPreferredLawyer,
  assertKycApproved,
  createMembership,
  payMembership,
  getMembershipSummary,
  listMemberships,
  listPolicies,
  getPolicyBySlug,
  createPolicy,
  updatePolicy,
  deletePolicy,
  acceptPolicy,
  getPendingPolicies,
  acceptAllRequiredPolicies,
  notifyUser,
  notifyAdmins,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead
};
