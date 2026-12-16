// backend/routes/admin.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole, require2FAIfSensitive } = require('../middlewares/rbac');
const ctrl = require('../controllers/admin.controller');
const financeCtrl = require('../controllers/finance.controller');
const platformCtrl = require('../controllers/platform.controller');
const kycCtrl = require('../controllers/kyc.controller');
const preacceptCtrl = require('../controllers/preaccept.controller');
const chatCtrl = require('../controllers/chat.controller');
const { uploadKyc } = require('../middlewares/upload');

router.use(auth, requireRole('admin'));

router.get('/metrics', ctrl.metrics);

// Finanzas: comisiones, balances y tabuladores por abogado
router.get('/finance', financeCtrl.summary);
router.get('/lawyers/:id/services', financeCtrl.adminServices);
router.post('/lawyers/:id/services', financeCtrl.createService);
router.put('/services/:id', financeCtrl.updateService);
router.delete('/services/:id', financeCtrl.deleteService);
router.get('/services/pending', financeCtrl.pendingServices);
router.post('/services/:id/approve', financeCtrl.approveService);
router.post('/services/:id/reject', financeCtrl.rejectService);
router.post('/commissions/:id/pay', financeCtrl.payCommission);
router.get('/payouts', financeCtrl.payouts);
router.post('/payouts/:id/pay', financeCtrl.payPayout);

// Planes y membresías
router.get('/plans', platformCtrl.adminPlans);
router.post('/plans', platformCtrl.adminCreatePlan);
router.put('/plans/:id', platformCtrl.adminUpdatePlan);
router.delete('/plans/:id', platformCtrl.adminDeletePlan);
router.get('/memberships', platformCtrl.adminMemberships);
router.post('/users/:id/memberships', platformCtrl.adminCreateMembership);
router.post('/memberships/:id/pay', platformCtrl.adminPayMembership);
router.put('/users/:id/corporate-email', platformCtrl.adminSetCorporateEmail);

// Políticas
router.get('/policies', platformCtrl.adminPolicies);
router.post('/policies', platformCtrl.adminCreatePolicy);
router.put('/policies/:id', platformCtrl.adminUpdatePolicy);
router.delete('/policies/:id', platformCtrl.adminDeletePolicy);

// KYC
router.get('/kyc', kycCtrl.adminList);
router.get('/kyc/:id', kycCtrl.adminDetail);
router.get('/kyc/:id/file/:kind/:index?', kycCtrl.adminFile);
router.post('/kyc/:id/review', kycCtrl.adminReview);
router.delete('/kyc/:id', kycCtrl.adminDelete);

// Pre-aceptación / cola
router.get('/preacceptances', preacceptCtrl.adminList);

// Alertas de chat
router.get('/chat-alerts', chatCtrl.adminAlerts);
router.post('/chat-alerts/:id/review', chatCtrl.adminReviewAlert);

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
