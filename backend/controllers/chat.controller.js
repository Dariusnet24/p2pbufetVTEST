// backend/controllers/chat.controller.js
const chatSvc = require('../services/chat.service');

async function list(req, res, next) {
  try {
    const messages = await chatSvc.listMessages(req.case.id);
    return res.json({ success: true, messages });
  } catch (err) { return next(err); }
}

async function send(req, res, next) {
  try {
    const message = await chatSvc.sendMessage({
      caseId: req.case.id,
      senderId: req.user.id,
      content: req.body.content
    });
    return res.status(201).json({ success: true, message });
  } catch (err) { return next(err); }
}

async function adminAlerts(req, res, next) {
  try {
    return res.json({ success: true, alerts: await chatSvc.listAlerts({ status: req.query.status }) });
  } catch (err) { return next(err); }
}

async function adminReviewAlert(req, res, next) {
  try {
    return res.json({ success: true, ...(await chatSvc.reviewAlert(req.params.id, req.user.id)) });
  } catch (err) { return next(err); }
}

module.exports = { list, send, adminAlerts, adminReviewAlert };
