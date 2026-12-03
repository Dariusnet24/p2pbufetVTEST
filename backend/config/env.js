// backend/config/env.js
// Validación de variables de entorno sin dependencias externas.
// No tumba el proceso (Railway debe arrancar para poder diagnosticar), pero
// deja un log de error claro con la lista de problemas.

const logger = require('../utils/logger');

const ENVS = ['development', 'production', 'test'];
const STORAGE_DRIVERS = ['local', 's3'];
const SAME_SITE = ['lax', 'strict', 'none'];

function isNonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUrl(value) {
  if (!isNonEmpty(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateEnv() {
  const issues = [];
  const warnings = [];

  if (process.env.NODE_ENV && !ENVS.includes(process.env.NODE_ENV)) {
    issues.push(`NODE_ENV debe ser uno de: ${ENVS.join(', ')}`);
  }

  if (process.env.PORT && !/^\d{2,5}$/.test(process.env.PORT)) {
    issues.push('PORT debe ser numérico');
  }

  for (const key of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
    if (!isNonEmpty(process.env[key])) issues.push(`${key} es obligatoria`);
  }

  if (!isNonEmpty(process.env.JWT_SECRET) || process.env.JWT_SECRET.length < 32) {
    issues.push('JWT_SECRET es obligatoria y debe tener al menos 32 caracteres');
  }

  if (process.env.REFRESH_TOKEN_SECRET && process.env.REFRESH_TOKEN_SECRET.length < 32) {
    issues.push('REFRESH_TOKEN_SECRET debe tener al menos 32 caracteres');
  }

  if (process.env.APP_ENCRYPTION_KEY && process.env.APP_ENCRYPTION_KEY.length !== 64) {
    issues.push('APP_ENCRYPTION_KEY debe tener exactamente 64 caracteres hex');
  }

  if (process.env.MEDIA_URL_SECRET && process.env.MEDIA_URL_SECRET.length < 32) {
    issues.push('MEDIA_URL_SECRET debe tener al menos 32 caracteres');
  }

  if (process.env.STORAGE_DRIVER && !STORAGE_DRIVERS.includes(process.env.STORAGE_DRIVER)) {
    issues.push(`STORAGE_DRIVER debe ser ${STORAGE_DRIVERS.join(' o ')}`);
  }

  if (process.env.COOKIE_SAMESITE && !SAME_SITE.includes(process.env.COOKIE_SAMESITE)) {
    issues.push(`COOKIE_SAMESITE debe ser ${SAME_SITE.join(', ')}`);
  }

  if (process.env.BACKUP_CRON && !/^[\d*/, -]{5,120}$/.test(process.env.BACKUP_CRON)) {
    warnings.push('BACKUP_CRON no parece una expresión cron válida');
  }

  if (process.env.FRONTEND_URL && !isUrl(process.env.FRONTEND_URL)) {
    warnings.push('FRONTEND_URL no es una URL http(s) válida');
  }

  if (issues.length) {
    logger.error(
      { issues },
      '⚠️ Variables de entorno faltantes o inválidas. El servidor arrancará, ' +
      'pero las funciones afectadas fallarán con error 503.'
    );
  }

  // Advertencias de seguridad (no bloquean el arranque).
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.REFRESH_TOKEN_SECRET) {
      warnings.push('REFRESH_TOKEN_SECRET no definido: /auth/refresh no funcionará.');
    }
    if (!process.env.MEDIA_URL_SECRET && !process.env.APP_ENCRYPTION_KEY) {
      warnings.push(
        'MEDIA_URL_SECRET/APP_ENCRYPTION_KEY no definidos: se usará JWT_SECRET ' +
        'para firmar URLs de avatares (no recomendado).'
      );
    }
    if (!process.env.STORAGE_DIR && process.env.STORAGE_DRIVER !== 's3') {
      warnings.push(
        'STORAGE_DIR no definido. En Railway configura un Volume en /data y ' +
        'STORAGE_DIR=/data/uploads; de lo contrario los archivos se pierden ' +
        'en cada despliegue.'
      );
    }
    if (process.env.DB_SSL !== 'true') {
      warnings.push('DB_SSL no está activo: la conexión a MySQL podría ir sin cifrar.');
    }
  }

  if (warnings.length) {
    logger.warn({ warnings }, 'Advertencias de configuración');
  }

  return process.env;
}

module.exports = { validateEnv };
