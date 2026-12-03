// backend/middlewares/cors.js
// CORS con allowlist explícita. Incluye los dominios reales del bufete:
//  - https://www.gdlegalcorp.com (frontend público)
//  - https://gdlegalcorp.com (sin www)
//  - frontend de Railway
//  - backend de Railway (para herramientas/healthcheck)
//  - localhost (desarrollo)
// ALLOWED_ORIGINS del entorno se SUMA a estos valores; nunca los reemplaza,
// para que un despliegue no vuelva a bloquear el dominio principal.

const cors = require('cors');
const logger = require('../utils/logger');

const DEFAULT_ORIGINS = Object.freeze([
  'https://www.gdlegalcorp.com',
  'https://gdlegalcorp.com',
  'https://frontend-production-c295.up.railway.app',
  'https://bufete-legal-crypto.up.railway.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://localhost:4173'
]);

function normalizeOrigin(origin) {
  if (!origin) return '';
  try {
    const url = new URL(String(origin).trim());
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return '';
  }
}

function parseAllowedOrigins(envValue = process.env.ALLOWED_ORIGINS) {
  const fromEnv = String(envValue || '')
    .split(',')
    .map((o) => normalizeOrigin(o))
    .filter(Boolean);

  const all = new Set([...DEFAULT_ORIGINS.map(normalizeOrigin), ...fromEnv]);
  return all;
}

function createOriginChecker(envValue) {
  const allowed = parseAllowedOrigins(envValue);
  return {
    allowed,
    isAllowed(origin) {
      if (!origin) return true; // curl / server-to-server / same-origin
      const normalized = normalizeOrigin(origin);
      return Boolean(normalized) && allowed.has(normalized);
    }
  };
}

function corsMiddleware() {
  const { allowed, isAllowed } = createOriginChecker();

  logger.info({ allowedOrigins: [...allowed] }, 'CORS allowlist configurada');

  return cors({
    origin(origin, cb) {
      if (isAllowed(origin)) return cb(null, true);
      logger.warn({ origin }, 'Origen rechazado por CORS');
      return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-CSRF-Token',
      'Accept'
    ],
    exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
    maxAge: 600,
    optionsSuccessStatus: 204
  });
}

module.exports = {
  DEFAULT_ORIGINS,
  normalizeOrigin,
  parseAllowedOrigins,
  createOriginChecker,
  corsMiddleware
};
