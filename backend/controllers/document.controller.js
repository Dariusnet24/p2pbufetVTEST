// backend/controllers/document.controller.js
// Bóveda documental: subida, metadatos, descarga autenticada, borrado y
// clasificación. Toda operación valida la propiedad del recurso.

const { pool } = require('../config/db');
const docSvc = require('../services/document.service');
const quotaSvc = require('../services/storageQuota.service');
const { ALLOWED_MIME } = require('../config/storage');
const { cleanText } = require('../utils/sanitize');
const logger = require('../utils/logger');

async function upload(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }
    if (!req.case) {
      return res.status(400).json({ error: 'Expediente no válido' });
    }

    // Un expediente archivado/concluido es de solo lectura para el cliente y
    // los abogados. El admin puede seguir subiendo soporte.
    if (
      req.user.role !== 'admin' &&
      ['ARCHIVADO', 'CONCLUIDO'].includes(req.case.status)
    ) {
      return res.status(409).json({
        error: 'El expediente está archivado o concluido; no admite nuevos documentos.',
        code: 'CASE_CLOSED'
      });
    }

    // Cuota de almacenamiento del expediente (el admin no tiene tope).
    const storage = await quotaSvc.assertCanStore({
      caseId: req.case.id,
      bytes: req.file.size,
      role: req.user.role
    });

    const doc = await docSvc.createDocument({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      uploadedBy: req.user.id,
      actorRole: req.user.role,
      caseId: req.case.id,
      appointmentId: req.body.appointment_id || null,
      docType: req.body.doc_type || 'OTRO',
      isVisibleToClient: req.user.role === 'client'
        ? true
        : String(req.body.is_visible_to_client ?? '1') !== '0'
    });

    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
       VALUES (?,?,?,?,0)`,
      [
        req.case.id,
        req.user.id,
        'DOCUMENTO',
        cleanText(`Documento subido: ${doc.original_name} (${doc.doc_type})`, 500)
      ]
    );

    logger.info(
      { documentId: doc.id, caseId: req.case.id, userId: req.user.id },
      'Documento subido'
    );

    return res.status(201).json({
      success: true,
      document: doc,
      storage: await quotaSvc.getCaseUsage(req.case.id)
    });
  } catch (err) {
    return next(err);
  }
}

async function listMine(req, res, next) {
  try {
    const documents = await docSvc.listAccessibleDocuments(req.user);
    return res.json({ success: true, documents });
  } catch (err) { return next(err); }
}

async function listByCase(req, res, next) {
  try {
    const documents = await docSvc.listDocumentsForCase(
      req.params.caseId,
      req.user
    );
    return res.json({ success: true, documents });
  } catch (err) {
    return next(err);
  }
}

async function metadata(req, res, next) {
  try {
    const doc = await docSvc.getDocumentForUser(req.params.id, req.user);
    return res.json({
      success: true,
      document: {
        ...docSvc.serializeDocument(doc),
        case_code: doc.case_code || null
      }
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Descarga autenticada: cada request verifica propiedad del documento.
 * No se exponen URLs públicas ni rutas del volumen.
 */
async function download(req, res, next) {
  try {
    const doc = await docSvc.getDocumentForUser(req.params.id, req.user);
    const { stream, size } = await docSvc.openDocumentStream(doc);

    const mime = ALLOWED_MIME.includes(doc.mime_type)
      ? doc.mime_type
      : 'application/octet-stream';

    const wantsInline =
      String(req.query.disposition || '') === 'inline' &&
      mime.startsWith('image/');

    res.setHeader('Content-Type', mime);
    if (size) res.setHeader('Content-Length', String(size));
    res.setHeader(
      'Content-Disposition',
      docSvc.contentDisposition(doc.original_name, wantsInline ? 'inline' : 'attachment')
    );
    res.setHeader('Cache-Control', 'private, no-store, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Referrer-Policy', 'no-referrer');

    stream.on('error', (err) => {
      logger.error({ err: err.message, documentId: doc.id }, 'Error al leer archivo');
      if (!res.headersSent) {
        res.status(500).json({ error: 'No se pudo leer el archivo' });
      } else {
        res.destroy();
      }
    });

    stream.pipe(res);
  } catch (err) {
    return next(err);
  }
}

async function remove(req, res, next) {
  try {
    const result = await docSvc.deleteDocument(req.params.id, req.user);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

async function move(req, res, next) {
  try {
    const { new_type: newType } = req.body;
    if (!newType) {
      return res.status(400).json({ error: 'El nuevo tipo de documento es requerido' });
    }
    const result = await docSvc.moveDocument(req.params.id, req.user, newType);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = { upload, listMine, listByCase, metadata, download, remove, move };
