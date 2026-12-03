// backend/routes/appointment.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { scopeFilter, assertCaseAccessFromBody } = require('../middlewares/caseAccess');
const ctrl = require('../controllers/appointment.controller');

// Listar citas (scope por rol)
router.get('/', auth, scopeFilter('appointments'), ctrl.listMine);

// Crear cita de Zoom: exige case_id en el body y acceso al expediente.
router.post(
  '/',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccessFromBody,
  ctrl.createZoomAppointment
);

module.exports = router;
