const test = require('node:test');
const assert = require('node:assert');
const { splitSections, guessTitle, classifyLine } = require('../services/sectionSplitter');
const { parseReferences } = require('../services/referenceParser');

const paper = `Attention Is All You Need
Ashish Vaswani, Noam Shazeer
Abstract
The dominant sequence transduction models are based on complex recurrent networks.
1 Introduction
Recurrent models factor computation along symbol positions.
2 Background
Reducing sequential computation is the goal of the Extended Neural GPU.
3 Model Architecture
Most competitive models have an encoder-decoder structure.
3.1 Encoder and Decoder Stacks
The encoder is composed of a stack of N = 6 identical layers.
5 Results
We achieve 28.4 BLEU on the WMT 2014 task.
6 Conclusion
We presented the Transformer.
References
[1] Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton. Layer normalization. arXiv preprint arXiv:1607.06450, 2016.
[2] Dzmitry Bahdanau, Kyunghyun Cho, and Yoshua Bengio. Neural machine translation by jointly
learning to align and translate. CoRR, abs/1409.0473, 2014.
[3] Denny Britz, Anna Goldie. Massive exploration of neural machine translation architectures. CoRR, 2017. doi:10.1234/abc.5678.
Results
Appendix A: Attention Visualizations
Figure 3 shows attention.`;

test('splits into expected sections', () => {
  const keys = splitSections(paper).map((s) => s.key);
  assert.deepStrictEqual(keys, ['front_matter', 'abstract', 'introduction', 'related_work', 'methodology', 'results', 'conclusion', 'references', 'appendix']);
});

test('keeps sub-sections inside their parent and ignores heading-like lines inside references', () => {
  const s = splitSections(paper);
  assert.match(s.find((x) => x.key === 'methodology').content, /3\.1 Encoder and Decoder/);
  assert.match(s.find((x) => x.key === 'references').content, /Results/);
});

test('inline abstract (IEEE style)', () => {
  const s = splitSections('A Title\nAbstract—We study things in depth.\nI. INTRODUCTION\nText here.');
  assert.strictEqual(s[1].key, 'abstract');
  assert.match(s[1].content, /We study things/);
  assert.strictEqual(s[2].key, 'introduction');
});

test('rejects long sentences as headings', () => {
  assert.strictEqual(classifyLine('Results are shown in Table 1 and discussed at length below in the text.'), null);
});

test('title guess', () => {
  assert.strictEqual(guessTitle(paper, '', 'x'), 'Attention Is All You Need');
  assert.strictEqual(guessTitle(paper, 'Real Metadata Title', 'x'), 'Real Metadata Title');
  assert.strictEqual(guessTitle(paper, 'paper_final.docx', 'x'), 'Attention Is All You Need');
});

test('bracket references with wrapped lines, year and DOI', () => {
  const refs = parseReferences(splitSections(paper).find((s) => s.key === 'references').content);
  assert.strictEqual(refs.length, 3);
  assert.strictEqual(refs[1].index, 2);
  assert.match(refs[1].raw, /learning to align/);
  assert.strictEqual(refs[1].year, 2014);
  assert.strictEqual(refs[2].doi, '10.1234/abc.5678');
});

test('numbered references', () => {
  const refs = parseReferences('1. Smith J. A study of things. Nature 2019.\n2. Lee K. Another study. Science 2020.\n3. Wu H. Third study here. Cell 2021.');
  assert.deepStrictEqual(refs.map((r) => r.index), [1, 2, 3]);
});

test('author-year references', () => {
  const refs = parseReferences(`Smith, J., & Lee, K. (2019). A study of things.
Journal of Stuff, 12(3), 45-67.
Wu, H. (2021). Another study of other things. Nature, 5, 1-10.
Brown, T. B., Mann, B. (2020). Language models are few-shot learners. NeurIPS.`);
  assert.strictEqual(refs.length, 3);
  assert.match(refs[0].raw, /Journal of Stuff/);
});

test('empty input', () => assert.deepStrictEqual(parseReferences(''), []));
