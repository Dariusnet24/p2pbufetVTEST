// backend/middlewares/securityHeaders.js
// Cabeceras de seguridad para una API JSON (Helmet).
// El frontend es un servicio estático aparte; su CSP se documenta en README.

const helmet = require('helmet');

function securityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        scriptSrc: ["'none'"],
        styleSrc: ["'none'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'none'"],
        mediaSrc: ["'none'"],
        frameSrc: ["'none'"],
        sandbox: [],
        upgradeInsecureRequests: []
      }
    },
    crossOriginEmbedderPolicy: false,
    // Necesario para que el frontend (otro origen) pueda mostrar imágenes
    // servidas por la API.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true
    },
    referrerPolicy: { policy: 'no-referrer' },
    noSniff: true,
    frameguard: { action: 'deny' },
    xssFilter: true,
    hidePoweredBy: true
  });
}

module.exports = { securityHeaders };
