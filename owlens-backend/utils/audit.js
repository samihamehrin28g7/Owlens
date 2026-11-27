const { AuditLog } = require('../models');

// Best-effort: an audit write failure must never break the request, but it is logged loudly.
async function audit(req, { action, targetType, targetId, outcome = 'success', details } = {}) {
  try {
    await AuditLog.create({
      actor: req.user && req.user._id,
      actorEmail: req.user && req.user.email,
      action,
      targetType,
      targetId: targetId != null ? String(targetId) : undefined,
      outcome,
      ip: req.ip,
      details,
    });
  } catch (err) {
    console.error('[audit] failed to write audit log:', err.message);
  }
}

module.exports = { audit };
