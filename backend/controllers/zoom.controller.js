// backend/controllers/zoom.controller.js
const { createZoomMeeting, deleteZoomMeeting } = require('../services/zoom.service');
const { toMysqlDateTime } = require('../utils/datetime');
const { cleanText } = require('../utils/sanitize');

async function createMeeting(req, res, next) {
  try {
    const topic = cleanText(req.body.topic, 200);
    if (topic.length < 4 || !req.body.start_time) {
      return res.status(400).json({ error: 'topic y start_time requeridos' });
    }

    const startMysql = toMysqlDateTime(req.body.start_time);
    const duration = Number(req.body.duration_min || 60);
    if (!Number.isInteger(duration) || duration < 15 || duration > 480) {
      return res.status(400).json({ error: 'Duración inválida' });
    }

    const meeting = await createZoomMeeting({
      topic,
      startTime: new Date(`${startMysql.replace(' ', 'T')}Z`).toISOString(),
      durationMin: duration,
      agenda: cleanText(req.body.agenda, 2000),
      timezone: 'America/Caracas'
    });

    return res.status(201).json({ success: true, meeting });
  } catch (err) {
    return next(err);
  }
}

async function deleteMeeting(req, res, next) {
  try {
    const id = String(req.params.id || '');
    if (!/^\d{6,20}$/.test(id)) {
      return res.status(400).json({ error: 'ID de reunión inválido' });
    }
    const result = await deleteZoomMeeting(id);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = { createMeeting, deleteMeeting };
