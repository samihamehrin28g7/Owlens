// Literature comparison table: several papers side by side (dataset, method, metric, result).
// Mounted at /api/tables. Each paper's fields are extracted once and cached.
const express = require('express');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { LLMError } = require('../services/llm');
const { checkAiQuota } = require('../services/billingService');
const { extractComparison } = require('../services/aiExtras');
const { PaperAi } = require('../models');

const router = express.Router();
router.use(auth, requireMember);

router.post('/', asyncHandler(async (req, res) => {
  const ids = Array.isArray((req.body || {}).paperIds)
    ? [...new Set(req.body.paperIds.filter((x) => typeof x === 'string'))]
    : [];
  if (ids.length < 2 || ids.length > 5) return res.status(400).json({ message: 'Choose between 2 and 5 papers.' });

  const papers = await Promise.all(ids.map((id) => findOwnedPaper(id, req.user._id, { withSections: true })));
  if (papers.some((p) => !p)) return res.status(404).json({ message: 'One of those papers was not found.' });
  if (papers.some((p) => p.status !== 'ready')) return res.status(409).json({ message: 'All papers must finish processing first.' });

  const cached = await PaperAi.find({ paper: { $in: papers.map((p) => p._id) } }).lean();
  const known = (p) => {
    const c = cached.find((x) => String(x.paper) === String(p._id));
    return c && c.extraction ? c.extraction : null;
  };
  const missing = papers.filter((p) => !known(p));

  if (missing.length) {
    const q = await checkAiQuota(req.user._id, missing.length);
    if (!q.allowed) return res.status(402).json({ message: `This table needs ${missing.length} AI extra${missing.length === 1 ? '' : 's'}, and you have ${Math.max(0, q.limit - q.used)} left on the ${q.planName} plan this month.` });
  }

  const fresh = new Map();
  try {
    for (const p of missing) {
      const extraction = await extractComparison(p, req.user);
      await PaperAi.updateOne({ paper: p._id }, { $set: { extraction } }, { upsert: true });
      fresh.set(String(p._id), extraction);
    }
  } catch (err) {
    if (err instanceof LLMError) return res.status(503).json({ message: err.userMessage });
    throw err;
  }

  res.json({
    generated: missing.length,
    rows: papers.map((p) => {
      const f = fresh.get(String(p._id)) || known(p);
      return { id: p._id, title: p.title, dataset: f.dataset, method: f.method, metric: f.metric, result: f.result };
    }),
  });
}));

module.exports = router;
