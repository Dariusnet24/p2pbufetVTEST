// backend/middlewares/errorHandler.js
const logger = require('../utils/logger');

function errorHandler(err, req, res, _next) {
  const status = err.status || err.statusCode || 500;

  logger.error({
    err: err.message,
    stack: err.stack,
    path: req.originalUrl,
    method: req.method,
    userId: req.user?.id,
    ip: req.ip
  }, 'Request error');

  // No filtrar detalles internos en producción
  const message = process.env.NODE_ENV === 'production' && status >= 500
    ? 'Error interno del servidor'
    : err.message;

  res.status(status).json({
    error: message,
    ...(err.code ? { code: err.code } : {})
  });
}

module.exports = { errorHandler };