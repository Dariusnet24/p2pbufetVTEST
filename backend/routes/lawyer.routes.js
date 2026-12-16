// backend/routes/lawyer.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const ctrl = require('../controllers/finance.controller');
const preCtrl = require('../controllers/preaccept.controller');
const platformSvc = require('../services/platform.service');

router.use(auth, requireRole('lawyer'));

// Tabulador propio del abogado (servicios aprobados)
router.get('/services', ctrl.myServices);
router.post('/services', ctrl.submitService);
router.get('/service-types', (req, res) => {
  res.json({ success: true, service_types: platformSvc.SERVICE_TYPES });
});

// Pre-aceptación de casos (sin acceso al cliente hasta aceptar)
router.get('/preacceptances', preCtrl.listMine);
router.post('/preacceptances/:id/accept', preCtrl.accept);
router.post('/preacceptances/:id/reject', preCtrl.reject);

module.exports = router;
