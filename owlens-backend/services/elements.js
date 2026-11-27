// FR-11 (text-based version): tables from their captions, equations from lines ending
// in an equation number, figures from their captions. Figure images are not analysed yet
// (that needs a vision model and page rendering), so figures are marked low confidence.
const { ExtractedElement } = require('../models');
const { completeJSON } = require('./llm');
const { pageOf, findCaptions, findEquationLines } = require('./analysisText');

const TABLE_WINDOW = 1500;
const MAX_TABLES = 8;

async function convertTable(regionText) {
  const { data } = await completeJSON({
    system: [
      'You convert a table that was extracted from a PDF into rows and columns.',
      'Use only the text given. Never invent values. If the layout is unclear, set "confident" to false.',
      'Respond with JSON: {"columns": ["..."], "rows": [["..."]], "confident": true or false}.',
    ].join(' '),
    prompt: regionText,
    maxTokens: 3000, // reasoning models spend part of this thinking
    validate: (d) =>
      Array.isArray(d.columns) && Array.isArray(d.rows) && typeof d.confident === 'boolean'
        ? true
        : 'expected columns, rows and confident',
  });
  return data;
}

async function convertEquations(lines) {
  const { data } = await completeJSON({
    system: [
      'You convert equations written as plain text into LaTeX.',
      'Respond with JSON: {"equations": [{"number": "1", "latex": "..."}]} with one entry per input line, using the same number.',
      'The reply must be valid JSON, so every backslash inside a "latex" string must be written doubled (for example \\frac, not \frac).',
    ].join(' '),
    prompt: lines.map((l) => `(${l.number}) ${l.line}`).join('\n'),
    maxTokens: 3000,
    validate: (d) =>
      Array.isArray(d.equations) && d.equations.every((e) => e && typeof e.latex === 'string')
        ? true
        : 'expected equations with latex text',
  });
  return data.equations;
}

async function produceElements(paper) {
  const text = paper.extractedText || '';
  const captions = findCaptions(text);
  const docs = [];

  let tables = 0;
  for (const cap of captions) {
    const label = `${cap.kind === 'table' ? 'Table' : 'Figure'} ${cap.number}${cap.description ? ': ' + cap.description : ''}`.slice(0, 200);
    const page = pageOf(paper.pageStarts, cap.index);

    if (cap.kind === 'figure') {
      docs.push({
        paper: paper._id,
        elementType: 'figure',
        pageNumber: page,
        content: label,
        linkedParagraph: label,
        confidence: 'low',
      });
      continue;
    }
    if (tables >= MAX_TABLES) continue;
    tables++;

    const region = text.slice(cap.end, cap.end + TABLE_WINDOW);
    const table = await convertTable(`${label}\n${region}`);
    if (!table.rows.length) continue;
    docs.push({
      paper: paper._id,
      elementType: 'table',
      pageNumber: page,
      content: JSON.stringify({ columns: table.columns, rows: table.rows.slice(0, 60) }),
      linkedParagraph: label,
      confidence: table.confident ? 'high' : 'low',
    });
  }

  const eqLines = findEquationLines(text).slice(0, 15);
  if (eqLines.length) {
    const converted = await convertEquations(eqLines);
    for (const line of eqLines) {
      const match = converted.find((c) => String(c.number) === line.number);
      docs.push({
        paper: paper._id,
        elementType: 'equation',
        pageNumber: pageOf(paper.pageStarts, line.index),
        content: match ? match.latex.slice(0, 2000) : line.line.slice(0, 2000),
        linkedParagraph: `Equation (${line.number})`,
        confidence: match ? 'high' : 'low',
      });
    }
  }

  await ExtractedElement.deleteMany({ paper: paper._id });
  if (docs.length) await ExtractedElement.insertMany(docs);
}

module.exports = { produceElements };
