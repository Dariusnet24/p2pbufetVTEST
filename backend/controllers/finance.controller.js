// backend/controllers/finance.controller.js
const financeSvc = require('../services/finance.service');

async function summary(req, res, next) {
  try {
    const data = await financeSvc.getSummary(req.user);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

async function myServices(req, res, next) {
  try {
    const services = await financeSvc.listServices(req.user.id);
    return res.json({ success: true, services });
  } catch (err) {
    return next(err);
  }
}

async function submitService(req, res, next) {
  try {
    const service = await financeSvc.submitLawyerService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      service,
      message: 'Servicio enviado al administrador para aprobación.'
    });
  } catch (err) {
    return next(err);
  }
}

async function pendingServices(req, res, next) {
  try {
    return res.json({ success: true, services: await financeSvc.pendingServices() });
  } catch (err) {
    return next(err);
  }
}

async function approveService(req, res, next) {
  try {
    const result = await financeSvc.approveService(req.params.id, req.user.id, req.body);
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function rejectService(req, res, next) {
  try {
    const result = await financeSvc.rejectService(req.params.id, req.user.id, req.body.note);
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function adminServices(req, res, next) {
  try {
    const lawyerId = Number(req.params.id);
    const services = await financeSvc.listServices(lawyerId, {
      includeInactive: true,
      includePending: true
    });
    return res.json({ success: true, services });
  } catch (err) {
    return next(err);
  }
}

async function createService(req, res, next) {
  try {
    const lawyerId = Number(req.params.id);
    const service = await financeSvc.createService({
      lawyerId,
      name: req.body.name,
      description: req.body.description,
      priceUsd: req.body.price_usd,
      lawyerAmountUsd: req.body.lawyer_amount_usd,
      basePriceUsd: req.body.base_price_usd,
      serviceType: req.body.service_type,
      markupPct: req.body.markup_pct,
      isActive: req.body.is_active !== false
    });
    return res.status(201).json({ success: true, service });
  } catch (err) {
    return next(err);
  }
}

async function updateService(req, res, next) {
  try {
    const service = await financeSvc.updateService(req.params.id, req.body);
    return res.json({ success: true, service });
  } catch (err) {
    return next(err);
  }
}

async function deleteService(req, res, next) {
  try {
    const result = await financeSvc.deleteService(req.params.id);
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

async function payouts(req, res, next) {
  try {
    return res.json({ success: true, payouts: await financeSvc.listPayouts({ status: req.query.status }) });
  } catch (err) { return next(err); }
}

async function payPayout(req, res, next) {
  try {
    const result = await financeSvc.payPayout(req.params.id, req.user.id, {
      reference: req.body.reference
    });
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

async function payCommission(req, res, next) {
  try {
    const result = await financeSvc.payCommission(
      req.params.id,
      req.user.id,
      { reference: req.body.reference, notes: req.body.notes }
    );
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  summary,
  myServices,
  submitService,
  pendingServices,
  approveService,
  rejectService,
  adminServices,
  createService,
  updateService,
  deleteService,
  payouts,
  payPayout,
  payCommission
};
