// FR-04 to FR-08, FR-11 and FR-07 endpoints. Mounted from routes/papers.js, which already
// requires a login and checks that the paper belongs to the user.
const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { Summary, ResearchGap, Citation, AccuracyScore, ExtractedElement, ChatMessage, Feedback } = require('../models');
const { LLMError } = require('../services/llm');
const { AnalysisError, loadReadyPaper, ensure } = require('../services/analysisCore');
const { produceSummaries } = require('../services/summaries');
const { produceGaps } = require('../services/gaps');
const { produceCitations, supportPercent } = require('../services/citations');
const { produceAccuracy } = require('../services/accuracy');
const { produceElements } = require('../services/elements');
const { answerQuestion } = require('../services/chat');
const { start, jobState, refreshLegacyCitations } = require('../services/analysisRunner');
const { track: trackUsage } = require('../services/usageTracker');
const { checkChatQuota } = require('../services/billingService');

const router = express.Router();

// Turns AI provider failures into a message the user can read and retry.
function withAiErrors(err, res) {
  if (err instanceof LLMError) {
    res.status(503).json({ message: err.userMessage });
    return true;
  }
  return false;
}

// Returns what is stored so far plus the real state of the analysis job. It never blocks on the AI:
// the browser starts the job with POST /:id/analysis/run and polls this endpoint for progress.
router.get(
  '/:id/analysis',
  asyncHandler(async (req, res) => {
    const paper = await loadReadyPaper(req.params.id, req.user._id);
    const [summaries, gaps, citations, accuracy, elements, chat] = await Promise.all([
      Summary.find({ paper: paper._id }).lean(),
      ResearchGap.find({ paper: paper._id }).sort({ _id: 1 }).lean(),
      Citation.find({ paper: paper._id }).sort({ _id: 1 }).lean(),
      AccuracyScore.find({ paper: paper._id }).lean(),
      ExtractedElement.find({ paper: paper._id }).sort({ pageNumber: 1, _id: 1 }).lean(),
      ChatMessage.find({ paper: paper._id, user: req.user._id }).sort({ timestamp: 1 }).limit(100).lean(),
    ]);
    const feedback = await Feedback.find({ paper: paper._id, user: req.user._id }).select('kind refId rating -_id').lean();
    refreshLegacyCitations(paper, citations); // starts a background re-check only for old citation rows
    res.json({
      job: jobState(paper),
      summaries,
      gaps,
      citations,
      accuracy,
      elements,
      chat,
      citationSupport: supportPercent(citations),
      feedback,
      // What the section splitter found, so users can tell a missing section from a missing extraction
      sectionsFound: (paper.sections || []).map((s) => ({ key: s.key, title: s.title, wordCount: s.wordCount })),
    });
  })
);

// Starts (or resumes) the analysis in the background. Parts already stored are skipped; failed parts are retried.
router.post(
  '/:id/analysis/run',
  asyncHandler(async (req, res) => {
    const paper = await loadReadyPaper(req.params.id, req.user._id);
    if (jobState(paper).status !== 'done') start(paper._id);
    res.status(202).json({ started: true });
  })
);

// FR-07: ask a question about the paper.
router.post(
  '/:id/chat',
  asyncHandler(async (req, res) => {
    const question = typeof req.body.question === 'string' ? req.body.question.trim() : '';
    if (!question) throw new AnalysisError(400, 'Type a question first.');
    if (question.length > 1000) throw new AnalysisError(400, 'Keep your question under 1000 characters.');

    try {
      const paper = await loadReadyPaper(req.params.id, req.user._id);
      const quota = await checkChatQuota(req.user._id, paper._id);
      if (!quota.allowed) throw new AnalysisError(402, `You have used all ${quota.limit} chat messages for this paper on the ${quota.planName} plan. Upgrade to ask more.`);
      const { answer, sourceSection } = await trackUsage({ user: req.user._id, paper: paper._id, action: 'chat' }, () => answerQuestion(paper, req.user, question));

      const [, savedAnswer] = await ChatMessage.create([
        { paper: paper._id, user: req.user._id, role: 'user', content: question },
        {
          paper: paper._id,
          user: req.user._id,
          role: 'assistant',
          content: answer.slice(0, 3900),
          sourceSection: sourceSection || undefined,
        },
      ]);
      res.json({ answer, sources: sourceSection ? `Source: ${sourceSection}` : '', messageId: savedAnswer._id });
    } catch (err) {
      if (withAiErrors(err, res)) return;
      throw err;
    }
  })
);

module.exports = router;
