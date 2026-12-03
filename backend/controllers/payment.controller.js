// backend/controllers/payment.controller.js
const { body, validationResult } = require('express-validator');
const paySvc = require('../services/payment.service');
const docSvc = require('../services/document.service');

function validationErrors(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({
    error: 'Datos inválidos',
    details: errors.array().map((e) => ({ field: e.path, msg: e.msg }))
  });
  return true;
}

const createValidators = [
  body('concept').isString().trim().isLength({ min: 4, max: 200 })
    .withMessage('Concepto entre 4 y 200 caracteres'),
  body('amount_usd').isFloat({ min: 1, max: 100000 })
    .withMessage('Monto entre 1 y 100000 USD'),
  body('method').isIn(['PAGO_MOVIL', 'TRANSFERENCIA', 'BINANCE_PAY'])
    .withMessage('Método de pago inválido'),
  body('case_id').optional({ values: 'falsy' }).isInt({ min: 1 })
    .withMessage('case_id inválido')
];

const reportValidators = [
  body('reference').isString().trim().isLength({ min: 4, max: 120 })
    .withMessage('La referencia es obligatoria (4 a 120 caracteres)')
    .matches(/^[A-Za-z0-9._-]+$/)
    .withMessage('La referencia solo admite letras, números, punto, guion y guion bajo'),
  body('paid_at').optional({ values: 'falsy' }).isISO8601()
    .withMessage('Fecha de pago inválida'),
  body('binance_pay_id').optional({ values: 'falsy' })
    .isString().trim().matches(/^\d{6,20}$/)
    .withMessage('ID de Binance Pay inválido')
];

const reviewValidators = [
  body('approve').exists().isBoolean().withMessage('approve debe ser booleano'),
  body('note').optional({ values: 'falsy' }).isString().isLength({ max: 1000 })
];

async function create(req, res, next) {
  try {
    if (validationErrors(req, res)) return;
    const order = await paySvc.createPaymentOrder({
      userId: req.user.id,
      caseId: req.body.case_id || null,
      concept: req.body.concept,
      amountUsd: Number(req.body.amount_usd),
      method: req.body.method
    });
    return res.status(201).json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

/**
 * Reporta el pago: referencia + comprobante (multipart) o solo JSON.
 */
async function report(req, res, next) {
  try {
    if (validationErrors(req, res)) return;

    const proof = req.file
      ? {
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype
        }
      : null;

    const result = await paySvc.reportPayment({
      orderId: req.params.id,
      userId: req.user.id,
      reference: req.body.reference,
      paidAt: req.body.paid_at || req.body.paidAt,
      binancePayId: req.body.binance_pay_id || req.body.binancePayId,
      proof
    });

    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function detail(req, res, next) {
  try {
    const order = await paySvc.getOrderForUser(req.params.id, req.user);

    let proof = null;
    if (order.proof_document_id) {
      const doc = await docSvc.getDocumentById(order.proof_document_id);
      if (doc) proof = docSvc.serializeDocument(doc);
    }

    return res.json({ success: true, order: { ...order, proof } });
  } catch (err) {
    return next(err);
  }
}

async function mine(req, res, next) {
  try {
    const orders = await paySvc.listMyOrders(req.user.id);
    return res.json({ success: true, orders });
  } catch (err) {
    return next(err);
  }
}

async function listAll(req, res, next) {
  try {
    const orders = await paySvc.listAllOrders({
      status: req.query.status,
      method: req.query.method,
      limit: req.query.limit
    });
    return res.json({ success: true, orders });
  } catch (err) {
    return next(err);
  }
}

async function review(req, res, next) {
  try {
    if (validationErrors(req, res)) return;
    const result = await paySvc.reviewPayment(Number(req.params.id), req.user.id, {
      approve: req.body.approve === true || req.body.approve === 'true',
      note: req.body.note
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  create,
  report,
  detail,
  mine,
  listAll,
  review,
  createValidators,
  reportValidators,
  reviewValidators
};
