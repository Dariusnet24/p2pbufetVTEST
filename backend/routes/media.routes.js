// backend/routes/media.routes.js
// Recursos de baja sensibilidad con URL firmada y caducable (avatares).
// Los documentos de clientes NO se sirven por aquí: usan /api/documents/:id/download
// con Authorization Bearer y verificación de propiedad en cada request.

const router = require('express').Router();
const { pool } = require('../config/db');
const storage = require('../services/storage');
const { verifyMediaSignature } = require('../utils/signedUrl');
const logger = require('../utils/logger');

const EXT_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif'
};

router.get('/avatar/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    if (!/^\d{1,20}$/.test(id)) {
      return res.status(404).json({ error: 'No encontrado' });
    }

    const { exp, sig } = req.query;
    if (!verifyMediaSignature('avatar', id, exp, sig)) {
      return res.status(403).json({ error: 'Enlace inválido o expirado' });
    }

    const [rows] = await pool.execute(
      `SELECT avatar_storage_key, avatar_url
         FROM users WHERE id = ? AND is_active = 1 LIMIT 1`,
      [id]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'No encontrado' });
    }

    const key = rows[0].avatar_storage_key;

    // Compatibilidad con avatares antiguos de ImgBB.
    if (!key) {
      const legacy = rows[0].avatar_url;
      if (legacy && /^https:\/\//i.test(legacy)) {
        return res.redirect(302, legacy);
      }
      return res.status(404).json({ error: 'Avatar no encontrado' });
    }

    const { stream, size } = await storage.open(key);
    const ext = key.split('.').pop().toLowerCase();

    res.setHeader('Content-Type', EXT_MIME[ext] || 'application/octet-stream');
    if (size) res.setHeader('Content-Length', String(size));
    res.setHeader('Cache-Control', 'private, max-age=3600, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

    stream.on('error', (err) => {
      logger.error({ err: err.message, userId: id }, 'Error leyendo avatar');
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });

    return stream.pipe(res);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
