// Thumbs up / down on summaries and chat answers. Mounted at /api/papers/:id/feedback.
const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { Feedback, ChatMessage } = require('../models');

const router = express.Router({ mergeParams: true });
router.use(auth, requireMember);

const SECTION_KEYS = ['abstract', 'methodology', 'findings', 'limitations', 'conclusion'];

router.get('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });
  const feedback = await Feedback.find({ paper: paper._id, user: req.user._id }).select('kind refId rating -_id').lean();
  res.json({ feedback });
}));

// Body: { kind: 'summary' | 'chat', refId, rating: 'up' | 'down' | null }. null clears the rating.
router.put('/', asyncHandler(async (req, res) => {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) return res.status(404).json({ message: 'Paper not found.' });

  const b = req.body || {};
  const { kind } = b;
  const refId = typeof b.refId === 'string' ? b.refId.trim() : '';
  const rating = b.rating === null ? null : b.rating;

  if (!['summary', 'chat'].includes(kind)) return res.status(400).json({ message: 'Unknown feedback type.' });
  if (rating !== null && !['up', 'down'].includes(rating)) return res.status(400).json({ message: 'Rating must be up or down.' });
  if (kind === 'summary' && !SECTION_KEYS.includes(refId)) return res.status(400).json({ message: 'Unknown summary section.' });
  if (kind === 'chat') {
    if (!mongoose.isValidObjectId(refId)) return res.status(400).json({ message: 'Unknown answer.' });
    const answer = await ChatMessage.exists({ _id: refId, paper: paper._id, user: req.user._id, role: 'assistant' });
    if (!answer) return res.status(404).json({ message: 'Answer not found.' });
  }

  const filter = { user: req.user._id, paper: paper._id, kind, refId };
  if (rating === null) await Feedback.deleteOne(filter);
  else await Feedback.updateOne(filter, { $set: { rating, updatedAt: new Date() } }, { upsert: true });
  res.json({ ok: true, rating });
}));

module.exports = router;
