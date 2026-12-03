// backend/middlewares/rateLimiter.js
const rateLimit = require('express-rate-limit');

const base = {
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Intenta más tarde.' }
};

const globalLimiter = rateLimit({
  ...base,
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 900_000),
  max: Number(process.env.RATE_LIMIT_MAX || 100)
});

const loginLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 10),
  skipSuccessfulRequests: true
});

const uploadLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.UPLOAD_RATE_LIMIT_MAX || 20),
  keyGenerator: (req) => `u:${req.user?.id || req.ip}`
});

const paymentLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  max: 30
});

module.exports = {
  globalLimiter,
  loginLimiter,
  uploadLimiter,
  paymentLimiter
};