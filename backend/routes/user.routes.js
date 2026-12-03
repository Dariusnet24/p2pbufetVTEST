// backend/routes/user.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { uploadAvatar } = require('../middlewares/upload');
const { uploadLimiter } = require('../middlewares/rateLimiter');
const ctrl = require('../controllers/user.controller');

router.use(auth);

router.get('/me', ctrl.getMyProfile);
router.put('/me', ctrl.updateMyProfile);
router.post('/me/avatar', uploadLimiter, uploadAvatar, ctrl.uploadMyAvatar);
router.delete('/me/avatar', ctrl.deleteMyAvatar);
router.post('/me/change-password', ctrl.changeMyPassword);

// Datos de pago del abogado (solo personal del bufete)
router.get('/me/payment-settings', requireRole('lawyer', 'admin'), ctrl.getPaymentSettings);
router.put('/me/payment-settings', requireRole('lawyer', 'admin'), ctrl.updatePaymentSettings);

module.exports = router;
