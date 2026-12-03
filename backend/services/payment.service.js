// backend/services/payment.service.js
const { pool } = require('../config/db');
const { getSetting } = require('./settings.service');
const logger = require('../utils/logger');

const VALID_METHODS = ['PAGO_MOVIL', 'TRANSFERENCIA', 'BINANCE_PAY'];

async function getPaymentSettings() {
  const s = await getSetting('payments');
  if (!s) throw Object.assign(new Error('Configuración de pagos no definida'), { status: 500 });
  return s;
}

async function createPaymentOrder({
  userId, caseId = null, concept, amountUsd, method, isOpeningFee = false
}) {
  if (!VALID_METHODS.includes(method)) {
    throw Object.assign(new Error('Método no soportado'), { status: 400 });
  }

  const settings = await getPaymentSettings();
  const methodCfg = settings[method];
  if (!methodCfg || !methodCfg.enabled) {
    throw Object.assign(new Error(`Método ${method} deshabilitado`), { status: 400 });
  }

  const rate = Number(settings.exchange_rate_bs_per_usd || 0);
  const amountBs = method === 'PAGO_MOVIL' ? +(amountUsd * rate).toFixed(2) : null;

  const [r] = await pool.execute(
    `INSERT INTO payment_orders
      (user_id, case_id, concept, method, amount_usd, amount_bs,
       rate_used, is_opening_fee, status, payment_instructions, expires_at)
     VALUES (?,?,?,?,?,?,?,?, 'PENDIENTE', ?, DATE_ADD(NOW(), INTERVAL 48 HOUR))`,
    [
      userId, caseId, concept, method, amountUsd,
      amountBs, rate || null, isOpeningFee ? 1 : 0,
      JSON.stringify(methodCfg.instructions || {})
    ]
  );

  return {
    id: r.insertId, method, amount_usd: amountUsd, amount_bs: amountBs,
    rate_used: rate, is_opening_fee: isOpeningFee,
    instructions: methodCfg.instructions,
    expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString()
  };
}

// 🔥 CORREGIDO: Función para generar cobro desde el abogado
async function createLawyerInvoice({
  caseId, clientId, lawyerId, amountUsd, concept, method, payment_source = 'admin', notes
}) {
  if (!VALID_METHODS.includes(method)) {
    throw Object.assign(new Error('Método no soportado'), { status: 400 });
  }

  let instructions = {};
  let rate = 1; // Tasa por defecto si no hay configuración

  if (payment_source === 'lawyer') {
    const [rows] = await pool.execute(`SELECT payment_settings FROM users WHERE id = ?`, [lawyerId]);
    if (!rows.length) throw new Error('Abogado no encontrado');
    
    let settings = rows[0].payment_settings;
    
    // Convertir de string a objeto si es necesario
    if (typeof settings === 'string') {
      settings = JSON.parse(settings);
    }
    
    if (!settings || Object.keys(settings).length === 0) {
      throw Object.assign(new Error('El abogado no ha configurado sus datos de pago en su perfil.'), { status: 400 });
    }

    const methodCfg = settings[method];
    if (!methodCfg) {
      throw Object.assign(new Error(`El abogado no ha configurado el método ${method}`), { status: 400 });
    }

    // Verificar que los datos del método no estén vacíos
    const hasData = Object.values(methodCfg).some(val => val && val.trim() !== '');
    if (!hasData) {
      throw Object.assign(new Error(`Los datos para ${method} están vacíos`), { status: 400 });
    }

    instructions = methodCfg;
    // La tasa para el abogado, si no la tiene, usamos 1
    rate = settings.exchange_rate_bs_per_usd || 1;
  } else {
    const settings = await getPaymentSettings();
    const methodCfg = settings[method];
    if (!methodCfg) throw new Error('Método no configurado por el administrador');
    instructions = methodCfg.instructions;
    rate = settings.exchange_rate_bs_per_usd || 1;
  }

  // Calcular monto en Bs si es Pago Móvil
  const amountBs = method === 'PAGO_MOVIL' ? +(amountUsd * rate).toFixed(2) : null;

  const [r] = await pool.execute(
    `INSERT INTO payment_orders
      (user_id, case_id, concept, method, amount_usd, amount_bs, rate_used, status, payment_instructions, expires_at)
     VALUES (?,?,?,?,?,?,?, 'PENDIENTE', ?, DATE_ADD(NOW(), INTERVAL 48 HOUR))`,
    [clientId, caseId, concept, method, amountUsd, amountBs, rate, JSON.stringify(instructions)]
  );

  await pool.execute(
    `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal) VALUES (?,?,?,?,0)`,
    [caseId, lawyerId, 'NOTA', `Cobro generado: $${amountUsd} por ${concept} (${method} - ${payment_source})`, 0]
  );

  return {
    id: r.insertId, method, amount_usd: amountUsd, amount_bs: amountBs, rate_used: rate,
    instructions: instructions,
    expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString()
  };
}

// 🔥 NUEVO: Cancelar cobro
async function cancelInvoice(orderId, lawyerId) {
  const [rows] = await pool.execute(`SELECT * FROM payment_orders WHERE id = ?`, [orderId]);
  if (!rows.length) throw Object.assign(new Error('Cobro no encontrado'), { status: 404 });
  
  const order = rows[0];
  if (order.status !== 'PENDIENTE') {
    throw Object.assign(new Error('Solo se pueden cancelar cobros pendientes'), { status: 400 });
  }

  await pool.execute(
    `UPDATE payment_orders SET status = 'CANCELADO' WHERE id = ?`,
    [orderId]
  );

  await pool.execute(
    `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal) VALUES (?,?,?,?,0)`,
    [order.case_id, lawyerId, 'NOTA', `Cobro cancelado: ${order.concept} · $${order.amount_usd}`, 0]
  );

  return { cancelled: true, order_id: orderId };
}

async function reportPayment(orderId, userId, { reference, paidAt, proofDocumentId, binancePayId }) {
  const [rows] = await pool.execute(`SELECT * FROM payment_orders WHERE id = ? AND user_id = ? LIMIT 1`, [orderId, userId]);
  if (!rows.length) throw Object.assign(new Error('Orden no encontrada'), { status: 404 });
  if (rows[0].status !== 'PENDIENTE') throw Object.assign(new Error('Orden ya procesada'), { status: 400 });

  await pool.execute(
    `UPDATE payment_orders SET status = 'REPORTADO', reference = ?, paid_at = ?, proof_document_id = ?, binance_pay_id = ?, reported_at = NOW() WHERE id = ?`,
    [reference || null, paidAt || null, proofDocumentId || null, binancePayId || null, orderId]
  );
  return { reported: true, order_id: orderId };
}

async function reviewPayment(orderId, adminId, { approve, note }) {
  const [rows] = await pool.execute(`SELECT * FROM payment_orders WHERE id = ?`, [orderId]);
  if (!rows.length) throw Object.assign(new Error('No encontrada'), { status: 404 });
  const order = rows[0];

  const newStatus = approve ? 'APROBADO' : 'RECHAZADO';
  await pool.execute(
    `UPDATE payment_orders SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_note = ? WHERE id = ?`,
    [newStatus, adminId, note || null, orderId]
  );

  if (approve && order.case_id) {
    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal) VALUES (?,?,?,?,0)`,
      [order.case_id, adminId, 'NOTA', `Pago aprobado: ${order.concept} · $${order.amount_usd} vía ${order.method}`]
    );
  }
  return { order_id: orderId, status: newStatus };
}

async function listMyOrders(userId) {
  const [rows] = await pool.execute(
    `SELECT po.*, c.case_code FROM payment_orders po LEFT JOIN cases c ON c.id = po.case_id WHERE po.user_id = ? ORDER BY po.created_at DESC LIMIT 100`,
    [userId]
  );
  return rows;
}

async function listAllOrders({ status, method, limit = 200 }) {
  const where = []; const params = [];
  if (status) { where.push('po.status = ?'); params.push(status); }
  if (method) { where.push('po.method = ?'); params.push(method); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [rows] = await pool.execute(
    `SELECT po.*, u.email, u.full_name, c.case_code FROM payment_orders po JOIN users u ON u.id = po.user_id LEFT JOIN cases c ON c.id = po.case_id ${clause} ORDER BY po.created_at DESC LIMIT ${Number(limit)}`,
    params
  );
  return rows;
}

module.exports = {
  createPaymentOrder, reportPayment, reviewPayment,
  listMyOrders, listAllOrders, getPaymentSettings,
  createLawyerInvoice, cancelInvoice
};
