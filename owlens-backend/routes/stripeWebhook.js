// POST /api/billing/webhook  (mounted in server.js BEFORE express.json, because Stripe's signature
// is checked against the raw request body). Stripe calls this itself after a payment; there is no login here,
// the signature is the proof that the message really came from Stripe.
const stripeSvc = require('../services/stripeService');

module.exports = async function stripeWebhook(req, res) {
  if (!stripeSvc.enabled()) return res.status(404).json({ message: 'Not found.' });
  let event;
  try {
    event = stripeSvc.getStripe().webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET || '');
  } catch (err) {
    console.error('[stripe] webhook rejected:', err.message);
    return res.status(400).send('Invalid signature.');
  }
  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      await stripeSvc.activateFromSession(event.data.object);
    }
    res.json({ received: true });
  } catch (err) {
    console.error('[stripe] webhook handling failed:', err);
    res.status(500).json({ message: 'Webhook handling failed.' }); // Stripe will retry
  }
};
