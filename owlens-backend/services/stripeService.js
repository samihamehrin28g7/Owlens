// Stripe payments. Used only when PAYMENT_MODE=stripe in .env; otherwise the sandbox checkout in routes/billing.js runs.
// No card data ever reaches this server: the user pays on Stripe's own page (NFR-S4).
const { Plan, Subscription, Payment } = require('../models');

const PERIOD_DAYS = 30; // same length as the sandbox plan period
const MODE = (process.env.PAYMENT_MODE || 'sandbox').toLowerCase();

const enabled = () => MODE === 'stripe' || MODE === 'live';

let client = null;
function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    const err = new Error('STRIPE_SECRET_KEY is not set in .env');
    err.userMessage = 'Payments are not set up yet. Please contact support.';
    throw err;
  }
  if (!client) client = require('stripe')(process.env.STRIPE_SECRET_KEY); // loaded only when needed, so sandbox mode works without it
  return client;
}

// Plans are priced in BDT. Stripe accounts usually charge in USD, so convert with a rate from .env.
// If STRIPE_CURRENCY matches the plan currency, the price is sent as it is.
function chargeFor(plan) {
  const target = (process.env.STRIPE_CURRENCY || 'usd').toLowerCase();
  const planCur = (plan.currency || 'BDT').toLowerCase();
  let major = plan.price;
  if (planCur !== target) {
    if (planCur === 'bdt' && target === 'usd') major = plan.price / (Number(process.env.STRIPE_BDT_PER_USD) || 120);
    else {
      const err = new Error(`No conversion from ${planCur} to ${target}`);
      err.userMessage = 'This plan cannot be paid for right now. Please contact support.';
      throw err;
    }
  }
  return { currency: target, unitAmount: Math.max(50, Math.round(major * 100)) }; // Stripe counts in cents; its minimum charge is 50 cents
}

// Creates the Stripe-hosted payment page and returns its address.
async function createCheckoutUrl({ plan, userId, email, origin }) {
  const stripe = getStripe();
  const base = process.env.FRONTEND_URL || origin;
  const { currency, unitAmount } = chargeFor(plan);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{
      quantity: 1,
      price_data: { currency, unit_amount: unitAmount, product_data: { name: `Owlens ${plan.name} (30 days)` } },
    }],
    client_reference_id: String(userId),
    metadata: { planId: String(plan._id) },
    customer_email: email || undefined,
    success_url: `${base}/#/plans?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/#/plans`,
  });
  return session.url;
}

// Turns a PAID Checkout Session into a Subscription + Payment. Safe to call many times for the same session
// (the webhook and the "confirm" call both use it): Payment.gatewayRef is unique, so a session is only ever applied once.
async function activateFromSession(session) {
  if (!session || session.payment_status !== 'paid') return { activated: false };
  const userId = session.client_reference_id;
  const planId = session.metadata && session.metadata.planId;
  const plan = planId ? await Plan.findById(planId).catch(() => null) : null;
  if (!userId || !plan) return { activated: false };
  if (await Payment.exists({ gatewayRef: session.id })) return { activated: false, already: true, plan };

  const start = new Date();
  const sub = await Subscription.create({ user: userId, plan: plan._id, status: 'active', startDate: start, endDate: new Date(start.getTime() + PERIOD_DAYS * 864e5) });
  try {
    await Payment.create({
      subscription: sub._id,
      user: userId,
      amount: (session.amount_total || 0) / 100,
      currency: String(session.currency || 'usd').toUpperCase(),
      gatewayRef: session.id,
      status: 'paid',
      paidAt: start,
    });
  } catch (err) {
    if (err.code === 11000) { await Subscription.deleteOne({ _id: sub._id }); return { activated: false, already: true, plan }; } // the other call won the race
    throw err;
  }
  await Subscription.updateMany({ user: userId, status: 'active', _id: { $ne: sub._id } }, { $set: { status: 'cancelled' } });
  return { activated: true, plan };
}

module.exports = { enabled, getStripe, createCheckoutUrl, activateFromSession, chargeFor };
