// backend/services/payment.service.js
// Flujo de pagos: orden -> reporte del cliente (referencia + comprobante)
// -> revisión del administrador.
// Correcciones clave:
//  - paid_at se normaliza a DATETIME de MySQL (antes se enviaba ISO con "Z"
//    y MySQL lo rechazaba con "Incorrect datetime value").
//  - El comprobante se guarda en el storage propio y queda vinculado a la
//    orden y al caso, dentro de una transacción.
//  - Se impide reportar/ver órdenes de otros usuarios (anti-IDOR).
//  - El estado CANCELADO ahora existe en el ENUM.

const { pool } = require('../config/db');
const storage = require('./storage');
const docSvc = require('./document.service');
const { getSetting } = require('./settings.service');
const { toMysqlDateTime } = require('../utils/datetime');
const { cleanText } = require('../utils/sanitize');
const logger = require('../utils/logger');

const VALID_METHODS = ['PAGO_MOVIL', 'TRANSFERENCIA', 'BINANCE_PAY'];
const REPORTABLE_STATUSES = ['PENDIENTE'];
const REFERENCE_RE = /^[A-Za-z0-9._-]{4,120}$/;
const BINANCE_ID_RE = /^\d{6,20}$/;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

async function getPaymentSettings() {
  const s = await getSetting('payments');
  if (!s) {
    throw httpError(
      500,
      'La configuración de pagos no está definida. Un administrador debe configurarla.'
    );
  }
  return s;
}

function normalizeReference(value) {
  const reference = String(value || '').trim();
  if (!REFERENCE_RE.test(reference)) {
    throw httpError(
      400,
      'La referencia debe tener entre 4 y 120 caracteres (letras, números, punto, guion o guion bajo).',
      'INVALID_REFERENCE'
    );
  }
  return reference;
}

function normalizeAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
    throw httpError(400, 'Monto inválido (entre 1 y 100000 USD)');
  }
  return Math.round(amount * 100) / 100;
}

async function assertCaseBelongsToClient(caseId, userId) {
  const id = Number(caseId);
  if (!Number.isInteger(id)) throw httpError(400, 'case_id inválido');

  const [rows] = await pool.execute(
    `SELECT id, client_id FROM cases WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Expediente no encontrado');
  if (Number(rows[0].client_id) !== Number(userId)) {
    throw httpError(403, 'No puedes generar cobros para un expediente ajeno');
  }
  return rows[0];
}

async function createPaymentOrder({
  userId,
  caseId = null,
  concept,
  amountUsd,
  method,
  isOpeningFee = false
}) {
  if (!VALID_METHODS.includes(method)) {
    throw httpError(400, 'Método de pago no soportado');
  }

  const cleanConcept = cleanText(concept, 200);
  if (cleanConcept.length < 4) {
    throw httpError(400, 'El concepto debe tener al menos 4 caracteres');
  }

  const amount = normalizeAmount(amountUsd);
  const numericCaseId = caseId ? Number(caseId) : null;
  if (numericCaseId) {
    await assertCaseBelongsToClient(numericCaseId, userId);
  }

  const settings = await getPaymentSettings();
  const methodCfg = settings[method];
  if (!methodCfg || !methodCfg.enabled) {
    throw httpError(
      400,
      `El método ${method} no está habilitado. Elige otro método o contacta al bufete.`
    );
  }

  const rate = Number(settings.exchange_rate_bs_per_usd || 0);
  const amountBs = method === 'PAGO_MOVIL' && rate > 0
    ? +(amount * rate).toFixed(2)
    : null;

  const [r] = await pool.execute(
    `INSERT INTO payment_orders
      (user_id, case_id, concept, method, amount_usd, amount_bs,
       rate_used, is_opening_fee, status, payment_instructions, expires_at)
     VALUES (?,?,?,?,?,?,?,?, 'PENDIENTE', ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 48 HOUR))`,
    [
      userId,
      numericCaseId,
      cleanConcept,
      method,
      amount,
      amountBs,
      rate || null,
      isOpeningFee ? 1 : 0,
      JSON.stringify(methodCfg.instructions || {})
    ]
  );

  return {
    id: r.insertId,
    method,
    amount_usd: amount,
    amount_bs: amountBs,
    rate_used: rate,
    is_opening_fee: Boolean(isOpeningFee),
    instructions: methodCfg.instructions || {},
    expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString()
  };
}

/**
 * Cobro generado por un abogado/admin para el cliente del caso.
 * El client_id SIEMPRE se toma del expediente (nunca del body) para evitar
 * que un abogado genere cobros a usuarios arbitrarios.
 */
async function createLawyerInvoice({
  caseId,
  lawyerId,
  amountUsd,
  concept,
  method,
  payment_source = 'admin',
  notes,
  serviceId = null,
  baseAmountUsd = null
}) {
  if (!VALID_METHODS.includes(method)) {
    throw httpError(400, 'Método de pago no soportado');
  }

  const id = Number(caseId);
  if (!Number.isInteger(id)) throw httpError(400, 'case_id inválido');

  const [caseRows] = await pool.execute(
    `SELECT id, client_id, case_code FROM cases WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!caseRows.length) throw httpError(404, 'Expediente no encontrado');
  const clientId = caseRows[0].client_id;

  let amount;
  let cleanConcept;
  let lawyerAmount = null;
  let platformFee = null;
  let serviceName = null;
  let serviceRef = null;
  let effectiveLawyerId = null;
  let effectiveSource = payment_source;
  let paymentRoute = payment_source === 'lawyer' ? 'LAWYER' : 'PLATFORM';

  if (serviceId !== null && serviceId !== undefined && serviceId !== '') {
    const sid = Number(serviceId);
    if (!Number.isInteger(sid) || sid <= 0) {
      throw httpError(400, 'service_id inválido');
    }

    const [services] = await pool.execute(
      `SELECT s.*, u.full_name AS lawyer_name, u.plan_code
         FROM lawyer_services s
         JOIN users u ON u.id = s.lawyer_id
        WHERE s.id = ? AND s.lawyer_id = ? AND s.is_active = 1
          AND s.approval_status = 'APROBADO'
          AND u.is_active = 1 AND u.role = 'lawyer'
        LIMIT 1`,
      [sid, lawyerId]
    );
    if (!services.length) {
      throw httpError(
        400,
        'El servicio seleccionado no existe o no está activo para este abogado. ' +
        'Contacta al administrador para agregarlo a tu tabulador.'
      );
    }

    const service = services[0];
    const tabBase = Number(service.base_price_usd || service.lawyer_amount_usd);
    const customBase = baseAmountUsd !== null && baseAmountUsd !== undefined && baseAmountUsd !== ''
      ? Number(baseAmountUsd)
      : tabBase;
    if (!Number.isFinite(customBase) || customBase <= 0) {
      throw httpError(400, 'Monto base inválido');
    }
    if (customBase + 0.001 < tabBase) {
      throw httpError(
        400,
        `El monto no puede ser menor al precio base del tabulador ($${tabBase})`
      );
    }
    const ratePct = Number(service.markup_pct || 0);
    const platformAmount = Math.round((customBase * ratePct / 100) * 100) / 100;
    amount = Math.round((customBase + platformAmount) * 100) / 100;
    lawyerAmount = customBase;
    platformFee = platformAmount;
    serviceName = service.name;
    serviceRef = service.id;
    cleanConcept = serviceName;
    effectiveLawyerId = Number(service.lawyer_id);
    // Bronce: el cliente paga a la plataforma. Plata+: paga directo al abogado.
    if (String(service.plan_code || 'BRONCE').toUpperCase() === 'BRONCE') {
      effectiveSource = 'admin';
      paymentRoute = 'PLATFORM';
    } else {
      effectiveSource = 'lawyer';
      paymentRoute = 'LAWYER';
    }
  } else {
    amount = normalizeAmount(amountUsd);
    cleanConcept = cleanText(concept, 200);
    if (cleanConcept.length < 4) {
      throw httpError(400, 'El concepto debe tener al menos 4 caracteres');
    }
    if (payment_source === 'lawyer') {
      effectiveLawyerId = Number(lawyerId);
      lawyerAmount = amount;
      platformFee = 0;
      paymentRoute = 'LAWYER';
    } else {
      paymentRoute = 'PLATFORM';
    }
  }

  let instructions = {};
  let rate = 1;

  if (effectiveSource === 'lawyer') {
    const [rows] = await pool.execute(
      `SELECT payment_settings FROM users WHERE id = ?`,
      [effectiveLawyerId]
    );
    if (!rows.length) throw httpError(404, 'Abogado no encontrado');

    let settings = rows[0].payment_settings;
    if (typeof settings === 'string') {
      try {
        settings = JSON.parse(settings);
      } catch {
        settings = null;
      }
    }
    if (!settings || typeof settings !== 'object' || !Object.keys(settings).length) {
      throw httpError(
        400,
        'El abogado no tiene datos de cobro configurados. Ve a Mi Perfil → ' +
        'Mis Datos de Cobro o pide al administrador que los configure.'
      );
    }

    const methodCfg = settings[method];
    if (!methodCfg || typeof methodCfg !== 'object') {
      throw httpError(
        400,
        `El abogado no ha configurado el método ${method} en Mi Perfil → Mis Datos de Cobro.`
      );
    }

    const resolved = methodCfg.instructions && typeof methodCfg.instructions === 'object'
      ? methodCfg.instructions
      : methodCfg;

    const hasData = Object.values(resolved).some(
      (val) => typeof val === 'string' && val.trim() !== ''
    );
    if (!hasData) {
      throw httpError(400, `Los datos de pago para ${method} están vacíos`);
    }

    instructions = resolved;
    rate = Number(settings.exchange_rate_bs_per_usd) || 1;
  } else {
    const settings = await getPaymentSettings();
    const methodCfg = settings[method];
    if (!methodCfg) {
      throw httpError(400, 'Método no configurado por el administrador');
    }

    const resolved = methodCfg.instructions && typeof methodCfg.instructions === 'object'
      ? methodCfg.instructions
      : methodCfg;

    const hasData = Object.values(resolved).some(
      (val) => typeof val === 'string' && val.trim() !== ''
    );
    if (!hasData) {
      throw httpError(
        400,
        `Los datos de pago para ${method} no están configurados. ` +
        'Pídele al administrador que los complete en Config Pagos.'
      );
    }

    instructions = resolved;
    rate = Number(settings.exchange_rate_bs_per_usd) || 1;
  }

  const amountBs = method === 'PAGO_MOVIL' && rate > 0
    ? +(amount * rate).toFixed(2)
    : null;

  const [r] = await pool.execute(
    `INSERT INTO payment_orders
      (user_id, case_id, concept, method, amount_usd, amount_bs, rate_used,
       is_opening_fee, status, service_id, lawyer_id, service_name,
       lawyer_amount_usd, platform_fee_usd, payment_route,
       payment_instructions, expires_at)
     VALUES (?,?,?,?,?,?,?,0, 'PENDIENTE', ?, ?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 48 HOUR))`,
    [
      clientId,
      id,
      cleanConcept,
      method,
      amount,
      amountBs,
      rate,
      serviceRef,
      effectiveLawyerId,
      serviceName,
      lawyerAmount,
      platformFee,
      paymentRoute,
      JSON.stringify(instructions)
    ]
  );

  const note = cleanText(notes, 300);
  await pool.execute(
    `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
     VALUES (?,?,?,?,0)`,
    [
      id,
      lawyerId,
      'NOTA',
      `Cobro generado: $${amount} por ${cleanConcept} (${method} - ${effectiveSource})` +
      (serviceName ? ` · Abogado $${lawyerAmount} / Plataforma $${platformFee}` : '') +
      (note ? ` · ${note}` : '')
    ]
  );

  return {
    id: r.insertId,
    method,
    amount_usd: amount,
    amount_bs: amountBs,
    rate_used: rate,
    service_id: serviceRef,
    lawyer_id: effectiveLawyerId,
    service_name: serviceName,
    lawyer_amount_usd: lawyerAmount,
    platform_fee_usd: platformFee,
    payment_route: paymentRoute,
    instructions,
    expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString()
  };
}

async function cancelInvoice(orderId, { caseId, userId, role }) {
  const id = Number(orderId);
  if (!Number.isInteger(id)) throw httpError(400, 'Orden inválida');

  const [rows] = await pool.execute(
    `SELECT * FROM payment_orders WHERE id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Cobro no encontrado');
  const order = rows[0];

  if (caseId && Number(order.case_id) !== Number(caseId)) {
    throw httpError(404, 'Cobro no encontrado');
  }
  if (role !== 'admin' && !(await docSvc.hasLawyerAccess(order.case_id, userId))) {
    throw httpError(403, 'No tienes acceso a este expediente');
  }
  if (order.status !== 'PENDIENTE') {
    throw httpError(400, 'Solo se pueden cancelar cobros pendientes');
  }

  await pool.execute(
    `UPDATE payment_orders SET status = 'CANCELADO' WHERE id = ? AND status = 'PENDIENTE'`,
    [id]
  );

  if (order.case_id) {
    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
       VALUES (?,?,?,?,0)`,
      [
        order.case_id,
        userId,
        'NOTA',
        `Cobro cancelado: ${order.concept} · $${order.amount_usd}`
      ]
    );
  }

  return { cancelled: true, order_id: id };
}

/**
 * Reporta un pago (referencia + comprobante opcional).
 * @param {object} input
 * @param {number} input.orderId
 * @param {number} input.userId dueño de la orden
 * @param {string} input.reference
 * @param {string|Date} [input.paidAt]
 * @param {string} [input.binancePayId]
 * @param {?object} [input.proof] { buffer, originalName, mimeType }
 */
async function reportPayment({
  orderId,
  userId,
  reference,
  paidAt,
  binancePayId,
  proof = null
}) {
  const id = Number(orderId);
  if (!Number.isInteger(id)) throw httpError(400, 'Orden inválida');

  const cleanReference = normalizeReference(reference);

  const paidAtMysql = toMysqlDateTime(paidAt || new Date());
  const paidDate = new Date(paidAtMysql.replace(' ', 'T') + 'Z');
  const now = Date.now();
  if (paidDate.getTime() > now + 5 * 60 * 1000) {
    throw httpError(400, 'La fecha de pago no puede estar en el futuro');
  }
  if (paidDate.getTime() < now - 90 * 24 * 3600 * 1000) {
    throw httpError(400, 'La fecha de pago es demasiado antigua');
  }

  let cleanBinanceId = null;
  if (binancePayId !== undefined && binancePayId !== null && binancePayId !== '') {
    cleanBinanceId = String(binancePayId).trim();
    if (!BINANCE_ID_RE.test(cleanBinanceId)) {
      throw httpError(400, 'El ID de Binance Pay debe tener entre 6 y 20 dígitos');
    }
  }

  const proofRequired = String(process.env.PAYMENT_PROOF_REQUIRED || 'false') === 'true';

  const conn = await pool.getConnection();
  let savedKey = null;
  let committed = false;

  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      `SELECT * FROM payment_orders WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (!rows.length) throw httpError(404, 'Orden de pago no encontrada');

    const order = rows[0];
    if (Number(order.user_id) !== Number(userId)) {
      // 404 para no confirmar la existencia de órdenes ajenas.
      throw httpError(404, 'Orden de pago no encontrada');
    }

    if (order.status === 'APROBADO' || order.status === 'RECHAZADO' || order.status === 'CANCELADO') {
      throw httpError(
        409,
        `Esta orden ya fue ${String(order.status).toLowerCase()} y no admite nuevos reportes.`,
        'ORDER_CLOSED'
      );
    }

    if (order.expires_at && new Date(order.expires_at).getTime() < Date.now()) {
      await conn.execute(
        `UPDATE payment_orders SET status = 'EXPIRADO' WHERE id = ?`,
        [id]
      );
      await conn.commit();
      committed = true;
      throw httpError(
        410,
        'La orden de pago expiró. Solicita una nueva orden al bufete.',
        'ORDER_EXPIRED'
      );
    }

    if (!order.proof_document_id && !proof && proofRequired) {
      throw httpError(
        400,
        'Debes adjuntar el comprobante de pago (imagen o PDF).',
        'PROOF_REQUIRED'
      );
    }

    // Evita reutilizar una referencia ya reportada/aprobada.
    const [dupes] = await conn.execute(
      `SELECT id FROM payment_orders
        WHERE reference = ? AND id <> ?
          AND status IN ('REPORTADO','APROBADO')
        LIMIT 1`,
      [cleanReference, id]
    );
    if (dupes.length) {
      throw httpError(
        409,
        'Esta referencia ya fue registrada en otro pago. Verifica el número.',
        'DUPLICATE_REFERENCE'
      );
    }

    let proofDocumentId = order.proof_document_id || null;

    if (proof) {
      // El comprobante solo se vincula al caso si el caso es del cliente.
      let proofCaseId = order.case_id || null;
      if (proofCaseId) {
        const [caseRows] = await conn.execute(
          `SELECT client_id FROM cases WHERE id = ? LIMIT 1`,
          [proofCaseId]
        );
        if (!caseRows.length || Number(caseRows[0].client_id) !== Number(userId)) {
          proofCaseId = null;
        }
      }

      const savedDoc = await docSvc.createDocument({
        buffer: proof.buffer,
        originalName: proof.originalName,
        mimeType: proof.mimeType,
        uploadedBy: userId,
        caseId: proofCaseId,
        docType: 'COMPROBANTE_BANCARIO',
        isVisibleToClient: true,
        conn
      });
      proofDocumentId = savedDoc.id;
      // Necesitamos la key para limpiar el archivo si la transacción falla.
      const [keyRows] = await conn.execute(
        `SELECT storage_key FROM documents WHERE id = ?`,
        [savedDoc.id]
      );
      savedKey = keyRows[0]?.storage_key || null;
    }

    await conn.execute(
      `UPDATE payment_orders
          SET status = 'REPORTADO',
              reference = ?,
              paid_at = ?,
              proof_document_id = ?,
              binance_pay_id = COALESCE(?, binance_pay_id),
              reported_at = UTC_TIMESTAMP()
        WHERE id = ?`,
      [cleanReference, paidAtMysql, proofDocumentId, cleanBinanceId, id]
    );

    // El cliente confirma el envío con referencia/comprobante. La comisión
    // queda PENDIENTE de verificación del admin; al aprobar pasa a DEUDA.
    if (
      order.service_id &&
      order.lawyer_id &&
      Number(order.platform_fee_usd) > 0 &&
      order.payment_route !== 'PLATFORM'
    ) {
      await conn.execute(
        `INSERT INTO lawyer_commissions
          (order_id, lawyer_id, case_id, service_id, service_name,
           gross_amount, lawyer_amount, platform_amount, status, reported_at)
         VALUES (?,?,?,?,?,?,?,?, 'PENDIENTE', UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE
           status = 'PENDIENTE',
           reported_at = UTC_TIMESTAMP(),
           service_name = VALUES(service_name),
           gross_amount = VALUES(gross_amount),
           lawyer_amount = VALUES(lawyer_amount),
           platform_amount = VALUES(platform_amount),
           confirmed_at = NULL,
           paid_at = NULL`,
        [
          id,
          order.lawyer_id,
          order.case_id || null,
          order.service_id,
          order.service_name || null,
          order.amount_usd,
          order.lawyer_amount_usd,
          order.platform_fee_usd
        ]
      );
    }

    if (order.case_id) {
      await conn.execute(
        `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
         VALUES (?,?,?,?,0)`,
        [
          order.case_id,
          userId,
          'NOTA',
          `Pago reportado: ${order.concept} · $${order.amount_usd} · Ref: ${cleanReference}`
        ]
      );
    }

    await conn.commit();
    committed = true;

    logger.info(
      { orderId: id, userId, method: order.method, proofDocumentId },
      'Pago reportado por el cliente'
    );

    return {
      reported: true,
      order_id: id,
      status: 'REPORTADO',
      reference: cleanReference,
      paid_at: paidAtMysql,
      proof_document_id: proofDocumentId,
      message: 'Pago reportado. Un administrador verificará el comprobante.'
    };
  } catch (err) {
    if (!committed) {
      await conn.rollback().catch(() => {});
      if (savedKey) await storage.remove(savedKey);
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function reviewPayment(orderId, adminId, { approve, note }) {
  const id = Number(orderId);
  if (!Number.isInteger(id)) throw httpError(400, 'Orden inválida');

  const cleanNote = cleanText(note, 1000);
  if (!approve && !cleanNote) {
    throw httpError(400, 'Indica el motivo del rechazo en la nota');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      `SELECT * FROM payment_orders WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (!rows.length) throw httpError(404, 'Orden no encontrada');

    const order = rows[0];
    if (order.status !== 'REPORTADO') {
      throw httpError(
        409,
        `Solo se pueden revisar pagos REPORTADOS (estado actual: ${order.status}).`
      );
    }

    const newStatus = approve ? 'APROBADO' : 'RECHAZADO';

    await conn.execute(
      `UPDATE payment_orders
          SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(), review_note = ?
        WHERE id = ?`,
      [newStatus, adminId, cleanNote || null, id]
    );

    // Cobro de apertura aprobado => se activa la cuenta del cliente.
    // Si ya estableció contraseña, el enlace de activación deja de ser útil.
    if (approve && Number(order.is_opening_fee) === 1) {
      await conn.execute(
        `UPDATE users SET is_active = 1 WHERE id = ?`,
        [order.user_id]
      );
      await conn.execute(
        `UPDATE users
            SET activation_token = NULL, activation_expires_at = NULL
          WHERE id = ? AND password_set_at IS NOT NULL`,
        [order.user_id]
      );
    }

    // Comisión del abogado: solo se reconoce como deuda cuando el admin
    // verifica el pago reportado por el cliente.
    if (
      order.service_id &&
      order.lawyer_id &&
      Number(order.platform_fee_usd) > 0 &&
      order.payment_route !== 'PLATFORM'
    ) {
      await conn.execute(
        `UPDATE lawyer_commissions
            SET status = ?,
                confirmed_at = ${approve ? 'UTC_TIMESTAMP()' : 'NULL'},
                paid_at = NULL,
                payment_reference = COALESCE(payment_reference, ?)
          WHERE order_id = ?`,
        [approve ? 'DEUDA' : 'ANULADA', order.reference || null, id]
      );
    }

    // Bronce: la plataforma recibió el dinero y le debe al abogado su base.
    if (
      approve &&
      order.service_id &&
      order.lawyer_id &&
      order.payment_route === 'PLATFORM'
    ) {
      await conn.execute(
        `INSERT INTO lawyer_payouts
          (order_id, lawyer_id, case_id, amount_usd, status, reference)
         VALUES (?,?,?,?, 'PENDIENTE', ?)
         ON DUPLICATE KEY UPDATE
           amount_usd = VALUES(amount_usd),
           status = IF(status = 'PAGADA', status, 'PENDIENTE'),
           reference = COALESCE(VALUES(reference), reference)`,
        [id, order.lawyer_id, order.case_id || null,
          order.lawyer_amount_usd, order.reference || null]
      );
    }

    if (order.case_id) {
      await conn.execute(
        `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
         VALUES (?,?,?,?,0)`,
        [
          order.case_id,
          adminId,
          'NOTA',
          approve
            ? `Pago aprobado: ${order.concept} · $${order.amount_usd} vía ${order.method}`
            : `Pago rechazado: ${order.concept} · $${order.amount_usd} · Motivo: ${cleanNote}`
        ]
      );
    }

    await conn.commit();
    return {
      order_id: id,
      status: newStatus,
      user_activated: approve && Number(order.is_opening_fee) === 1
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

async function getOrderForUser(orderId, user) {
  const id = Number(orderId);
  if (!Number.isInteger(id)) throw httpError(400, 'Orden inválida');

  const [rows] = await pool.execute(
    `SELECT po.*, c.case_code, c.client_id AS case_client_id
       FROM payment_orders po
       LEFT JOIN cases c ON c.id = po.case_id
      WHERE po.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) throw httpError(404, 'Orden no encontrada');

  const order = rows[0];
  const isOwner = Number(order.user_id) === Number(user.id);
  const isAdmin = user.role === 'admin';
  const isCaseLawyer =
    user.role === 'lawyer' &&
    order.case_id &&
    (await docSvc.hasLawyerAccess(order.case_id, user.id));

  if (!isOwner && !isAdmin && !isCaseLawyer) {
    throw httpError(404, 'Orden no encontrada');
  }

  return {
    ...order,
    payment_instructions: parseJsonSafe(order.payment_instructions),
    can_report: isOwner && order.status === 'PENDIENTE'
  };
}

function parseJsonSafe(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function listMyOrders(userId) {
  const [rows] = await pool.execute(
    `SELECT po.*, c.case_code
       FROM payment_orders po
       LEFT JOIN cases c ON c.id = po.case_id
      WHERE po.user_id = ?
      ORDER BY po.created_at DESC
      LIMIT 100`,
    [userId]
  );
  return rows.map((o) => ({
    ...o,
    payment_instructions: parseJsonSafe(o.payment_instructions)
  }));
}

async function listAllOrders({ status, method, limit = 200 }) {
  const where = [];
  const params = [];

  if (status) {
    where.push('po.status = ?');
    params.push(String(status).toUpperCase());
  }
  if (method) {
    where.push('po.method = ?');
    params.push(String(method).toUpperCase());
  }

  const safeLimit = Math.max(1, Math.min(Number.parseInt(limit, 10) || 200, 500));
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [rows] = await pool.execute(
    `SELECT po.*, u.email, u.full_name, c.case_code
       FROM payment_orders po
       JOIN users u ON u.id = po.user_id
       LEFT JOIN cases c ON c.id = po.case_id
       ${clause}
      ORDER BY po.created_at DESC
      LIMIT ${safeLimit}`,
    params
  );

  return rows.map((o) => ({
    ...o,
    payment_instructions: parseJsonSafe(o.payment_instructions)
  }));
}

/**
 * Reporte de pago desde el enlace de activación (sin sesión iniciada).
 * El token de activación es de 256 bits y caduca; se valida aquí.
 */
async function reportActivationPayment({ token, reference, paidAt, proof = null }) {
  const rawToken = String(token || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(rawToken)) {
    throw httpError(404, 'Token de activación inválido o expirado');
  }

  const [users] = await pool.execute(
    `SELECT id FROM users
      WHERE activation_token = ? AND activation_expires_at > UTC_TIMESTAMP()
      LIMIT 1`,
    [rawToken]
  );
  if (!users.length) {
    throw httpError(404, 'Token de activación inválido o expirado');
  }

  const [orders] = await pool.execute(
    `SELECT id FROM payment_orders
      WHERE user_id = ? AND is_opening_fee = 1 AND status = 'PENDIENTE'
      ORDER BY created_at DESC LIMIT 1`,
    [users[0].id]
  );
  if (!orders.length) {
    throw httpError(404, 'No hay un pago de apertura pendiente para esta cuenta');
  }

  return reportPayment({
    orderId: orders[0].id,
    userId: users[0].id,
    reference,
    paidAt,
    proof
  });
}

module.exports = {
  VALID_METHODS,
  getPaymentSettings,
  createPaymentOrder,
  createLawyerInvoice,
  cancelInvoice,
  reportPayment,
  reviewPayment,
  getOrderForUser,
  listMyOrders,
  listAllOrders,
  reportActivationPayment,
  normalizeReference
};
