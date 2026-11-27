const { Paper } = require('../models');
const { findOwnedPaper } = require('./paperService');
const { BODY_EXCLUDED } = require('./analysisText');

// Error that routes can send to the browser as-is (see utils/errors handling in server.js).
class AnalysisError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

async function loadReadyPaper(paperId, userId) {
  const paper = await findOwnedPaper(paperId, userId, { withText: true, withSections: true });
  if (!paper) throw new AnalysisError(404, 'Paper not found.');
  if (paper.status !== 'ready') {
    throw new AnalysisError(409, 'This paper is still being processed. Try again when it is ready.');
  }
  return paper;
}

// Two requests for the same paper share one generation instead of paying for it twice.
const running = new Map();
function once(key, task) {
  if (!running.has(key)) {
    running.set(key, Promise.resolve().then(task).finally(() => running.delete(key)));
  }
  return running.get(key);
}

// Runs `produce` the first time only. A timestamp is stored on the paper afterwards,
// so later requests read the saved results. If `produce` fails, nothing is stored and
// the next request tries again.
async function ensure(paper, kind, produce) {
  if (paper.analysis && paper.analysis[kind]) return;
  await once(`${paper._id}:${kind}`, async () => {
    await produce();
    const stamp = new Date();
    await Paper.updateOne({ _id: paper._id }, { $set: { [`analysis.${kind}`]: stamp } });
    paper.analysis = { ...(paper.analysis || {}), [kind]: stamp };
  });
}

function sectionText(paper, keys, max = 6000) {
  return (paper.sections || [])
    .filter((s) => keys.includes(s.key))
    .map((s) => s.content)
    .join('\n\n')
    .slice(0, max)
    .trim();
}

function bodyText(paper) {
  const body = (paper.sections || [])
    .filter((s) => !BODY_EXCLUDED.includes(s.key))
    .map((s) => s.content)
    .join('\n\n')
    .trim();
  return body || paper.extractedText || '';
}

// Runs fn over items with at most `limit` running at once. Keeps order of results.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

module.exports = { AnalysisError, loadReadyPaper, ensure, sectionText, bodyText, mapLimit };
