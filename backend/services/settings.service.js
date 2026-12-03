// backend/services/settings.service.js
const { pool } = require('../config/db');
const { encryptJSON, decryptJSON } = require('../utils/crypto');

const cache = new Map();
const CACHE_TTL_MS = 60_000;

async function getSetting(key, { bypassCache = false } = {}) {
  const now = Date.now();
  const hit = cache.get(key);
  if (!bypassCache && hit && (now - hit.at) < CACHE_TTL_MS) {
    return hit.value;
  }

  const [rows] = await pool.execute(
    `SELECT value_json, is_encrypted FROM app_settings WHERE setting_key = ?`,
    [key]
  );
  if (!rows.length) return null;

  const raw = rows[0].value_json;
  const value = rows[0].is_encrypted ? decryptJSON(raw) : JSON.parse(raw);
  cache.set(key, { value, at: now });
  return value;
}

async function setSetting(key, value, { sensitive = false, adminId } = {}) {
  const payload = sensitive ? encryptJSON(value) : JSON.stringify(value);

  await pool.execute(
    `INSERT INTO app_settings (setting_key, value_json, is_encrypted, updated_by)
     VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE
       value_json = VALUES(value_json),
       is_encrypted = VALUES(is_encrypted),
       updated_by = VALUES(updated_by),
       updated_at = NOW()`,
    [key, payload, sensitive ? 1 : 0, adminId || null]
  );

  cache.delete(key);
  return { key, saved: true };
}

async function listSettings() {
  const [rows] = await pool.execute(
    `SELECT setting_key, is_encrypted, updated_at,
            LEFT(value_json, 4) AS preview
       FROM app_settings
       ORDER BY setting_key`
  );
  return rows.map(r => ({
    key: r.setting_key,
    encrypted: !!r.is_encrypted,
    preview: r.is_encrypted ? '••••' : r.preview + '…',
    updated_at: r.updated_at
  }));
}

async function ensurePaymentDefaults(adminId) {
  const current = await getSetting('payments');
  if (current) return current;

  const defaults = {
    exchange_rate_bs_per_usd: 0,
    opening_fee_usd: 10,
    PAGO_MOVIL: { enabled: false, instructions: {} },
    TRANSFERENCIA: { enabled: false, instructions: {} },
    BINANCE_PAY: { enabled: false, instructions: {} },
    services_pricing: {
      CITACION_CICPC: 0,
      CITACION_FISCALIA: 0,
      BLOQUEO_BANCARIO: 0,
      P2P_OTC_DISPUTA: 0,
      BLINDAJE_CONTRACTUAL: 0,
      ASESORIA_EXPRESS: 50,
      DESBLOQUEO_BANCARIO: 0,
      ACADEMIA: 0,
      ESCRITO_JUDICIAL: 0,
      OTRO: 0
    }
  };

  await setSetting('payments', defaults, { adminId });
  return defaults;
}

module.exports = {
  getSetting, setSetting, listSettings, ensurePaymentDefaults
};
