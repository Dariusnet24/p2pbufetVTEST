// backend/controllers/document.controller.js
const { uploadDocumentToImgBB, deleteDocument } = require('../services/imgbb.service');
const { pool } = require('../config/db');
const logger = require('../utils/logger');

async function upload(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió archivo' });
    }

    const { case_id, appointment_id, doc_type } = req.body;

    // 🔒 VALIDACIÓN ESTRICTA DE ACCESO AL CASO
    if (case_id) {
      const role = req.user.role;
      let accessQuery = '';
      let params = [];

      if (role === 'admin') {
        accessQuery = `SELECT id FROM cases WHERE id = ?`;
        params = [case_id];
      } else if (role === 'lawyer') {
        accessQuery = `
          SELECT c.id FROM cases c
            JOIN case_lawyer_access cla ON cla.case_id = c.id
           WHERE c.id = ?
             AND cla.lawyer_id = ?
             AND cla.is_active = 1
             AND cla.revoked_at IS NULL`;
        params = [case_id, req.user.id];
      } else {
        accessQuery = `SELECT id FROM cases WHERE id = ? AND client_id = ?`;
        params = [case_id, req.user.id];
      }

      const [rows] = await pool.execute(accessQuery, params);
      if (!rows.length) {
        return res.status(403).json({ error: 'Sin acceso a este expediente' });
      }
    } else if (req.user.role === 'client') {
      return res.status(400).json({
        error: 'Los clientes deben adjuntar sus documentos a un caso'
      });
    }

    const result = await uploadDocumentToImgBB({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      uploadedBy: req.user.id,
      caseId: case_id || null,
      appointmentId: appointment_id || null,
      docType: doc_type || 'OTRO'
    });

    // Registrar en bitácora del caso
    if (case_id) {
      await pool.execute(
        `INSERT INTO case_updates
          (case_id, author_id, update_type, content, is_internal)
         VALUES (?,?,?,?,0)`,
        [case_id, req.user.id, 'DOCUMENTO',
         `Documento subido: ${req.file.originalname} (${doc_type || 'OTRO'})`]
      );
    }

    res.status(201).json({ success: true, document: result });
  } catch (err) {
    logger.error({ err: err.message }, 'document.upload');
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    const result = await deleteDocument(
      Number(req.params.id), req.user.id, req.user.role
    );
    res.json(result);
  } catch (err) { next(err); }
}

// 🔥 NUEVA FUNCIÓN: Mover documento de carpeta
async function moveDocument(req, res, next) {
  try {
    const { id } = req.params;
    const { new_type } = req.body;

    if (!new_type) {
      return res.status(400).json({ error: 'El nuevo tipo es requerido' });
    }

    // Verificar que el documento pertenezca a un caso accesible
    const [rows] = await pool.execute(
      `SELECT d.id, c.client_id, c.lawyer_id 
         FROM documents d
         JOIN cases c ON c.id = d.case_id
        WHERE d.id = ?`,
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Documento no encontrado' });
    }

    const doc = rows[0];
    const canManage = req.user.role === 'admin' || 
                      doc.client_id === req.user.id || 
                      doc.lawyer_id === req.user.id;

    if (!canManage) {
      return res.status(403).json({ error: 'No tienes permiso para modificar este documento' });
    }

    await pool.execute(
      `UPDATE documents SET doc_type = ? WHERE id = ?`,
      [new_type, id]
    );

    res.json({ success: true, message: 'Documento movido correctamente' });
  } catch (err) {
    next(err);
  }
}

module.exports = { upload, remove, moveDocument };
