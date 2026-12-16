// backend/controllers/kyc.controller.js
const kycSvc = require('../services/kyc.service');

function parseProfessional(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return {}; }
}

async function myKyc(req, res, next) {
  try {
    return res.json({ success: true, ...(await kycSvc.getMyKyc(req.user.id)) });
  } catch (err) { return next(err); }
}

async function submit(req, res, next) {
  try {
    const fields = {
      ...req.body,
      professional_data: parseProfessional(req.body.professional_data)
    };
    const result = await kycSvc.submitKyc(req.user, fields, req.files || {});
    return res.status(201).json({ success: true, ...result });
  } catch (err) { return next(err); }
}

async function adminList(req, res, next) {
  try {
    const list = await kycSvc.listKyc({
      status: req.query.status,
      role: req.query.role,
      search: req.query.q
    });
    return res.json({ success: true, submissions: list });
  } catch (err) { return next(err); }
}

async function adminDetail(req, res, next) {
  try {
    return res.json({ success: true, submission: await kycSvc.getKycById(req.params.id) });
  } catch (err) { return next(err); }
}

async function adminFile(req, res, next) {
  try {
    const { stream, mime, name } = await kycSvc.openKycFile(
      req.params.id,
      req.params.kind,
      req.params.index
    );
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${String(name).replace(/[^\w.-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    stream.on('error', () => { if (!res.headersSent) res.status(500).end(); else res.destroy(); });
    stream.pipe(res);
  } catch (err) { return next(err); }
}

async function adminDelete(req, res, next) {
  try {
    return res.json({ success: true, ...(await kycSvc.deleteKyc(req.params.id)) });
  } catch (err) { return next(err); }
}

async function adminReview(req, res, next) {
  try {
    const result = await kycSvc.reviewKyc(req.params.id, req.user.id, {
      status: req.body.status,
      note: req.body.note
    });
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

module.exports = { myKyc, submit, adminList, adminDetail, adminFile, adminReview, adminDelete };
