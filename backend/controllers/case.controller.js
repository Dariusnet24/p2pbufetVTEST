// backend/controllers/case.controller.js
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const caseSvc = require('../services/case.service');
const paySvc = require('../services/payment.service');
const docSvc = require('../services/document.service');
const settingsSvc = require('../services/settings.service');
const platformSvc = require('../services/platform.service');
const preacceptSvc = require('../services/preaccept.service');
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');
const logger = require('../utils/logger');

const VALID_CASE_TYPES = [
  'CITACION_CICPC', 'CITACION_FISCALIA', 'BLOQUEO_BANCARIO',
  'P2P_OTC_DISPUTA', 'BLINDAJE_CONTRACTUAL', 'ASESORIA_EXPRESS',
  'DESBLOQUEO_BANCARIO', 'ACADEMIA', 'ESCRITO_JUDICIAL', 'OTRO'
];

async function listMine(req, res, next) {
  try {
    const data = await caseSvc.listCases(req.scope);
    return res.json({ success: true, cases: data });
  } catch (err) {
    return next(err);
  }
}

async function detail(req, res, next) {
  try {
    const data = await caseSvc.getCaseFullDetail(req.case.id, req.user);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

const createValidators = [
  body('title').isString().trim().isLength({ min: 4, max: 200 })
    .withMessage('Título entre 4 y 200 caracteres'),
  body('description').optional({ values: 'falsy' }).isString()
    .isLength({ max: 5000 }),
  body('case_type').isIn(VALID_CASE_TYPES).withMessage('Tipo de caso inválido'),
  body('priority').optional().isIn(['low', 'medium', 'high', 'critical']),
  body('referral_code').optional({ values: 'falsy' }).isString().trim()
    .isLength({ min: 4, max: 40 })
];

async function create(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }

    if (req.user.role !== 'client') {
      return res.status(403).json({
        error: 'Solo clientes pueden abrir casos desde este endpoint'
      });
    }

    await platformSvc.assertKycApproved(req.user);

    let referral = null;
    const rawCode = req.body.referral_code ? String(req.body.referral_code).trim() : null;
    if (rawCode) {
      referral = await platformSvc.lookupLawyer(rawCode);
      if (!referral || !referral.is_active) {
        return res.status(400).json({ error: 'ID de abogado no válido o inactivo' });
      }
      if (referral.kyc_status !== 'APROBADO') {
        return res.status(400).json({
          error: 'El abogado todavía no tiene su KYC aprobado. Elige otro o deja el caso en cola.'
        });
      }
    } else {
      const [pref] = await pool.execute(
        `SELECT preferred_lawyer_id FROM users WHERE id = ? LIMIT 1`,
        [req.user.id]
      );
      if (pref[0]?.preferred_lawyer_id) {
        const candidate = await platformSvc.getLawyerById(pref[0].preferred_lawyer_id);
        if (candidate && candidate.is_active && candidate.kyc_status === 'APROBADO') {
          referral = candidate;
        }
      }
    }

    const result = await caseSvc.createCase({
      clientId: req.user.id,
      title: req.body.title,
      description: req.body.description,
      caseType: req.body.case_type,
      priority: req.body.priority || 'medium',
      referralLawyerId: referral ? referral.id : null,
      referralCode: referral ? (referral.lawyer_public_id || referral.public_id) : null,
      source: referral ? 'REFERIDO' : 'COLA'
    });

    let preacceptance = null;
    if (referral) {
      try {
        preacceptance = await preacceptSvc.createPreacceptance({
          caseId: result.id,
          lawyerId: referral.id,
          createdBy: req.user.id
        });
      } catch (preErr) {
        logger.warn({ err: preErr.message, caseId: result.id }, 'No se pudo crear pre-aceptación');
      }
    }

    let paymentOrder = null;
    try {
      const settings = await settingsSvc.getSetting('payments');
      const openingFee = Number(settings?.opening_fee_usd || 0);

      if (openingFee > 0) {
        const enabledMethod = paySvc.VALID_METHODS.find((m) => settings[m]?.enabled);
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

    return res.status(201).json({
      success: true,
      case: result,
      payment_order: paymentOrder,
      referral: referral
        ? { public_id: referral.lawyer_public_id || referral.public_id, full_name: referral.full_name }
        : null,
      preacceptance
    });
  } catch (err) {
    return next(err);
  }
}

async function addUpdate(req, res, next) {
  try {
    const { update_type, content, is_internal } = req.body;
    if (!content || String(content).trim().length < 2) {
      return res.status(400).json({ error: 'Contenido requerido' });
    }

    const allowedTypes = [
      'NOTA', 'ESCRITO', 'LLAMADA', 'REUNION', 'DOCUMENTO'
    ];
    const result = await caseSvc.addCaseUpdate({
      caseId: req.case.id,
      authorId: req.user.id,
      updateType: allowedTypes.includes(update_type) ? update_type : 'NOTA',
      content,
      isInternal: req.user.role === 'client' ? false : Boolean(is_internal)
    });

    return res.status(201).json({ success: true, update: result });
  } catch (err) {
    return next(err);
  }
}

async function assignLawyer(req, res, next) {
  try {
    const { lawyer_id, is_lead } = req.body;
    if (!lawyer_id) return res.status(400).json({ error: 'lawyer_id requerido' });

    // Asignación con pre-aceptación: el abogado todavía debe aceptar antes
    // de recibir acceso al expediente.
    const result = await preacceptSvc.createPreacceptance({
      caseId: req.case.id,
      lawyerId: Number(lawyer_id),
      createdBy: req.user.id
    });
    return res.json({ success: true, preacceptance: result });
  } catch (err) {
    return next(err);
  }
}

async function revokeLawyer(req, res, next) {
  try {
    const lawyerId = Number(req.params.lawyerId);
    if (!Number.isInteger(lawyerId) || lawyerId <= 0) {
      return res.status(400).json({ error: 'lawyer_id inválido' });
    }

    const result = await caseSvc.revokeLawyer({
      caseId: req.case.id,
      lawyerId,
      revokedBy: req.user.id
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const result = await caseSvc.updateCaseStatus({
      caseId: req.case.id,
      newStatus: req.body.status,
      adminId: req.user.id
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

// ============================================================
// Cobros generados por abogado/admin
// ============================================================
const invoiceValidators = [
  body('amount_usd').optional({ values: 'falsy' })
    .isFloat({ min: 1, max: 100000 })
    .withMessage('Monto entre 1 y 100000 USD'),
  body('concept').optional({ values: 'falsy' })
    .isString().trim().isLength({ min: 4, max: 200 })
    .withMessage('Concepto entre 4 y 200 caracteres'),
  body('service_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
  body('base_amount_usd').optional({ values: 'falsy' })
    .isFloat({ min: 0.01, max: 1000000 }),
  body('lawyer_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
  body('method').isIn(paySvc.VALID_METHODS).withMessage('Método inválido'),
  body('payment_source').optional().isIn(['admin', 'lawyer'])
];

async function createInvoice(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }

    const serviceId = req.body.service_id || null;
    let targetLawyerId = req.user.role === 'lawyer'
      ? req.user.id
      : (Number(req.body.lawyer_id) || null);

    if (serviceId) {
      // Para un servicio, el cobro lo recibe un abogado concreto. Si el admin
      // genera la orden, se usa el abogado indicado o el principal del caso.
      if (!targetLawyerId) {
        const [assigned] = await pool.execute(
          `SELECT lawyer_id FROM case_lawyer_access
            WHERE case_id = ? AND is_active = 1 AND revoked_at IS NULL
            ORDER BY is_lead DESC, granted_at ASC LIMIT 1`,
          [req.case.id]
        );
        targetLawyerId = assigned[0] ? assigned[0].lawyer_id : null;
      }
      if (!targetLawyerId) {
        return res.status(400).json({
          error: 'Selecciona el abogado que recibirá el pago del servicio'
        });
      }
    } else {
      if (!req.body.amount_usd || !req.body.concept) {
        return res.status(400).json({
          error: 'Indica el monto y el concepto, o selecciona un servicio del tabulador'
        });
      }
    }

    const requestedSource = req.body.payment_source;
    const paymentSource = serviceId
      ? 'lawyer'
      : (req.user.role === 'admin'
          ? 'admin'
          : (requestedSource === 'admin' ? 'admin' : 'lawyer'));

    const result = await paySvc.createLawyerInvoice({
      caseId: req.case.id,
      lawyerId: targetLawyerId || req.user.id,
      amountUsd: req.body.amount_usd,
      concept: req.body.concept,
      method: req.body.method,
      payment_source: paymentSource,
      serviceId,
      baseAmountUsd: req.body.base_amount_usd,
      notes: req.body.notes
    });

    return res.status(201).json({ success: true, order: result });
  } catch (err) {
    return next(err);
  }
}

async function cancelInvoice(req, res, next) {
  try {
    const result = await paySvc.cancelInvoice(req.params.orderId, {
      caseId: req.case.id,
      userId: req.user.id,
      role: req.user.role
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

// ============================================================
// Intake público (SOS) — crea usuario pendiente + caso + cobro
// ============================================================
async function publicIntake(req, res, next) {
  try {
    const guestName = cleanText(req.body.guest_name, 150);
    const guestEmail = String(req.body.guest_email || '').trim().toLowerCase();
    const guestPhone = cleanText(req.body.guest_phone, 30);
    const description = cleanText(req.body.description, 5000);
    const source = cleanText(req.body.source, 60) || 'landing_sos';

    if (!guestName || !guestEmail || !description) {
      return res.status(400).json({
        error: 'Nombre, email y descripción son requeridos'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(guestEmail) || guestEmail.length > 180) {
      return res.status(400).json({ error: 'Email inválido' });
    }
    if (guestName.length < 3) {
      return res.status(400).json({ error: 'Nombre inválido' });
    }
    if (description.length < 10) {
      return res.status(400).json({ error: 'Descripción muy corta' });
    }

    const finalType = VALID_CASE_TYPES.includes(req.body.case_type)
      ? req.body.case_type
      : 'OTRO';

    const [existing] = await pool.execute(
      `SELECT id, is_active FROM users WHERE email = ? LIMIT 1`,
      [guestEmail]
    );

    let clientId;
    let activationToken = null;
    let isNewUser = false;

    if (existing.length) {
      clientId = existing[0].id;

      // Anti-spam: limita casos creados para el mismo cliente en 24h.
      const [recent] = await pool.execute(
        `SELECT COUNT(*) AS n FROM cases
          WHERE client_id = ? AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY)`,
        [clientId]
      );
      if (Number(recent[0].n) >= 5) {
        return res.status(429).json({
          error: 'Ya existe un reporte reciente con este email. Espera 24 horas o inicia sesión.'
        });
      }

      if (guestPhone) {
        await pool.execute(
          `UPDATE users SET phone = COALESCE(phone, ?) WHERE id = ?`,
          [guestPhone, clientId]
        );
      }
    } else {
      isNewUser = true;
      const tempPass = crypto.randomBytes(24).toString('hex');
      const hash = await bcrypt.hash(tempPass, Number(process.env.BCRYPT_ROUNDS || 12));
      activationToken = crypto.randomBytes(32).toString('hex');

      const [newUser] = await pool.execute(
        `INSERT INTO users
          (email, password_hash, full_name, phone, role, is_active,
           activation_token, activation_expires_at)
         VALUES (?,?,?,?, 'client', 0, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
        [guestEmail, hash, guestName, guestPhone || null, activationToken]
      );
      clientId = newUser.insertId;
    }

    const fullDescription = [
      description,
      '',
      '---',
      `Origen: ${source}`,
      `Teléfono: ${guestPhone || 'N/A'}`,
      `Email: ${guestEmail}`,
      `Reportado: ${new Date().toISOString()}`
    ].join('\n');

    const createdCase = await caseSvc.createCase({
      clientId,
      title: cleanText(`🚨 REPORTE URGENTE: ${finalType}`, 200),
      description: fullDescription,
      caseType: finalType,
      priority: 'critical'
    });
    const caseCode = createdCase.case_code;

    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
       VALUES (?,?,?,?,1)`,
      [
        createdCase.id,
        clientId,
        'NOTA',
        'Caso ingresado vía formulario público. Pendiente contacto inicial.'
      ]
    );

    // Evidencia adjunta (imagen o PDF) al storage propio.
    if (req.file) {
      try {
        await docSvc.createDocument({
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          uploadedBy: clientId,
          actorRole: 'client',
          caseId: createdCase.id,
          docType: 'PRUEBA_CLIENTE',
          isVisibleToClient: true
        });
      } catch (fileErr) {
        logger.warn(
          { err: fileErr.message, caseId: createdCase.id },
          'No se pudo guardar la evidencia del SOS'
        );
      }
    }

    let paymentOrder = null;
    try {
      const settings = await settingsSvc.getSetting('payments');
      const openingFee = Number(settings?.opening_fee_usd || 0);
      if (openingFee > 0) {
        const enabledMethod = paySvc.VALID_METHODS.find((m) => settings[m]?.enabled);
        if (enabledMethod) {
          paymentOrder = await paySvc.createPaymentOrder({
            userId: clientId,
            caseId: createdCase.id,
            concept: `Cobro de apertura · ${caseCode}`,
            amountUsd: openingFee,
            method: enabledMethod,
            isOpeningFee: true
          });
        }
      }
    } catch (e) {
      logger.warn({ err: e.message }, 'No se pudo generar cobro de apertura');
    }

    const baseUrl =
      process.env.FRONTEND_URL || 'https://frontend-production-c295.up.railway.app';
    const activationUrl = activationToken
      ? `${baseUrl}/activate.html?token=${activationToken}`
      : null;

    logger.warn(
      { caseId: caseResult.insertId, caseCode, guestEmail },
      '🚨 Nuevo caso público reportado'
    );

    return res.status(201).json({
      success: true,
      case_id: caseResult.insertId,
      case_code: caseCode,
      is_new_user: isNewUser,
      activation_token: activationToken,
      activation_url: activationUrl,
      payment_order: paymentOrder,
      message: isNewUser
        ? 'Caso reportado. Revisa tu email para activar tu cuenta y completar el pago.'
        : 'Caso reportado. Inicia sesión para dar seguimiento.'
    });
  } catch (err) {
    logger.error({ err: err.message }, 'publicIntake error');
    return next(err);
  }
}

module.exports = {
  listMine,
  detail,
  create,
  addUpdate,
  publicIntake,
  assignLawyer,
  revokeLawyer,
  updateStatus,
  createInvoice,
  cancelInvoice,
  createValidators,
  invoiceValidators
};
