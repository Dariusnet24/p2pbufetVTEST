// backend/middlewares/rateLimiter.js
// Límites por IP y, cuando hay sesión, por usuario (evita que una IP/NAT
// compartido bloquee a todo el bufete y que una cuenta abuse de la API).

const rateLimit = require('express-rate-limit');

const base = {
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Intenta más tarde.' }
};

function userKey(req) {
  return req.user?.id ? `u:${req.user.id}` : `ip:${req.ip}`;
}

const globalLimiter = rateLimit({
  ...base,
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 900_000),
  max: Number(process.env.RATE_LIMIT_MAX || 300),
  keyGenerator: userKey
});

const loginLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 10),
  skipSuccessfulRequests: true,
  message: { error: 'Demasiados intentos de acceso. Espera 15 minutos.' }
});

const refreshLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  max: 60
});

const uploadLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.UPLOAD_RATE_LIMIT_MAX || 20),
  keyGenerator: userKey,
  message: { error: 'Demasiadas subidas de archivos. Intenta más tarde.' }
});

const paymentLimiter = rateLimit({
  ...base,
  windowMs: 10 * 60 * 1000,
  max: 20,
  keyGenerator: userKey,
  message: { error: 'Demasiados intentos de pago. Espera unos minutos.' }
});

const downloadLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  max: 120,
  keyGenerator: userKey
});

const activationLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  max: 20
});

// Formulario público SOS: frena spam de casos.
const intakeLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: { error: 'Has enviado demasiados reportes. Intenta en una hora.' }
});

module.exports = {
  globalLimiter,
  loginLimiter,
  refreshLimiter,
  uploadLimiter,
  paymentLimiter,
  downloadLimiter,
  activationLimiter,
  intakeLimiter
};
