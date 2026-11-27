// FR-05: research gaps in four groups, each with the passage it comes from.
const { ResearchGap, constants } = require('../models');
const { completeJSON } = require('./llm');
const { sectionText, bodyText } = require('./analysisCore');
const { WRITING_STYLE, tidyForWriting } = require('./writingStyle');

const SYSTEM = [
  'You find research gaps in a paper: limitations, unanswered questions, missing areas and future work.',
  'Use only the text you are given. Do not invent gaps the paper does not support.',
  'Respond with a JSON object: {"gaps": [{"type": "limitation" | "unanswered_question" | "missing_area" | "future_work",',
  '"description": "one clear sentence", "sourcePassage": "a short phrase copied from the text", "lowConfidence": true or false}]}.',
  'Use at most 10 gaps. Use an empty list if there are none.',
  WRITING_STYLE,
].join(' ');

async function produceGaps(paper) {
  const text =
    sectionText(paper, ['limitations', 'future_work', 'discussion', 'conclusion'], 9000) ||
    bodyText(paper).slice(0, 12000);

  const { data } = await completeJSON({
    system: SYSTEM,
    prompt: `Paper text:\n\n${tidyForWriting(text)}`,
    maxTokens: 2000,
    validate: (d) =>
      Array.isArray(d.gaps) &&
      d.gaps.every(
        (g) =>
          g &&
          constants.GAP_TYPES.includes(g.type) &&
          typeof g.description === 'string' &&
          g.description.trim()
      )
        ? true
        : 'gaps must be a list of {type, description, sourcePassage, lowConfidence}',
  });

  await ResearchGap.deleteMany({ paper: paper._id });
  const docs = data.gaps.slice(0, 10).map((g) => ({
    paper: paper._id,
    gapType: g.type,
    description: g.description.trim().slice(0, 1000),
    sourcePassage: String(g.sourcePassage || '').slice(0, 500),
    lowConfidence: !!g.lowConfidence,
  }));
  if (docs.length) await ResearchGap.insertMany(docs);
}

module.exports = { produceGaps };
