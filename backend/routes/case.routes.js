// backend/routes/case.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const {
  scopeFilter,
  assertCaseAccess
} = require('../middlewares/caseAccess');
const { intakeLimiter } = require('../middlewares/rateLimiter');
const { uploadIntake } = require('../middlewares/upload');
const ctrl = require('../controllers/case.controller');
const appointmentCtrl = require('../controllers/appointment.controller');
const chatCtrl = require('../controllers/chat.controller');

// Público: formulario SOS (rate limit estricto)
router.post(
  '/public-intake',
  intakeLimiter,
  uploadIntake,
  ctrl.publicIntake
);

// Casos
router.get('/', auth, scopeFilter('cases'), ctrl.listMine);
router.post('/', auth, requireRole('client'), ctrl.createValidators, ctrl.create);
router.get('/:id', auth, assertCaseAccess, ctrl.detail);
router.get('/:id/messages', auth, assertCaseAccess, chatCtrl.list);
router.post('/:id/messages', auth, assertCaseAccess, chatCtrl.send);
router.post('/:id/updates', auth, assertCaseAccess, ctrl.addUpdate);

// Citas Zoom
router.post(
  '/:id/zoom-appointments',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccess,
  appointmentCtrl.createZoomAppointment
);
router.put(
  '/:id/zoom-appointments/:appointmentId',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccess,
  appointmentCtrl.updateZoomAppointment
);
router.delete(
  '/:id/zoom-appointments/:appointmentId',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccess,
  appointmentCtrl.deleteZoomAppointment
);

// Cobros
router.post(
  '/:id/invoices',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccess,
  ctrl.invoiceValidators,
  ctrl.createInvoice
);
router.patch(
  '/:id/invoices/:orderId/cancel',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccess,
  ctrl.cancelInvoice
);

// Administración del expediente
router.post('/:id/assign', auth, requireRole('admin'), assertCaseAccess, ctrl.assignLawyer);
router.delete(
  '/:id/assign/:lawyerId',
  auth,
  requireRole('admin'),
  assertCaseAccess,
  ctrl.revokeLawyer
);
router.patch('/:id/status', auth, requireRole('admin'), assertCaseAccess, ctrl.updateStatus);

module.exports = router;
