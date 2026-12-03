// backend/routes/appointment.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { scopeFilter } = require('../middlewares/caseAccess');
const ctrl = require('../controllers/appointment.controller');

// Listar citas
router.get('/', auth, scopeFilter('appointments'), ctrl.listMine);

// Crear cita de Zoom (ruta genérica)
router.post(
  '/', 
  auth, 
  requireRole('lawyer', 'admin'), 
  ctrl.createZoomAppointment
);

module.exports = router;
