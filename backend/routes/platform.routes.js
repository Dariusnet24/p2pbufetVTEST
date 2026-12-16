// backend/routes/platform.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { uploadKyc } = require('../middlewares/upload');
const { activationLimiter } = require('../middlewares/rateLimiter');
const ctrl = require('../controllers/platform.controller');

// Público
router.get('/plans', ctrl.plans);
router.get('/policies', ctrl.policies);
router.get('/policies/:slug', ctrl.policy);
router.get('/lawyers/lookup/:publicId', ctrl.lookupLawyer);
router.post('/lawyers/register', activationLimiter, uploadKyc, ctrl.registerLawyer);

// Autenticado
router.get('/me', auth, ctrl.me);
router.put('/me/preferred-lawyer', auth, requireRole('client'), ctrl.preferredLawyer);
router.post('/policies/:id/accept', auth, ctrl.acceptPolicy);
router.get('/notifications', auth, ctrl.notifications);
router.post('/notifications/read-all', auth, ctrl.readAllNotifications);
router.post('/notifications/:id/read', auth, ctrl.readNotification);

module.exports = router;
