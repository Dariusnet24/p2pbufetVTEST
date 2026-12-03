// backend/middlewares/upload.js
// Subida de archivos a memoria + validación estricta:
//  1) límite de tamaño y nº de archivos
//  2) MIME declarado permitido
//  3) firma binaria real (magic bytes) -> se usa como MIME autoritativo
// Los archivos NO se escriben aquí: el controller los persiste en el storage.

const multer = require('multer');
const {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_MB,
  ALLOWED_MIME
} = require('../config/storage');
const { assertRealFileType } = require('../utils/fileSignature');

const memory = multer.memoryStorage();

function buildUploader({ maxBytes = MAX_UPLOAD_BYTES } = {}) {
  return multer({
    storage: memory,
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 25,
      fieldSize: 1024 * 1024
    },
    fileFilter(_req, file, cb) {
      const declared = String(file.mimetype || '').toLowerCase();
      if (!ALLOWED_MIME.includes(declared)) {
        const err = new Error(
          `Tipo de archivo no permitido. Formatos válidos: imágenes (JPG, PNG, WEBP, GIF) y PDF.`
        );
        err.status = 415;
        err.code = 'UNSUPPORTED_MEDIA_TYPE';
        return cb(err);
      }
      cb(null, true);
    }
  });
}

const documentUpload = buildUploader().single('file');
const proofUpload = buildUploader().single('proof');
const avatarUpload = buildUploader({ maxBytes: 5 * 1024 * 1024 }).single('avatar');
const intakeUpload = buildUploader().single('evidence_image');

/**
 * Verifica la firma real del archivo y fija el MIME autoritativo.
 */
function verifyFileSignature(req, _res, next) {
  if (!req.file) return next();
  try {
    const realMime = assertRealFileType(req.file);
    req.file.mimetype = realMime;
    req.file.detectedMime = realMime;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  upload,
  uploadDocument: [documentUpload, verifyFileSignature],
  uploadProof: [proofUpload, verifyFileSignature],
  uploadAvatar: [avatarUpload, verifyFileSignature],
  uploadIntake: [intakeUpload, verifyFileSignature],
  verifyFileSignature,
  MAX_UPLOAD_MB
};

// Compatibilidad con `const upload = require('../middlewares/upload')`
function upload(field) {
  return buildUploader().single(field);
}
