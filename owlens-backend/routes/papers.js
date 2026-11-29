const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { put, del } = require('@vercel/blob');
const { UPLOAD_DIR, MAX_PDF_BYTES } = require('../config/env');
const { Paper, UsageLog } = require('../models');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper, deletePaperCascade } = require('../services/paperService');
const { processPaper } = require('../services/paperProcessor');
const { locatePassage } = require('../services/locate');

const router = express.Router();
router.use(auth, requireMember); // NFR-S2: every route below needs a valid login

class UploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.expose = true; // safe to show to the user
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => fs.mkdir(UPLOAD_DIR, { recursive: true }).then(() => cb(null, UPLOAD_DIR), cb),
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.pdf`), // never trust the client's file name on disk
  }),
  limits: { fileSize: MAX_PDF_BYTES, files: 1 }, // 20 MB (FR-03)
  fileFilter: (req, file, cb) => {
    // Cheap first gate. The real check is the content check after upload.
    if (path.extname(file.originalname).toLowerCase() !== '.pdf') return cb(new UploadError('Only PDF files are accepted.'));
    cb(null, true);
  },
});

// Content check: a PDF starts with "%PDF-" (the spec allows a little junk before it, within the first 1 KB).
async function looksLikePdf(filePath) {
  const fh = await fs.open(filePath, 'r');
  try {
    const { bytesRead, buffer } = await fh.read(Buffer.alloc(1024), 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes('%PDF-');
  } finally {
    await fh.close();
  }
}

const summary = (p) => ({
  id: p._id,
  title: p.title,
  originalFileName: p.originalFileName,
  status: p.status,
  failureReason: p.failureReason,
  fileSizeBytes: p.fileSizeBytes,
  pageCount: p.pageCount,
  referenceCount: p.referenceCount,
  uploadedAt: p.uploadedAt,
  progress: p.status === 'processing' ? p.progress : undefined,
  tags: p.tags || [],
});

// FR-03: upload. Responds 202 immediately; extraction runs in the background (status: processing -> ready | failed).
router.post(
  '/',
  (req, res, next) => upload.single('file')(req, res, next),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new UploadError('Choose a PDF file to upload.');

    if (!(await looksLikePdf(file.path))) {
      await fs.unlink(file.path).catch(() => { });
      throw new UploadError('This file is not a valid PDF.');
    }

    // FR-13: the plan's monthly paper limit (set by the administrator)
    const { checkPaperQuota } = require('../services/billingService');
    const quota = await checkPaperQuota(req.user._id);
    if (!quota.allowed) {
      await fs.unlink(file.path).catch(() => { });
      throw new UploadError(`You have used all ${quota.limit} papers on the ${quota.planName} plan this month. Upgrade your plan to upload more.`, 402);
    }

    // Permanent copy in Vercel Blob (survives redeploys and serverless restarts)
    const blob = await put(
      `papers/${req.user._id}/${crypto.randomUUID()}.pdf`,
      await fs.readFile(file.path),
      { access: 'public', contentType: 'application/pdf' }
    );

    let paper;
    try {
      paper = await Paper.create({
        user: req.user._id,
        title: path.basename(file.originalname, path.extname(file.originalname)).slice(0, 300) || 'Untitled paper',
        originalFileName: file.originalname.slice(0, 300),
        filePath: file.path, // temporary working copy, used only during extraction
        pdfUrl: blob.url,    // permanent copy
        fileSizeBytes: file.size,
        status: 'processing',
      });
    } catch (err) {
      await fs.unlink(file.path).catch(() => { });
      await del(blob.url).catch(() => { });
      throw err;
    }

    UsageLog.create({ user: req.user._id, paper: paper._id, action: 'upload' }).catch((e) => console.error('[usage]', e.message));

    res.status(202).json({ paper: summary(paper) });
    setImmediate(() => processPaper(paper._id).catch((e) => console.error('[processPaper]', e)));
  })
);

// FR-09: list the user's own papers (newest first)
router.get('/', asyncHandler(async (req, res) => {
  const papers = await Paper.find({ user: req.user._id })
    .sort({ uploadedAt: -1 })
    .select('title originalFileName status failureReason fileSizeBytes pageCount referenceCount uploadedAt progress tags');
  res.json({ papers: papers.map(summary) });
}));

// FR-09: reopen one paper, including its sections and reference list
router.get('/:id', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id, { withSections: true });
  if (!paper) return res.status(404).json({ message: 'Paper not found.' }); // 404, not 403: do not reveal other users' ids
  res.json({
    paper: {
      ...summary(paper),
      wordCount: paper.wordCount,
      sections: paper.sections,
      references: paper.references,
    },
  });
}));

// FR-05 / FR-06 / FR-11: "View in paper". Finds the page and surrounding text for a passage.
router.post('/:id/locate', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id, { withText: true });
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const text = typeof req.body.text === 'string' ? req.body.text.slice(0, 600) : '';
  const page = Number.isInteger(req.body.page) ? req.body.page : null;
  res.json(locatePassage(paper, text, page));
}));

// Serves the original PDF (only to its owner) so "View in paper" can open it at a page.
// Redirects to the permanent Blob copy; falls back to the local file for papers uploaded before this change.
router.get('/:id/file', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  if (paper.pdfUrl) return res.redirect(302, paper.pdfUrl); // the #page=7 part is kept by the browser
  try { await fs.access(paper.filePath); } catch (e) { return res.status(404).json({ message: 'The original PDF file is no longer on the server.' }); }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline');
  res.sendFile(path.resolve(paper.filePath));
}));

// FR-03 exception flow: retry a failed extraction
router.post('/:id/retry', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  if (paper.status !== 'failed') return res.status(409).json({ message: 'Only failed papers can be retried.' });
  if (!paper.pdfUrl) {
    try { await fs.access(paper.filePath); } catch (e) { return res.status(409).json({ message: 'The original PDF is missing, so this paper cannot be retried. Delete it and upload the PDF again.' }); }
  }
  await Paper.updateOne({ _id: paper._id }, { $set: { status: 'processing', uploadedAt: new Date(), progress: { percent: 5, step: 'Uploading' } }, $unset: { failureReason: '' } });
  res.status(202).json({ ok: true });
  setImmediate(() => processPaper(paper._id).catch((e) => console.error('[processPaper]', e)));
}));

// Collections and tags: set the paper's tags (lower-case, up to 10 per paper, 30 characters each)
router.patch('/:id/tags', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const raw = req.body && req.body.tags;
  if (!Array.isArray(raw) || raw.length > 20) return res.status(400).json({ message: 'Tags must be a list of up to 20 items.' });
  const tags = [...new Set(raw
    .filter((t) => typeof t === 'string')
    .map((t) => t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30))
    .filter(Boolean))].slice(0, 10);
  await Paper.updateOne({ _id: paper._id }, { $set: { tags } });
  res.json({ tags });
}));

// FR-09: delete the paper, its file and every related record
router.delete('/:id', asyncHandler(async (req, res) => {
  const result = await deletePaperCascade(req.params.id, req.user._id);
  if (!result.deleted) return res.status(404).json({ message: 'Paper not found.' });
  res.json({ deleted: true });
}));

// FR-04 to FR-08, FR-11: analysis and chat endpoints (see routes/analysis.js)
router.use(require('./analysis'));

router.UploadError = UploadError;
module.exports = router;