// backend/config/storage.js
// Configuración central del almacenamiento de archivos (Railway Volume / S3).
// No se usa ImgBB en ninguna ruta nueva.

const path = require('path');

const DRIVER = String(process.env.STORAGE_DRIVER || 'local').toLowerCase();

// Ruta del volumen persistente de Railway (se monta en /data por defecto).
// En local cae a ./storage para no requerir privilegios.
const STORAGE_DIR = path.resolve(
  process.env.STORAGE_DIR || path.join(process.cwd(), 'storage')
);

const MAX_UPLOAD_MB = Math.min(
  Math.max(Number(process.env.MAX_UPLOAD_MB || 10), 1),
  25
);
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

// Tipos permitidos. Se valida por MIME declarado Y por firma binaria real.
const ALLOWED_MIME = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf'
]);

const ALLOWED_EXTENSIONS = Object.freeze(['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf']);

// Tiempo de vida de las URLs firmadas para avatares (segundos).
const MEDIA_URL_TTL = Math.max(
  Number(process.env.MEDIA_URL_TTL_SECONDS || 7 * 24 * 3600),
  60
);

const S3_CONFIG = {
  bucket: process.env.S3_BUCKET || '',
  region: process.env.S3_REGION || 'auto',
  endpoint: process.env.S3_ENDPOINT || '',
  accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
  forcePathStyle: String(process.env.S3_FORCE_PATH_STYLE || 'true') === 'true'
};

function isS3Configured() {
  return Boolean(
    S3_CONFIG.bucket &&
    S3_CONFIG.accessKeyId &&
    S3_CONFIG.secretAccessKey &&
    S3_CONFIG.endpoint
  );
}

module.exports = {
  DRIVER,
  STORAGE_DIR,
  MAX_UPLOAD_MB,
  MAX_UPLOAD_BYTES,
  ALLOWED_MIME,
  ALLOWED_EXTENSIONS,
  MEDIA_URL_TTL,
  S3_CONFIG,
  isS3Configured
};
