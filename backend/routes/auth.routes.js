// backend/routes/auth.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const {
  loginLimiter,
  refreshLimiter,
  activationLimiter
} = require('../middlewares/rateLimiter');
const { uploadProof } = require('../middlewares/upload');
const ctrl = require('../controllers/auth.controller');

// Sesión
router.post('/login', loginLimiter, ctrl.loginValidators, ctrl.login);
router.post('/refresh', refreshLimiter, ctrl.refresh);
router.post('/logout', ctrl.logout);

// Activación de cuenta (públicas, autenticadas por token de un solo uso)
router.get('/activate/:token', activationLimiter, ctrl.verifyActivationToken);
router.post('/activate', activationLimiter, ctrl.activateAccount);
router.get('/activation-payment/:token', activationLimiter, ctrl.getPendingPayment);
router.post(
  '/report-activation-payment',
  activationLimiter,
  uploadProof,
  ctrl.reportActivationPayment
);

// Autenticadas
router.get('/me', auth, ctrl.me);
router.post('/2fa/setup', auth, ctrl.setupTOTPHandler);
router.post('/2fa/enable', auth, ctrl.enableTOTPHandler);
router.post('/2fa/disable', auth, ctrl.disableTOTPHandler);

module.exports = router;
