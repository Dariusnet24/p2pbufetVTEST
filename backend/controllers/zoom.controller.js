// backend/controllers/zoom.controller.js
const { createZoomMeeting, deleteZoomMeeting } = require('../services/zoom.service');

async function createMeeting(req, res, next) {
  try {
    const { topic, start_time, duration_min, agenda, timezone } = req.body;
    if (!topic || !start_time) {
      return res.status(400).json({ error: 'topic y start_time requeridos' });
    }
    const meeting = await createZoomMeeting({
      topic,
      startTime: start_time,
      durationMin: duration_min || 60,
      agenda,
      timezone
    });
    res.status(201).json({ success: true, meeting });
  } catch (err) { next(err); }
}

async function deleteMeeting(req, res, next) {
  try {
    const result = await deleteZoomMeeting(req.params.id);
    res.json(result);
  } catch (err) { next(err); }
}

module.exports = { createMeeting, deleteMeeting };