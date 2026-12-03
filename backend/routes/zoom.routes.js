// backend/routes/zoom.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const { assertCaseAccessFromBody } = require('../middlewares/caseAccess');
const ctrl = require('../controllers/zoom.controller');

// Crear reunión suelta requiere acceso a un expediente (trazabilidad).
router.post(
  '/meetings',
  auth,
  requireRole('lawyer', 'admin'),
  assertCaseAccessFromBody,
  ctrl.createMeeting
);

// Borrar reuniones es una operación destructiva: solo admin.
router.delete('/meetings/:id', auth, requireRole('admin'), ctrl.deleteMeeting);

module.exports = router;
