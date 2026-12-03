// backend/services/zoom.service.js
const { zoomClient } = require('../config/zoom');
const logger = require('../utils/logger');

async function createZoomMeeting({
  topic, startTime, durationMin = 60, agenda = '', timezone = 'America/Caracas'
}) {
  const userId = process.env.ZOOM_USER_ID || 'me';

  try {
    const { data } = await zoomClient.post(`/users/${userId}/meetings`, {
      topic,
      type: 2,
      start_time: startTime,
      duration: durationMin,
      timezone,
      agenda,
      settings: {
        host_video: true,
        participant_video: true,
        join_before_host: true,
        waiting_room: true,
        mute_upon_entry: true,
        approval_type: 2,
        audio: 'both',
        auto_recording: 'none',
        meeting_authentication: false,
        encryption_type: 'enhanced_encryption',
        watermark: false,
        use_pmi: false
      }
    });

    return {
      id: String(data.id),
      uuid: data.uuid,
      topic: data.topic,
      start_time: data.start_time,
      duration: data.duration,
      join_url: data.join_url,
      password: data.password,
      host_email: data.host_email
    };
  } catch (err) {
    logger.error({ err: err.response?.data || err.message }, 'Zoom createMeeting failed');
    throw Object.assign(new Error('No se pudo crear la reunión Zoom. Verifica las credenciales de Zoom en Railway.'), { status: 502 });
  }
}

async function deleteZoomMeeting(meetingId) {
  try {
    await zoomClient.delete(`/meetings/${meetingId}`);
    return { deleted: true };
  } catch (err) {
    logger.warn({ meetingId, err: err.message }, 'Zoom delete failed');
    return { deleted: false };
  }
}

async function updateZoomMeeting(meetingId, patch) {
  const { data } = await zoomClient.patch(`/meetings/${meetingId}`, patch);
  return data;
}

module.exports = { createZoomMeeting, deleteZoomMeeting, updateZoomMeeting };
