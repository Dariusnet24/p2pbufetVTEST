// backend/middlewares/securityHeaders.js
const helmet = require('helmet');

function securityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'", 'data:', 'blob:',
          'https://i.ibb.co', 'https://ibb.co',
          'https://*.zoom.us'
        ],
        connectSrc: [
          "'self'",
          process.env.FRONTEND_URL || "'self'",
          'https://api.imgbb.com',
          'https://api.zoom.us'
        ],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        mediaSrc: ["'self'", 'https://*.zoom.us'],
        frameSrc: ["'self'", 'https://*.zoom.us'],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: []
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: {
      maxAge: 31536000,      // 1 año
      includeSubDomains: true,
      preload: true
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    noSniff: true,
    frameguard: { action: 'deny' },
    xssFilter: true,
    hidePoweredBy: true
  });
}

module.exports = { securityHeaders };