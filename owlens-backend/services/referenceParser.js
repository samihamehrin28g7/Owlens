// Splits the text of a reference section into individual references (FR-03).
// Handles "[1] ...", "1. ..." and author-year / initials-first lists.

const YEAR_RE = /\b(19[5-9]\d|20[0-4]\d)[a-z]?\b/;
const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
const MAX_REFS = 500;

const NAME = "[A-Z][\\p{L}'’\\-]+";
const START_RE = new RegExp(
  `^(?:${NAME}(?:\\s${NAME})?,\\s+(?:[A-Z]\\.|${NAME})|(?:[A-Z]\\.\\s?){1,3}${NAME})`,
  'u'
);

const clean = (s) => s.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();

function splitByMarker(text, markerRe) {
  // markerRe has one capture group (the number); split() keeps it: ['', '1', 'text', '2', 'text', ...]
  const parts = text.split(markerRe);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) out.push({ index: Number(parts[i]), raw: clean(parts[i + 1] || '') });
  return out;
}

function splitAuthorYear(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const entries = [];
  let cur = '';
  for (const line of lines) {
    const curLooksComplete = YEAR_RE.test(cur) && /[.)\]]\s*$|\d\s*$/.test(cur);
    if (cur && curLooksComplete && START_RE.test(line)) {
      entries.push(cur);
      cur = line;
    } else {
      cur += (cur ? ' ' : '') + line;
    }
  }
  if (cur) entries.push(cur);
  return entries.map((raw, i) => ({ index: i + 1, raw: clean(raw) }));
}

function parseReferences(sectionText) {
  if (!sectionText || !sectionText.trim()) return [];
  const text = sectionText.replace(/\r/g, '').trim();

  const bracket = /(?:^|\n)\s*\[(\d{1,3})\]\s*/g;
  const numbered = /(?:^|\n)\s*(\d{1,3})[.)]\s+(?=[A-Z\[])/g;

  let entries;
  if ((text.match(bracket) || []).length >= 3) entries = splitByMarker(text, bracket);
  else if ((text.match(numbered) || []).length >= 3) entries = splitByMarker(text, numbered);
  else entries = splitAuthorYear(text);

  entries = entries.filter((e) => e.raw.length >= 20).slice(0, MAX_REFS);

  // Use the paper's own numbering only when it is unique; otherwise number 1..n
  const unique = new Set(entries.map((e) => e.index)).size === entries.length;
  return entries.map((e, i) => {
    const doiMatch = e.raw.match(DOI_RE);
    const yearMatch = e.raw.match(YEAR_RE);
    return {
      index: unique ? e.index : i + 1,
      raw: e.raw.slice(0, 1500),
      year: yearMatch ? Number(yearMatch[1]) : undefined,
      doi: doiMatch ? doiMatch[1].replace(/[.,;)\]]+$/, '') : undefined,
    };
  });
}

module.exports = { parseReferences };
