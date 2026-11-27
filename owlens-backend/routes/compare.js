// Version comparison: compares the text of two finished papers the user owns. Mounted at /api/compare.
const express = require('express');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { splitSentences, diffSentences, groupChanges } = require('../services/compare');
const { tidyForWriting } = require('../services/writingStyle');
const { explainChanges } = require('../services/compareExplain');
const { track } = require('../services/usageTracker');
const { checkAiQuota } = require('../services/billingService');

const router = express.Router();
router.use(auth, requireMember);

const MAX_SENTENCES = 1500; // keeps the comparison fast and memory use small

router.post('/', asyncHandler(async (req, res) => {
  const b = req.body || {};
  if (typeof b.a !== 'string' || typeof b.b !== 'string') return res.status(400).json({ message: 'Choose two papers to compare.' });
  if (b.a === b.b) return res.status(400).json({ message: 'Choose two different papers.' });

  const papers = await Promise.all([b.a, b.b].map((id) => findOwnedPaper(id, req.user._id, { withSections: true })));
  if (papers.some((p) => !p)) return res.status(404).json({ message: 'One of those papers was not found.' });
  if (papers.some((p) => p.status !== 'ready')) return res.status(409).json({ message: 'Both papers must finish processing first.' });

  // Clean the PDF text first (split words, citation markers), so the same sentence matches in both versions.
  const sentences = papers.map((p) => splitSentences(tidyForWriting((p.sections || []).map((s) => s.content).join('\n'))));
  if (sentences.some((s) => s.length === 0)) return res.status(409).json({ message: 'One of these papers has no readable text.' });
  if (sentences.some((s) => s.length > MAX_SENTENCES)) return res.status(413).json({ message: 'These papers are too long to compare in one go.' });

  const { ops, stats } = diffSentences(sentences[0], sentences[1]);
  // Plain-English explanation: an AI call, so it counts toward the plan's AI allowance.
  let explanation = null;
  let explanationError = '';
  if (b.explain === true) {
    const q = await checkAiQuota(req.user._id, 1);
    if (!q.allowed) {
      explanationError = `You have used all ${q.limit} AI extras on the ${q.planName} plan this month.`;
    } else {
      try {
        const grouped = groupChanges(ops);
        explanation = await track({ user: req.user._id, paper: papers[0]._id, action: 'compare' }, () => explainChanges(grouped));
      } catch (err) {
        console.error('[compare] explanation failed:', err.message);
        // Say why when the AI service gave a reason (busy, timed out, ...); otherwise use the general message.
        explanationError = err && err.userMessage && err.code !== 'bad_response'
          ? `${err.userMessage} The exact changes are shown below.`
          : 'The plain-English explanation could not be written this time. The exact changes are shown below.';
      }
    }
  }

  res.json({
    explanation,
    explanationError,
    titles: papers.map((p) => p.title),
    stats,
    segments: groupChanges(ops).map((seg) =>
      seg.type === 'same'
        ? { type: 'same', count: seg.texts.length }
        : {
          type: 'change',
          removed: seg.removed.map((t) => t.slice(0, 1500)),
          added: seg.added.map((t) => t.slice(0, 1500)),
          rewrites: seg.rewrites.map((r) => r.map((w) => ({ t: w.t, text: w.text.slice(0, 1500) }))),
        }
    ),
    ops: ops.map((o) => ({ type: o.type, text: o.text.slice(0, 500) })),
  });
}));

module.exports = router;
