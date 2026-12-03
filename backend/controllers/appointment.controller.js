// backend/controllers/appointment.controller.js
const { pool } = require('../config/db');
const { createZoomMeeting, deleteZoomMeeting, updateZoomMeeting } = require('../services/zoom.service');
const { toMysqlDateTime } = require('../utils/datetime');
const { cleanText } = require('../utils/sanitize');
const logger = require('../utils/logger');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function listMine(req, res, next) {
  try {
    const sql = `
      SELECT a.*, c.case_code, c.title AS case_title,
             cl.full_name AS client_name, lw.full_name AS lawyer_name
        FROM appointments a
        LEFT JOIN cases c ON c.id = a.case_id
        JOIN users cl ON cl.id = a.client_id
        LEFT JOIN users lw ON lw.id = a.lawyer_id
       WHERE ${req.scope.clause}
       ORDER BY a.scheduled_at ASC`;
    const [rows] = await pool.execute(sql, req.scope.params);
    return res.json({ success: true, appointments: rows });
  } catch (err) {
    return next(err);
  }
}

/**
 * Crea cita Zoom SIEMPRE dentro del caso autorizado (req.case).
 * Ignora case_id/client_id enviados por el cliente HTTP.
 */
async function createZoomAppointment(req, res, next) {
  try {
    const caseRow = req.case;
    if (!caseRow) {
      return res.status(400).json({ error: 'Debes indicar un expediente válido' });
    }

    const title = cleanText(req.body.title, 200);
    if (title.length < 4) {
      throw httpError(400, 'El motivo de la reunión es requerido');
    }

    const scheduledAt = toMysqlDateTime(req.body.scheduled_at);
    if (!scheduledAt) throw httpError(400, 'Fecha de la cita requerida');

    const duration = Number(req.body.duration_min || 60);
    if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
      throw httpError(400, 'Duración inválida (15 a 480 minutos)');
    }

    const notes = cleanText(req.body.notes, 2000);
    const lawyerId = req.user.role === 'lawyer'
      ? req.user.id
      : (Number(req.body.lawyer_id) || null);

    const zoomData = await createZoomMeeting({
      topic: title,
      startTime: new Date(`${scheduledAt.replace(' ', 'T')}Z`).toISOString(),
      durationMin: duration,
      agenda: notes
    });

    const [r] = await pool.execute(
      `INSERT INTO appointments
        (case_id, client_id, lawyer_id, appointment_type, title,
         zoom_url, zoom_meeting_id, zoom_password, scheduled_at, duration_min, notes)
       VALUES (?,?,?, 'ZOOM', ?, ?, ?, ?, ?, ?, ?)`,
      [
        caseRow.id,
        caseRow.client_id,
        lawyerId,
        title,
        zoomData.join_url,
        zoomData.id,
        zoomData.password || null,
        scheduledAt,
        duration,
        notes || null
      ]
    );

    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal)
       VALUES (?,?,?,?,0)`,
      [
        caseRow.id,
        req.user.id,
        'REUNION',
        cleanText(`Cita de Zoom programada para el ${scheduledAt} UTC`, 500)
      ]
    );

    return res.status(201).json({ success: true, id: r.insertId, zoom: zoomData });
  } catch (err) {
    logger.error({ err: err.message }, 'Error creando cita Zoom');
    return next(err);
  }
}

async function updateZoomAppointment(req, res, next) {
  try {
    const caseId = req.case.id;
    const appointmentId = Number(req.params.appointmentId);
    if (!Number.isInteger(appointmentId)) {
      throw httpError(400, 'Cita inválida');
    }

    const [rows] = await pool.execute(
      `SELECT * FROM appointments WHERE id = ? AND case_id = ? LIMIT 1`,
      [appointmentId, caseId]
    );
    if (!rows.length) throw httpError(404, 'Cita no encontrada');
    const appt = rows[0];

    const title = cleanText(req.body.title || appt.title, 200);
    const scheduledAt = req.body.scheduled_at
      ? toMysqlDateTime(req.body.scheduled_at)
      : appt.scheduled_at;
    const duration = Number(req.body.duration_min || appt.duration_min || 60);
    const notes = req.body.notes !== undefined
      ? cleanText(req.body.notes, 2000)
      : appt.notes;

    if (title.length < 4) throw httpError(400, 'Título inválido');
    if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
      throw httpError(400, 'Duración inválida');
    }

    await pool.execute(
      `UPDATE appointments
          SET title = ?, scheduled_at = ?, duration_min = ?, notes = ?
        WHERE id = ? AND case_id = ?`,
      [title, scheduledAt, duration, notes || null, appointmentId, caseId]
    );

    if (appt.zoom_meeting_id) {
      try {
        await updateZoomMeeting(appt.zoom_meeting_id, {
          topic: title,
          start_time: new Date(`${scheduledAt.replace(' ', 'T')}Z`).toISOString(),
          duration,
          agenda: notes || ''
        });
      } catch (zoomErr) {
        logger.warn({ err: zoomErr.message }, 'No se pudo actualizar la reunión en Zoom');
      }
    }

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
}

async function deleteZoomAppointment(req, res, next) {
  try {
    const caseId = req.case.id;
    const appointmentId = Number(req.params.appointmentId);
    if (!Number.isInteger(appointmentId)) {
      throw httpError(400, 'Cita inválida');
    }

    const [rows] = await pool.execute(
      `SELECT * FROM appointments WHERE id = ? AND case_id = ? LIMIT 1`,
      [appointmentId, caseId]
    );
    if (!rows.length) throw httpError(404, 'Cita no encontrada');

    if (rows[0].zoom_meeting_id) {
      await deleteZoomMeeting(rows[0].zoom_meeting_id);
    }

    await pool.execute(
      `DELETE FROM appointments WHERE id = ? AND case_id = ?`,
      [appointmentId, caseId]
    );

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMine,
  createZoomAppointment,
  updateZoomAppointment,
  deleteZoomAppointment
};
