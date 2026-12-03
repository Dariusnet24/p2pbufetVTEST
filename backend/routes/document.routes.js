// backend/routes/document.routes.js
const router = require('express').Router();
const upload = require('../middlewares/upload');
const { uploadLimiter } = require('../middlewares/rateLimiter');
const { auth } = require('../middlewares/auth');
const ctrl = require('../controllers/document.controller');

router.post('/upload', auth, uploadLimiter, upload.single('file'), ctrl.upload);
router.delete('/:id', auth, ctrl.remove);
router.put('/:id/move', auth, ctrl.moveDocument); // 🔥 Nueva ruta
module.exports = router;
