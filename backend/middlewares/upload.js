// backend/middlewares/upload.js
const multer = require('multer');

const storage = multer.memoryStorage();

const ALLOWED = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'application/pdf'
];

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 3 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.includes(file.mimetype)) {
      return cb(Object.assign(new Error('Tipo de archivo no permitido'),
        { status: 415 }));
    }
    cb(null, true);
  }
});

module.exports = upload;