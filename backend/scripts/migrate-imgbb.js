#!/usr/bin/env node
// backend/scripts/migrate-imgbb.js
// Migra los archivos históricos alojados en ImgBB al almacenamiento propio
// (Railway Volume o S3) y elimina la URL pública de la base de datos.
//
// Uso:
//   npm run migrate:imgbb -- --dry-run
//   npm run migrate:imgbb -- --limit=50
//
// Nota: ImgBB solo admitía imágenes; los PDFs nunca llegaron a subirse.

require('dotenv').config();

const axios = require('axios');
const { pool } = require('../config/db');
const storage = require('../services/storage');
const { detectMime } = require('../utils/fileSignature');
const { sanitizeFilename } = require('../utils/sanitize');

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const LIMIT = Math.max(
  1,
  Math.min(
    Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1]) || 100,
    1000
  )
);

function log(msg) {
  // eslint-disable-next-line no-console
  console.log(`${DRY_RUN ? '[dry-run] ' : ''}${msg}`);
}

async function download(url) {
  const resp = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 30_000,
    maxContentLength: 15 * 1024 * 1024,
    maxBodyLength: 15 * 1024 * 1024,
    headers: { 'User-Agent': 'BufeteCripto-Migration/1.0' }
  });
  return Buffer.from(resp.data);
}

async function migrateDocuments() {
  const [rows] = await pool.execute(
    `SELECT id, case_id, uploaded_by, doc_type, original_name, mime_type,
            imgbb_url, imgbb_delete_url
       FROM documents
      WHERE storage_key IS NULL AND imgbb_url IS NOT NULL
      LIMIT ${LIMIT}`
  );

  log(`Documentos a migrar: ${rows.length}`);

  let ok = 0;
  let failed = 0;

  for (const doc of rows) {
    try {
      const buffer = await download(doc.imgbb_url);
      const mime = detectMime(buffer);

      if (!mime) {
        throw new Error('El contenido descargado no es una imagen/PDF válido');
      }

      if (DRY_RUN) {
        log(`~ documento ${doc.id} (${Math.round(buffer.length / 1024)} KB, ${mime})`);
        ok += 1;
        continue;
      }

      const saved = await storage.save({ buffer, mimeType: mime, kind: 'documents' });

      await pool.execute(
        `UPDATE documents
            SET storage_driver = ?, storage_key = ?, sha256 = ?,
                file_size_bytes = ?, file_size_kb = ?, mime_type = ?,
                imgbb_url = NULL, imgbb_display_url = NULL,
                imgbb_thumb_url = NULL, imgbb_delete_url = NULL
          WHERE id = ?`,
        [
          saved.driver,
          saved.key,
          saved.sha256,
          saved.size,
          Math.max(1, Math.ceil(saved.size / 1024)),
          mime,
          doc.id
        ]
      );

      ok += 1;
      log(`✅ documento ${doc.id} migrado (${saved.key})`);

      if (doc.imgbb_delete_url) {
        axios.get(doc.imgbb_delete_url, { timeout: 10_000 }).catch(() => {});
      }
    } catch (err) {
      failed += 1;
      log(`❌ documento ${doc.id}: ${err.message}`);
    }
  }

  return { ok, failed };
}

async function migrateAvatars() {
  const [rows] = await pool.execute(
    `SELECT id, avatar_url
       FROM users
      WHERE avatar_storage_key IS NULL
        AND avatar_url IS NOT NULL
        AND avatar_url LIKE 'http%'
      LIMIT ${LIMIT}`
  );

  log(`Avatares a migrar: ${rows.length}`);

  let ok = 0;
  let failed = 0;

  for (const user of rows) {
    try {
      const buffer = await download(user.avatar_url);
      const mime = detectMime(buffer);
      if (!mime || !String(mime).startsWith('image/')) {
        throw new Error('El contenido descargado no es una imagen válida');
      }

      if (DRY_RUN) {
        log(`~ avatar usuario ${user.id} (${Math.round(buffer.length / 1024)} KB)`);
        ok += 1;
        continue;
      }

      const saved = await storage.save({ buffer, mimeType: mime, kind: 'avatars' });

      await pool.execute(
        `UPDATE users
            SET avatar_storage_key = ?, avatar_url = NULL, avatar_delete_url = NULL
          WHERE id = ?`,
        [saved.key, user.id]
      );

      ok += 1;
      log(`✅ avatar usuario ${user.id} migrado`);
    } catch (err) {
      failed += 1;
      log(`❌ avatar usuario ${user.id}: ${err.message}`);
    }
  }

  return { ok, failed };
}

async function main() {
  const docs = await migrateDocuments();
  const avatars = await migrateAvatars();

  log(
    `Resumen: documentos OK=${docs.ok} fallidos=${docs.failed} · ` +
    `avatares OK=${avatars.ok} fallidos=${avatars.failed}`
  );

  if (docs.failed || avatars.failed) {
    log('Algunos archivos no se pudieron migrar. Revisa los logs; no se borró nada de la BD para esos casos.');
  }
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('❌ Migración ImgBB falló:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
