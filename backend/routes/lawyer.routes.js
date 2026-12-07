// backend/routes/lawyer.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const ctrl = require('../controllers/finance.controller');

router.use(auth, requireRole('lawyer'));

// Tabulador propio del abogado (solo servicios activos).
router.get('/services', ctrl.myServices);

module.exports = router;
