// backend/middlewares/errorHandler.js
// Manejo centralizado de errores: nunca filtra stack, SQL ni rutas internas
// en producción. Traduce errores conocidos (Multer, MySQL, JWT) a respuestas
// claras para el frontend.

const crypto = require('crypto');
const logger = require('../utils/logger');
const { MAX_UPLOAD_MB } = require('../config/storage');

const MYSQL_ERRORS = {
  ER_DUP_ENTRY: [409, 'El registro ya existe'],
  ER_NO_REFERENCED_ROW_2: [400, 'Referencia inválida'],
  ER_ROW_IS_REFERENCED_2: [409, 'El registro está en uso y no puede eliminarse'],
  ER_DATA_TOO_LONG: [400, 'Uno de los campos excede la longitud permitida'],
  ER_TRUNCATED_WRONG_VALUE: [400, 'Formato de dato inválido'],
  ER_BAD_FIELD_ERROR: [500, 'Error interno del servidor'],
  ECONNREFUSED: [503, 'Base de datos no disponible'],
  PROTOCOL_CONNECTION_LOST: [503, 'Conexión con la base de datos perdida']
};

function errorHandler(err, req, res, _next) {
  const requestId = req.id || crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);

  let status = Number(err.status || err.statusCode) || 500;
  let message = err.message || 'Error interno del servidor';
  let code = err.code;

  // Multer
  if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = `El archivo supera el tamaño máximo permitido (${MAX_UPLOAD_MB} MB)`;
  } else if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    status = 400;
    message = 'Cantidad o nombre de archivo inválido';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'El cuerpo de la solicitud es demasiado grande';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'JSON inválido';
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    status = 401;
    message = 'Token inválido o expirado';
  } else if (MYSQL_ERRORS[err.code]) {
    [status, message] = MYSQL_ERRORS[err.code];
  }

  // Errores de validación de express-validator
  if (Array.isArray(err.errors)) {
    status = 400;
    message = 'Datos inválidos';
  }

  if (status >= 500) {
    logger.error(
      {
        requestId,
        err: err.message,
        stack: err.stack,
        path: req.originalUrl,
        method: req.method,
        userId: req.user?.id,
        ip: req.ip
      },
      'Request error'
    );
  } else {
    logger.warn(
      {
        requestId,
        err: err.message,
        code: err.code,
        path: req.originalUrl,
        method: req.method,
        userId: req.user?.id
      },
      'Request rejected'
    );
  }

  if (res.headersSent) return;

  // En producción, los 5xx nunca revelan detalles internos.
  const publicMessage =
    process.env.NODE_ENV === 'production' && status >= 500
      ? 'Error interno del servidor'
      : message;

  const payload = { error: publicMessage, request_id: requestId };
  if (code && status < 500) payload.code = code;
  if (err.details && status < 500) payload.details = err.details;
  if (Array.isArray(err.errors)) payload.details = err.errors;

  res.status(status).json(payload);
}

module.exports = { errorHandler };
