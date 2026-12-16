// backend/controllers/platform.controller.js
const bcrypt = require('bcrypt');
const platformSvc = require('../services/platform.service');
const kycSvc = require('../services/kyc.service');
const { pool } = require('../config/db');
const { cleanText } = require('../utils/sanitize');

function parseProfessionalData(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return {}; }
}

// ------------------------------------------------------------------
// Público / autenticado
// ------------------------------------------------------------------
async function plans(req, res, next) {
  try {
    return res.json({ success: true, plans: await platformSvc.listPlans() });
  } catch (err) { return next(err); }
}

async function policies(req, res, next) {
  try {
    const publishedOnly = req.user ? false : true;
    const list = await platformSvc.listPolicies({ publishedOnly });
    return res.json({
      success: true,
      policies: list.map((p) => ({
        id: p.id, slug: p.slug, title: p.title, audience: p.audience,
        version: p.version, is_published: Boolean(p.is_published), updated_at: p.updated_at,
        content: p.content
      }))
    });
  } catch (err) { return next(err); }
}

async function policy(req, res, next) {
  try {
    const item = await platformSvc.getPolicyBySlug(req.params.slug);
    if (!item || !item.is_published) return res.status(404).json({ error: 'Política no encontrada' });
    return res.json({ success: true, policy: item });
  } catch (err) { return next(err); }
}

async function acceptPolicy(req, res, next) {
  try {
    const result = await platformSvc.acceptPolicy(req.user.id, req.params.id, req.ip);
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

async function notifications(req, res, next) {
  try {
    const data = await platformSvc.listNotifications(req.user.id);
    return res.json({ success: true, ...data });
  } catch (err) { return next(err); }
}

async function readNotification(req, res, next) {
  try {
    await platformSvc.markNotificationRead(req.params.id, req.user.id);
    return res.json({ success: true });
  } catch (err) { return next(err); }
}

async function readAllNotifications(req, res, next) {
  try {
    await platformSvc.markAllNotificationsRead(req.user.id);
    return res.json({ success: true });
  } catch (err) { return next(err); }
}

async function me(req, res, next) {
  try {
    const [membership, kyc, pendingPolicies, notif] = await Promise.all([
      platformSvc.getMembershipSummary(req.user.id),
      kycSvc.getMyKyc(req.user.id),
      platformSvc.getPendingPolicies(req.user),
      platformSvc.listNotifications(req.user.id, { limit: 20 })
    ]);
    const [preferred] = await pool.execute(
      `SELECT l.id, l.full_name, l.lawyer_public_id
         FROM users u LEFT JOIN users l ON l.id = u.preferred_lawyer_id
        WHERE u.id = ? LIMIT 1`,
      [req.user.id]
    );
    return res.json({
      success: true,
      role: req.user.role,
      membership,
      kyc,
      pending_policies: pendingPolicies,
      notifications: notif.notifications,
      unread_notifications: notif.unread,
      preferred_lawyer: preferred[0]?.lawyer_public_id ? preferred[0] : null
    });
  } catch (err) { return next(err); }
}

async function lookupLawyer(req, res, next) {
  try {
    const lawyer = await platformSvc.lookupLawyer(req.params.publicId);
    if (!lawyer || !lawyer.is_active) {
      return res.status(404).json({ error: 'ID de abogado no encontrado o inactivo' });
    }
    return res.json({ success: true, lawyer });
  } catch (err) { return next(err); }
}

async function preferredLawyer(req, res, next) {
  try {
    const result = await platformSvc.setPreferredLawyer(
      req.user.id,
      req.body.public_id || req.body.lawyer_public_id || null
    );
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

// ------------------------------------------------------------------
// Registro público de abogados (con KYC)
// ------------------------------------------------------------------
async function registerLawyer(req, res, next) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const fullName = cleanText(req.body.full_name, 150);
    const phone = cleanText(req.body.phone, 30);
    const documentId = cleanText(req.body.document_id, 40);
    const professional = parseProfessionalData(req.body.professional_data);
    const accepted = String(req.body.accept_terms || '') === 'true' || req.body.accept_terms === true;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Correo inválido' });
    }
    if (password.length < 10) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres' });
    }
    if (fullName.length < 3) return res.status(400).json({ error: 'Nombre inválido' });
    if (!professional.bar_license || !professional.specialties) {
      return res.status(400).json({ error: 'Indica tu licencia profesional y especialidades' });
    }
    if (!accepted) {
      return res.status(400).json({ error: 'Debes aceptar los términos y políticas' });
    }

    const [dup] = await pool.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (dup.length) return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });

    const hash = await bcrypt.hash(password, 12);
    const [r] = await pool.execute(
      `INSERT INTO users
        (email, password_hash, full_name, phone, document_id, role, is_active,
         kyc_status, plan_code, specialties, firm_name, bar_license, bio, password_set_at)
       VALUES (?,?,?,?,?, 'lawyer', 1, 'PENDIENTE', 'BRONCE', ?,?,?,?, UTC_TIMESTAMP())`,
      [email, hash, fullName, phone || null, documentId || null,
        cleanText(professional.specialties, 255) || null,
        cleanText(professional.firm_name, 150) || null,
        cleanText(professional.bar_license, 80) || null,
        cleanText(professional.bio, 2000) || null]
    );
    const userId = r.insertId;
    await platformSvc.ensureLawyerPublicId(userId);

    try {
      await kycSvc.submitKyc(
        { id: userId, role: 'lawyer', email },
        {
          full_name: fullName,
          document_type: req.body.document_type,
          document_number: req.body.document_number || documentId,
          phone,
          address: req.body.address,
          professional_data: professional,
          notes: req.body.notes
        },
        req.files || {}
      );
    } catch (kycErr) {
      await pool.execute('DELETE FROM users WHERE id = ?', [userId]).catch(() => {});
      throw kycErr;
    }

    await platformSvc.acceptAllRequiredPolicies(
      { id: userId, role: 'lawyer' },
      req.ip
    );

    return res.status(201).json({
      success: true,
      message: 'Registro recibido. Tu cuenta quedó pendiente de verificación KYC.',
      user: { id: userId, email, full_name: fullName, role: 'lawyer' }
    });
  } catch (err) {
    return next(err);
  }
}

// ------------------------------------------------------------------
// Admin: planes y membresías
// ------------------------------------------------------------------
async function adminPlans(req, res, next) {
  try {
    return res.json({ success: true, plans: await platformSvc.listPlans({ includeInactive: true }) });
  } catch (err) { return next(err); }
}

async function adminCreatePlan(req, res, next) {
  try {
    return res.status(201).json({ success: true, plan: await platformSvc.createPlan(req.body) });
  } catch (err) { return next(err); }
}

async function adminUpdatePlan(req, res, next) {
  try {
    return res.json({ success: true, ...(await platformSvc.updatePlan(req.params.id, req.body)) });
  } catch (err) { return next(err); }
}

async function adminDeletePlan(req, res, next) {
  try {
    return res.json({ success: true, ...(await platformSvc.deletePlan(req.params.id)) });
  } catch (err) { return next(err); }
}

async function adminMemberships(req, res, next) {
  try {
    return res.json({ success: true, memberships: await platformSvc.listMemberships({ status: req.query.status }) });
  } catch (err) { return next(err); }
}

async function adminCreateMembership(req, res, next) {
  try {
    const membership = await platformSvc.createMembership({
      userId: Number(req.params.id),
      planCode: req.body.plan_code,
      cycle: req.body.cycle,
      createdBy: req.user.id,
      reference: req.body.reference
    });
    return res.status(201).json({ success: true, membership });
  } catch (err) { return next(err); }
}

async function adminPayMembership(req, res, next) {
  try {
    const result = await platformSvc.payMembership(req.params.id, req.user.id, req.body.reference);
    return res.json({ success: true, ...result });
  } catch (err) { return next(err); }
}

// ------------------------------------------------------------------
// Admin: políticas
// ------------------------------------------------------------------
async function adminSetCorporateEmail(req, res, next) {
  try {
    const userId = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT id, role, plan_code, corporate_email FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    if (!rows.length || rows[0].role !== 'lawyer') {
      return res.status(404).json({ error: 'Abogado no encontrado' });
    }
    const email = String(req.body.corporate_email || '').trim().toLowerCase() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Correo corporativo inválido' });
    }
    if (email && String(rows[0].plan_code).toUpperCase() === 'BRONCE') {
      return res.status(409).json({ error: 'El correo corporativo requiere plan Plata, Oro o Diamante' });
    }
    const accounts = Math.max(0, Number(req.body.email_accounts) || (email ? 1 : 0));
    await pool.execute(
      'UPDATE users SET corporate_email = ?, email_accounts = ? WHERE id = ?',
      [email, accounts, userId]
    );
    return res.json({ success: true, user_id: userId, corporate_email: email, email_accounts: accounts });
  } catch (err) { return next(err); }
}

async function adminPolicies(req, res, next) {
  try {
    return res.json({ success: true, policies: await platformSvc.listPolicies() });
  } catch (err) { return next(err); }
}

async function adminCreatePolicy(req, res, next) {
  try {
    return res.status(201).json({ success: true, policy: await platformSvc.createPolicy(req.body, req.user.id) });
  } catch (err) { return next(err); }
}

async function adminUpdatePolicy(req, res, next) {
  try {
    return res.json({ success: true, ...(await platformSvc.updatePolicy(req.params.id, req.body, req.user.id)) });
  } catch (err) { return next(err); }
}

async function adminDeletePolicy(req, res, next) {
  try {
    return res.json({ success: true, ...(await platformSvc.deletePolicy(req.params.id)) });
  } catch (err) { return next(err); }
}

module.exports = {
  plans,
  policies,
  policy,
  acceptPolicy,
  notifications,
  readNotification,
  readAllNotifications,
  me,
  lookupLawyer,
  preferredLawyer,
  registerLawyer,
  adminPlans,
  adminCreatePlan,
  adminUpdatePlan,
  adminDeletePlan,
  adminMemberships,
  adminCreateMembership,
  adminPayMembership,
  adminSetCorporateEmail,
  adminPolicies,
  adminCreatePolicy,
  adminUpdatePolicy,
  adminDeletePolicy
};
