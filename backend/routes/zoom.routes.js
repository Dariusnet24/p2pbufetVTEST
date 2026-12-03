// backend/routes/zoom.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/rbac');
const ctrl = require('../controllers/zoom.controller');

router.use(auth, requireRole('lawyer', 'admin'));

router.post('/meetings', ctrl.createMeeting);
router.delete('/meetings/:id', ctrl.deleteMeeting);

module.exports = router;