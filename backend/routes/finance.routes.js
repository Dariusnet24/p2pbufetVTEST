// backend/routes/finance.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const ctrl = require('../controllers/finance.controller');

// Resumen financiero según el rol autenticado.
router.get('/summary', auth, ctrl.summary);

module.exports = router;
