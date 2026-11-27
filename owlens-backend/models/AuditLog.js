const mongoose = require('mongoose');
const { Schema } = mongoose;

// NFR-S4, FR-14: every admin action (and every denied admin access) is recorded.
// Append-only by convention: nothing in the API updates or deletes these rows.
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', index: true }, // who did it (may be a non-admin for denied attempts)
    actorEmail: String, // kept so the log stays readable if the user is later deleted
    action: { type: String, required: true }, // 'user.suspend', 'user.restore', 'user.role_change', 'plan.update', 'admin.access_denied', ...
    targetType: String, // 'user', 'plan', 'payment', ...
    targetId: String,
    outcome: { type: String, enum: ['success', 'denied', 'failed'], default: 'success' },
    ip: String,
    details: Schema.Types.Mixed, // e.g. { from: 'active', to: 'suspended' }
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
