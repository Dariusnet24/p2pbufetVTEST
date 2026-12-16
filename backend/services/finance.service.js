// backend/services/finance.service.js
// Tabuladores por abogado, comisiones de la plataforma y balances.

const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const platformSvc = require('./platform.service');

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

  const [[payouts]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'PENDIENTE' THEN amount_usd ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN status = 'PAGADA' THEN amount_usd ELSE 0 END), 0) AS paid
     FROM lawyer_payouts WHERE lawyer_id = ?`,
    [lawyerId]
  );

  const [serviceRows] = await pool.execute(
    `SELECT id, name, description, price_usd, lawyer_amount_usd, platform_fee_usd,
            base_price_usd, service_type, min_markup_pct, max_markup_pct,
            markup_pct, approval_status, is_active, created_at, updated_at
       FROM lawyer_services
      WHERE lawyer_id = ? AND is_active = 1 AND approval_status = 'APROBADO'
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
    payout_pending: money(payouts.pending),
    payout_paid: money(payouts.paid),
    services_count: serviceRows.length,
    services: serviceRows.map((s) => mapMoney(s, [
      'price_usd', 'lawyer_amount_usd', 'platform_fee_usd', 'base_price_usd',
      'min_markup_pct', 'max_markup_pct', 'markup_pct'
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

  const [[payoutTotals]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'PENDIENTE' THEN amount_usd ELSE 0 END), 0) AS pending,
       COALESCE(SUM(CASE WHEN status = 'PAGADA' THEN amount_usd ELSE 0 END), 0) AS paid
     FROM lawyer_payouts`
  );

  const [lawyers] = await pool.execute(
    `SELECT u.id, u.full_name, u.email,
       (SELECT COUNT(*) FROM lawyer_services s
         WHERE s.lawyer_id = u.id AND s.is_active = 1
           AND s.approval_status = 'APROBADO') AS services_count,
       COALESCE((SELECT SUM(po.lawyer_amount_usd) FROM payment_orders po
                  WHERE po.lawyer_id = u.id AND po.status = 'REPORTADO'), 0) AS pending_receive,
       COALESCE((SELECT SUM(po.lawyer_amount_usd) FROM payment_orders po
                  WHERE po.lawyer_id = u.id AND po.status = 'APROBADO'), 0) AS received,
       COALESCE((SELECT SUM(lc.platform_amount) FROM lawyer_commissions lc
                  WHERE lc.lawyer_id = u.id AND lc.status = 'DEUDA'), 0) AS owed,
       COALESCE((SELECT SUM(lc.platform_amount) FROM lawyer_commissions lc
                  WHERE lc.lawyer_id = u.id AND lc.status = 'PAGADA'), 0) AS paid,
       COALESCE((SELECT SUM(lp.amount_usd) FROM lawyer_payouts lp
                  WHERE lp.lawyer_id = u.id AND lp.status = 'PENDIENTE'), 0) AS payout_pending,
       COALESCE((SELECT SUM(lp.amount_usd) FROM lawyer_payouts lp
                  WHERE lp.lawyer_id = u.id AND lp.status = 'PAGADA'), 0) AS payout_paid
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

  const [recentPayouts] = await pool.execute(
    `SELECT lp.id, lp.order_id, lp.lawyer_id, lp.amount_usd, lp.status,
            lp.paid_at, lp.reference, lp.created_at,
            c.case_code, po.concept AS order_concept, po.status AS order_status,
            cl.full_name AS client_name, lw.full_name AS lawyer_name
       FROM lawyer_payouts lp
       LEFT JOIN cases c ON c.id = lp.case_id
       LEFT JOIN payment_orders po ON po.id = lp.order_id
       LEFT JOIN users cl ON cl.id = po.user_id
       JOIN users lw ON lw.id = lp.lawyer_id
      ORDER BY lp.created_at DESC LIMIT 100`
  );

  return {
    role: 'admin',
    totals: {
      clients_pending: money(clientsTotals.pending),
      clients_reported: money(clientsTotals.reported),
      clients_paid: money(clientsTotals.paid),
      platform_pending: money(platformTotals.pending),
      platform_owed: money(platformTotals.owed),
      platform_paid: money(platformTotals.paid),
      platform_payable: money(payoutTotals.pending),
      platform_payable_paid: money(payoutTotals.paid)
    },
    lawyers: lawyers.map((l) => mapMoney(l, [
      'pending_receive', 'received', 'owed', 'paid', 'payout_pending', 'payout_paid'
    ])),
    clients: clients.map((c) => mapMoney(c, ['pending', 'paid'])),
    recent_commissions: recent.map((c) => mapMoney(c, [
      'gross_amount', 'lawyer_amount', 'platform_amount'
    ])),
    recent_payouts: recentPayouts.map((p) => mapMoney(p, ['amount_usd']))
  };
}

async function getSummary(user) {
  if (user.role === 'admin') return adminOverview();
  if (user.role === 'lawyer') return lawyerSummary(user.id);
  return clientSummary(user.id);
}

async function assertLawyer(lawyerId) {
  const [rows] = await pool.execute(
    `SELECT id, full_name, email, is_active, plan_code, kyc_status FROM users
      WHERE id = ? AND role = 'lawyer' LIMIT 1`,
    [lawyerId]
  );
  if (!rows.length) throw httpError(404, 'Abogado no encontrado');
  if (!rows[0].is_active) throw httpError(400, 'El abogado está inactivo');
  return rows[0];
}

async function listServices(lawyerId, {
  includeInactive = false,
  includePending = false
} = {}) {
  await assertLawyer(lawyerId);
  const conditions = ['lawyer_id = ?'];
  if (!includeInactive) conditions.push('is_active = 1');
  if (!includePending) conditions.push("approval_status = 'APROBADO'");
  const [rows] = await pool.execute(
    `SELECT id, lawyer_id, name, description, price_usd, lawyer_amount_usd,
            platform_fee_usd, base_price_usd, service_type, min_markup_pct,
            max_markup_pct, markup_pct, approval_status, admin_note, is_active,
            created_at, updated_at
       FROM lawyer_services
      WHERE ${conditions.join(' AND ')}
      ORDER BY is_active DESC, name ASC`,
    [lawyerId]
  );
  return rows.map((s) => mapMoney(s, [
    'price_usd', 'lawyer_amount_usd', 'platform_fee_usd', 'base_price_usd',
    'min_markup_pct', 'max_markup_pct', 'markup_pct'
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
  basePriceUsd,
  serviceType,
  markupPct,
  isActive = true,
  requireApproval = false
}) {
  const lawyer = await assertLawyer(lawyerId);
  const cleanName = cleanText(name, 150);
  if (cleanName.length < 3) {
    throw httpError(400, 'El nombre del servicio debe tener al menos 3 caracteres');
  }

  const base = money(basePriceUsd !== undefined ? basePriceUsd : lawyerAmountUsd);
  let markup = markupPct;
  if (markup === undefined || markup === null || markup === '') {
    if (priceUsd !== undefined && priceUsd !== null && priceUsd !== '') {
      const total = money(priceUsd);
      markup = base > 0 ? money(((total - base) / base) * 100) : null;
    }
  }
  const pricing = await platformSvc.computeServicePricing({
    basePriceUsd: base,
    serviceType,
    planCode: lawyer.plan_code || 'BRONCE',
    markupPct: markup
  });

  const approval = requireApproval ? 'PENDIENTE' : 'APROBADO';
  const [r] = await pool.execute(
    `INSERT INTO lawyer_services
      (lawyer_id, name, description, price_usd, lawyer_amount_usd,
       platform_fee_usd, base_price_usd, service_type, min_markup_pct,
       max_markup_pct, markup_pct, approval_status, is_active)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      lawyerId,
      cleanName,
      cleanText(description, 500) || null,
      pricing.price_usd,
      pricing.base_price_usd,
      pricing.platform_fee_usd,
      pricing.base_price_usd,
      pricing.service_type,
      pricing.min_markup_pct,
      pricing.max_markup_pct,
      pricing.markup_pct,
      approval,
      isActive ? 1 : 0
    ]
  );

  return {
    id: r.insertId,
    lawyer_id: Number(lawyerId),
    name: cleanName,
    description: cleanText(description, 500) || null,
    price_usd: pricing.price_usd,
    lawyer_amount_usd: pricing.base_price_usd,
    platform_fee_usd: pricing.platform_fee_usd,
    base_price_usd: pricing.base_price_usd,
    service_type: pricing.service_type,
    min_markup_pct: pricing.min_markup_pct,
    max_markup_pct: pricing.max_markup_pct,
    markup_pct: pricing.markup_pct,
    approval_status: approval,
    is_active: Boolean(isActive)
  };
}

async function submitLawyerService(lawyerId, input) {
  const lawyer = await assertLawyer(lawyerId);
  if (lawyer.kyc_status !== 'APROBADO') {
    throw httpError(403, 'Debes tener tu KYC aprobado para enviar servicios', 'KYC_REQUIRED');
  }
  const cleanName = cleanText(input.name, 150);
  if (cleanName.length < 3) {
    throw httpError(400, 'El nombre del servicio debe tener al menos 3 caracteres');
  }
  const base = money(input.base_price_usd);
  if (base <= 0) throw httpError(400, 'El precio base es obligatorio');
  const pricing = await platformSvc.computeServicePricing({
    basePriceUsd: base,
    serviceType: input.service_type,
    planCode: lawyer.plan_code || 'BRONCE'
  });
  const [r] = await pool.execute(
    `INSERT INTO lawyer_services
      (lawyer_id, name, description, price_usd, lawyer_amount_usd,
       platform_fee_usd, base_price_usd, service_type, min_markup_pct,
       max_markup_pct, markup_pct, approval_status, is_active)
     VALUES (?,?,?,?,?,?,?,?,?,?,?, 'PENDIENTE', 1)`,
    [
      lawyerId, cleanName, cleanText(input.description, 500) || null,
      pricing.price_usd, pricing.base_price_usd, pricing.platform_fee_usd,
      pricing.base_price_usd, pricing.service_type, pricing.min_markup_pct,
      pricing.max_markup_pct, pricing.markup_pct
    ]
  );
  await platformSvc.notifyAdmins({
    type: 'service',
    title: 'Servicio pendiente de aprobación',
    body: `${cleanName} (base $${base}) enviado por ${lawyer.full_name}.`,
    link: '/dashboard-admin.html#tariffs'
  });
  return {
    id: r.insertId,
    approval_status: 'PENDIENTE',
    base_price_usd: base,
    min_markup_pct: pricing.min_markup_pct,
    max_markup_pct: pricing.max_markup_pct,
    suggested_markup_pct: pricing.markup_pct,
    price_usd: pricing.price_usd
  };
}

async function approveService(serviceId, adminId, { markupPct, note } = {}) {
  const id = Number(serviceId);
  const [rows] = await pool.execute('SELECT * FROM lawyer_services WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) throw httpError(404, 'Servicio no encontrado');
  const s = rows[0];
  const lawyer = await assertLawyer(s.lawyer_id);
  const base = money(s.base_price_usd || s.lawyer_amount_usd);
  const pricing = await platformSvc.computeServicePricing({
    basePriceUsd: base,
    serviceType: s.service_type,
    planCode: lawyer.plan_code || 'BRONCE',
    markupPct: markupPct !== undefined && markupPct !== null && markupPct !== ''
      ? markupPct
      : s.markup_pct
  });
  await pool.execute(
    `UPDATE lawyer_services
        SET price_usd = ?, lawyer_amount_usd = ?, platform_fee_usd = ?,
            base_price_usd = ?, min_markup_pct = ?, max_markup_pct = ?,
            markup_pct = ?, approval_status = 'APROBADO', is_active = 1,
            admin_note = ?
      WHERE id = ?`,
    [pricing.price_usd, pricing.base_price_usd, pricing.platform_fee_usd,
      pricing.base_price_usd, pricing.min_markup_pct, pricing.max_markup_pct,
      pricing.markup_pct, cleanText(note, 500) || null, id]
  );
  await platformSvc.notifyUser(s.lawyer_id, {
    type: 'service',
    title: 'Servicio aprobado',
    body: `${s.name} fue aprobado. Precio final: $${pricing.price_usd}.`,
    link: '/dashboard-lawyer.html'
  });
  return {
    approved: true,
    id,
    price_usd: pricing.price_usd,
    base_price_usd: pricing.base_price_usd,
    platform_fee_usd: pricing.platform_fee_usd,
    markup_pct: pricing.markup_pct
  };
}

async function rejectService(serviceId, adminId, note) {
  const id = Number(serviceId);
  const [rows] = await pool.execute('SELECT * FROM lawyer_services WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) throw httpError(404, 'Servicio no encontrado');
  await pool.execute(
    `UPDATE lawyer_services SET approval_status = 'RECHAZADO', admin_note = ? WHERE id = ?`,
    [cleanText(note, 500) || 'No aprobado', id]
  );
  await platformSvc.notifyUser(rows[0].lawyer_id, {
    type: 'service',
    title: 'Servicio rechazado',
    body: `${rows[0].name}: ${cleanText(note, 300) || 'No aprobado'}`,
    link: '/dashboard-lawyer.html'
  });
  return { rejected: true, id };
}

async function pendingServices() {
  const [rows] = await pool.execute(
    `SELECT s.*, u.full_name AS lawyer_name, u.email AS lawyer_email,
            u.plan_code, u.lawyer_public_id
       FROM lawyer_services s JOIN users u ON u.id = s.lawyer_id
      WHERE s.approval_status = 'PENDIENTE' AND s.is_active = 1
      ORDER BY s.created_at ASC`
  );
  return rows.map((s) => {
    const mapped = mapMoney(s, [
      'price_usd', 'lawyer_amount_usd', 'platform_fee_usd', 'base_price_usd',
      'min_markup_pct', 'max_markup_pct', 'markup_pct'
    ]);
    if (s.service_type) {
      mapped.service_type_label = platformSvc.SERVICE_TYPES[s.service_type]?.label || s.service_type;
    }
    return mapped;
  });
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
  const lawyer = await assertLawyer(current.lawyer_id);

  const name = patch.name !== undefined ? cleanText(patch.name, 150) : current.name;
  if (name.length < 3) {
    throw httpError(400, 'El nombre del servicio debe tener al menos 3 caracteres');
  }

  let base = money(current.base_price_usd || current.lawyer_amount_usd);
  if (patch.base_price_usd !== undefined) base = money(patch.base_price_usd);
  else if (patch.lawyer_amount_usd !== undefined) base = money(patch.lawyer_amount_usd);
  const serviceType = patch.service_type !== undefined ? patch.service_type : current.service_type;

  let markup = patch.markup_pct !== undefined ? patch.markup_pct : current.markup_pct;
  if (patch.price_usd !== undefined && patch.markup_pct === undefined) {
    const total = money(patch.price_usd);
    markup = base > 0 ? money(((total - base) / base) * 100) : current.markup_pct;
  }

  const pricing = await platformSvc.computeServicePricing({
    basePriceUsd: base,
    serviceType,
    planCode: lawyer.plan_code || 'BRONCE',
    markupPct: markup
  });

  const isActive = patch.is_active !== undefined ? Boolean(patch.is_active) : Boolean(current.is_active);
  const approval = patch.approval_status !== undefined
    ? patch.approval_status
    : current.approval_status;
  const description = patch.description !== undefined
    ? (cleanText(patch.description, 500) || null)
    : current.description;

  await pool.execute(
    `UPDATE lawyer_services
        SET name = ?, description = ?, price_usd = ?, lawyer_amount_usd = ?,
            platform_fee_usd = ?, base_price_usd = ?, service_type = ?,
            min_markup_pct = ?, max_markup_pct = ?, markup_pct = ?,
            approval_status = ?, is_active = ?
      WHERE id = ?`,
    [name, description, pricing.price_usd, pricing.base_price_usd,
      pricing.platform_fee_usd, pricing.base_price_usd, pricing.service_type,
      pricing.min_markup_pct, pricing.max_markup_pct, pricing.markup_pct,
      approval, isActive ? 1 : 0, id]
  );

  return {
    id,
    lawyer_id: Number(current.lawyer_id),
    name,
    description,
    price_usd: pricing.price_usd,
    lawyer_amount_usd: pricing.base_price_usd,
    platform_fee_usd: pricing.platform_fee_usd,
    base_price_usd: pricing.base_price_usd,
    service_type: pricing.service_type,
    min_markup_pct: pricing.min_markup_pct,
    max_markup_pct: pricing.max_markup_pct,
    markup_pct: pricing.markup_pct,
    approval_status: approval,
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

async function listPayouts({ status } = {}) {
  const params = [];
  let where = '';
  if (status) { where = 'WHERE lp.status = ?'; params.push(status); }
  const [rows] = await pool.execute(
    `SELECT lp.*, c.case_code, po.concept AS order_concept,
            cl.full_name AS client_name, lw.full_name AS lawyer_name
       FROM lawyer_payouts lp
       LEFT JOIN cases c ON c.id = lp.case_id
       LEFT JOIN payment_orders po ON po.id = lp.order_id
       LEFT JOIN users cl ON cl.id = po.user_id
       JOIN users lw ON lw.id = lp.lawyer_id
       ${where}
      ORDER BY lp.created_at DESC LIMIT 200`,
    params
  );
  return rows.map((p) => mapMoney(p, ['amount_usd']));
}

async function payPayout(payoutId, adminId, { reference, notes } = {}) {
  const id = Number(payoutId);
  if (!Number.isInteger(id)) throw httpError(400, 'Pago inválido');
  const [rows] = await pool.execute('SELECT * FROM lawyer_payouts WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) throw httpError(404, 'Pago no encontrado');
  if (rows[0].status === 'PAGADA') return { paid: true, id, already: true };
  if (rows[0].status !== 'PENDIENTE') {
    throw httpError(409, `El pago no está pendiente (${rows[0].status})`);
  }
  await pool.execute(
    `UPDATE lawyer_payouts
        SET status = 'PAGADA', paid_at = UTC_TIMESTAMP(), reference = ?
      WHERE id = ?`,
    [cleanText(reference, 120) || rows[0].reference || null, id]
  );
  await platformSvc.notifyUser(rows[0].lawyer_id, {
    type: 'payout',
    title: 'Pago al abogado realizado',
    body: `La plataforma pagó $${money(rows[0].amount_usd)} de tu base.`,
    link: '/dashboard-lawyer.html'
  });
  return {
    paid: true,
    id,
    lawyer_id: rows[0].lawyer_id,
    amount_usd: money(rows[0].amount_usd),
    paid_by: adminId
  };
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
  submitLawyerService,
  approveService,
  rejectService,
  pendingServices,
  updateService,
  deleteService,
  listPayouts,
  payPayout,
  payCommission
};
