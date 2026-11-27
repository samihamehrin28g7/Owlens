const test = require('node:test');
const assert = require('node:assert');
const { locatePassage } = require('../services/locate');

const text = 'Intro text here.\nThe quadratic cost of self-attention\nremains a constraint for very long sequences. More text.\nPage two content starts here with new words.';
const paper = { extractedText: text, pageStarts: [{ page: 1, offset: 0 }, { page: 2, offset: text.indexOf('Page two') }] };

test('finds a passage across line breaks and reports its page', () => {
  const r = locatePassage(paper, 'The quadratic cost of self-attention remains a constraint');
  assert.equal(r.found, true);
  assert.equal(r.page, 1);
  assert.match(r.match, /quadratic cost/);
});

test('reports the right page for text on page 2', () => {
  assert.equal(locatePassage(paper, 'with new words').page, 2);
});

test('returns found:false when nothing matches and there is no page hint', () => {
  assert.equal(locatePassage(paper, 'a sentence that is not in the paper').found, false);
});

test('falls back to the page hint', () => {
  const r = locatePassage(paper, 'Equation (1)', 2);
  assert.equal(r.found, true);
  assert.equal(r.page, 2);
});
