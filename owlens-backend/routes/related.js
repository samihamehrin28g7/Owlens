// Related papers for one paper (OpenAlex, falling back to Semantic Scholar). Mounted at /api/papers/:id/related.
const express = require('express');
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { relatedPapers, ScholarlyError } = require('../services/scholarly');
const { PaperAi } = require('../models');

const router = express.Router({ mergeParams: true });
router.use(auth, requireMember);

// Only new searches are limited; saved results are free to view.
const searchLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { message: 'You have searched for related papers many times this hour. Please try again later.' } });

router.get('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const ai = await PaperAi.findOne({ paper: paper._id }).lean();
  const r = ai && ai.related;
  res.json({ related: r ? r.items : null, source: r ? r.source : '', fetchedAt: r ? r.fetchedAt : null });
}));

router.post('/', searchLimit, asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  if (paper.status !== 'ready') return res.status(409).json({ message: 'Finish processing the paper first.' });
  const ai = await PaperAi.findOne({ paper: paper._id }).lean();
  if (ai && ai.related && !(req.body || {}).refresh) return res.json({ related: ai.related.items, source: ai.related.source, fetchedAt: ai.related.fetchedAt });
  try {
    const found = await relatedPapers(paper.title);
    await PaperAi.updateOne({ paper: paper._id }, { $set: { related: found } }, { upsert: true });
    res.json({ related: found.items, source: found.source, fetchedAt: found.fetchedAt });
  } catch (err) {
    if (err instanceof ScholarlyError) return res.status(503).json({ message: err.userMessage });
    throw err;
  }
}));

module.exports = router;
