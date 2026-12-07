// backend/services/finance.service.js
// Tabuladores por abogado, comisiones de la plataforma y balances.

const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');

const MAX_PRICE = 1000000;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function money(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function mapMoney(row, fields) {
  const out = { ...row };
  for (const field of fields) out[field] = money(out[field]);
  return out;
}

async function clientSummary(userId) {
  const [[orders]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status IN ('PENDIENTE','REPORTADO') THEN amount_usd ELSE 0 END), 0) AS pending_usd,
       COALESCE(SUM(CASE WHEN status = 'REPORTADO' THEN amount_usd ELSE 0 END), 0) AS reported_usd,
       COALESCE(SUM(CASE WHEN status = 'APROBADO' THEN amount_usd ELSE 0 END), 0) AS paid_usd,
       COUNT(*) AS orders_count
     FROM payment_orders WHERE user_id = ?`,
    [userId]
  );

  const [[cases]] = await pool.execute(
    `SELECT COUNT(*) AS n FROM cases WHERE client_id = ?`,
    [userId]
  );

  const [recent] = await pool.execute(
    `SELECT id, concept, method, amount_usd, status, reference, service_name,
            lawyer_id, created_at
       FROM payment_orders WHERE user_id = ?
      ORDER BY created_at DESC LIMIT 10`,
    [userId]
  );

  return {
    role: 'client',
    pending_usd: money(orders.pending_usd),
    reported_usd: money(orders.reported_usd),
    paid_usd: money(orders.paid_usd),
    orders_count: Number(orders.orders_count || 0),
    cases_count: Number(cases.n || 0),
    recent_orders: recent.map((o) => mapMoney(o, ['amount_usd']))
  };
}

async function lawyerSummary(lawyerId) {
  const [[orders]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'REPORTADO' THEN lawyer_amount_usd ELSE 0 END), 0) AS pending_receive,
       COALESCE(SUM(CASE WHEN status = 'APROBADO' THEN lawyer_amount_usd ELSE 0 END), 0) AS received,
       COUNT(*) AS orders_count
     FROM payment_orders WHERE lawyer_id = ? AND service_id IS NOT NULL`,
    [lawyerId]
  );

  const [[commissions]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'PENDIENTE' THEN platform_amount ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN status = 'DEUDA' THEN platform_amount ELSE 0 END), 0) AS owed,
       COALESCE(SUM(CASE WHEN status = 'PAGADA' THEN platform_amount ELSE 0 END), 0) AS paid
     FROM lawyer_commissions WHERE lawyer_id = ?`,
    [lawyerId]
  );

  const [[services]] = await pool.execute(
    `SELECT COUNT(*) AS n FROM lawyer_services WHERE lawyer_id = ? AND is_active = 1`,
    [lawyerId]
  );

  const [serviceRows] = await pool.execute(
    `SELECT id, name, description, price_usd, lawyer_amount_usd, platform_fee_usd,
            is_active, created_at, updated_at
       FROM lawyer_services WHERE lawyer_id = ? AND is_active = 1
      ORDER BY name ASC`,
    [lawyerId]
  );

  const [recent] = await pool.execute(
    `SELECT lc.id, lc.order_id, lc.service_name, lc.gross_amount, lc.lawyer_amount,
            lc.platform_amount, lc.status, lc.reported_at, lc.confirmed_at,
            lc.paid_at, lc.payment_reference, lc.created_at,
            c.case_code, po.concept AS order_concept, po.status AS order_status,
            cl.full_name AS client_name
       FROM lawyer_commissions lc
       LEFT JOIN cases c ON c.id = lc.case_id
       LEFT JOIN payment_orders po ON po.id = lc.order_id
       LEFT JOIN users cl ON cl.id = po.user_id
      WHERE lc.lawyer_id = ?
      ORDER BY lc.created_at DESC LIMIT 30`,
    [lawyerId]
  );

  return {
    role: 'lawyer',
    pending_receive: money(orders.pending_receive),
    received: money(orders.received),
    orders_count: Number(orders.orders_count || 0),
    commission_pending: money(commissions.pending),
    commission_owed: money(commissions.owed),
    commission_paid: money(commissions.paid),
    services_count: Number(services.n || 0),
    services: serviceRows.map((s) => mapMoney(s, [
      'price_usd', 'lawyer_amount_usd', 'platform_fee_usd'
    ])),
    recent_commissions: recent.map((c) => mapMoney(c, [
      'gross_amount', 'lawyer_amount', 'platform_amount'
    ]))
  };
}

async function adminOverview() {
  const [[clientsTotals]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status IN ('PENDIENTE','REPORTADO') THEN amount_usd ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN status = 'REPORTADO' THEN amount_usd ELSE 0 END), 0) AS reported,
       COALESCE(SUM(CASE WHEN status = 'APROBADO' THEN amount_usd ELSE 0 END), 0) AS paid
     FROM payment_orders`
  );

  const [[platformTotals]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'PENDIENTE' THEN platform_amount ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN status = 'DEUDA' THEN platform_amount ELSE 0 END), 0) AS owed,
       COALESCE(SUM(CASE WHEN status = 'PAGADA' THEN platform_amount ELSE 0 END), 0) AS paid
     FROM lawyer_commissions`
  );

  const [lawyers] = await pool.execute(
    `SELECT u.id, u.full_name, u.email,
       (SELECT COUNT(*) FROM lawyer_services s
         WHERE s.lawyer_id = u.id AND s.is_active = 1) AS services_count,
       COALESCE((SELECT SUM(po.lawyer_amount_usd) FROM payment_orders po
                  WHERE po.lawyer_id = u.id AND po.status = 'REPORTADO'), 0) AS pending_receive,
       COALESCE((SELECT SUM(po.lawyer_amount_usd) FROM payment_orders po
                  WHERE po.lawyer_id = u.id AND po.status = 'APROBADO'), 0) AS received,
       COALESCE((SELECT SUM(lc.platform_amount) FROM lawyer_commissions lc
                  WHERE lc.lawyer_id = u.id AND lc.status = 'DEUDA'), 0) AS owed,
       COALESCE((SELECT SUM(lc.platform_amount) FROM lawyer_commissions lc
                  WHERE lc.lawyer_id = u.id AND lc.status = 'PAGADA'), 0) AS paid
     FROM users u
     WHERE u.role = 'lawyer'
     ORDER BY u.full_name ASC`
  );

  const [clients] = await pool.execute(
    `SELECT u.id, u.full_name, u.email,
       COALESCE(SUM(CASE WHEN po.status IN ('PENDIENTE','REPORTADO') THEN po.amount_usd ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN po.status = 'APROBADO' THEN po.amount_usd ELSE 0 END), 0) AS paid,
       COUNT(po.id) AS orders_count
     FROM users u
     LEFT JOIN payment_orders po ON po.user_id = u.id
     WHERE u.role = 'client'
     GROUP BY u.id, u.full_name, u.email
     ORDER BY pending DESC, u.full_name ASC
     LIMIT 200`
  );

  const [recent] = await pool.execute(
    `SELECT lc.id, lc.order_id, lc.lawyer_id, lc.service_name,
            lc.gross_amount, lc.lawyer_amount, lc.platform_amount, lc.status,
            lc.reported_at, lc.confirmed_at, lc.paid_at, lc.payment_reference,
            lc.created_at,
            c.case_code, po.concept AS order_concept, po.status AS order_status,
            cl.full_name AS client_name, cl.email AS client_email,
            lw.full_name AS lawyer_name
       FROM lawyer_commissions lc
       LEFT JOIN cases c ON c.id = lc.case_id
       LEFT JOIN payment_orders po ON po.id = lc.order_id
       LEFT JOIN users cl ON cl.id = po.user_id
       JOIN users lw ON lw.id = lc.lawyer_id
      ORDER BY lc.created_at DESC LIMIT 100`
  );

  return {
    role: 'admin',
    totals: {
      clients_pending: money(clientsTotals.pending),
      clients_reported: money(clientsTotals.reported),
      clients_paid: money(clientsTotals.paid),
      platform_pending: money(platformTotals.pending),
      platform_owed: money(platformTotals.owed),
      platform_paid: money(platformTotals.paid)
    },
    lawyers: lawyers.map((l) => mapMoney(l, [
      'pending_receive', 'received', 'owed', 'paid'
    ])),
    clients: clients.map((c) => mapMoney(c, ['pending', 'paid'])),
    recent_commissions: recent.map((c) => mapMoney(c, [
      'gross_amount', 'lawyer_amount', 'platform_amount'
    ]))
  };
}

async function getSummary(user) {
  if (user.role === 'admin') return adminOverview();
  if (user.role === 'lawyer') return lawyerSummary(user.id);
  return clientSummary(user.id);
}

async function assertLawyer(lawyerId) {
  const [rows] = await pool.execute(
    `SELECT id, full_name, email, is_active FROM users
      WHERE id = ? AND role = 'lawyer' LIMIT 1`,
    [lawyerId]
  );
  if (!rows.length) throw httpError(404, 'Abogado no encontrado');
  if (!rows[0].is_active) throw httpError(400, 'El abogado está inactivo');
  return rows[0];
}

async function listServices(lawyerId, { includeInactive = false } = {}) {
  await assertLawyer(lawyerId);
  const [rows] = await pool.execute(
    `SELECT id, lawyer_id, name, description, price_usd, lawyer_amount_usd,
            platform_fee_usd, is_active, created_at, updated_at
       FROM lawyer_services
      WHERE lawyer_id = ? ${includeInactive ? '' : 'AND is_active = 1'}
      ORDER BY is_active DESC, name ASC`,
    [lawyerId]
  );
  return rows.map((s) => mapMoney(s, [
    'price_usd', 'lawyer_amount_usd', 'platform_fee_usd'
  ]));
}

function validateServiceAmounts(priceUsd, lawyerAmountUsd) {
  const price = money(priceUsd);
  const lawyer = money(lawyerAmountUsd);
  if (price <= 0 || price > MAX_PRICE) {
    throw httpError(400, `El precio debe estar entre 0.01 y ${MAX_PRICE} USD`);
  }
  if (lawyer < 0 || lawyer > price) {
    throw httpError(
      400,
      'La parte del abogado no puede ser negativa ni mayor que el precio total'
    );
  }
  return { price, lawyer, platform: money(price - lawyer) };
}

async function createService({
  lawyerId,
  name,
  description,
  priceUsd,
  lawyerAmountUsd,
  isActive = true
}) {
  await assertLawyer(lawyerId);

  const cleanName = cleanText(name, 150);
  if (cleanName.length < 3) {
    throw httpError(400, 'El nombre del servicio debe tener al menos 3 caracteres');
  }
  const { price, lawyer, platform } = validateServiceAmounts(
    priceUsd,
    lawyerAmountUsd
  );

  const [r] = await pool.execute(
    `INSERT INTO lawyer_services
      (lawyer_id, name, description, price_usd, lawyer_amount_usd,
       platform_fee_usd, is_active)
     VALUES (?,?,?,?,?,?,?)`,
    [
      lawyerId,
      cleanName,
      cleanText(description, 500) || null,
      price,
      lawyer,
      platform,
      isActive ? 1 : 0
    ]
  );

  return {
    id: r.insertId,
    lawyer_id: Number(lawyerId),
    name: cleanName,
    price_usd: price,
    lawyer_amount_usd: lawyer,
    platform_fee_usd: platform,
    is_active: Boolean(isActive)
  };
}

async function updateService(serviceId, patch) {
  const id = Number(serviceId);
  if (!Number.isInteger(id)) throw httpError(400, 'Servicio inválido');

  const [rows] = await pool.execute(
    `SELECT * FROM lawyer_services WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Servicio no encontrado');
  const current = rows[0];

  const name = patch.name !== undefined
    ? cleanText(patch.name, 150)
    : current.name;
  if (name.length < 3) {
    throw httpError(400, 'El nombre del servicio debe tener al menos 3 caracteres');
  }

  const priceInput = patch.price_usd !== undefined
    ? patch.price_usd
    : current.price_usd;
  const lawyerInput = patch.lawyer_amount_usd !== undefined
    ? patch.lawyer_amount_usd
    : current.lawyer_amount_usd;
  const { price, lawyer, platform } = validateServiceAmounts(
    priceInput,
    lawyerInput
  );

  const isActive = patch.is_active !== undefined
    ? Boolean(patch.is_active)
    : Boolean(current.is_active);
  const description = patch.description !== undefined
    ? (cleanText(patch.description, 500) || null)
    : current.description;

  await pool.execute(
    `UPDATE lawyer_services
        SET name = ?, description = ?, price_usd = ?, lawyer_amount_usd = ?,
            platform_fee_usd = ?, is_active = ?
      WHERE id = ?`,
    [name, description, price, lawyer, platform, isActive ? 1 : 0, id]
  );

  return {
    id,
    lawyer_id: Number(current.lawyer_id),
    name,
    description,
    price_usd: price,
    lawyer_amount_usd: lawyer,
    platform_fee_usd: platform,
    is_active: isActive
  };
}

async function deleteService(serviceId) {
  const id = Number(serviceId);
  if (!Number.isInteger(id)) throw httpError(400, 'Servicio inválido');

  const [rows] = await pool.execute(
    `SELECT id FROM lawyer_services WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Servicio no encontrado');

  // Baja lógica: conserva el histórico de las órdenes y comisiones.
  await pool.execute(
    `UPDATE lawyer_services SET is_active = 0 WHERE id = ?`,
    [id]
  );
  return { deleted: true, id };
}

async function payCommission(commissionId, adminId, { reference, notes } = {}) {
  const id = Number(commissionId);
  if (!Number.isInteger(id)) throw httpError(400, 'Comisión inválida');

  const [rows] = await pool.execute(
    `SELECT * FROM lawyer_commissions WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Comisión no encontrada');
  if (rows[0].status !== 'DEUDA') {
    throw httpError(
      409,
      `Solo se puede marcar como pagada una comisión en estado DEUDA (actual: ${rows[0].status})`
    );
  }

  await pool.execute(
    `UPDATE lawyer_commissions
        SET status = 'PAGADA', paid_at = UTC_TIMESTAMP(),
            payment_reference = ?, notes = ?
      WHERE id = ?`,
    [cleanText(reference, 120) || null, cleanText(notes, 500) || null, id]
  );

  return {
    paid: true,
    commission_id: id,
    lawyer_id: rows[0].lawyer_id,
    platform_amount: money(rows[0].platform_amount),
    paid_by: adminId
  };
}

module.exports = {
  getSummary,
  clientSummary,
  lawyerSummary,
  adminOverview,
  listServices,
  createService,
  updateService,
  deleteService,
  payCommission
};
