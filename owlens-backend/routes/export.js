// Exports for one ready paper: printable HTML report, plain text report, and BibTeX references.
// Mounted at /api/papers/:id/export.
const express = require('express');
const auth = require('../middleware/auth');
const requireMember = require('../middleware/requireMember');
const asyncHandler = require('../utils/asyncHandler');
const { findOwnedPaper } = require('../services/paperService');
const { supportPercent } = require('../services/citations');
const { reportModel } = require('../services/report');
const { Summary, ResearchGap, Citation } = require('../models');

const router = express.Router({ mergeParams: true });
router.use(auth, requireMember);

const SECTIONS = [
  ['abstract', 'Abstract'],
  ['methodology', 'Methodology'],
  ['findings', 'Findings'],
  ['limitations', 'Limitations'],
  ['conclusion', 'Conclusion'],
];
const GAP_LABELS = { limitation: 'Limitations', unanswered_question: 'Unanswered questions', missing_area: 'Missing areas', future_work: 'Future work' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// BibTeX special characters, escaped so a reference cannot break the file
const bibEsc = (s) => String(s == null ? '' : s).replace(/[\\{}%&#_$~^]/g, (c) => ({
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '%': '\\%', '&': '\\&', '#': '\\#', '_': '\\_', '$': '\\$', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
}[c]));
const dateOf = (d) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

// Loads a ready paper the user owns. Sends the right error and returns null when it cannot export.
async function load(req, res) {
  const paper = await findOwnedPaper(req.params.id, req.user._id);
  if (!paper) { res.status(404).json({ message: 'Paper not found.' }); return null; }
  if (paper.status !== 'ready') { res.status(409).json({ message: 'This paper is still being processed. Export it once it is ready.' }); return null; }
  const [summaries, gaps, citations] = await Promise.all([
    Summary.find({ paper: paper._id }).lean(),
    ResearchGap.find({ paper: paper._id }).sort({ _id: 1 }).lean(),
    Citation.find({ paper: paper._id }).lean(),
  ]);
  return { paper, summaries, gaps, citations };
}

function reportText(m) {
  const lines = [
    'Owlens analysis report',
    '',
    `Paper: ${m.title}`,
    `Uploaded: ${m.uploaded}`,
    `Pages: ${m.pages} · References: ${m.refs}`,
    '',
    'SUMMARY',
    '',
  ];
  m.sections.forEach((s, i) => lines.push(`${i + 1}. ${s.label}`, s.body, ''));
  lines.push('RESEARCH GAPS', '');
  m.gapGroups.forEach((g) => {
    lines.push(g.label);
    if (!g.items.length) lines.push('  None found in this paper.');
    g.items.forEach((t) => lines.push(`  - ${t}`));
    lines.push('');
  });
  lines.push('CITATION SUPPORT', '');
  lines.push(m.support == null
    ? 'No checkable citations were found.'
    : `${m.support}% of the ${m.checkable} checkable citations are supported by the sources Owlens could access.`);
  lines.push('', 'Note: summaries, gaps and citation verdicts are AI-generated estimates. Check them against the paper before relying on them.');
  return lines.join('\n') + '\n';
}

function reportHtml(m) {
  const sections = m.sections.map((s) => `<h2>${esc(s.label)}</h2><p>${esc(s.body)}</p>`).join('');
  const gaps = m.gapGroups.map((g) => `<h3>${esc(g.label)}</h3>${g.items.length
    ? `<ul>${g.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
    : '<p class="muted">None found in this paper.</p>'}`).join('');
  const support = m.support == null
    ? 'No checkable citations were found.'
    : `${esc(m.support)}% of the ${esc(m.checkable)} checkable citations are supported by the sources Owlens could access.`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(m.title)} · Owlens report</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; color: #14122b; max-width: 760px; margin: 40px auto; padding: 0 22px; line-height: 1.6; }
  h1 { font-size: 26px; margin-bottom: 4px; }
  h2 { font-size: 18px; margin: 28px 0 6px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
  h3 { font-size: 15px; margin: 18px 0 4px; }
  .meta, .muted, .note { color: #555; font-size: 14px; }
  .note { margin-top: 32px; border-top: 1px solid #ddd; padding-top: 10px; }
  .print-hint { font-family: system-ui, sans-serif; font-size: 13px; background: #f3f0fb; padding: 10px 14px; border-radius: 8px; }
  @media print { body { margin: 0; } .print-hint { display: none; } }
</style></head>
<body>
  <p class="print-hint">To keep a PDF, use your browser's Print command and choose "Save as PDF".</p>
  <h1>${esc(m.title)}</h1>
  <p class="meta">Uploaded ${esc(m.uploaded)} · ${esc(m.pages)} pages · ${esc(m.refs)} references</p>
  <h2>Summary</h2>
  ${sections}
  <h2>Research gaps</h2>${gaps}
  <h2>Citation support</h2><p>${support}</p>
  <p class="note">Summaries, gaps and citation verdicts are AI-generated estimates. Check them against the paper before relying on them.</p>
</body></html>`;
}

// BibTeX: each reference is kept as written in the paper. Only the year and DOI are split out.
function bibtex(paper) {
  const title = String(paper.title || '').replace(/[\r\n]+/g, ' ');
  const head = `% Exported by Owlens from "${title}".\n% Each entry holds the reference exactly as it appears in the paper.\n% Check fields against the original before you cite.\n\n`;
  if (!paper.references || !paper.references.length) return head + '% No references were found in this paper.\n';
  const entries = paper.references.map((r) => {
    const fields = [`  note = {${bibEsc(r.raw)}}`];
    if (r.year) fields.push(`  year = {${bibEsc(r.year)}}`);
    if (r.doi) fields.push(`  doi = {${bibEsc(r.doi)}}`);
    return `@misc{owlens-ref-${r.index},\n${fields.join(',\n')}\n}`;
  });
  return head + entries.join('\n\n') + '\n';
}

router.get('/report.txt', asyncHandler(async (req, res) => {
  const d = await load(req, res);
  if (!d) return;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="owlens-report.txt"');
  res.send(reportText(reportModel(d)));
}));

router.get('/report.html', asyncHandler(async (req, res) => {
  const d = await load(req, res);
  if (!d) return;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(reportHtml(reportModel(d)));
}));

router.get('/references.bib', asyncHandler(async (req, res) => {
  const d = await load(req, res);
  if (!d) return;
  res.setHeader('Content-Type', 'application/x-bibtex; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="owlens-references.bib"');
  res.send(bibtex(d.paper));
}));

module.exports = router;
