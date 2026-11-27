// One-time login codes. The code is sent by email after the password is verified,
// and the user is logged in only after the code is entered correctly.
const crypto = require('crypto');
const { JWT_SECRET, isProd, SMTP } = require('../config/env');

const OTP_TTL_MS = 10 * 60 * 1000; // the code expires 10 minutes after it is sent
const OTP_MAX_ATTEMPTS = 5;        // wrong guesses allowed per code before it is discarded

function generateCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

// Stored as an HMAC keyed with the server secret, so a database leak does not reveal codes.
function hashCode(userId, code) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`${userId}:${code}`).digest('hex');
}

function sameHash(a, b) {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

async function sendLoginCode({ to, name, code }) {
  if (!SMTP.host) {
    if (isProd) throw new Error('SMTP_HOST is not set, so login codes cannot be emailed.');
    // Development only: no mail server configured, so print the code in the server console.
    console.log(`[otp] SMTP_HOST is not set. Login code for ${to}: ${code}`);
    return;
  }
  const nodemailer = require('nodemailer'); // loaded only when email is configured
  const transport = nodemailer.createTransport({
    host: SMTP.host,
    port: SMTP.port,
    secure: SMTP.port === 465,
    auth: SMTP.user ? { user: SMTP.user, pass: SMTP.pass } : undefined,
  });
  await transport.sendMail({
    from: SMTP.from,
    to,
    subject: 'Your Owlens login code',
    text:
      `Hi ${name},\n\n` +
      `Your Owlens login code is: ${code}\n\n` +
      `It expires in 10 minutes. If you did not try to log in, you can ignore this email and change your password.`,
  });
}

module.exports = { OTP_TTL_MS, OTP_MAX_ATTEMPTS, generateCode, hashCode, sameHash, sendLoginCode };
