// Free scholarly services: OpenAlex and Semantic Scholar (related papers) and CrossRef (DOI matching).
// None needs a paid key. They rate-limit requests, so every call has a timeout and lookups run one at a time.
// They ask for a contact address: set CONTACT_EMAIL in .env (it is sent in the request, never shown to users).
const CONTACT = process.env.CONTACT_EMAIL || 'owlens-admin@example.com';
const USER_AGENT = `Owlens/1.0 (mailto:${CONTACT})`;

class ScholarlyError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ScholarlyError';
    this.code = code;
    this.userMessage = code === 'rate_limited'
      ? 'The literature service is busy. Please try again in a minute.'
      : 'The literature service could not be reached. Please try again later.';
  }
}

async function getJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: ctrl.signal });
    if (res.status === 429) throw new ScholarlyError('rate_limited');
    if (!res.ok) throw new ScholarlyError('unavailable');
    return await res.json();
  } catch (err) {
    if (err instanceof ScholarlyError) throw err;
    throw new ScholarlyError('unavailable');
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bareDoi = (doi) => (doi ? String(doi).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') : '');

/* ---------- Related papers ---------- */

async function openAlexRelated(title) {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per-page=8&mailto=${encodeURIComponent(CONTACT)}` +
    '&select=id,display_name,publication_year,doi,authorships,primary_location';
  const data = await getJson(url);
  return (data.results || []).map((w) => ({
    title: w.display_name || '',
    authors: (w.authorships || []).map((a) => a.author && a.author.display_name).filter(Boolean).slice(0, 6),
    year: w.publication_year || null,
    venue: (w.primary_location && w.primary_location.source && w.primary_location.source.display_name) || '',
    doi: bareDoi(w.doi),
    url: w.doi || w.id || '',
  }));
}

async function semanticScholarRelated(title) {
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(title)}&limit=8&fields=title,year,authors,venue,externalIds,url`;
  const data = await getJson(url);
  return (data.data || []).map((p) => ({
    title: p.title || '',
    authors: (p.authors || []).map((a) => a.name).filter(Boolean).slice(0, 6),
    year: p.year || null,
    venue: p.venue || '',
    doi: bareDoi(p.externalIds && p.externalIds.DOI),
    url: p.url || '',
  }));
}

// OpenAlex first; Semantic Scholar if OpenAlex is unreachable or rate-limited.
async function relatedPapers(title) {
  const clean = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  let items;
  let source = 'OpenAlex';
  try {
    items = await openAlexRelated(clean);
  } catch (err) {
    if (!(err instanceof ScholarlyError)) throw err;
    source = 'Semantic Scholar';
    items = await semanticScholarRelated(clean);
  }
  const own = clean.toLowerCase();
  const related = items
    .filter((r) => r.title && r.title.toLowerCase() !== own)
    .slice(0, 8)
    .map((r) => ({ ...r, url: r.doi ? `https://doi.org/${r.doi}` : r.url }));
  return { source, items: related, fetchedAt: new Date() };
}

/* ---------- Reference matching (CrossRef) ---------- */

// Words of four letters or more, lower-cased, so punctuation and short words do not count.
const keyWords = (s) => new Set(String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 3));

// True when at least 80% of the CrossRef title's words appear in the reference text.
function titleInReference(rawWords, title) {
  const t = [...keyWords(title)];
  if (t.length < 2) return false;
  return t.filter((w) => rawWords.has(w)).length / t.length >= 0.8;
}

function toMeta(it) {
  const parts = (it.issued && it.issued['date-parts'] && it.issued['date-parts'][0]) || [];
  return {
    doi: it.DOI,
    title: (it.title || [])[0] || '',
    authors: (it.author || []).map((a) => ({ given: a.given || '', family: a.family || a.name || '' })),
    year: parts[0] || null,
    venue: (it['container-title'] || [])[0] || '',
    volume: it.volume || '',
    issue: it.issue || '',
    pages: it.page || '',
  };
}

async function matchReference(raw) {
  const q = String(raw).replace(/\s+/g, ' ').slice(0, 300);
  const data = await getJson(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q)}&rows=3&mailto=${encodeURIComponent(CONTACT)}`);
  const rawWords = keyWords(raw);
  for (const it of (data.message && data.message.items) || []) {
    if (it.DOI && titleInReference(rawWords, (it.title || [])[0] || '')) return toMeta(it);
  }
  return null;
}

// One lookup at a time, with a short pause. A rate limit stops the run; the rest are marked not checked.
async function matchReferences(refs) {
  const out = [];
  for (let i = 0; i < refs.length; i++) {
    const r = refs[i];
    try {
      const meta = await matchReference(r.raw);
      out.push({ index: r.index, status: meta ? 'matched' : 'not_matched', meta });
    } catch (err) {
      if (!(err instanceof ScholarlyError)) throw err;
      out.push({ index: r.index, status: 'error', meta: null });
      if (err.code === 'rate_limited') {
        refs.slice(i + 1).forEach((rest) => out.push({ index: rest.index, status: 'not_checked', meta: null }));
        break;
      }
    }
    await sleep(150);
  }
  return out;
}

module.exports = { relatedPapers, matchReferences, titleInReference, keyWords, ScholarlyError };
