// backend/routes/admin.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole, require2FAIfSensitive } = require('../middlewares/rbac');
const ctrl = require('../controllers/admin.controller');
const financeCtrl = require('../controllers/finance.controller');

router.use(auth, requireRole('admin'));

router.get('/metrics', ctrl.metrics);

// Finanzas: comisiones, balances y tabuladores por abogado
router.get('/finance', financeCtrl.summary);
router.get('/lawyers/:id/services', financeCtrl.adminServices);
router.post('/lawyers/:id/services', financeCtrl.createService);
router.put('/services/:id', financeCtrl.updateService);
router.delete('/services/:id', financeCtrl.deleteService);
router.post('/commissions/:id/pay', financeCtrl.payCommission);

// Expedientes: borrado definitivo, archivado y cuota de almacenamiento
router.delete('/cases/:id', ctrl.deleteCase);
router.patch('/cases/:id/archive', ctrl.archiveCase);
router.patch('/cases/:id/storage-limit', ctrl.setCaseStorageLimit);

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
