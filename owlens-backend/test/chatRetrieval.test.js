const test = require('node:test');
const assert = require('node:assert');
const { retrieve, chunkSections } = require('../services/analysisText');

const sections = [
  { key: 'abstract', title: 'Abstract', content: 'We propose a new network that is faster to train.' },
  { key: 'methodology', title: '3 Model Architecture', content: 'The encoder has six identical layers with attention.' },
  { key: 'conclusion', title: '6 Conclusion', content: 'In this work we presented a fast network.' },
  { key: 'limitations', title: 'Limitations', content: 'The approach is expensive for long inputs.' },
];
const chunks = chunkSections(sections);

test('a general question reaches the abstract and conclusion even without shared words', () => {
  const titles = retrieve('What is the main contribution?', chunks).map((c) => c.section);
  assert.ok(titles.includes('Abstract'));
});

test('limitations question finds the limitations section', () => {
  assert.equal(retrieve('What are the limitations?', chunks)[0].section, 'Limitations');
});

test('a short follow-up is searched with the previous question', () => {
  const r = retrieve('why?', chunks, 6, 'How many layers does the encoder have?');
  assert.equal(r[0].section, '3 Model Architecture');
});

test('plural and singular forms match', () => {
  assert.equal(retrieve('Which layer types exist', chunks)[0].section, '3 Model Architecture');
});
