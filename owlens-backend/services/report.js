// Builds the plain-data report used by the printable report, the text report, and shared links.
const { supportPercent } = require('./citations');

const SECTIONS = [
  ['abstract', 'Abstract'],
  ['methodology', 'Methodology'],
  ['findings', 'Findings'],
  ['limitations', 'Limitations'],
  ['conclusion', 'Conclusion'],
];
const GAP_LABELS = { limitation: 'Limitations', unanswered_question: 'Unanswered questions', missing_area: 'Missing areas', future_work: 'Future work' };
const dateOf = (d) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

// Plain data for both report formats, so text and HTML always say the same things.
function reportModel({ paper, summaries, gaps, citations }) {
  const checkable = citations.filter((c) => c.verdict !== 'unverifiable').length;
  return {
    title: paper.title,
    uploaded: dateOf(paper.uploadedAt),
    pages: paper.pageCount,
    refs: paper.referenceCount,
    sections: SECTIONS.map(([key, label]) => {
      const s = summaries.find((x) => x.sectionType === key);
      return { label, body: s ? s.content : 'Not stated in the paper' };
    }),
    gapGroups: Object.entries(GAP_LABELS).map(([type, label]) => ({
      label,
      items: gaps.filter((g) => g.gapType === type).map((g) => g.description),
    })),
    support: supportPercent(citations),
    checkable,
    total: citations.length,
  };
}

module.exports = { reportModel, SECTIONS, GAP_LABELS };
