// Formats references in APA 7, IEEE or Harvard from CrossRef metadata.
// Only matched references are rebuilt; anything else is kept exactly as the paper wrote it, and flagged.

const STYLES = ['apa', 'ieee', 'harvard'];
const endDot = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);
const initials = (given) => String(given || '').split(/[\s-]+/).filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join(' ');

// Author list in the style's own form and punctuation.
function authorList(authors, style) {
  if (!authors || !authors.length) return '';
  const familyFirst = (a) => (a.family && a.given ? `${a.family}, ${initials(a.given)}` : a.family || a.given);
  if (style === 'ieee') {
    const f = authors.map((a) => (a.given ? `${initials(a.given)} ${a.family}`.trim() : a.family));
    if (f.length > 6) return `${f[0]} et al.`;
    if (f.length === 1) return f[0];
    if (f.length === 2) return `${f[0]} and ${f[1]}`;
    return `${f.slice(0, -1).join(', ')}, and ${f[f.length - 1]}`;
  }
  const f = authors.map(familyFirst);
  if (style === 'apa') {
    if (f.length === 1) return f[0];
    if (f.length <= 20) return `${f.slice(0, -1).join(', ')}, & ${f[f.length - 1]}`;
    return `${f.slice(0, 19).join(', ')}, ... ${f[f.length - 1]}`;
  }
  // Harvard
  if (f.length === 1) return f[0];
  if (f.length > 3) return `${f[0]} et al.`;
  return `${f.slice(0, -1).join(', ')} and ${f[f.length - 1]}`;
}

function formatMatched(meta, style, n) {
  const title = meta.title || '(untitled)';
  const year = meta.year || 'n.d.';
  const pages = meta.pages ? String(meta.pages).replace(/-/g, '–') : '';
  const volIssue = meta.volume ? `${meta.volume}${meta.issue ? `(${meta.issue})` : ''}` : '';
  const names = authorList(meta.authors, style);

  if (style === 'apa') {
    const venue = [meta.venue, volIssue].filter(Boolean).join(', ') + (pages ? `, ${pages}` : '');
    // APA puts the title first when there is no author
    const lead = names ? `${endDot(names)} (${year}).` : `${endDot(title)} (${year}).`;
    const titlePart = names ? endDot(title) : '';
    return [lead, titlePart, venue ? endDot(venue) : '', meta.doi ? `https://doi.org/${meta.doi}` : ''].filter(Boolean).join(' ');
  }
  if (style === 'ieee') {
    const head = [`[${n}]`, names ? `${names},` : '', `"${title},"`].filter(Boolean).join(' ');
    const rest = [meta.venue, meta.volume ? `vol. ${meta.volume}` : '', meta.issue ? `no. ${meta.issue}` : '', pages ? `pp. ${pages}` : '', String(year), meta.doi ? `doi: ${meta.doi}` : '']
      .filter(Boolean).join(', ');
    return rest ? `${head} ${rest}.` : `${head}`;
  }
  // Harvard
  const venue = [meta.venue, volIssue].filter(Boolean).join(', ') + (pages ? `, pp. ${pages}` : '');
  return [names ? `${names}` : '', `(${year})`, `'${title}',`, venue ? `${venue}.` : '', meta.doi ? `doi: ${meta.doi}.` : '']
    .filter(Boolean).join(' ').replace(/,\.$/, '.');
}

const NOTES = {
  not_matched: 'Not matched in CrossRef, so kept as written. Check this reference by hand.',
  error: 'The lookup failed, so this is kept as written. Try again later.',
  not_checked: 'Not checked yet, so kept as written.',
};

// One entry per reference, in the paper's order.
function formatEntries(references, matches, style) {
  const st = STYLES.includes(style) ? style : 'apa';
  const byIndex = new Map((matches || []).map((m) => [m.index, m]));
  return (references || []).map((r) => {
    const m = byIndex.get(r.index);
    if (m && m.status === 'matched' && m.meta) {
      return { index: r.index, status: 'matched', text: formatMatched(m.meta, st, r.index), note: '' };
    }
    const status = m ? m.status : 'not_checked';
    const prefix = st === 'ieee' ? `[${r.index}] ` : '';
    return { index: r.index, status, text: `${prefix}${r.raw}`, note: NOTES[status] || NOTES.not_checked };
  });
}

module.exports = { formatEntries, authorList, formatMatched, STYLES };
