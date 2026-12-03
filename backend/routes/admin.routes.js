// backend/routes/admin.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole, require2FAIfSensitive } = require('../middlewares/rbac');
const ctrl = require('../controllers/admin.controller');

router.use(auth, requireRole('admin'));

router.get('/metrics', ctrl.metrics);

router.get('/users', ctrl.listUsers);
router.get('/lawyers', ctrl.listLawyers);
router.post('/users', ctrl.createUserValidators, ctrl.createUser);
router.patch('/users/:id/toggle', ctrl.toggleUserActive);

router.get('/settings', ctrl.listSettings);
router.get('/settings/:key', ctrl.getSetting);
router.put('/settings/:key', ctrl.upsertSetting);

router.get('/audit-log', ctrl.listAuditLog);
router.post('/backup', ctrl.triggerBackup);

module.exports = router;
