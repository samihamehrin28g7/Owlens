// Read-only share links. Owner routes need a login; the public view needs only the token.
// The token is random, sent once in the link's #fragment (never sent to the server by the page),
// and only its hash is stored.
const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { reportModel } = require('../services/report');
const { Paper, Summary, ResearchGap, Citation, SharedLink } = require('../models');

const SECTION_LABELS = { abstract: 'Abstract', methodology: 'Methodology', findings: 'Findings', limitations: 'Limitations', conclusion: 'Conclusion' };
const EXPIRY_DAYS = [1, 7, 30];
const NOTICE = 'Shared from Owlens. The text is AI-generated and may contain errors. Check it against the paper before relying on it.';

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

// ----- Owner: create a link for one paper (POST) and list the paper's links (GET) -----
const forPaper = express.Router({ mergeParams: true });
forPaper.use(auth, requireMember);

forPaper.post('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  if (paper.status !== 'ready') return res.status(409).json({ message: 'Finish processing the paper before sharing it.' });

  const b = req.body || {};
  const days = EXPIRY_DAYS.includes(Number(b.days)) ? Number(b.days) : 7; // default: 7 days
  let kind;
  let section = '';
  if (b.kind === 'report') kind = 'report';
  else if (b.kind === 'summary' && Object.prototype.hasOwnProperty.call(SECTION_LABELS, b.section)) { kind = 'summary'; section = b.section; }
  else return res.status(400).json({ message: 'Choose the whole report or one summary section to share.' });

  const token = crypto.randomBytes(24).toString('base64url');
  const link = await SharedLink.create({
    owner: req.user._id, paper: paper._id, kind, section,
    tokenHash: hash(token), expiresAt: new Date(Date.now() + days * 864e5),
  });
  res.status(201).json({ id: link._id, hash: '#/shared/' + token, expiresAt: link.expiresAt, kind, section });
}));

forPaper.get('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const now = new Date();
  const links = await SharedLink.find({ owner: req.user._id, paper: paper._id }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({
    shares: links.map((l) => ({
      id: l._id, kind: l.kind, section: l.section, createdAt: l.createdAt, expiresAt: l.expiresAt, revokedAt: l.revokedAt,
      active: !l.revokedAt && l.expiresAt > now,
    })),
  });
}));

// ----- Owner: revoke a link (the row is kept, with revokedAt set) -----
const manage = express.Router();
manage.use(auth, requireMember);

manage.delete('/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Link not found.' });
  const link = await SharedLink.findOne({ _id: req.params.id, owner: req.user._id });
  if (!link) return res.status(404).json({ message: 'Link not found.' });
  if (!link.revokedAt) { link.revokedAt = new Date(); await link.save(); }
  res.json({ revoked: true });
}));

// ----- Public: read a shared link (no login). Rate limited. -----
const publicView = express.Router();
publicView.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests. Please wait a few minutes.' } }));

publicView.get('/:token', asyncHandler(async (req, res) => {
  const token = req.params.token;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return res.status(404).json({ message: 'This link is not available.' });
  res.setHeader('Cache-Control', 'no-store');

  const link = await SharedLink.findOne({ tokenHash: hash(token), revokedAt: null, expiresAt: { $gt: new Date() } }).lean();
  if (!link) return res.status(404).json({ message: 'This link is no longer available. It may have expired or been revoked.' });

  const paper = await Paper.findById(link.paper);
  if (!paper || paper.status !== 'ready') return res.status(404).json({ message: 'This link is no longer available.' });

  const [summaries, gaps, citations] = await Promise.all([
    Summary.find({ paper: paper._id }).lean(),
    ResearchGap.find({ paper: paper._id }).sort({ _id: 1 }).lean(),
    Citation.find({ paper: paper._id }).lean(),
  ]);

  // Only the owner's email and the PDF are never included. Only the text the owner chose is shared.
  if (link.kind === 'summary') {
    const s = summaries.find((x) => x.sectionType === link.section);
    return res.json({
      kind: 'summary', title: paper.title, section: SECTION_LABELS[link.section], body: s ? s.content : 'Not stated in the paper',
      expiresAt: link.expiresAt, notice: NOTICE,
    });
  }
  res.json({
    kind: 'report', title: paper.title, report: reportModel({ paper, summaries, gaps, citations }),
    expiresAt: link.expiresAt, notice: NOTICE,
  });
}));

module.exports = { forPaper, manage, publicView };
