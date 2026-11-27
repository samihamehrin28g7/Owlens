// Batch 2 AI features for one paper. Mounted at /api/papers/:id/ai.
// Results are cached: a cached result is returned without using an AI extra. refresh: true regenerates it.
const express = require('express');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { LLMError } = require('../services/llm');
const { checkAiQuota } = require('../services/billingService');
const { generateGlossary, reviewDraft } = require('../services/aiExtras');
const { PaperAi } = require('../models');

const router = express.Router({ mergeParams: true });
router.use(auth, requireMember);

// Shows AI provider failures as a readable message (the same pattern as routes/analysis.js).
function aiError(err, res) {
  if (!(err instanceof LLMError)) return false;
  res.status(503).json({ message: err.userMessage });
  return true;
}

async function readyPaper(req, res) {
  const paper = await findOwnedPaper(req.params.id, req.user._id, { withSections: true });
  if (!paper) { res.status(404).json({ message: 'Paper not found.' }); return null; }
  if (paper.status !== 'ready') { res.status(409).json({ message: 'This paper is still being processed. Try again when it is ready.' }); return null; }
  return paper;
}

async function allowance(req, res) {
  const q = await checkAiQuota(req.user._id, 1);
  if (q.allowed) return true;
  res.status(402).json({ message: `You have used all ${q.limit} AI extras on the ${q.planName} plan this month. Upgrade your plan to continue.` });
  return false;
}

// Everything already generated for this paper (no AI cost).
router.get('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const ai = (await PaperAi.findOne({ paper: paper._id }).lean()) || {};
  res.json({ glossary: ai.glossary || [], review: ai.review || null, extraction: ai.extraction || null });
}));

router.post('/glossary', asyncHandler(async (req, res) => {
  const paper = await readyPaper(req, res);
  if (!paper) return;
  const cached = await PaperAi.findOne({ paper: paper._id }).lean();
  if (cached && cached.glossary && cached.glossary.length && !(req.body || {}).refresh) return res.json({ glossary: cached.glossary });
  if (!(await allowance(req, res))) return;
  try {
    const glossary = await generateGlossary(paper, req.user);
    await PaperAi.updateOne({ paper: paper._id }, { $set: { glossary } }, { upsert: true });
    res.json({ glossary });
  } catch (err) { if (aiError(err, res)) return; throw err; }
}));

router.post('/review', asyncHandler(async (req, res) => {
  const paper = await readyPaper(req, res);
  if (!paper) return;
  const cached = await PaperAi.findOne({ paper: paper._id }).lean();
  if (cached && cached.review && !(req.body || {}).refresh) return res.json({ review: cached.review });
  if (!(await allowance(req, res))) return;
  try {
    const review = await reviewDraft(paper, req.user);
    await PaperAi.updateOne({ paper: paper._id }, { $set: { review } }, { upsert: true });
    res.json({ review });
  } catch (err) { if (aiError(err, res)) return; throw err; }
}));

module.exports = router;
