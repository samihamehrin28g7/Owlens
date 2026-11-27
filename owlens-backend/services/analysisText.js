// Pure text helpers for the analysis features. No database or network access,
// so they can be unit-tested directly (see test/analysisText.test.js).

const BODY_EXCLUDED = ['references', 'acknowledgements', 'appendix'];

// "1, 3–5" -> [1, 3, 4, 5]
function parseNumbers(spec) {
  const out = [];
  for (const raw of String(spec).split(/[,;]/)) {
    const part = raw.trim();
    const range = part.match(/^(\d+)\s*[–-]\s*(\d+)$/);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      for (let n = from; n <= to && n - from < 50; n++) out.push(n);
    } else if (/^\d+$/.test(part)) {
      out.push(Number(part));
    }
  }
  return out;
}

const SURNAME_RE = /[A-Z][\p{L}'’-]+/u;

// Finds the reference entries a sentence cites, in numeric style [3] / [1, 4–6]
// or author-year style (Vaswani et al., 2017).
function findCitedRefs(sentence, refs) {
  const found = new Set();
  for (const m of sentence.matchAll(/\[([\d,\s–-]+)\]/g)) {
    for (const n of parseNumbers(m[1])) {
      const ref = refs.find((r) => r.index === n);
      if (ref) found.add(ref);
    }
  }
  for (const m of sentence.matchAll(/\(([^()]*?\b(?:19|20)\d{2}[a-z]?[^()]*)\)/g)) {
    for (const part of m[1].split(';')) {
      const year = part.match(/\b((?:19|20)\d{2})[a-z]?\b/);
      const surname = part.match(SURNAME_RE);
      if (!year || !surname) continue;
      const ref = refs.find((r) => r.raw.includes(year[1]) && r.raw.includes(surname[0]));
      if (ref) found.add(ref);
    }
  }
  return [...found];
}

// Splits body text into sentences that are long enough to be a claim.
function citingSentences(body) {
  return String(body)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 600); // short claims such as "Results improved [2]." still count
}

// Default cap on claims judged by the LLM. Override with MAX_CITATION_CLAIMS in .env.
const DEFAULT_MAX_CLAIMS = 150;

// Returns [{ claim, ref }] for the cited references. Every reference that is cited at least once gets
// its first claim selected before any reference gets a second one, so the cap never silently drops
// whole references. Results are returned in text order.
function collectClaims(body, refs, max = Number(process.env.MAX_CITATION_CLAIMS) || DEFAULT_MAX_CLAIMS) {
  const all = [];
  const seen = new Set();
  for (const sentence of citingSentences(body)) {
    for (const ref of findCitedRefs(sentence, refs)) {
      const key = `${ref.index}|${sentence}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push({ claim: sentence, ref });
    }
  }
  const firstPerRef = new Map();
  for (const c of all) if (!firstPerRef.has(c.ref.index)) firstPerRef.set(c.ref.index, c);
  const priority = [...firstPerRef.values()];
  const prioritySet = new Set(priority);
  const rest = all.filter((c) => !prioritySet.has(c));
  const selected = new Set([...priority, ...rest].slice(0, max));
  return all.filter((c) => selected.has(c));
}

// Table / Figure captions that start a line, e.g. "Table 2: Translation results".
function findCaptions(text) {
  const out = [];
  const re = /^[ \t]*(Table|Figure|Fig\.)[ \t]+(\d+)[.:]?[ \t]*(.*)$/gim;
  for (const m of String(text).matchAll(re)) {
    out.push({
      kind: m[1].startsWith('Table') ? 'table' : 'figure',
      number: m[2],
      description: m[3].trim(),
      index: m.index,
      end: m.index + m[0].length,
    });
  }
  return out;
}

// Equation lines: a line with "=" that ends with an equation number, e.g. "... = ... (3)".
function findEquationLines(text) {
  const out = [];
  for (const m of String(text).matchAll(/^[^\n]*=[^\n]*\((\d{1,3})\)[ \t]*$/gm)) {
    out.push({ number: m[1], line: m[0].trim(), index: m.index });
  }
  return out;
}

// The PDF worker writes "@@PAGE:n@@" before each page. This removes the markers
// and returns the clean text plus where each page starts in it.
const PAGE_MARKER = /\n?@@PAGE:(\d+)@@\n?/g;
function splitPageMarkers(raw) {
  let text = '';
  const pageStarts = [];
  let last = 0;
  for (const m of String(raw).matchAll(PAGE_MARKER)) {
    text += raw.slice(last, m.index);
    pageStarts.push({ page: Number(m[1]), offset: text.length });
    last = m.index + m[0].length;
  }
  text += raw.slice(last);
  return { text, pageStarts };
}

function pageOf(pageStarts, offset) {
  let page = 1;
  for (const p of pageStarts || []) {
    if (p.offset <= offset) page = p.page;
    else break;
  }
  return page;
}

// Chat retrieval: split sections into ~700 character passages.
const CHUNK_CHARS = 700;
function chunkSections(sections) {
  const chunks = [];
  for (const s of sections || []) {
    if (BODY_EXCLUDED.includes(s.key)) continue;
    let buf = '';
    for (const line of String(s.content || '').split('\n')) {
      if (buf && buf.length + line.length > CHUNK_CHARS) {
        chunks.push({ section: s.title, text: buf.trim() });
        buf = '';
      }
      buf += line + '\n';
    }
    if (buf.trim()) chunks.push({ section: s.title, text: buf.trim() });
  }
  return chunks;
}

const STOP = new Set([
  'the', 'and', 'for', 'with', 'what', 'does', 'this', 'that', 'paper', 'about', 'which', 'from',
  'are', 'was', 'were', 'how', 'why', 'who', 'when', 'where', 'have', 'has', 'its', 'their',
  'there', 'into', 'also', 'can', 'tell', 'explain', 'mean', 'means',
]);
// Very light stemming so "limitations" matches "limitation" and "trained" matches "train".
const stem = (w) => w.replace(/(ing|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m));
function terms(s) {
  return new Set((String(s).toLowerCase().match(/[\p{L}\d]{3,}/gu) || []).filter((w) => !STOP.has(w)).map(stem));
}

// General questions ("main contribution?", "summarise", "limitations?") rarely share words with the right passage,
// so they are routed to the sections that normally hold the answer.
const INTENTS = [
  [/summar|overview|about|main (idea|point|contribution)|contribut|purpose|goal|aim|objective|novel/i, /abstract|introduction|conclusion/i],
  [/method|approach|architecture|model|dataset|data|experiment|implement|train|setup|how (did|do|does)/i, /method|approach|model|experiment|setup|implementation|dataset/i],
  [/result|finding|perform|accura|score|outperform|evaluat|benchmark|compare/i, /result|experiment|evaluation|discussion|finding/i],
  [/limit|weakness|drawback|shortcoming|future|next step|improve/i, /limitation|discussion|conclusion|future/i],
  [/conclu|takeaway|implication/i, /conclusion|discussion/i],
];

// Best passages for a question. Follow-up questions ("why?", "and the second one?") are searched together with the
// previous question. Falls back to the abstract, introduction and conclusion so the model can still answer or say "not stated".
function retrieve(question, chunks, k = 6, previousQuestion = '') {
  let q = terms(question);
  if (q.size < 3 && previousQuestion) q = new Set([...q, ...terms(previousQuestion)]);
  const wanted = INTENTS.filter(([re]) => re.test(question)).map(([, sec]) => sec);
  const scored = chunks
    .map((c) => {
      const t = terms(c.text);
      let score = 0;
      for (const w of q) if (t.has(w)) score++;
      const titleTerms = terms(c.section);
      for (const w of q) if (titleTerms.has(w)) score += 3; // the question names the section itself
      if (wanted.some((sec) => sec.test(c.section))) score += 2; // section matches what the question is about
      return { ...c, score };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
  if (scored.length) return scored;
  return chunks.filter((c) => /abstract|introduction|conclusion/i.test(c.section)).slice(0, 3);
}

// Does the reference string match the title found in the scholarly database?
function titleMatches(title, raw) {
  const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\d\s]/gu, ' ');
  const words = norm(title).split(/\s+/).filter((w) => w.length > 3);
  if (!words.length) return false;
  const hay = norm(raw);
  const hits = words.filter((w) => hay.includes(w)).length;
  return hits / words.length >= 0.7;
}

// OpenAlex stores abstracts as {word: [positions]}. Rebuild the sentence.
function rebuildAbstract(inverted) {
  if (!inverted || typeof inverted !== 'object') return '';
  const slots = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const p of positions) slots[p] = word;
  }
  return slots.filter(Boolean).join(' ');
}

// Citation Support % = supported / verifiable x 100. "Unverifiable" is excluded.
function supportPercent(citations) {
  const verifiable = citations.filter((c) => c.verdict !== 'unverifiable');
  if (!verifiable.length) return null;
  const supported = verifiable.filter((c) => c.verdict === 'supported').length;
  return Math.round((supported / verifiable.length) * 100);
}

module.exports = {
  BODY_EXCLUDED, parseNumbers, findCitedRefs, citingSentences, collectClaims,
  findCaptions, findEquationLines, splitPageMarkers, pageOf, chunkSections, retrieve,
  titleMatches, rebuildAbstract, supportPercent,
};
