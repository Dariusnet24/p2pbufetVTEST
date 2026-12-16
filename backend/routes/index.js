// backend/routes/index.js
const router = require('express').Router();

router.use('/auth', require('./auth.routes'));
router.use('/users', require('./user.routes'));
router.use('/platform', require('./platform.routes'));
router.use('/kyc', require('./kyc.routes'));
router.use('/media', require('./media.routes'));
router.use('/finance', require('./finance.routes'));
router.use('/lawyer', require('./lawyer.routes'));
router.use('/cases', require('./case.routes'));
router.use('/appointments', require('./appointment.routes'));
router.use('/documents', require('./document.routes'));
router.use('/payments', require('./payment.routes'));
router.use('/zoom', require('./zoom.routes'));
router.use('/admin', require('./admin.routes'));

module.exports = router;
