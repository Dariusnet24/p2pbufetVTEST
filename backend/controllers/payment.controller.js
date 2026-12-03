// backend/controllers/payment.controller.js
const { body, validationResult } = require('express-validator');
const paySvc = require('../services/payment.service');

const createValidators = [
  body('concept').isString().isLength({ min: 4, max: 200 }),
  body('amount_usd').isFloat({ min: 1, max: 100000 }),
  body('method').isIn(['PAGO_MOVIL', 'TRANSFERENCIA', 'BINANCE_PAY']),
  body('case_id').optional().isInt()
];

async function create(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const result = await paySvc.createPaymentOrder({
      userId: req.user.id,
      caseId: req.body.case_id || null,
      concept: req.body.concept,
      amountUsd: Number(req.body.amount_usd),
      method: req.body.method
    });
    res.status(201).json({ success: true, order: result });
  } catch (err) { next(err); }
}

async function report(req, res, next) {
  try {
    const result = await paySvc.reportPayment(
      Number(req.params.id), req.user.id, req.body
    );
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
}

async function mine(req, res, next) {
  try {
    const orders = await paySvc.listMyOrders(req.user.id);
    res.json({ success: true, orders });
  } catch (err) { next(err); }
}

async function listAll(req, res, next) {
  try {
    const orders = await paySvc.listAllOrders({
      status: req.query.status,
      method: req.query.method
    });
    res.json({ success: true, orders });
  } catch (err) { next(err); }
}

async function review(req, res, next) {
  try {
    const { approve, note } = req.body;
    const result = await paySvc.reviewPayment(
      Number(req.params.id), req.user.id, { approve: !!approve, note }
    );
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
}

module.exports = { create, report, mine, listAll, review, createValidators };