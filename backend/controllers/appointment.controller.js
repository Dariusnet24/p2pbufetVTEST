// backend/controllers/appointment.controller.js
const { pool } = require('../config/db');
const { createZoomMeeting, deleteZoomMeeting } = require('../services/zoom.service');
const logger = require('../utils/logger');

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
    res.json({ success: true, appointments: rows });
  } catch (err) { next(err); }
}

async function createZoomAppointment(req, res, next) {
  try {
    const { case_id, title, scheduled_at, duration_min, notes } = req.body;
    const lawyer_id = req.user.role === 'lawyer' ? req.user.id : (req.body.lawyer_id || null);
    const client_id = req.body.client_id; 

    if (!case_id || !title || !scheduled_at || !client_id) {
      return res.status(400).json({ error: 'Faltan datos obligatorios' });
    }

    const zoomData = await createZoomMeeting({
      topic: title,
      startTime: new Date(scheduled_at).toISOString(),
      durationMin: duration_min || 60,
      agenda: notes || ''
    });

    const [r] = await pool.execute(
      `INSERT INTO appointments
        (case_id, client_id, lawyer_id, appointment_type, title,
         zoom_url, zoom_meeting_id, zoom_password, scheduled_at, duration_min, notes)
       VALUES (?,?,?, 'ZOOM', ?, ?, ?, ?, ?, ?, ?)`,
      [case_id, client_id, lawyer_id, title, zoomData.join_url, zoomData.id, zoomData.password, new Date(scheduled_at), duration_min || 60, notes || null]
    );

    await pool.execute(
      `INSERT INTO case_updates (case_id, author_id, update_type, content, is_internal) VALUES (?,?,?,?,0)`,
      [case_id, req.user.id, 'REUNION', `Cita de Zoom programada para el ${new Date(scheduled_at).toLocaleString('es-VE')}`, 0]
    );

    res.status(201).json({ success: true, id: r.insertId, zoom: zoomData });
  } catch (err) {
    logger.error({ err: err.message }, 'Error creando cita Zoom');
    next(err);
  }
}

async function updateZoomAppointment(req, res, next) {
  try {
    const caseId = req.params.id; 
    const appointmentId = req.params.appointmentId;
    const { title, scheduled_at, duration_min, notes } = req.body;

    const [rows] = await pool.execute(`SELECT * FROM appointments WHERE id = ? AND case_id = ?`, [appointmentId, caseId]);
    if (!rows.length) return res.status(404).json({ error: 'Cita no encontrada' });

    await pool.execute(
      `UPDATE appointments SET title = ?, scheduled_at = ?, duration_min = ?, notes = ? WHERE id = ?`,
      [title || null, new Date(scheduled_at), duration_min || 60, notes || null, appointmentId]
    );

    res.json({ success: true });
  } catch (err) { next(err); }
}

async function deleteZoomAppointment(req, res, next) {
  try {
    const caseId = req.params.id;
    const appointmentId = req.params.appointmentId;
    
    const [rows] = await pool.execute(`SELECT * FROM appointments WHERE id = ? AND case_id = ?`, [appointmentId, caseId]);
    if (!rows.length) return res.status(404).json({ error: 'Cita no encontrada' });
    
    const appt = rows[0];

    if (appt.zoom_meeting_id) {
      await deleteZoomMeeting(appt.zoom_meeting_id);
    }

    await pool.execute(`DELETE FROM appointments WHERE id = ?`, [appointmentId]);

    res.json({ success: true });
  } catch (err) { next(err); }
}

module.exports = { 
  listMine, 
  createZoomAppointment, 
  updateZoomAppointment, 
  deleteZoomAppointment 
};
