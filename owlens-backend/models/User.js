const mongoose = require('mongoose');
const { Schema } = mongoose;

// FR-01, FR-02, FR-14, NFR-S1, SRS 3.4 (User)
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email format'],
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    // FR-14: admins can suspend and restore accounts. Checked at login and on every request.
    status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
    // One-time login code: stored as an HMAC, expires after 10 minutes, and is never returned by the API.
    loginOtpHash: { type: String, select: false },
    loginOtpExpiresAt: { type: Date, select: false },
    loginOtpAttempts: { type: Number, default: 0, select: false },
    // Profile page (optional details)
    institution: { type: String, trim: true, maxlength: 150, default: '' },
    researchField: { type: String, trim: true, maxlength: 100, default: '' },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: false } }
);

module.exports = mongoose.model('User', userSchema);
