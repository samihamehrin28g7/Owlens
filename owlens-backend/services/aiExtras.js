// Batch 2 AI features: glossary, comparison-table fields, draft review.
// Every call goes through services/llm.js (the only provider code) and is recorded by usageTracker,
// so the plan's monthly AI allowance counts it (services/billingService.js checkAiQuota).
const { completeJSON } = require('./llm');
const { track } = require('./usageTracker');
const { bodyText } = require('./analysisCore');
const { Summary } = require('../models');

const NOT_STATED = 'Not stated in the paper';
const SECTION_KEYS = ['abstract', 'methodology', 'findings', 'limitations', 'conclusion'];
const TABLE_FIELDS = ['dataset', 'method', 'metric', 'result'];
const REVIEW_LISTS = ['structure', 'unclearClaims', 'missingCitations', 'referenceIssues'];

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const cut = (v, n) => str(v).slice(0, n);

async function generateGlossary(paper, user) {
  const system = [
    'You define technical terms for a student reading one research paper.',
    'Choose the 8 to 12 most important technical terms or abbreviations that the paper itself uses.',
    'Each definition is one plain English sentence of at most 25 words, in the sense the paper uses, and it should be clear to a first-year student.',
    'Use only the text you are given. Never add facts that are not in it.',
    'Respond with JSON: {"terms":[{"term":"...","definition":"..."}]}',
  ].join(' ');
  const { data } = await track({ user: user._id, paper: paper._id, action: 'glossary' }, () =>
    completeJSON({
      system,
      prompt: `Paper text:\n\n${bodyText(paper).slice(0, 12000)}`,
      maxTokens: 900,
      validate: (d) => (Array.isArray(d.terms) ? true : 'expected a "terms" list'),
    })
  );
  return data.terms
    .filter((t) => t && str(t.term) && str(t.definition))
    .slice(0, 12)
    .map((t) => ({ term: cut(t.term, 60), definition: cut(t.definition, 300) }));
}

async function extractComparison(paper, user) {
  const system = [
    'You read one research paper and fill in four fields for a comparison table.',
    'Use only the text you are given. Each value is one short point of at most 12 words.',
    'Write in simple, everyday English that a first-year student or a non-expert can understand. Avoid jargon; if a technical term is needed, explain it in a few plain words.',
    `If the paper does not state a field, use exactly: ${NOT_STATED}.`,
    'Respond with JSON: {"dataset":"...","method":"...","metric":"...","result":"..."}.',
    '"dataset": the data used. "method": the main approach or model. "metric": how success was measured.',
    '"result": the main reported outcome, with the number if the paper gives one.',
  ].join(' ');
  const { data } = await track({ user: user._id, paper: paper._id, action: 'table' }, () =>
    completeJSON({
      system,
      prompt: `Paper text:\n\n${bodyText(paper).slice(0, 12000)}`,
      maxTokens: 2000, // reasoning models spend part of this thinking; 500 ran out before the JSON finished
      validate: (d) => (TABLE_FIELDS.every((k) => typeof d[k] === 'string') ? true : 'expected dataset, method, metric and result'),
    })
  );
  const out = {};
  for (const k of TABLE_FIELDS) out[k] = cut(data[k], 200) || NOT_STATED;
  out.generatedAt = new Date();
  return out;
}

async function reviewDraft(paper, user) {
  const system = [
    "You review a student's own draft the way a supervisor would.",
    'Use only the text you are given. Do not invent references and do not quote anything that is not in the draft.',
    'Respond with JSON: {"structure":["..."],"unclearClaims":[{"claim":"...","issue":"..."}],"missingCitations":["..."],"referenceIssues":["..."]}.',
    '"structure": up to 5 points about sections that are missing, out of order or too thin.',
    '"unclearClaims": up to 5 claims that are vague, unsupported or contradictory. Quote the claim briefly.',
    '"missingCitations": up to 5 factual statements that probably need a citation. Quote them briefly.',
    '"referenceIssues": up to 5 problems in the reference list, such as missing years or inconsistent formats.',
    'Keep every item under 40 words. If a list has nothing to report, use an empty list.',
  ].join(' ');
  const refs = (paper.references || []).slice(0, 60).map((r) => `[${r.index}] ${cut(r.raw, 300)}`).join('\n') || '(no reference list was found)';
  const { data } = await track({ user: user._id, paper: paper._id, action: 'review' }, () =>
    completeJSON({
      system,
      prompt: `Draft text:\n\n${bodyText(paper).slice(0, 16000)}\n\nReference list:\n${refs}`,
      maxTokens: 1200,
      validate: (d) => (REVIEW_LISTS.every((k) => Array.isArray(d[k])) ? true : 'expected the four review lists'),
    })
  );
  const texts = (v) => (Array.isArray(v) ? v.filter((x) => str(x)).slice(0, 5).map((x) => cut(x, 300)) : []);
  return {
    structure: texts(data.structure),
    unclearClaims: (Array.isArray(data.unclearClaims) ? data.unclearClaims : [])
      .filter((c) => c && str(c.claim)).slice(0, 5).map((c) => ({ claim: cut(c.claim, 300), issue: cut(c.issue, 300) })),
    missingCitations: texts(data.missingCitations),
    referenceIssues: texts(data.referenceIssues),
    generatedAt: new Date(),
  };
}

module.exports = { generateGlossary, extractComparison, reviewDraft, NOT_STATED };
