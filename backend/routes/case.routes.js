// backend/routes/case.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { scopeFilter, assertCaseAccess } = require('../middlewares/caseAccess');
const { loginLimiter } = require('../middlewares/rateLimiter');
const upload = require('../middlewares/upload');
const ctrl = require('../controllers/case.controller');
const appointmentCtrl = require('../controllers/appointment.controller');
const paySvc = require('../services/payment.service'); // 🔥 Importamos el servicio de pagos

// Ruta pública SOS
router.post('/public-intake', loginLimiter, upload.single('evidence_image'), ctrl.publicIntake);

// Rutas de casos
router.get('/', auth, scopeFilter('cases'), ctrl.listMine);
router.post('/', auth, requireRole('client'), ctrl.createValidators, ctrl.create);
router.get('/:id', auth, assertCaseAccess, ctrl.detail);
router.post('/:id/updates', auth, assertCaseAccess, ctrl.addUpdate);

// 🔥 Rutas de Citas Zoom (Corregidas con :appointmentId)
router.post('/:id/zoom-appointments', auth, requireRole('lawyer', 'admin'), assertCaseAccess, appointmentCtrl.createZoomAppointment);
router.put('/:id/zoom-appointments/:appointmentId', auth, requireRole('lawyer', 'admin'), assertCaseAccess, appointmentCtrl.updateZoomAppointment);
router.delete('/:id/zoom-appointments/:appointmentId', auth, requireRole('lawyer', 'admin'), assertCaseAccess, appointmentCtrl.deleteZoomAppointment);

// Ruta para generar cobro
router.post('/:id/invoices', auth, requireRole('lawyer', 'admin'), assertCaseAccess, async (req, res, next) => {
  try {
    const result = await paySvc.createLawyerInvoice({
      caseId: req.case.id,
      clientId: req.body.client_id,
      lawyerId: req.user.id,
      amountUsd: Number(req.body.amount_usd),
      concept: req.body.concept,
      method: req.body.method,
      payment_source: req.body.payment_source,
      notes: req.body.notes
    });
    res.status(201).json({ success: true, order: result });
  } catch (err) { next(err); }
});

// 🔥 NUEVA RUTA: Cancelar un cobro
router.patch('/:id/invoices/:orderId/cancel', auth, requireRole('lawyer', 'admin'), assertCaseAccess, async (req, res, next) => {
  try {
    const result = await paySvc.cancelInvoice(req.params.orderId, req.user.id);
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
});

// Rutas de administrador
router.post('/:id/assign', auth, requireRole('admin'), assertCaseAccess, ctrl.assignLawyer);
router.delete('/:id/assign/:lawyerId', auth, requireRole('admin'), assertCaseAccess, ctrl.revokeLawyer);
router.patch('/:id/status', auth, requireRole('admin'), assertCaseAccess, ctrl.updateStatus);

module.exports = router;
