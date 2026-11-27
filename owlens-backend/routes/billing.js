// FR-13: plans, the current user's plan and usage, payment history and checkout.
const express = require('express');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { Plan, Subscription, Payment } = require('../models');
const { publicPlan, getUserPlan, papersUsedThisMonth } = require('../services/billingService');
const stripeSvc = require('../services/stripeService');

const router = express.Router();
router.use('/billing', auth, requireMember); // mounted at /api. The plan list itself is public, so visitors can see prices

const PAYMENT_MODE = process.env.PAYMENT_MODE || 'sandbox'; // 'sandbox' (simulated) or 'stripe' (real Stripe Checkout, see services/stripeService.js)
const STRIPE_ON = stripeSvc.enabled();
const PERIOD_DAYS = 30;

// All active plans, with the feature list built from the stored limits.
router.get('/plans', asyncHandler(async (req, res) => {
  const plans = await Plan.find({ active: true }).sort({ price: 1 });
  res.json({ plans: plans.map(publicPlan) });
}));

// The current user's plan and how much of it is used this month (drives the sidebar usage card).
router.get('/billing/me', asyncHandler(async (req, res) => {
  const { plan, subscription } = await getUserPlan(req.user._id);
  const used = await papersUsedThisMonth(req.user._id);
  res.json({
    plan: publicPlan(plan),
    papersUsed: used,
    papersLimit: plan.papersPerMonth,
    renewsOn: subscription && subscription.endDate ? subscription.endDate : null,
    sandbox: !STRIPE_ON,
  });
}));

const invoiceRows = async (userId) => {
  const payments = await Payment.find({ user: userId }).sort({ paidAt: -1, _id: -1 }).limit(100).populate({ path: 'subscription', populate: { path: 'plan' } });
  return payments.map((p) => ({
    id: p._id,
    date: p.paidAt || p._id.getTimestamp(),
    plan: p.subscription && p.subscription.plan ? p.subscription.plan.name : 'Plan',
    amount: p.amount,
    currency: p.currency,
    status: p.status,
    reference: p.gatewayRef || '',
  }));
};

router.get('/billing/invoices', asyncHandler(async (req, res) => {
  res.json({ invoices: await invoiceRows(req.user._id) });
}));

// "Download invoices": the payment history as a CSV file.
router.get('/billing/invoices.csv', asyncHandler(async (req, res) => {
  const rows = await invoiceRows(req.user._id);
  const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const lines = [['Date', 'Plan', 'Amount', 'Currency', 'Status', 'Reference'].map(cell).join(',')].concat(
    rows.map((r) => [new Date(r.date).toISOString().slice(0, 10), r.plan, r.amount.toFixed(2), r.currency, r.status, r.reference].map(cell).join(','))
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="owlens-invoices.csv"');
  res.send('\uFEFF' + lines.join('\r\n'));
}));

// After paying, Stripe sends the user back with ?session_id=...; the page calls this to activate the plan straight away.
// (The signed webhook does the same job, and whichever arrives first wins: a session is only applied once.)
router.get('/billing/confirm', asyncHandler(async (req, res) => {
  if (!STRIPE_ON) return res.json({ ok: true, activated: false });
  const session = await stripeSvc.getStripe().checkout.sessions.retrieve(String(req.query.session_id || ''));
  if (String(session.client_reference_id) !== String(req.user._id)) return res.status(403).json({ message: 'This payment belongs to another account.' });
  const result = await stripeSvc.activateFromSession(session);
  res.json({ ok: true, activated: !!result.activated, paid: session.payment_status === 'paid' });
}));

// Checkout. In sandbox mode no money moves and no card data is handled. In stripe mode the user is sent to
// Stripe's payment page and the plan is activated after payment (webhook or /billing/confirm above).
router.post('/billing/checkout', asyncHandler(async (req, res) => {
  const plan = await Plan.findOne({ _id: req.body.planId, active: true }).catch(() => null);
  if (!plan) return res.status(404).json({ message: 'That plan is not available.' });
  if (plan.price <= 0) return res.status(400).json({ message: 'The Free plan needs no payment.' });

  const current = await getUserPlan(req.user._id);
  if (current.subscription && String(current.plan._id) === String(plan._id)) {
    return res.status(409).json({ message: `You are already on the ${plan.name} plan.` });
  }

  if (STRIPE_ON) {
    try {
      const url = await stripeSvc.createCheckoutUrl({ plan, userId: req.user._id, email: req.user.email, origin: `${req.protocol}://${req.get('host')}` });
      return res.json({ ok: true, url });
    } catch (err) {
      console.error('[stripe] could not start checkout:', err.message);
      return res.status(502).json({ message: err.userMessage || 'Could not start the payment. Please try again.' });
    }
  }

  await Subscription.updateMany({ user: req.user._id, status: 'active' }, { $set: { status: 'cancelled' } });
  const start = new Date();
  const sub = await Subscription.create({ user: req.user._id, plan: plan._id, status: 'active', startDate: start, endDate: new Date(start.getTime() + PERIOD_DAYS * 864e5) });
  await Payment.create({ subscription: sub._id, user: req.user._id, amount: plan.price, currency: plan.currency, gatewayRef: `sandbox_${crypto.randomUUID()}`, status: 'paid', paidAt: start });
  res.json({ ok: true, sandbox: true, plan: publicPlan(plan) });
}));

module.exports = router;
