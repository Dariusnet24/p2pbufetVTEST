// backend/controllers/user.controller.js
const userSvc = require('../services/user.service');
const { pool } = require('../config/db');
const { cleanText, sanitizeDeep } = require('../utils/sanitize');
const { clearRefreshCookie } = require('../utils/cookies');
const logger = require('../utils/logger');

const PAYMENT_METHODS = ['PAGO_MOVIL', 'TRANSFERENCIA', 'BINANCE_PAY'];
const MAX_SETTINGS_BYTES = 20 * 1024;

async function getMyProfile(req, res, next) {
  try {
    const profile = await userSvc.getProfile(req.user.id);
    return res.json({ success: true, user: profile });
  } catch (err) {
    return next(err);
  }
}

async function updateMyProfile(req, res, next) {
  try {
    const updated = await userSvc.updateProfile(req.user.id, req.body);
    return res.json({ success: true, user: updated });
  } catch (err) {
    return next(err);
  }
}

async function uploadMyAvatar(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió archivo' });
    }
    const result = await userSvc.updateAvatar(
      req.user.id,
      req.file.buffer,
      req.file.mimetype
    );
    return res.json({ success: true, ...result });
  } catch (err) {
    logger.error({ err: err.message }, 'avatar.upload');
    return next(err);
  }
}

async function deleteMyAvatar(req, res, next) {
  try {
    const result = await userSvc.deleteAvatar(req.user.id);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

async function changeMyPassword(req, res, next) {
  try {
    const result = await userSvc.changePassword(req.user.id, req.body);
    // Al revocar sesiones, se limpia también la cookie de refresh.
    clearRefreshCookie(res);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

async function getPaymentSettings(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT payment_settings FROM users WHERE id = ?`, [req.user.id]
    );
    let settings = rows[0]?.payment_settings;

    if (typeof settings === 'string') {
      try {
        settings = JSON.parse(settings);
      } catch {
        settings = null;
      }
    }

    return res.json({ success: true, settings: settings || null });
  } catch (err) {
    return next(err);
  }
}

/**
 * Guarda los datos de pago del abogado/admin.
 * Se valida estructura y se sanitiza (sin HTML, longitudes acotadas).
 */
async function updatePaymentSettings(req, res, next) {
  try {
    const raw = req.body?.settings;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return res.status(400).json({ error: 'settings debe ser un objeto' });
    }
    if (Buffer.byteLength(JSON.stringify(raw), 'utf8') > MAX_SETTINGS_BYTES) {
      return res.status(413).json({ error: 'Configuración demasiado grande' });
    }

    const clean = sanitizeDeep(raw);
    const settings = {};

    const rate = Number(clean.exchange_rate_bs_per_usd);
    if (Number.isFinite(rate) && rate >= 0 && rate <= 100000) {
      settings.exchange_rate_bs_per_usd = rate;
    }

    for (const method of PAYMENT_METHODS) {
      const cfg = clean[method];
      if (!cfg || typeof cfg !== 'object') continue;

      // Acepta ambos formatos:
      //   { instructions: {...}, enabled }
      //   { bank, phone, holder, ... }  (formulario del perfil)
      const source = cfg.instructions && typeof cfg.instructions === 'object'
        ? cfg.instructions
        : cfg;

      const instructions = {};
      for (const [key, value] of Object.entries(source)) {
        if (!/^[a-z0-9_]{1,40}$/.test(key)) continue;
        if (typeof value !== 'string') continue;
        instructions[key] = cleanText(value, 120);
      }

      settings[method] = {
        enabled: cfg.enabled !== false,
        instructions
      };
    }

    await pool.execute(
      `UPDATE users SET payment_settings = ? WHERE id = ?`,
      [JSON.stringify(settings), req.user.id]
    );

    return res.json({ success: true, settings });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getMyProfile,
  updateMyProfile,
  uploadMyAvatar,
  deleteMyAvatar,
  changeMyPassword,
  getPaymentSettings,
  updatePaymentSettings
};
