// backend/middlewares/rbac.js
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acceso denegado' });
    }
    next();
  };
}

function require2FAIfSensitive(req, res, next) {
  const sensitiveRoles = ['lawyer', 'admin'];
  if (sensitiveRoles.includes(req.user.role) && !req.user.totpEnabled) {
    return res.status(403).json({
      error: 'Debes configurar 2FA (TOTP) para acceder a esta sección',
      code: 'TOTP_REQUIRED'
    });
  }
  next();
}

module.exports = { requireRole, require2FAIfSensitive };
