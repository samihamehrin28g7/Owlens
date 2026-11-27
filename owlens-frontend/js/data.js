/* Static sample content (mirrors the prototype). Replace with API data later - see js/api.js */
window.Owlens = window.Owlens || {};
Owlens.icons = {
 "alert": "<path d=\"M10.3 3.7 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z\" /><path d=\"M12 9v4m0 3.5h.01\" />",
 "arrow": "<path d=\"M5 12h14\" /><path d=\"m14 7 5 5-5 5\" />",
 "book": "<path d=\"M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Z\" /><path d=\"M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5v-16Z\" />",
 "check": "<path d=\"m5 12.5 4.25 4.25L19.5 6.5\" /><path d=\"M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9\" />",
 "chevron": "<path d=\"m9 18 6-6-6-6\" />",
 "close": "<path d=\"m6 6 12 12M18 6 6 18\" />",
 "eye": "<path d=\"M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z\" /><circle cx=\"12\" cy=\"12\" r=\"2.5\" />",
 "file": "<path d=\"M6 2.5h8l4 4V21H6V2.5Z\" /><path d=\"M14 2.5v4h4M9 12h6M9 16h6\" />",
 "help": "<circle cx=\"12\" cy=\"12\" r=\"9\" /><path d=\"M9.7 9a2.5 2.5 0 1 1 3.8 2.1c-.9.6-1.5 1.1-1.5 2.4m0 3.5h.01\" />",
 "home": "<path d=\"m3 10 9-7 9 7\" /><path d=\"M5 9v11h14V9M9 20v-6h6v6\" />",
 "menu": "<path d=\"M4 7h16M4 12h16M4 17h16\" />",
 "moon": "<path d=\"M20 15.6A8.5 8.5 0 0 1 8.4 4 8.5 8.5 0 1 0 20 15.6Z\" />",
 "panel": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\" /><path d=\"M9 4v16\" />",
 "plans": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\" /><path d=\"M16 3v4M8 3v4M3 10h18\" />",
 "plus": "<path d=\"M12 5v14M5 12h14\" />",
 "search": "<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\" /><path d=\"m16 16 4.5 4.5\" />",
 "spark": "<path d=\"m12 2 1.45 5.1L18 9.5l-4.55 2.4L12 17l-1.45-5.1L6 9.5l4.55-2.4L12 2Z\" /><path d=\"m18.5 15 .65 2.35L21.5 18.5l-2.35 1.15L18.5 22l-.65-2.35-2.35-1.15 2.35-1.15.65-2.35Z\" />",
 "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\" /><path d=\"M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4\" />",
 "upload": "<path d=\"M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5\" /><path d=\"M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15\" />",
 "user": "<circle cx=\"12\" cy=\"8\" r=\"4\" /><path d=\"M4.5 21a7.5 7.5 0 0 1 15 0\" />"
};
Owlens.mock = {};
Owlens.mock.features = [
  { icon: 'book', number: '01', title: 'Understand', description: 'Focused summaries', color: 'violet' },
  { icon: 'spark', number: '02', title: 'Discover', description: 'Research gaps', color: 'magenta' },
  { icon: 'check', number: '03', title: 'Verify', description: 'Citation check', color: 'blue' },
];
Owlens.mock.papers = [
  { title: 'Attention Is All You Need', meta: 'Uploaded May 24, 2025 · 15 pages · 42 citations', status: 'Ready' },
  { title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks', meta: 'Uploaded May 22, 2025 · 18 pages · 57 citations', status: 'Ready' },
  { title: 'Evaluating Large Language Models in Academic Research', meta: 'Extracting citations', status: 'Processing' },
];
Owlens.mock.summarySections = [
  { title: 'Abstract', subtitle: 'Core premise and outcome' },
  { title: 'Methodology', subtitle: 'Architecture and evaluation' },
  { title: 'Findings', subtitle: '3 primary results' },
  { title: 'Limitations', subtitle: '3 constraints identified' },
  { title: 'Conclusion', subtitle: 'Author conclusion' },
];
Owlens.mock.gapGroups = [
  { title: 'Limitations', color: 'magenta', items: ['Evaluation centers on machine translation, leaving performance in other sequence domains uncertain.', 'The quadratic cost of self-attention remains a constraint for very long sequences.'] },
  { title: 'Unanswered Questions', color: 'violet', items: ['How much of the gain comes from attention itself versus the training configuration?', 'Can attention-only models preserve quality with substantially fewer parameters?'] },
  { title: 'Missing Areas', color: 'blue', items: ['No evaluation addresses low-resource languages or highly specialized domains.', 'Interpretability claims are not tested with human-centered evaluation.'] },
  { title: 'Future Work', color: 'teal', items: ['Explore local or sparse attention patterns for images, audio, and long documents.', 'Study whether the architecture transfers to generation tasks beyond translation.'] },
];
Owlens.mock.citations = [
  { id: 'CO1', verdict: 'Supported', access: 'Full text', claim: 'The Transformer achieves 28.4 BLEU on the WMT 2014 English-to-German task.', reason: 'The reported result exactly matches Table 2 in the cited full text.', color: 'green' },
  { id: 'CO2', verdict: 'Partial', access: 'Full text', claim: 'Self-attention reduces computational complexity for all sequence lengths.', reason: 'The source supports reduced complexity only when sequence length is smaller than representation dimensionality.', color: 'yellow' },
  { id: 'CO3', verdict: 'Not supported', access: 'Abstract only', claim: 'The architecture requires ten times less training data than recurrent models.', reason: 'The cited source discusses training speed, but does not make this data-efficiency claim.', color: 'red' },
  { id: 'CO4', verdict: 'Unverifiable', access: 'User-supplied', claim: 'Attention mechanisms improve interpretability across every evaluated task.', reason: 'The cited paper is not available in the current library, so this claim could not be checked.', color: 'grey' },
];
Owlens.mock.accuracyScores = [
  { title: 'Citation Support', score: 78, band: 'Moderate', note: 'Some supporting detail is missing.' },
  { title: 'Methodology Evidence', score: 91, band: 'Strong' },
  { title: 'Numerical Consistency', score: 96, band: 'Strong' },
  { title: 'Reproducibility', score: 64, band: 'Moderate', note: 'Some supporting detail is missing.' },
  { title: 'Claim-Evidence Match', score: 82, band: 'Strong' },
  { title: 'Research Question', score: 88, band: 'Strong' },
  { title: 'Research Contribution', score: 93, band: 'Strong' },
  { title: 'Writing Quality', score: 86, band: 'Strong' },
];
Owlens.mock.citationSupport = 78;
Owlens.mock.citationChecked = '39 of 42 citations were checked against available sources';
Owlens.mock.visualElements = [
  { type: 'Table', page: 6, title: 'Complexity per layer', description: 'Compares computational complexity and sequential operations.', color: 'magenta' },
  { type: 'Figure', page: 3, title: 'The Transformer architecture', description: 'Encoder-decoder structure with stacked attention blocks.', color: 'blue' },
  { type: 'Equation', page: 4, title: 'Scaled dot-product attention', description: 'Defines attention using scaled query-key products.', color: 'aqua', glyph: 'QKᵀ / √dₖ' },
  { type: 'Table', page: 8, title: 'Translation results', description: 'BLEU scores across WMT translation benchmarks.', color: 'yellow' },
  { type: 'Figure', page: 13, title: 'Attention visualizations', description: 'Shows learned relationships between distant words.', color: 'violet' },
  { type: 'Equation', page: 5, title: 'Positional encoding', description: 'Adds sinusoidal position information to embeddings.', color: 'orange', glyph: 'PE(pos, 2i)' },
];
Owlens.mock.planFeatures = {
  Free: ['3 papers per month', 'Structured summaries', 'Basic citation checks'],
  Premium: ['Unlimited paper analysis', 'Advanced citation verification', 'Accuracy reports and exports', 'Priority processing'],
};
Owlens.mock.faqs = [
  ['How do I upload a paper?', 'Open Dashboard and drag a PDF into the upload zone, or choose Upload paper. Files can be up to 20 MB.'],
  ['What does Citation Support mean?', 'It is the percentage of checked claims that are supported by the cited sources Owlens can access.'],
  ['What are the citation colors?', 'Green is supported, yellow is partially supported, red is not supported, and grey is unverifiable.'],
  ['Why does a claim show as Unverifiable?', 'The cited source may be unavailable, incomplete, or absent from your library, so Owlens cannot compare the claim.'],
  ['How is my data handled?', 'Your papers are encrypted in transit and used only to provide the analysis features you request.'],
];
