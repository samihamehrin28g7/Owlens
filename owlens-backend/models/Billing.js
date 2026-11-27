const mongoose = require('mongoose');
const { Schema } = mongoose;

// Appendix C, FR-13
const planSchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true }, // 'Free', 'Premium'
  price: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'BDT' },
  papersPerMonth: { type: Number, required: true, min: 0 },
  chatMessagesPerPaper: { type: Number, min: 0 }, // null means unlimited
  description: { type: String, trim: true, maxlength: 200, default: '' },
  featured: { type: Boolean, default: false }, // shows the "Most popular" ribbon
  features: [String],
  active: { type: Boolean, default: true },
  aiExtrasPerMonth: { type: Number, default: 10, min: 0 }, // glossary, tables, reviews and translations per month
});

// FR-13, Section 3.4 (Subscription)
const subscriptionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  plan: { type: Schema.Types.ObjectId, ref: 'Plan', required: true },
  status: { type: String, enum: ['active', 'expired', 'cancelled'], default: 'active' },
  startDate: { type: Date, default: Date.now },
  endDate: Date,
});
subscriptionSchema.index({ user: 1, status: 1 });

// FR-13, NFR-S4: no card data is stored, only the gateway reference
const paymentSchema = new Schema({
  subscription: { type: Schema.Types.ObjectId, ref: 'Subscription', required: true },
  // Optional: cleared when a user deletes their account (payment kept for accounting, not linked to them)
  user: { type: Schema.Types.ObjectId, ref: 'User' },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'BDT' },
  gatewayRef: { type: String, unique: true, sparse: true }, // prevents duplicate webhook processing
  status: { type: String, enum: ['paid', 'failed', 'refunded'], required: true },
  paidAt: Date,
});
paymentSchema.index({ user: 1, paidAt: -1 });

// Section 3.4 (UsageLog). Used for limits, cost tracking and the admin dashboard.
const usageLogSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    paper: { type: Schema.Types.ObjectId, ref: 'Paper' },
    action: { type: String, required: true }, // 'upload', 'summary', 'gaps', 'citations', 'chat', 'report'
    tokensUsed: { type: Number, default: 0, min: 0 },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: false } }
);
usageLogSchema.index({ user: 1, createdAt: -1 });
usageLogSchema.index({ action: 1, createdAt: -1 });

module.exports = {
  Plan: mongoose.model('Plan', planSchema),
  Subscription: mongoose.model('Subscription', subscriptionSchema),
  Payment: mongoose.model('Payment', paymentSchema),
  UsageLog: mongoose.model('UsageLog', usageLogSchema),
};
