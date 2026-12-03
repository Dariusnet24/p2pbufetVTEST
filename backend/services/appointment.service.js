// backend/services/appointment.service.js
const { pool } = require('../config/db');
const { createZoomMeeting, deleteZoomMeeting } = require('./zoom.service');

async function createAppointment({
  caseId, clientId, lawyerId,
  appointmentType, title, scheduledAt, durationMin = 60,
  agencyName, agencyAddress, agencyCity, notes
}) {
  let zoomData = null;

  if (appointmentType === 'ZOOM') {
    zoomData = await createZoomMeeting({
      topic: title,
      startTime: new Date(scheduledAt).toISOString(),
      durationMin,
      agenda: notes || ''
    });
  }

  const [r] = await pool.execute(
    `INSERT INTO appointments
      (case_id, client_id, lawyer_id, appointment_type, title,
       zoom_url, zoom_meeting_id, zoom_password,
       agency_name, agency_address, agency_city,
       scheduled_at, duration_min, notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      caseId || null, clientId, lawyerId || null,
      appointmentType, title,
      zoomData?.join_url || null,
      zoomData?.id || null,
      zoomData?.password || null,
      agencyName || null, agencyAddress || null, agencyCity || null,
      new Date(scheduledAt), durationMin, notes || null
    ]
  );

  return { id: r.insertId, zoom: zoomData };
}

async function cancelAppointment(apptId, requester) {
  const [rows] = await pool.execute(
    `SELECT * FROM appointments
      WHERE id = ?
        AND (client_id = ? OR lawyer_id = ? OR ? = 'admin')`,
    [apptId, requester.id, requester.id, requester.role]
  );
  if (!rows.length) throw Object.assign(new Error('No encontrada'),
    { status: 404 });
  const appt = rows[0];

  if (appt.appointment_type === 'ZOOM' && appt.zoom_meeting_id) {
    await deleteZoomMeeting(appt.zoom_meeting_id);
  }

  await pool.execute(
    `UPDATE appointments SET status='CANCELADA' WHERE id = ?`,
    [apptId]
  );
  return { cancelled: true };
}

module.exports = { createAppointment, cancelAppointment };