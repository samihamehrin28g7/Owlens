// Full-text lookup for cited papers (FR-06, full-text level).
// Finds a legal open-access PDF through Unpaywall (by DOI) or arXiv (by arXiv id in the reference),
// reads it with the same PDF parser used for uploaded papers, and returns text passages for the judge.
// Papers that are not open access return null, and the claim stays on the abstract-level check.
const { extractPdfText } = require('./pdfExtract');
const { chunkSections, retrieve } = require('./analysisText');

const TIMEOUT_MS = 20_000;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const ARXIV_RE = /arXiv[:\s]*(\d{4}\.\d{4,5})(v\d+)?/i;
const ARXIV_DOI_RE = /10\.48550\/arXiv\.(\d{4}\.\d{4,5})/i; // arXiv's own DOIs, e.g. 10.48550/arXiv.1706.03762
const disabled = () => String(process.env.FULLTEXT_CHECK || '').toLowerCase() === 'off';

async function getWithTimeout(url, accept) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Owlens/1.0', accept },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'follow',
  });
  return res;
}

// Unpaywall asks for a contact email on every request. Without one, only the arXiv route is used.
async function unpaywallPdfUrl(doi) {
  const email = process.env.CONTACT_EMAIL;
  if (!doi || !email) return null;
  try {
    const res = await getWithTimeout(
      `https://api.unpaywall.org/v2/${encodeURI(doi)}?email=${encodeURIComponent(email)}`,
      'application/json'
    );
    if (!res.ok) return null;
    const data = await res.json();
    const loc = data.best_oa_location;
    return (loc && (loc.url_for_pdf || null)) || null;
  } catch {
    return null;
  }
}

function arxivPdfUrl(raw, doi) {
  const fromDoi = doi && String(doi).match(ARXIV_DOI_RE);
  if (fromDoi) return `https://arxiv.org/pdf/${fromDoi[1]}`;
  const m = String(raw || '').match(ARXIV_RE);
  return m ? `https://arxiv.org/pdf/${m[1]}${m[2] || ''}` : null;
}

// Removes the reference list, so the judge never reads bibliography entries as evidence.
function bodyOnly(text) {
  const cut = text.search(/\n\s*(references|bibliography)\s*\n/i);
  return cut > 0 ? text.slice(0, cut) : text;
}

// Returns the paper's body text as chunks, or null when no open-access PDF can be read.
async function fetchFullText({ doi, raw }) {
  if (disabled()) return null;
  const url = arxivPdfUrl(raw, doi) || (await unpaywallPdfUrl(doi));
  if (!url) return null;
  try {
    const res = await getWithTimeout(url, 'application/pdf');
    if (!res.ok) return null;
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > MAX_PDF_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_PDF_BYTES || buf.subarray(0, 5).toString() !== '%PDF-') return null;
    const { text } = await extractPdfText(buf);
    const chunks = chunkSections([{ key: 'body', title: 'Full text', content: bodyOnly(text) }]);
    return chunks.length ? chunks : null;
  } catch {
    return null; // not readable, not open, timed out: the caller falls back to the abstract
  }
}

// The passages from a full text that best match a claim, joined for the judge.
function evidenceFor(claim, chunks, k = 4) {
  return retrieve(claim, chunks, k).map((c) => c.text).join('\n---\n');
}

module.exports = { fetchFullText, evidenceFor, arxivPdfUrl, bodyOnly };
