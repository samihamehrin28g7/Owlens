// Citation formatter: matches each reference to a DOI through CrossRef, then formats it in APA, IEEE or Harvard.
// Mounted at /api/papers/:id/references. Matching is cached per paper; formatting is always from the cache.
const express = require('express');
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { matchReferences, ScholarlyError } = require('../services/scholarly');
const { formatEntries, STYLES } = require('../services/citationStyles');
const { PaperAi } = require('../models');

const router = express.Router({ mergeParams: true });
router.use(auth, requireMember);

const MAX_REFS = 60;
const matchLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { message: 'You have run reference matching many times this hour. Please try again later.' } });

router.get('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const style = STYLES.includes(req.query.style) ? req.query.style : 'apa';
  const ai = await PaperAi.findOne({ paper: paper._id }).lean();
  const matches = ai && ai.citationMatches ? ai.citationMatches : null;
  const entries = formatEntries((paper.references || []).slice(0, MAX_REFS), matches, style);
  res.json({
    style,
    checked: !!matches,
    matchedCount: entries.filter((x) => x.status === 'matched').length,
    total: (paper.references || []).length,
    truncated: (paper.references || []).length > MAX_REFS,
    entries,
  });
}));

router.post('/match', matchLimit, asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  if (paper.status !== 'ready') return res.status(409).json({ message: 'Finish processing the paper first.' });
  const refs = (paper.references || []).slice(0, MAX_REFS);
  if (!refs.length) return res.status(409).json({ message: 'No reference list was found for this paper.' });

  const ai = await PaperAi.findOne({ paper: paper._id }).lean();
  if (ai && ai.citationMatches && !(req.body || {}).refresh) {
    return res.json({ checked: true, matchedCount: ai.citationMatches.filter((m) => m.status === 'matched').length });
  }
  try {
    const matches = await matchReferences(refs.map((r) => ({ index: r.index, raw: r.raw })));
    await PaperAi.updateOne({ paper: paper._id }, { $set: { citationMatches: matches } }, { upsert: true });
    res.json({ checked: true, matchedCount: matches.filter((m) => m.status === 'matched').length });
  } catch (err) {
    if (err instanceof ScholarlyError) return res.status(503).json({ message: err.userMessage });
    throw err;
  }
}));

module.exports = router;
