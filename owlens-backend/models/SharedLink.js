const mongoose = require('mongoose');
const { Schema } = mongoose;

// Read-only share links for one summary section or the whole report. Only a SHA-256 hash of the
// token is stored, so someone who reads the database cannot use the links. Revoked links are kept
// (revokedAt is set) so the owner's list stays accurate.
const sharedLinkSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  paper: { type: Schema.Types.ObjectId, ref: 'Paper', required: true, index: true },
  kind: { type: String, enum: ['summary', 'report'], required: true },
  section: { type: String, default: '' },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: true },
  revokedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('SharedLink', sharedLinkSchema);
