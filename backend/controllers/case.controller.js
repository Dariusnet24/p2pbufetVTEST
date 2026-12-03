// backend/controllers/case.controller.js
const { body, validationResult } = require('express-validator');
const caseSvc = require('../services/case.service');
const paySvc = require('../services/payment.service');
const settingsSvc = require('../services/settings.service');
const { pool } = require('../config/db');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const logger = require('../utils/logger');

async function listMine(req, res, next) {
  try {
    const data = await caseSvc.listCases(req.scope);
    res.json({ success: true, cases: data });
  } catch (err) { next(err); }
}

async function detail(req, res, next) {
  try {
    const data = await caseSvc.getCaseFullDetail(req.case.id, req.user);
    res.json({ success: true, ...data });
  } catch (err) { next(err); }
}

const createValidators = [
  body('title').isString().isLength({ min: 4, max: 200 }),
  body('description').optional().isString().isLength({ max: 5000 }),
  body('case_type').isIn([
    'CITACION_CICPC','CITACION_FISCALIA','BLOQUEO_BANCARIO',
    'P2P_OTC_DISPUTA','BLINDAJE_CONTRACTUAL','ASESORIA_EXPRESS',
    'DESBLOQUEO_BANCARIO','ACADEMIA','ESCRITO_JUDICIAL','OTRO'
  ]),
  body('priority').optional().isIn(['low','medium','high','critical'])
];

async function create(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    if (req.user.role !== 'client') {
      return res.status(403).json({ error: 'Solo clientes pueden abrir casos desde este endpoint' });
    }

    const result = await caseSvc.createCase({
      clientId: req.user.id,
      title: req.body.title,
      description: req.body.description,
      caseType: req.body.case_type,
      priority: req.body.priority || 'medium'
    });

    let paymentOrder = null;
    try {
      const settings = await settingsSvc.getSetting('payments');
      const openingFee = Number(settings?.opening_fee_usd || 0);

      if (openingFee > 0) {
        const enabledMethod = ['PAGO_MOVIL','TRANSFERENCIA','BINANCE_PAY'].find(m => settings[m]?.enabled);
        if (enabledMethod) {
          paymentOrder = await paySvc.createPaymentOrder({
            userId: req.user.id,
            caseId: result.id,
            concept: `Cobro de apertura · ${result.case_code}`,
            amountUsd: openingFee,
            method: enabledMethod,
            isOpeningFee: true
          });
        }
      }
    } catch (payErr) {
      logger.warn({ err: payErr.message }, 'No se pudo generar cobro de apertura');
    }

    res.status(201).json({ success: true, case: result, payment_order: paymentOrder });
  } catch (err) { next(err); }
}

async function addUpdate(req, res, next) {
  try {
    const { update_type, content, is_internal } = req.body;
    if (!content || content.length < 2) return res.status(400).json({ error: 'Contenido requerido' });

    const result = await caseSvc.addCaseUpdate({
      caseId: req.case.id,
      authorId: req.user.id,
      updateType: update_type,
      content,
      isInternal: req.user.role === 'client' ? false : !!is_internal
    });
    res.status(201).json({ success: true, update: result });
  } catch (err) { next(err); }
}

async function assignLawyer(req, res, next) {
  try {
    const { lawyer_id, is_lead } = req.body;
    if (!lawyer_id) return res.status(400).json({ error: 'lawyer_id requerido' });

    const result = await caseSvc.assignLawyer({
      caseId: req.case.id,
      lawyerId: Number(lawyer_id),
      grantedBy: req.user.id,
      isLead: !!is_lead
    });
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
}

async function revokeLawyer(req, res, next) {
  try {
    const lawyerId = Number(req.params.lawyerId);
    if (!lawyerId) return res.status(400).json({ error: 'lawyer_id inválido' });

    const result = await caseSvc.revokeLawyer({
      caseId: req.case.id, lawyerId, revokedBy: req.user.id
    });
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
}

async function updateStatus(req, res, next) {
  try {
    const { status } = req.body;
    const result = await caseSvc.updateCaseStatus({
      caseId: req.case.id, newStatus: status, adminId: req.user.id
    });
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
}

// ============================================================
// 🌐 INTAKE PÚBLICO (SOS) — AHORA CON IMAGEN OPCIONAL
// ============================================================
async function publicIntake(req, res, next) {
  try {
    const { guest_name, guest_email, guest_phone, case_type, description, source } = req.body;

    if (!guest_name || !guest_email || !description) {
      return res.status(400).json({ error: 'Nombre, email y descripción son requeridos' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(guest_email)) return res.status(400).json({ error: 'Email inválido' });
    if (description.length < 10) return res.status(400).json({ error: 'Descripción muy corta' });

    const ALLOWED_TYPES = [
      'CITACION_CICPC','CITACION_FISCALIA','BLOQUEO_BANCARIO',
      'P2P_OTC_DISPUTA','BLINDAJE_CONTRACTUAL','ASESORIA_EXPRESS',
      'DESBLOQUEO_BANCARIO','ACADEMIA','ESCRITO_JUDICIAL','OTRO'
    ];
    const finalType = ALLOWED_TYPES.includes(case_type) ? case_type : 'OTRO';

    const [existing] = await pool.execute(`SELECT id, is_active FROM users WHERE email = ? LIMIT 1`, [guest_email]);
    let clientId;
    let activationToken = null;

    if (existing.length) {
      clientId = existing[0].id;
      if (guest_phone) {
        await pool.execute(`UPDATE users SET phone = COALESCE(phone, ?) WHERE id = ?`, [guest_phone, clientId]);
      }
    } else {
      const tempPass = crypto.randomBytes(16).toString('hex');
      const hash = await bcrypt.hash(tempPass, 10);
      activationToken = crypto.randomBytes(32).toString('hex');

      const [newUser] = await pool.execute(
        `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, activation_token, activation_expires_at)
         VALUES (?,?,?,?, 'client', 0, ?, DATE_ADD(NOW(), INTERVAL 7 DAY))`,
        [guest_email, hash, guest_name, guest_phone || null, activationToken]
      );
      clientId = newUser.insertId;
    }

    const caseCode = await caseSvc.generateCaseCode();
    const fullDescription = [description, '', '---', `Origen: ${source || 'landing_sos'}`, `Teléfono: ${guest_phone || 'N/A'}`, `Email: ${guest_email}`, `Reportado: ${new Date().toISOString()}`].join('\n');

    const [caseResult] = await pool.execute(
      `INSERT INTO cases (case_code, client_id, title, description, case_type, priority, status)
       VALUES (?,?,?,?,?,?, 'PENDIENTE_ASIGNACION')`,
      [caseCode, clientId, `🚨 REPORTE URGENTE: ${finalType}`, fullDescription, finalType, 'critical']
    );

    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
       VALUES (?,?,?,?,1)`,
      [caseResult.insertId, clientId, 'NOTA', `Caso ingresado vía formulario público. Pendiente contacto inicial.`]
    );

    // Guardar imagen de evidencia si existe
    if (req.file) {
      try {
        const { uploadDocumentToImgBB } = require('../services/imgbb.service');
        await uploadDocumentToImgBB({
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          uploadedBy: clientId,
          caseId: caseResult.insertId,
          docType: 'PRUEBA_CLIENTE'
        });
        logger.info({ caseId: caseResult.insertId }, 'Imagen adjunta al caso desde SOS');
      } catch (imgErr) {
        logger.warn({ err: imgErr.message }, 'No se pudo subir la imagen del SOS');
      }
    }

    let paymentOrder = null;
    try {
      const settings = await settingsSvc.getSetting('payments');
      const openingFee = Number(settings?.opening_fee_usd || 0);
      if (openingFee > 0) {
        const enabledMethod = ['PAGO_MOVIL','TRANSFERENCIA','BINANCE_PAY'].find(m => settings[m]?.enabled);
        if (enabledMethod) {
          paymentOrder = await paySvc.createPaymentOrder({
            userId: clientId, caseId: caseResult.insertId,
            concept: `Cobro de apertura · ${caseCode}`,
            amountUsd: openingFee, method: enabledMethod, isOpeningFee: true
          });
        }
      }
    } catch (e) {
      logger.warn({ err: e.message }, 'No se pudo generar cobro apertura');
    }

    // 🔥 AQUÍ ESTÁ EL CAMBIO: Se agregó .html a la URL de activación
    const activationUrl = activationToken 
      ? `${process.env.FRONTEND_URL || 'https://frontend-production-c295.up.railway.app'}/activate.html?token=${activationToken}` 
      : null;

    logger.warn({ caseId: caseResult.insertId, caseCode, guestEmail: guest_email }, '🚨 Nuevo caso público reportado');

    res.status(201).json({
      success: true, 
      case_id: caseResult.insertId, 
      case_code: caseCode,
      activation_token: activationToken, 
      activation_url: activationUrl,
      payment_order: paymentOrder,
      message: 'Caso reportado. Revisa tu email para activar tu cuenta y pagar el cobro de apertura.'
    });
  } catch (err) {
    logger.error({ err: err.message }, 'publicIntake error');
    next(err);
  }
}

module.exports = {
  listMine, detail, create, addUpdate, publicIntake,
  assignLawyer, revokeLawyer, updateStatus,
  createValidators
};
