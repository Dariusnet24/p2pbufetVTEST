// backend/controllers/preaccept.controller.js
const preacceptSvc = require('../services/preaccept.service');

async function listMine(req, res, next) {
  try {
    const list = await preacceptSvc.listForLawyer(req.user.id);
    return res.json({ success: true, preacceptances: list, deadline_hours: preacceptSvc.PREACCEPT_HOURS });
  } catch (err) { return next(err); }
}

async function accept(req, res, next) {
  try {
    const result = await preacceptSvc.acceptPreacceptance(req.params.id, req.user.id);
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

async function reject(req, res, next) {
  try {
    const result = await preacceptSvc.rejectPreacceptance(req.params.id, req.user.id, req.body.reason);
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

async function adminList(req, res, next) {
  try {
    return res.json({
      success: true,
      preacceptances: await preacceptSvc.adminList({ status: req.query.status }),
      queue: await preacceptSvc.queueCases()
    });
  } catch (err) { return next(err); }
}

module.exports = { listMine, accept, reject, adminList };
