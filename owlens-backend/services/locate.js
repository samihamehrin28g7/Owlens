// "View in paper": finds where a passage appears in the extracted text and returns the page
// number plus the text around it. Used for research gaps, citation claims and elements.
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function pageAt(pageStarts, offset) {
  let page = 1;
  for (const p of pageStarts || []) {
    if (p.offset <= offset) page = p.page;
    else break;
  }
  return page;
}

// Builds a lower-case, single-spaced copy of the text and a map back to original offsets.
function normalised(text) {
  let out = '';
  const map = [];
  let lastSpace = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!lastSpace) { out += ' '; map.push(i); lastSpace = true; }
    } else {
      out += ch.toLowerCase(); map.push(i); lastSpace = false;
    }
  }
  return { out, map };
}

function locatePassage(paper, snippet, pageHint) {
  const text = paper.extractedText || '';
  const { out, map } = normalised(text);
  const needle = norm(snippet).replace(/^["“'‘]|["”'’]$/g, '');
  let at = -1;
  let len = needle.length;

  if (needle.length >= 8) {
    at = out.indexOf(needle);
    // Fall back to shorter and shorter pieces from the start, then from the middle.
    for (const n of [80, 50, 30]) {
      if (at !== -1) break;
      if (needle.length > n) {
        const head = needle.slice(0, n);
        at = out.indexOf(head);
        if (at !== -1) len = n;
        else {
          const mid = needle.slice(Math.floor(needle.length / 2) - n / 2, Math.floor(needle.length / 2) + n / 2);
          at = out.indexOf(mid);
          if (at !== -1) len = mid.length;
        }
      }
    }
  }

  const starts = paper.pageStarts || [];
  if (at === -1) {
    // Not found in the text: use the page hint (e.g. an element's page) if there is one.
    if (pageHint) {
      const from = (starts.find((p) => p.page === pageHint) || {}).offset;
      if (from != null) {
        const slice = text.slice(from, from + 700).replace(/\s+/g, ' ').trim();
        return { found: true, exact: false, page: pageHint, before: '', match: '', after: slice };
      }
      return { found: true, exact: false, page: pageHint, before: '', match: '', after: '' };
    }
    return { found: false };
  }

  const start = map[at];
  const end = map[Math.min(at + len - 1, map.length - 1)] + 1;
  const clean = (s) => s.replace(/\s+/g, ' ');
  return {
    found: true,
    exact: len === needle.length,
    page: pageAt(starts, start),
    before: clean(text.slice(Math.max(0, start - 300), start)),
    match: clean(text.slice(start, end)),
    after: clean(text.slice(end, end + 300)),
  };
}

module.exports = { locatePassage };
