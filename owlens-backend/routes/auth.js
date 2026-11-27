const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { JWT_SECRET, JWT_EXPIRES_IN } = require('../config/env');
const { User } = require('../models');
const auth = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const otp = require('../services/otp');

const router = express.Router();
const BCRYPT_COST = 12;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A real bcrypt hash of a random string. Compared against when the email is unknown so that
// "no such user" and "wrong password" take about the same time (prevents account enumeration).
const DUMMY_HASH = bcrypt.hashSync(require('crypto').randomBytes(16).toString('hex'), BCRYPT_COST);

// FR-02: repeated failures cause a temporary delay. Successful logins are not counted.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many failed attempts. Please wait 15 minutes and try again.' },
});
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many sign-ups from this network. Please try again later.' },
});

// Creates a one-time code for this user, stores only its hash, and emails it. Throws if the email cannot be sent.
async function issueLoginCode(user) {
  const code = otp.generateCode();
  await User.updateOne(
    { _id: user._id },
    { $set: { loginOtpHash: otp.hashCode(user._id, code), loginOtpExpiresAt: new Date(Date.now() + otp.OTP_TTL_MS), loginOtpAttempts: 0 } }
  );
  await otp.sendLoginCode({ to: user.email, name: user.name, code });
}
const clearLoginCode = (userId) => User.updateOne({ _id: userId }, { $unset: { loginOtpHash: 1, loginOtpExpiresAt: 1, loginOtpAttempts: 1 } });

// Resending a code: limited per IP, and at most one new code per minute per account.
const resendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please wait a few minutes and try again.' },
});
const RESEND_COOLDOWN_MS = 60 * 1000;

const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, status: u.status });
const signToken = (u) => jwt.sign({ sub: String(u._id) }, JWT_SECRET, { algorithm: 'HS256', expiresIn: JWT_EXPIRES_IN });

// FR-01
router.post('/signup', signupLimiter, asyncHandler(async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!name || name.length > 100) return res.status(400).json({ message: 'Please enter your name (up to 100 characters).' });
  if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ message: 'Enter a complete email address, like name@gmail.com.' });
  if (password.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters.' });
  if (password.length > 72) return res.status(400).json({ message: 'Password must be 72 characters or fewer.' }); // bcrypt ignores bytes past 72

  if (await User.exists({ email })) return res.status(409).json({ message: 'Could not create this account. Try logging in, or use a different email.' });

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  let user;
  try {
    // role and status are never taken from the request body
    user = await User.create({ name, email, passwordHash, role: 'user', status: 'active' });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Could not create this account. Try logging in, or use a different email.' });
    throw err;
  }

  // No token yet: the new account must confirm the emailed code first (same as login).
  try {
    await issueLoginCode(user);
  } catch (err) {
    console.error('[otp] could not send signup code:', err.message);
    await User.deleteOne({ _id: user._id }).catch(() => {}); // so the person can try signing up again
    return res.status(503).json({ message: 'We could not send your verification code. Please try again in a moment.' });
  }
  res.status(201).json({ otpRequired: true, email: user.email });
}));

// FR-02
router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const GENERIC = { message: 'Invalid email or password.' };

  if (!email || !password) return res.status(401).json(GENERIC);

  const user = await User.findOne({ email }).select('+passwordHash');
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) return res.status(401).json(GENERIC);

  // Checked only after the password is verified, so suspension status is not leaked to strangers.
  if (user.status === 'suspended') {
    return res.status(403).json({ message: 'This account is suspended. Contact support.' });
  }

  // Password is correct, so send a one-time code. No token is issued until the code is entered.
  try {
    await issueLoginCode(user);
  } catch (err) {
    console.error('[otp] could not send login code:', err.message);
    await clearLoginCode(user._id);
    return res.status(503).json({ message: 'We could not send your login code. Please try again in a moment.' });
  }

  res.json({ otpRequired: true, email: user.email });
}));

// Second step of login: the 6-digit code from the email. Only this issues a token.
router.post('/verify-otp', loginLimiter, asyncHandler(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const code = typeof req.body.code === 'string' ? req.body.code.replace(/\s/g, '') : '';
  const INVALID = { message: 'That code is not correct. Check the code and try again.' };

  if (!email || !/^\d{6}$/.test(code)) { console.log(`[otp] verify rejected: email or code format invalid (code has ${code.length} digits)`); return res.status(401).json(INVALID); }

  const user = await User.findOne({ email }).select('+loginOtpHash +loginOtpExpiresAt +loginOtpAttempts');
  if (!user || !user.loginOtpHash) { console.log(`[otp] verify rejected: no pending code for ${email}`); return res.status(401).json(INVALID); }
  if (user.status === 'suspended') {
    return res.status(403).json({ message: 'This account is suspended. Contact support.' });
  }
  if (!user.loginOtpExpiresAt || user.loginOtpExpiresAt.getTime() < Date.now()) {
    await clearLoginCode(user._id);
    return res.status(401).json({ message: 'This code has expired. Log in again to get a new one.' });
  }
  if ((user.loginOtpAttempts || 0) >= otp.OTP_MAX_ATTEMPTS) {
    await clearLoginCode(user._id);
    return res.status(401).json({ message: 'Too many wrong codes. Log in again to get a new one.' });
  }

  if (!otp.sameHash(otp.hashCode(user._id, code), user.loginOtpHash)) {
    console.log(`[otp] verify rejected: wrong code for ${email} (attempt ${(user.loginOtpAttempts || 0) + 1} of ${otp.OTP_MAX_ATTEMPTS})`);
    await User.updateOne({ _id: user._id }, { $inc: { loginOtpAttempts: 1 } });
    return res.status(401).json(INVALID);
  }

  await clearLoginCode(user._id); // a code works once
  res.json({ token: signToken(user), user: publicUser(user) });
}));

// Sends a fresh code to an account that is waiting for one. Needs only the email, but only works for
// accounts with a pending code, and the reply is the same whether or not the account exists.
router.post('/resend-otp', resendLimiter, asyncHandler(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const DONE = { ok: true, message: 'If a code is waiting for this email, a new one has been sent.' };
  if (!email) return res.json(DONE);

  const user = await User.findOne({ email }).select('+loginOtpHash +loginOtpExpiresAt');
  if (!user || !user.loginOtpHash || user.status === 'suspended') return res.json(DONE);

  // The previous code was issued at (expiry - 10 minutes); do not send another within a minute of it.
  const sentAt = user.loginOtpExpiresAt.getTime() - otp.OTP_TTL_MS;
  if (Date.now() - sentAt < RESEND_COOLDOWN_MS) {
    return res.status(429).json({ message: 'Please wait a minute before asking for a new code.' });
  }

  try {
    await issueLoginCode(user);
  } catch (err) {
    console.error('[otp] could not resend code:', err.message);
    return res.status(503).json({ message: 'We could not send a new code. Please try again in a moment.' });
  }
  res.json(DONE);
}));

// Returns the flat user object (the frontend merges it straight into its state).
router.get('/me', auth, (req, res) => res.json(publicUser(req.user)));

module.exports = router;
