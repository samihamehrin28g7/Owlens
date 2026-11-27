const test = require('node:test');
const assert = require('node:assert');
const t = require('../services/analysisText');

const refs = [
  { index: 1, raw: 'Vaswani A, Shazeer N. Attention Is All You Need. 2017.' },
  { index: 2, raw: 'Devlin J, et al. BERT: Pre-training of Deep Bidirectional Transformers. 2019.' },
  { index: 3, raw: 'Hochreiter S. Long Short-Term Memory. 1997.' },
];

test('parseNumbers handles lists and ranges', () => {
  assert.deepStrictEqual(t.parseNumbers('1, 3–5'), [1, 3, 4, 5]);
  assert.deepStrictEqual(t.parseNumbers('7'), [7]);
});

test('numeric citations map to reference indexes', () => {
  const found = t.findCitedRefs('Recurrent models are slow [3] but attention helps [1, 2].', refs);
  assert.deepStrictEqual(found.map((r) => r.index).sort(), [1, 2, 3]);
});

test('author-year citations match surname and year', () => {
  const found = t.findCitedRefs('Transformers replaced recurrence (Vaswani et al., 2017).', refs);
  assert.deepStrictEqual(found.map((r) => r.index), [1]);
});

test('unknown reference numbers are ignored', () => {
  assert.deepStrictEqual(t.findCitedRefs('A claim with no match [99].', refs), []);
});

test('collectClaims pairs long sentences with their references', () => {
  const body = 'The model reaches 28.4 BLEU on the benchmark [1]. Short one [2]. Another long enough claim about BERT pretraining [2].';
  const claims = t.collectClaims(body, refs);
  assert.strictEqual(claims.length, 2);
  assert.strictEqual(claims[0].ref.index, 1);
});

test('captions and equation lines are detected', () => {
  const text = 'intro\nTable 2: Translation results\n...\nFigure 3. Model architecture\nAttention(Q,K,V) = softmax(QK^T)V (1)\n';
  const caps = t.findCaptions(text);
  assert.deepStrictEqual(caps.map((c) => [c.kind, c.number]), [['table', '2'], ['figure', '3']]);
  assert.strictEqual(caps[0].description, 'Translation results');
  const eqs = t.findEquationLines(text);
  assert.strictEqual(eqs.length, 1);
  assert.strictEqual(eqs[0].number, '1');
});

test('page markers are removed and page starts recorded', () => {
  const raw = '\n@@PAGE:1@@\nFirst page text\n\n@@PAGE:2@@\nSecond page';
  const { text, pageStarts } = t.splitPageMarkers(raw);
  assert.ok(!text.includes('@@'));
  assert.ok(text.includes('Second page'));
  assert.strictEqual(t.pageOf(pageStarts, text.indexOf('First')), 1);
  assert.strictEqual(t.pageOf(pageStarts, text.indexOf('Second')), 2);
});

test('retrieve picks passages with shared words and falls back to abstract', () => {
  const chunks = [
    { section: 'Abstract', text: 'We propose the Transformer.' },
    { section: 'Results', text: 'BLEU score on WMT 2014 English-German.' },
  ];
  assert.strictEqual(t.retrieve('What BLEU did it reach on WMT?', chunks)[0].section, 'Results');
  assert.strictEqual(t.retrieve('zzzz qqqq', chunks)[0].section, 'Abstract');
});

test('titleMatches requires most title words in the reference', () => {
  assert.ok(t.titleMatches('Attention Is All You Need', refs[0].raw));
  assert.ok(!t.titleMatches('Graph Neural Networks for Chemistry', refs[0].raw));
});

test('rebuildAbstract restores word order', () => {
  assert.strictEqual(t.rebuildAbstract({ world: [1], Hello: [0] }), 'Hello world');
});

test('supportPercent excludes unverifiable and counts only supported', () => {
  const c = [
    { verdict: 'supported' }, { verdict: 'partial' }, { verdict: 'unverifiable' }, { verdict: 'supported' },
  ];
  assert.strictEqual(t.supportPercent(c), 67);
  assert.strictEqual(t.supportPercent([{ verdict: 'unverifiable' }]), null);
});

test('collectClaims checks every cited reference before a second claim for any reference', () => {
  const many = [1, 2, 3].map((i) => ({ index: i, raw: `Author ${i}, Title number ${i} about models, 2020.` }));
  // Reference 1 is cited three times before references 2 and 3 appear at all.
  const body = 'Claim one about the first topic is long enough [1]. Claim two about the first topic is long enough [1]. Claim three about the first topic is long enough [1]. Claim about the second topic is long enough [2]. Claim about the third topic is long enough [3].';
  const claims = t.collectClaims(body, many, 3);
  assert.deepStrictEqual(claims.map((c) => c.ref.index).sort(), [1, 2, 3]);
});

test('collectClaims respects the cap and returns claims in text order', () => {
  const body = 'Alpha claim sentence long enough to count [1]. Beta claim sentence long enough to count [2]. Gamma claim sentence long enough to count [1].';
  const claims = t.collectClaims(body, refs, 2);
  assert.strictEqual(claims.length, 2);
  assert.deepStrictEqual(claims.map((c) => c.ref.index), [1, 2]);
});
