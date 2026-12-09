
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const isProd = process.env.NODE_ENV === 'production';

function fail(msg) {
  console.error(`\n[config] ${msg}\n`);
  process.exit(1);
}

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) fail('MONGO_URI is not set. Copy .env.example to .env and paste your MongoDB Atlas connection string.');

if (isProd && /(^|@|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0)([:/]|$)/i.test(MONGO_URI)) {
  fail('MONGO_URI points at a local database. Use a hosted MongoDB (Atlas) in production.');
}

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  fail('JWT_SECRET must be set to a random string of at least 32 characters.\n' +
       "Generate one: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"");
}

// Use temporary storage on Vercel and persistent local storage in development.
const UPLOAD_DIR = path.resolve(
  process.env.UPLOAD_DIR ||
  (process.env.VERCEL
    ? '/tmp/owlens-uploads'
    : path.join(__dirname, '..', 'uploads'))
);

module.exports = {
  isProd,
  PORT: Number(process.env.PORT) || 5000,
  MONGO_URI,
  JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '24h', // NFR-S1
  UPLOAD_DIR,

  // Email for the login code (services/otp.js).
  // Leave SMTP_HOST empty in development to print codes to the console.
  SMTP: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USER || '',
  },

  CORS_ORIGINS: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  MAX_PDF_BYTES: 20 * 1024 * 1024, // FR-03, SRS 2.5
  FRONTEND_DIR: path.resolve(__dirname, '..', '..', 'owlens-frontend'),
};
