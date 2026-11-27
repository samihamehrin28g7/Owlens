const test = require('node:test');
const assert = require('node:assert');
const oa = require('../services/openAccess');
const { chunkSections } = require('../services/analysisText');

test('arXiv ids in a reference become a PDF URL', () => {
  assert.strictEqual(oa.arxivPdfUrl('Vaswani et al. Attention Is All You Need. arXiv:1706.03762, 2017.'), 'https://arxiv.org/pdf/1706.03762');
  assert.strictEqual(oa.arxivPdfUrl('Smith. A paper. arXiv: 2301.00001v2'), 'https://arxiv.org/pdf/2301.00001v2');
  assert.strictEqual(oa.arxivPdfUrl('Smith. A paper in a journal, 2019.'), null);
});

test('the reference list is removed before evidence is chosen', () => {
  const text = 'Introduction text here.\n\nMethods and results are described.\n\nReferences\n[1] Someone wrote a book about attention.';
  const body = oa.bodyOnly(text);
  assert.ok(body.includes('Methods and results'));
  assert.ok(!body.includes('Someone wrote a book'));
});

test('evidence is the passage that matches the claim, not the whole paper', () => {
  const sections = [
    { key: 'method', title: 'Method', content: 'We train a transformer with multi-head attention on WMT data.' },
    { key: 'results', title: 'Results', content: 'The model reaches 28.4 BLEU on the English to German benchmark.' },
    { key: 'discussion', title: 'Discussion', content: 'Future work will study images and video.' },
  ];
  const chunks = chunkSections(sections);
  const evidence = oa.evidenceFor('The model reaches 28.4 BLEU on the benchmark.', chunks, 1);
  assert.ok(evidence.includes('28.4 BLEU'));
});

test('arXiv DOIs map to the arXiv PDF without needing an email', () => {
  assert.strictEqual(oa.arxivPdfUrl('Devlin et al. BERT. 2019.', '10.48550/arXiv.1810.04805'), 'https://arxiv.org/pdf/1810.04805');
});
