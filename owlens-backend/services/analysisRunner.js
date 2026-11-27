// Runs the AI analysis of a paper in the background and records real progress on the paper,
// so the browser can show what is actually happening (running / done / failed per part).
const { Paper } = require('../models');
const { LLMError } = require('./llm');
const { loadReadyPaper, ensure } = require('./analysisCore');
const { produceSummaries, waitForInferred } = require('./summaries');
const { produceGaps } = require('./gaps');
const { produceCitations, CHECK_VERSION } = require('./citations');
const { produceAiAccuracy, writeCitationSupport } = require('./accuracy');
const { produceElements } = require('./elements');
const { track: trackUsage } = require('./usageTracker');

const PARTS = ['summaries', 'gaps', 'elements', 'citations', 'accuracy'];
const active = new Map(); // paperId -> Promise (jobs running in this process)

const message = (err) => (err instanceof LLMError ? err.userMessage : 'Something went wrong while analysing this paper. Please retry.');

async function setPart(paperId, part, status, extra = {}) {
  await Paper.updateOne({ _id: paperId }, { $set: { [`analysisJob.parts.${part}`]: status, ...extra } });
}

// Which parts are already stored (analysis.<part> holds a timestamp, see analysisCore.ensure).
function storedParts(paper) {
  const a = paper.analysis || {};
  return PARTS.filter((p) => a[p]);
}

// Effective state for the browser. A "running" job that is not running in this process (server restarted) counts as failed.
function jobState(paper) {
  const stored = new Set(storedParts(paper));
  const job = paper.analysisJob || {};
  const isActive = active.has(String(paper._id));
  const parts = {};
  for (const p of PARTS) {
    if (stored.has(p)) parts[p] = 'done';
    else if (isActive && job.parts && job.parts[p] === 'running') parts[p] = 'running';
    else if (isActive) parts[p] = 'pending';
    else parts[p] = job.parts && job.parts[p] === 'failed' ? 'failed' : 'idle';
  }
  const done = PARTS.filter((p) => parts[p] === 'done').length;
  let status = 'idle';
  if (done === PARTS.length) status = 'done';
  else if (isActive) status = 'running';
  else if (PARTS.some((p) => parts[p] === 'failed') || (job.status === 'running' && !isActive)) status = 'failed';
  return {
    status,
    parts,
    done,
    total: PARTS.length,
    error: status === 'failed' ? job.error || 'The analysis was interrupted. Please retry.' : undefined,
  };
}

async function run(paperId, onlyParts) {
  const id = String(paperId);
  // Re-running only some parts clears their stored markers first, so they are produced again.
  const clear = onlyParts ? Object.fromEntries(onlyParts.map((p) => [`analysis.${p}`, ''])) : {};
  await Paper.updateOne({ _id: paperId }, { $set: { 'analysisJob.status': 'running', 'analysisJob.startedAt': new Date() }, $unset: { 'analysisJob.error': '', ...clear } });
  const paper = await Paper.findById(paperId).select('user').lean();
  const full = await loadReadyPaper(id, paper.user);
  const errors = [];

  const track = (part, fn) => async () => {
    if (onlyParts && !onlyParts.includes(part)) return;
    if (full.analysis && full.analysis[part]) return;
    await setPart(paperId, part, 'running');
    try {
      await trackUsage({ user: full.user, paper: full._id, action: part }, () => ensure(full, part, fn));
      await setPart(paperId, part, 'done');
    } catch (err) {
      console.error(`[analysis] ${id} ${part} failed:`, err.message);
      errors.push(message(err));
      await setPart(paperId, part, 'failed');
      throw err;
    }
  };

  // Summaries, gaps and elements start first. Citations and accuracy start as soon as the summaries are
  // finished (done or failed), not when every core part is. They do not depend on gaps or elements, so a slow
  // part can no longer hold them back. AI calls are queued and capped in llm.js, so starting them does not
  // flood the provider.
  const summaries = track('summaries', () => produceSummaries(full))();
  const summariesSettled = Promise.allSettled([summaries]);
  const core = Promise.allSettled([
    summaries,
    track('gaps', () => produceGaps(full))(),
    track('elements', () => produceElements(full))(),
  ]);
  const extra = summariesSettled.then(() =>
    Promise.allSettled([
      track('citations', () => produceCitations(full))(),
      track('accuracy', () => produceAiAccuracy(full))(),
    ])
  );
  const results = [...(await core), ...(await extra)];
  // Background inferred points (limitations / conclusion) must finish before the job is reported done.
  await waitForInferred(paperId);
  // The citation row needs the finished citation checks, so it is written after them.
  const saved = await Paper.findById(paperId).select('analysis.citations').lean();
  if (saved && saved.analysis && saved.analysis.citations) {
    await writeCitationSupport(paperId).catch((err) => console.error(`[analysis] citation support row failed: ${err.message}`));
  }
  const failed = results.some((r) => r.status === 'rejected');
  await Paper.updateOne(
    { _id: paperId },
    { $set: { 'analysisJob.status': failed ? 'failed' : 'done', ...(failed ? { 'analysisJob.error': errors[0] || 'Part of the analysis failed.' } : {}) } }
  );
}

// Starts the job unless it is already running. Returns immediately.
function start(paperId, onlyParts) {
  const id = String(paperId);
  if (active.has(id)) return false;
  const p = run(paperId, onlyParts)
    .catch((err) => console.error('[analysis] job crashed:', err))
    .finally(() => active.delete(id));
  active.set(id, p);
  return true;
}

// Citation rows saved before the reference check existed have no referenceStatus.
// Those rows are regenerated once, automatically, when the paper is opened.
function refreshLegacyCitations(paper, citationRows) {
  if (!citationRows.length || citationRows.every((c) => (c.checkVersion || 0) >= CHECK_VERSION)) return false;
  return start(paper._id, ['citations', 'accuracy']);
}

module.exports = { start, jobState, refreshLegacyCitations, PARTS };