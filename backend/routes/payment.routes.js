// backend/routes/payment.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { paymentLimiter } = require('../middlewares/rateLimiter');
const ctrl = require('../controllers/payment.controller');

// Cliente
router.post('/', auth, paymentLimiter, ctrl.createValidators, ctrl.create);
router.get('/mine', auth, ctrl.mine);
router.post('/:id/report', auth, paymentLimiter, ctrl.report);

// Admin
router.get('/', auth, requireRole('admin'), ctrl.listAll);
router.post('/:id/review', auth, requireRole('admin'), ctrl.review);

module.exports = router;