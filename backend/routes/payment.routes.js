// backend/routes/payment.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { paymentLimiter } = require('../middlewares/rateLimiter');
const { uploadProof } = require('../middlewares/upload');
const ctrl = require('../controllers/payment.controller');

// Cliente
router.get('/mine', auth, ctrl.mine);
router.post(
  '/',
  auth,
  requireRole('client'),
  paymentLimiter,
  ctrl.createValidators,
  ctrl.create
);

// Reportar pago con referencia + comprobante (multipart o JSON)
router.post(
  '/:id/report',
  auth,
  paymentLimiter,
  uploadProof,
  ctrl.reportValidators,
  ctrl.report
);

// Detalle (dueño, admin o abogado asignado al caso)
router.get('/:id', auth, ctrl.detail);

// Admin
router.get('/', auth, requireRole('admin'), ctrl.listAll);
router.post(
  '/:id/review',
  auth,
  requireRole('admin'),
  ctrl.reviewValidators,
  ctrl.review
);

module.exports = router;
