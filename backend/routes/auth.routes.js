// backend/routes/auth.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { loginLimiter } = require('../middlewares/rateLimiter');
const ctrl = require('../controllers/auth.controller');

// Públicas
router.post('/login', loginLimiter, ctrl.loginValidators, ctrl.login);

// Activación de cuenta (públicas, usan token)
router.get('/activate/:token', ctrl.verifyActivationToken);
router.post('/activate', ctrl.activateAccount);
router.get('/activation-payment/:token', ctrl.getPendingPayment);
router.post('/report-activation-payment', ctrl.reportActivationPayment);

// Autenticadas
router.get('/me', auth, ctrl.me);
router.post('/2fa/setup', auth, ctrl.setupTOTPHandler);
router.post('/2fa/enable', auth, ctrl.enableTOTPHandler);
router.post('/2fa/disable', auth, ctrl.disableTOTPHandler);

module.exports = router;
