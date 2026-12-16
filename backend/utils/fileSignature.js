// backend/utils/fileSignature.js
// Detección de tipo de archivo por "magic bytes".
// Nunca se confía en el Content-Type que envía el navegador: un atacante
// puede renombrar un .html/.svg como image/png y provocar XSS almacenado.

const { ALLOWED_MIME, ALLOWED_EXTENSIONS } = require('../config/storage');

const MIME_TO_EXT = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'video/mp4': 'mp4',
  'video/webm': 'webm'
});

const KYC_ALLOWED_MIME = Object.freeze([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'application/pdf', 'video/mp4', 'video/webm'
]);

function ascii(buffer, start, length) {
  return buffer.subarray(start, start + length).toString('latin1');
}

/**
 * Detecta el MIME real a partir del contenido binario.
 * @param {Buffer} buffer
 * @returns {string|null} MIME detectado o null si no es un tipo permitido.
 */
function detectMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // %PDF- (admite basura inicial muy corta antes de la cabecera)
  if (ascii(buffer, 0, 5) === '%PDF-') return 'application/pdf';

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e &&
    buffer[3] === 0x47 && buffer[4] === 0x0d && buffer[5] === 0x0a &&
    buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF87a / GIF89a
  const head6 = ascii(buffer, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';

  // WEBP: "RIFF" .... "WEBP"
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WEBP') {
    return 'image/webp';
  }

  // MP4 / MOV: "ftyp" en el byte 4
  if (buffer.length >= 12 && ascii(buffer, 4, 4) === 'ftyp') {
    const brand = ascii(buffer, 8, 3);
    return brand === 'qt ' ? 'video/quicktime' : 'video/mp4';
  }

  // WEBM: cabecera EBML (1A 45 DF A3)
  if (
    buffer[0] === 0x1a && buffer[1] === 0x45 &&
    buffer[2] === 0xdf && buffer[3] === 0xa3
  ) {
    return 'video/webm';
  }

  return null;
}

function isAllowedMime(mime) {
  return ALLOWED_MIME.includes(String(mime || '').toLowerCase());
}

function extensionForMime(mime) {
  return MIME_TO_EXT[String(mime || '').toLowerCase()] || null;
}

function isAllowedExtension(ext) {
  return ALLOWED_EXTENSIONS.includes(String(ext || '').toLowerCase());
}

/**
 * Verifica que el archivo sea realmente del tipo declarado.
 * Devuelve el MIME real (autoritativo) o lanza un error 415.
 * @param {{buffer: Buffer, mimetype?: string, originalname?: string}} file
 * @returns {string} MIME real
 */
function assertRealFileType(file) {
  const detected = detectMime(file && file.buffer);
  if (!detected || !isAllowedMime(detected)) {
    throw Object.assign(
      new Error('El archivo no es una imagen o PDF válido'),
      { status: 415, code: 'INVALID_FILE_TYPE' }
    );
  }

  const declared = String(file.mimetype || '').toLowerCase();
  // Si declara un tipo permitido distinto al real, se rechaza (spoofing).
  if (declared && isAllowedMime(declared) && declared !== detected) {
    throw Object.assign(
      new Error('El contenido del archivo no coincide con su tipo declarado'),
      { status: 415, code: 'MIME_MISMATCH' }
    );
  }

  return detected;
}

function isKycAllowedMime(mime) {
  return KYC_ALLOWED_MIME.includes(String(mime || '').toLowerCase());
}

/**
 * Validación para KYC: imágenes, PDF y video (MP4/WEBM).
 */
function assertRealKycFileType(file) {
  const detected = detectMime(file && file.buffer);
  if (!detected || !isKycAllowedMime(detected)) {
    throw Object.assign(
      new Error('El archivo KYC no es una imagen, PDF o video válido'),
      { status: 415, code: 'INVALID_FILE_TYPE' }
    );
  }
  const declared = String(file.mimetype || '').toLowerCase();
  if (declared && isKycAllowedMime(declared) && declared !== detected) {
    throw Object.assign(
      new Error('El contenido del archivo no coincide con su tipo declarado'),
      { status: 415, code: 'MIME_MISMATCH' }
    );
  }
  return detected;
}

module.exports = {
  detectMime,
  isAllowedMime,
  isKycAllowedMime,
  extensionForMime,
  isAllowedExtension,
  assertRealFileType,
  assertRealKycFileType,
  MIME_TO_EXT,
  KYC_ALLOWED_MIME
};
