// backend/server.js
require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const cookieParser = require('cookie-parser');

const { validateEnv } = require('./config/env');
const { securityHeaders } = require('./middlewares/securityHeaders');
const { corsMiddleware } = require('./middlewares/cors');
const { globalLimiter } = require('./middlewares/rateLimiter');
const { errorHandler } = require('./middlewares/errorHandler');
const { auditLog } = require('./middlewares/auditLog');
const { healthCheck } = require('./config/db');
const { storageHealth } = require('./services/health.service');
const logger = require('./utils/logger');
const routes = require('./routes');

validateEnv();

function createApp() {
  const app = express();

  // Railway (y cualquier proxy) está delante del proceso.
  app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
  app.disable('x-powered-by');
  // Escapa <, > y & en las respuestas JSON (mitiga XSS por JSON embebido).
  app.set('json escape', true);

  // 1) Cabeceras de seguridad
  app.use(securityHeaders());
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // 2) CORS (debe ir antes de las rutas y responder preflight)
  app.use(corsMiddleware());

  // 3) Compresión y cookies
  app.use(compression());
  app.use(cookieParser());

  // 4) Identificador de request (trazabilidad sin datos sensibles)
  app.use((req, res, next) => {
    const incoming = String(req.headers['x-request-id'] || '');
    req.id = /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });

  // 5) Healthchecks (antes del rate limit global)
  app.get('/api/health', async (_req, res) => {
    const db = await healthCheck();
    res.json({
      status: 'ok',
      db: db ? 'up' : 'down',
      ts: new Date().toISOString()
    });
  });

  app.get('/api/health/ready', async (_req, res) => {
    const [db, storage] = await Promise.all([
      healthCheck(),
      storageHealth().then(() => true).catch(() => false)
    ]);
    const ready = db && storage;
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'degraded',
      db: db ? 'up' : 'down',
      storage: storage ? 'up' : 'down',
      ts: new Date().toISOString()
    });
  });

  // 6) Body parsers con límites estrictos
  app.use(express.json({ limit: '1mb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // 7) Nada de la API debe cachearse (datos de clientes)
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // 8) Rate limit global
  app.use(globalLimiter);

  // 9) Auditoría de acciones sensibles
  app.use(auditLog);

  // 10) Rutas
  app.use('/api', routes);

  // 11) 404
  app.use((req, res) => {
    res.status(404).json({ error: 'Recurso no encontrado' });
  });

  // 12) Errores
  app.use(errorHandler);

  return app;
}

const app = createApp();

function start() {
  const PORT = Number(process.env.PORT) || 8080;
  const HOST = '0.0.0.0';

  const server = app.listen(PORT, HOST, () => {
    logger.info(
      {
        port: PORT,
        host: HOST,
        env: process.env.NODE_ENV,
        storage: process.env.STORAGE_DRIVER || 'local'
      },
      `🚀 Servidor escuchando en http://${HOST}:${PORT}`
    );
  });

  server.on('error', (err) => {
    logger.error({ err: err.message }, '❌ Error en el servidor HTTP');
    process.exit(1);
  });

  server.on('listening', () => {
    logger.info('✅ Servidor HTTP listo para recibir tráfico');
  });

  const shutdown = (signal) => {
    logger.info({ signal }, 'Cerrando servidor…');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

if (require.main === module) {
  start();
}

process.on('unhandledRejection', (reason) => {
  logger.error({ reason: String(reason) }, 'Unhandled promise rejection');
});

module.exports = { app, createApp, start };
