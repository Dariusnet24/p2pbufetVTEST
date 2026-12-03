// backend/server.js
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { validateEnv } = require('./config/env');
const { securityHeaders } = require('./middlewares/securityHeaders');
const { globalLimiter } = require('./middlewares/rateLimiter');
const { errorHandler } = require('./middlewares/errorHandler');
const { auditLog } = require('./middlewares/auditLog');
const logger = require('./utils/logger');
const routes = require('./routes');

// 1) Validar entorno al arrancar (falla rápido si falta algo)
validateEnv();

const app = express();
app.set('trust proxy', 1); // Railway está detrás de proxy

// 2) Middlewares de seguridad
app.use(securityHeaders());
app.use(compression());
app.use(cookieParser());

// 3) CORS estricto
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error('Origen no permitido por CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// 4) Body parsers
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// 5) Rate limit global
app.use(globalLimiter);

// 6) Auditoría
app.use(auditLog);

// 7) Healthcheck
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

// 8) Rutas API
app.use('/api', routes);

// 9) 404
app.use((req, res) => {
  res.status(404).json({ error: 'Recurso no encontrado' });
});

// 10) Error handler central
app.use(errorHandler);

// 11) Boot
const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  logger.info(
    { port: PORT, host: HOST, env: process.env.NODE_ENV },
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

// 12) Graceful shutdown
const shutdown = (signal) => {
  logger.info({ signal }, 'Cerrando servidor…');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000);
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = app;
