// backend/routes/user.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const upload = require('../middlewares/upload');
const ctrl = require('../controllers/user.controller');

router.use(auth);

router.get('/me', ctrl.getMyProfile);
router.put('/me', ctrl.updateMyProfile);
router.post('/me/avatar', upload.single('avatar'), ctrl.uploadMyAvatar);
router.delete('/me/avatar', ctrl.deleteMyAvatar);
router.post('/me/change-password', ctrl.changeMyPassword);

// 🔥 Rutas para configurar los pagos del abogado
router.get('/me/payment-settings', ctrl.getPaymentSettings);
router.put('/me/payment-settings', ctrl.updatePaymentSettings);

module.exports = router;
