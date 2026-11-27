// FR-04: five section summaries, written only from the paper's own text.
const { Summary } = require('../models');
const { complete, LLMError } = require('./llm');
const { sectionText, mapLimit } = require('./analysisCore');
const { produceInferred } = require('./inferredSections');

const NOT_STATED = 'Not stated in the paper';

// SRS part -> the extracted section keys it is built from
const PARTS = {
  abstract: ['abstract'],
  methodology: ['methodology'],
  findings: ['results', 'discussion'],
  limitations: ['limitations', 'future_work'],
  conclusion: ['conclusion'],
};

const SYSTEM = [
  'You summarise research papers for students.',
  'Use only the text you are given. Never add facts, numbers, names or claims that are not in it.',
  'Write 4 to 6 plain English sentences for each part, as one paragraph a student can follow.',
  'For the abstract: the problem, what the authors did, and what they found.',
  'For the methodology: how the study was done, including the data and the steps taken.',
  'For the findings: the main results, with the key numbers from the text, and what they show.',
  'For the limitations: the weaknesses, constraints and future work the authors mention.',
  'For the conclusion: the authors\' final message and why it matters.',
  'Use simple everyday words. Explain any technical term in a few plain words.',
  'Respond with a JSON object whose keys are exactly the part names you are given.',
].join(' ');

// One small request per part, as plain text (no JSON). JSON replies were the most fragile part of this step:
// a long paragraph with quotes or backslashes can make the provider reject the reply, and every rejection
// re-sent the whole request. Plain text cannot fail that way.
const PART_SYSTEM = SYSTEM
  .replace(/Respond with a JSON object[^.]*\./, '')
  .concat(' Reply with the summary paragraph only: no heading, no bullet points, no JSON, no markdown.');

const clean = (t) =>
  String(t || '')
    .replace(/^```[a-z]*\s*|\s*```$/gi, '')
    .replace(/^\s*#+\s*\w+\s*\n/, '')
    .trim();

async function summarisePart(part, text) {
  const started = Date.now();
  let maxTokens = 1500;
  for (let n = 0; n < 3; n++) {
    const r = await complete({ system: PART_SYSTEM, prompt: `### ${part}\n${text}`, maxTokens });
    const out = clean(r.text);
    // An empty or cut-off reply usually means the model spent its tokens thinking: allow more room and ask again.
    if (out && !(r.truncated && out.length < 200)) {
      console.log(`[analysis] summary "${part}" ready in ${Math.round((Date.now() - started) / 1000)}s`);
      return out;
    }
    console.warn(`[analysis] summary "${part}" reply was empty or cut off (try ${n + 1}/3), retrying with more room`);
    maxTokens = Math.min(maxTokens * 2, 6000);
  }
  throw new LLMError('bad_response', `no usable summary for ${part}`);
}

// Background inferred points, one chain per paper.
const inferredJobs = new Map();
function startInferred(paper, parts) {
  if (!parts.length) return;
  const id = String(paper._id);
  const previous = inferredJobs.get(id) || Promise.resolve();
  const job = previous
    .then(() => produceInferred(paper, parts))
    .catch((err) => console.error('[analysis] inferred points skipped:', err.message))
    .finally(() => { if (inferredJobs.get(id) === job) inferredJobs.delete(id); });
  inferredJobs.set(id, job);
}
async function waitForInferred(paperId) {
  const job = inferredJobs.get(String(paperId));
  if (job) await job;
}

async function produceSummaries(paper) {
  const sources = {};
  for (const [part, keys] of Object.entries(PARTS)) sources[part] = sectionText(paper, keys, 6000);
  const available = Object.keys(PARTS).filter((p) => sources[p]);

  // Two at a time. A part that fails does not throw away the parts that worked.
  const settled = await mapLimit(available, 2, (part) =>
    summarisePart(part, sources[part]).then(
      (value) => ({ part, value }),
      (error) => ({ part, error })
    )
  );
  const result = {};
  let firstError = null;
  for (const r of settled) {
    if (r.error) firstError = firstError || r.error;
    else result[r.part] = r.value;
  }

  const missing = [];
  for (const part of Object.keys(PARTS)) {
    const written = sources[part] && typeof result[part] === 'string' ? result[part].trim() : '';
    if (!written) missing.push(part);
    if (sources[part] && !written) continue; // the paper has this section but the AI call failed: do not overwrite
    await Summary.updateOne(
      { paper: paper._id, sectionType: part },
      { $set: { content: written || NOT_STATED, inferred: [], inferredParagraph: '' } },
      { upsert: true }
    );
  }

  // A part that failed is not saved as "Not stated": report the failure so the analysis can be retried.
  if (firstError) throw firstError;

  // Optional extra: only for parts the paper does not state. It makes many slow AI calls, so it runs in the
  // background and the summaries are reported as done right away. analysisRunner waits for it (waitForInferred)
  // before it calls the whole job finished. Failure here must not fail the summaries.
  startInferred(paper, missing.filter((p) => p === 'limitations' || p === 'conclusion'));
}

module.exports = { produceSummaries, waitForInferred, NOT_STATED };