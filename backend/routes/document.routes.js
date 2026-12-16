// backend/routes/document.routes.js
const router = require('express').Router();
const { auth } = require('../middlewares/auth');
const { uploadDocument } = require('../middlewares/upload');
const { uploadLimiter, downloadLimiter } = require('../middlewares/rateLimiter');
const { assertCaseAccessFromBody } = require('../middlewares/caseAccess');
const ctrl = require('../controllers/document.controller');

// Subida: el archivo se vincula a un expediente y se valida la propiedad.
router.post(
  '/upload',
  auth,
  uploadLimiter,
  uploadDocument,
  assertCaseAccessFromBody,
  ctrl.upload
);

// Todos los documentos accesibles para el usuario (app móvil / panel)
router.get('/mine', auth, ctrl.listMine);

// Listado por expediente (con control de acceso dentro del servicio)
router.get('/case/:caseId', auth, ctrl.listByCase);

// Descarga autenticada (anti-IDOR) y metadatos
router.get('/:id/download', auth, downloadLimiter, ctrl.download);
router.get('/:id', auth, ctrl.metadata);

// Clasificación y borrado
router.put('/:id/move', auth, ctrl.move);
router.delete('/:id', auth, ctrl.remove);

module.exports = router;
