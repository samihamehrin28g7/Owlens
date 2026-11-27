// Public Contact form. Messages are stored and read by administrators in the admin panel.
const express = require('express');
const rateLimit = require('express-rate-limit');
const asyncHandler = require('../utils/asyncHandler');
const { ContactMessage } = require('../models');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Limits spam: at most 5 messages per hour from one network.
const limiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'You have sent several messages recently. Please try again later.' },
});

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

router.post('/', limiter, asyncHandler(async (req, res) => {
  const b = req.body || {};
  // Honeypot: a hidden field that people never fill in but simple bots do.
  if (text(b.website, 200)) return res.json({ ok: true, message: 'Thanks. Your message has been sent.' });

  const name = text(b.name, 100);
  const email = text(b.email, 254).toLowerCase();
  const subject = text(b.subject, 150);
  const message = text(b.message, 3000);

  if (!name) return res.status(400).json({ message: 'Please enter your name.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: 'Enter a complete email address, like name@gmail.com.' });
  if (message.length < 10) return res.status(400).json({ message: 'Your message needs at least 10 characters.' });

  await ContactMessage.create({ name, email, subject, message, ip: req.ip });
  res.status(201).json({ ok: true, message: 'Thanks. Your message has been sent. We will reply by email.' });
}));

module.exports = router;
