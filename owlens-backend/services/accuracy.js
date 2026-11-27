// FR-08: the eight accuracy metrics. Citation Support comes from the citation checks;
// the other seven are AI estimates from the paper text.
const { AccuracyScore, Citation } = require('../models');
const { completeJSON } = require('./llm');
const { bodyText } = require('./analysisCore');
const { supportPercent } = require('./analysisText');

const AI_METRICS = {
  methodology_evidence: 'Whether the methods are described and justified with evidence.',
  numerical_consistency: 'Whether the numbers in the text, tables and abstract agree with each other.',
  reproducibility: 'Whether there is enough detail for others to repeat the work.',
  claim_evidence_match: 'Whether the main claims are backed by the results shown.',
  research_question: 'Whether the research question or objectives are clear and focused.',
  research_contribution: 'Whether the significance and novelty are stated and demonstrated.',
  writing_quality: 'Whether the writing is clear, well structured and correct.',
};

const SYSTEM = [
  'You estimate the quality of a research paper on eight dimensions, each from 0 to 100.',
  'These are estimates: base them only on the text, and give value null when the text does not contain enough information.',
  'For each metric give a short explanation (one or two sentences).',
  'Respond with JSON: {"<metric>": {"value": number from 0 to 100 or null, "explanation": "..."}} for every metric name listed.',
].join(' ');

// The seven AI estimates. They read only the paper text, so they can run while citations are still being checked.
async function produceAiAccuracy(paper) {
  const metricList = Object.entries(AI_METRICS)
    .map(([name, def]) => `- ${name}: ${def}`)
    .join('\n');

  const { data } = await completeJSON({
    system: SYSTEM,
    prompt: `Metrics:\n${metricList}\n\nPaper text:\n\n${bodyText(paper).slice(0, 14000)}`,
    maxTokens: 1500,
    validate: (d) =>
      Object.keys(AI_METRICS).every((m) => {
        const x = d[m];
        return (
          x &&
          typeof x === 'object' &&
          (x.value === null || (typeof x.value === 'number' && x.value >= 0 && x.value <= 100)) &&
          typeof x.explanation === 'string'
        );
      })
        ? true
        : 'each metric needs value (number 0-100 or null) and explanation',
  });

  const rows = Object.keys(AI_METRICS).map((name) => ({
    metricName: name,
    value: data[name].value === null ? null : Math.round(data[name].value),
    explanation: data[name].explanation.slice(0, 500),
  }));
  for (const row of rows) {
    await AccuracyScore.updateOne(
      { paper: paper._id, metricName: row.metricName },
      { $set: { value: row.value, explanation: row.explanation } },
      { upsert: true }
    );
  }
}

// Citation Support row. Written only after the citation checks have finished.
async function writeCitationSupport(paperId) {
  const citations = await Citation.find({ paper: paperId }).lean();
  const citationSupport = supportPercent(citations);
  const verifiable = citations.filter((c) => c.verdict !== 'unverifiable').length;
  await AccuracyScore.updateOne(
    { paper: paperId, metricName: 'citation_support' },
    {
      $set: {
        value: citationSupport,
        explanation:
          citationSupport === null
            ? 'No citation could be verified, so this percentage cannot be calculated.'
            : `${citations.filter((c) => c.verdict === 'supported').length} of ${verifiable} verifiable citations support their claims.`,
      },
    },
    { upsert: true }
  );
}

// Kept for callers that want everything in one step.
async function produceAccuracy(paper) {
  await produceAiAccuracy(paper);
  await writeCitationSupport(paper._id);
}

module.exports = { produceAccuracy, produceAiAccuracy, writeCitationSupport };