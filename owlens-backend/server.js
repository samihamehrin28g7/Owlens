const config = require('./config/env'); // loads .env and validates required settings first
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('./config/db');
const { failStaleJobs } = require('./services/paperProcessor');

const app = express();

// True when running as a Vercel serverless function (Vercel sets VERCEL=1 automatically).
const IS_VERCEL = process.env.VERCEL === '1';

// Behind a hosting proxy (Vercel, Render, Railway, Heroku...) the real client IP is in X-Forwarded-For.
// Only trust it in production, otherwise clients could spoof their IP and dodge the rate limits.
if (config.isProd) app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], // Manrope font CSS; inline style attributes
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'], // background photos
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProd ? [] : null, // would break plain-http development
      },
    },
  })
);

// The frontend is served by this same server, so CORS is only needed if you host it elsewhere.
if (config.CORS_ORIGINS.length) app.use(cors({ origin: config.CORS_ORIGINS }));

// ---------------------------------------------------------------------------
// Serverless support: connect to MongoDB lazily and reuse the connection.
// On a normal server, start() below connects once at boot. On Vercel start() never runs,
// so every /api request makes sure the database is connected first (cached between requests).
// ---------------------------------------------------------------------------
let dbReady = null;
let sweptOnce = false;

function ensureDB() {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!dbReady) {
    dbReady = connectDB(config.MONGO_URI).catch((err) => {
      dbReady = null; // allow a retry on the next request
      throw err;
    });
  }
  return dbReady;
}

if (IS_VERCEL) {
  app.use('/api', async (req, res, next) => {
    try {
      await ensureDB();
      if (!sweptOnce) {
        sweptOnce = true;
        failStaleJobs().catch((e) => console.error('[sweep]', e.message));
      }
      next();
    } catch (err) {
      console.error('[db] connection failed:', err.message);
      res.status(503).json({ message: 'Service temporarily unavailable. Please try again.' });
    }
  });
}

// Stripe webhook: needs the raw body (signature check), so it is registered before express.json and before the rate limiter.
app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), require('./routes/stripeWebhook'));

app.use(express.json({ limit: '300kb' })); // 300 kB: admin site-content edits can be a few pages long

app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests. Please slow down.' } }));

app.get('/api/health', (req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/content', require('./routes/content'));   // public About / Terms / Privacy / Contact / FAQ
app.use('/api/contact', require('./routes/contact'));   // public Contact form
app.use('/api/profile', require('./routes/profile'));   // profile, usage history, delete account
// Feedback and export are mounted before /api/papers so they are reached first (they check ownership themselves)
app.use('/api/papers/:id/feedback', require('./routes/feedback'));
app.use('/api/papers/:id/shares', require('./routes/shares').forPaper);
app.use('/api/shares', require('./routes/shares').manage);
app.use('/api/shared', require('./routes/shares').publicView);
app.use('/api/compare', require('./routes/compare'));
app.use('/api/papers/:id/ai', require('./routes/ai'));
app.use('/api/papers/:id/related', require('./routes/related'));
app.use('/api/papers/:id/references', require('./routes/references'));
app.use('/api/tables', require('./routes/tables'));
app.use('/api/papers/:id/export', require('./routes/export'));
app.use('/api/papers', require('./routes/papers'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/billing')); // /plans, /billing/*
app.use('/api', (req, res) => res.status(404).json({ message: 'Not found.' }));

// Frontend (static files; the app uses #/hash routes, so no catch-all route is needed)
if (!fs.existsSync(path.join(config.FRONTEND_DIR, 'index.html'))) {
  console.warn(`[server] frontend not found at ${config.FRONTEND_DIR} - only the API will be served`);
}
app.use(express.static(config.FRONTEND_DIR));

// Central error handler: never leak internals to the browser.
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({
      message: tooBig ? 'This file is over 20 MB. Choose a smaller PDF.' : 'Upload failed. Choose a single PDF file.',
    });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid request body.' });
  if (err.expose && err.status && err.status < 500) return res.status(err.status).json({ message: err.message });
  console.error('[error]', req.method, req.originalUrl, err);
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
});

// Normal server start (local development, Render, Railway...). Not used on Vercel.
async function start() {
  await connectDB(config.MONGO_URI);
  fs.mkdirSync(config.UPLOAD_DIR, { recursive: true });
  await failStaleJobs();
  // Also sweep every 5 minutes, so a job that dies mid-run is not stuck until the next restart.
  setInterval(() => failStaleJobs().catch((e) => console.error('[sweep]', e.message)), 5 * 60 * 1000).unref();

  const server = app.listen(config.PORT, () => console.log(`Owlens listening on port ${config.PORT} (${config.isProd ? 'production' : 'development'})`));

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDB().catch(() => { });
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module && !IS_VERCEL) {
  start().catch((err) => {
    console.error('Failed to start:', err.message);
    process.exit(1);
  });
}

// On Vercel the platform imports this file and calls the exported app for each request.
if (IS_VERCEL) {
  try {
    // /tmp is the only writable folder on Vercel (files there are temporary).
    fs.mkdirSync(config.UPLOAD_DIR, { recursive: true });
  } catch (e) {
    console.warn('[server] could not create UPLOAD_DIR:', e.message);
  }
}

module.exports = app;