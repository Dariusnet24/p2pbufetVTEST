// backend/routes/kyc.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { uploadKyc } = require('../middlewares/upload');
const { uploadLimiter } = require('../middlewares/rateLimiter');
const ctrl = require('../controllers/kyc.controller');

router.use(auth);
router.get('/me', ctrl.myKyc);
router.post('/', uploadLimiter, uploadKyc, ctrl.submit);

module.exports = router;
