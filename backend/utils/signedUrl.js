// backend/utils/signedUrl.js
// URLs firmadas (HMAC-SHA256) para recursos de baja sensibilidad que deben
// cargarse con <img src> sin cabecera Authorization (p. ej. avatares).
// Los DOCUMENTOS de clientes NO usan este mecanismo: se descargan con
// Authorization: Bearer + verificación de propiedad en cada request.

const crypto = require('crypto');

function getSecret() {
  const secret =
    process.env.MEDIA_URL_SECRET ||
    process.env.APP_ENCRYPTION_KEY ||
    process.env.JWT_SECRET;
  if (!secret) {
    throw Object.assign(
      new Error('MEDIA_URL_SECRET no configurado'),
      { status: 503 }
    );
  }
  return secret;
}

function hmac(payload) {
  return crypto
    .createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url');
}

/**
 * Genera una URL firmada con caducidad.
 * @param {'avatar'} kind
 * @param {number|string} id
 * @param {number} [ttlSeconds]
 * @returns {{ url: string, exp: number }}
 */
function signMediaUrl(kind, id, ttlSeconds) {
  const ttl = Number.isFinite(Number(ttlSeconds)) && Number(ttlSeconds) > 0
    ? Math.min(Number(ttlSeconds), 30 * 24 * 3600)
    : Number(process.env.MEDIA_URL_TTL_SECONDS || 7 * 24 * 3600);

  const exp = Math.floor(Date.now() / 1000) + ttl;
  const payload = `${kind}:${id}:${exp}`;
  const sig = hmac(payload);

  return {
    url: `/api/media/${kind}/${encodeURIComponent(String(id))}?exp=${exp}&sig=${sig}`,
    exp
  };
}

/**
 * Verifica firma y caducidad en tiempo constante.
 */
function verifyMediaSignature(kind, id, exp, sig) {
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) {
    return false;
  }
  if (typeof sig !== 'string' || sig.length < 20 || sig.length > 128) {
    return false;
  }

  const expected = hmac(`${kind}:${id}:${expNum}`);
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = { signMediaUrl, verifyMediaSignature };
