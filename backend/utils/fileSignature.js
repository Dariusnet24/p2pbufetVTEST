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
  'application/pdf': 'pdf'
});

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

module.exports = {
  detectMime,
  isAllowedMime,
  extensionForMime,
  isAllowedExtension,
  assertRealFileType,
  MIME_TO_EXT
};
