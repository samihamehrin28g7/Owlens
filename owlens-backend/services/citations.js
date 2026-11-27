// FR-06 (abstract level): check each citation against the cited paper's abstract.
// Lookup order: DOI in the reference (Crossref, OpenAlex), then title search (Crossref, OpenAlex),
// then Semantic Scholar when a matching paper has no abstract in the first sources.
// All sources are free. Full-text retrieval and user-uploaded PDFs are not implemented yet.
const { Citation } = require('../models');
const { completeJSON } = require('./llm');
const { bodyText, mapLimit } = require('./analysisCore');
const { cleanForClaims } = require('./textCleanup');
const { collectClaims, titleMatches, rebuildAbstract, supportPercent } = require('./analysisText');
const { fetchFullText, evidenceFor } = require('./openAccess');

const LOOKUP_TIMEOUT_MS = 10_000;
const CONCURRENCY = 4;
const SEARCH_ROWS = 5;
const S2_MIN_INTERVAL_MS = 1100; // Semantic Scholar's unauthenticated limit is about 1 request per second
// Bump this whenever the checking logic changes. Papers whose rows are older are re-checked when opened.
const CHECK_VERSION = 6;
const VERDICT_TO_COLOUR = { supported: 'green', partial: 'yellow', not_supported: 'red', unverifiable: 'grey' };

const REASONS = {
  no_abstract: 'The cited paper was found, but no free abstract is available, so this claim could not be checked.',
  not_found: 'The cited paper could not be matched in Crossref, OpenAlex or Semantic Scholar, so this claim could not be checked.',
  error: 'The lookup services did not respond, so this claim could not be checked. Try again later.',
};

const DOI_RE = /\b10\.\d{4,9}\/[^\s"<>]+/;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const polite = () => (process.env.CONTACT_EMAIL ? { mailto: process.env.CONTACT_EMAIL } : {});

function extractDoi(raw) {
  const m = String(raw).match(DOI_RE);
  return m ? m[0].replace(/[.,;:)\]]+$/, '') : null;
}

// JSON request with a timeout. Returns { data } on success, or { error: true } for any failure.
const RETRIES = 2; // rate limits and server errors are retried with a short wait
const OPENALEX_DAILY_LIMIT = 'OpenAlex free daily limit reached. Add OPENALEX_API_KEY to the backend .env (a free key from openalex.org) and re-run.';
// Once the daily budget is used up, OpenAlex is skipped until this time, so a run does not hammer it.
// The quota resets daily, so the block expires after an hour and is re-tested rather than lasting forever.
const OPENALEX_RETRY_MS = 60 * 60 * 1000;
let openalexBlockedUntil = 0;
const openalexKey = () => (process.env.OPENALEX_API_KEY ? { api_key: process.env.OPENALEX_API_KEY } : {});

async function getJson(url, headers = {}) {
  const isOpenAlex = url.includes('api.openalex.org');
  if (isOpenAlex && Date.now() < openalexBlockedUntil) return { error: OPENALEX_DAILY_LIMIT };
  let last = { error: 'no response' };
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500 * attempt));
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Owlens/1.0', ...headers }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
      if (res.status === 404) return { notFound: true };
      if (res.status === 429) {
        const body = await res.text().catch(() => '');
        if (/daily_budget|Insufficient budget/i.test(body)) {
          if (isOpenAlex) openalexBlockedUntil = Date.now() + OPENALEX_RETRY_MS;
          return { error: OPENALEX_DAILY_LIMIT };
        }
        last = { error: 'HTTP 429 (too many requests)' };
        continue;
      }
      if (res.status >= 500) { last = { error: `HTTP ${res.status}` }; continue; }
      if (!res.ok) return { error: `HTTP ${res.status}` };
      return { data: await res.json() };
    } catch (err) {
      last = { error: err && err.name === 'TimeoutError' ? 'timed out' : `network error (${err && err.message ? err.message : 'unknown'})` };
    }
  }
  return last;
}

// Crossref abstracts are JATS XML. Remove the tags.
const crossrefYear = (m) => {
  const parts = (m.issued && m.issued['date-parts'] && m.issued['date-parts'][0]) || [];
  return parts[0];
};

// A candidate matches when its title is near-identical to the reference, or when most of its title
// words appear in the reference and the year or DOI also appears there. The second rule catches
// titles that were shortened, subtitled, or split by PDF line breaks.
function matchesReference(c, raw) {
  if (!c || !c.title) return false;
  if (titleMatches(c.title, raw)) return true;
  const words = String(c.title).toLowerCase().replace(/[^\p{L}\d\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 3);
  if (words.length < 3) return false;
  const hay = String(raw).toLowerCase().replace(/[^\p{L}\d\s]/gu, ' ');
  const overlap = words.filter((w) => hay.includes(w)).length / words.length;
  const yearHit = c.year && new RegExp(`\\b${c.year}\\b`).test(raw);
  const doiHit = c.doi && String(raw).toLowerCase().includes(String(c.doi).toLowerCase());
  return overlap >= 0.6 && Boolean(yearHit || doiHit);
}

const stripJats = (s) => (s ? clean(String(s).replace(/<[^>]+>/g, ' ')) : '');

async function crossrefByDoi(doi) {
  const r = await getJson(`https://api.crossref.org/works/${encodeURI(doi)}?${new URLSearchParams(polite())}`);
  if (r.error || r.notFound) return r;
  const m = r.data.message || {};
  return { candidates: [{ title: clean((m.title || [])[0]), abstract: stripJats(m.abstract), doi, year: crossrefYear(m) }] };
}

async function crossrefSearch(raw) {
  const params = new URLSearchParams({ 'query.bibliographic': raw.slice(0, 300), rows: String(SEARCH_ROWS), ...polite() });
  const r = await getJson(`https://api.crossref.org/works?${params}`);
  if (r.error) return r;
  const items = (r.data.message && r.data.message.items) || [];
  return { candidates: items.map((m) => ({ title: clean((m.title || [])[0]), abstract: stripJats(m.abstract), doi: m.DOI || null, year: crossrefYear(m) })) };
}

async function openalexByDoi(doi) {
  const r = await getJson(`https://api.openalex.org/works/https://doi.org/${doi}?${new URLSearchParams({ ...polite(), ...openalexKey() })}`);
  if (r.error || r.notFound) return r;
  return { candidates: [{ title: clean(r.data.display_name), abstract: rebuildAbstract(r.data.abstract_inverted_index), doi, year: r.data.publication_year }] };
}

async function openalexSearch(raw) {
  const params = new URLSearchParams({ search: raw.slice(0, 300), 'per-page': String(SEARCH_ROWS), select: 'display_name,abstract_inverted_index,doi', ...polite(), ...openalexKey() });
  const r = await getJson(`https://api.openalex.org/works?${params}`);
  if (r.error) return r;
  return { candidates: (r.data.results || []).map((w) => ({ title: clean(w.display_name), abstract: rebuildAbstract(w.abstract_inverted_index), doi: w.doi || null, year: w.publication_year })) };
}

// Semantic Scholar is rate limited, so requests run one at a time, spaced out.
let s2Chain = Promise.resolve();
function s2Throttled(task) {
  const run = s2Chain.then(task);
  s2Chain = run.then(() => new Promise((r) => setTimeout(r, S2_MIN_INTERVAL_MS)), () => new Promise((r) => setTimeout(r, S2_MIN_INTERVAL_MS)));
  return run;
}

async function semanticScholarAbstract(title) {
  const headers = process.env.S2_API_KEY ? { 'x-api-key': process.env.S2_API_KEY } : {};
  const params = new URLSearchParams({ query: title.slice(0, 300), limit: '3', fields: 'title,abstract' });
  const r = await s2Throttled(() => getJson(`https://api.semanticscholar.org/graph/v1/paper/search?${params}`, headers));
  if (r.error || r.notFound) return null;
  const hit = (r.data.data || []).find((p) => p.abstract && titleMatches(p.title || '', title));
  return hit ? clean(hit.abstract) : null;
}

// Looks the reference up in free databases, one source at a time, and stops as soon as a matching
// paper with an abstract is found. Running every source at once wasted the OpenAlex daily quota
// on references that Crossref had already matched.
// Returns { status: 'confirmed', title, abstract, doi } or { status: 'no_abstract' | 'not_found' | 'error', detail }.
async function lookupAbstract(ref) {
  const raw = ref.raw;
  const doi = extractDoi(raw);
  const steps = [];
  if (doi) steps.push(['Crossref by DOI', () => crossrefByDoi(doi)]);
  steps.push(['Crossref search', () => crossrefSearch(raw)]);
  if (doi) steps.push(['OpenAlex by DOI', () => openalexByDoi(doi)]);
  steps.push(['OpenAlex search', () => openalexSearch(raw)]);

  const outcomes = [];
  const matched = [];
  let failed = 0;
  for (const [name, run] of steps) {
    let r;
    try {
      r = await run();
    } catch (err) {
      r = { error: `unexpected error (${err && err.message})` };
    }
    if (r.error) {
      failed++;
      outcomes.push(`${name}: ${r.error}`);
    } else if (r.notFound) {
      outcomes.push(`${name}: not found`);
    } else {
      const candidates = r.candidates || [];
      const hits = candidates.filter((c) => matchesReference(c, raw));
      outcomes.push(`${name}: ${candidates.length} result(s), ${hits.length} matched the reference title`);
      matched.push(...hits);
    }
    const withAbstract = matched.find((c) => c.abstract);
    if (withAbstract) {
      return { status: 'confirmed', title: withAbstract.title, abstract: withAbstract.abstract, doi: withAbstract.doi || doi, detail: outcomes.join('; ') };
    }
  }
  const detail = outcomes.join('; ');

  if (matched.length) {
    // A matching paper exists but no database returned its abstract. Semantic Scholar is tried last.
    const s2 = await semanticScholarAbstract(matched[0].title);
    if (s2) return { status: 'confirmed', title: matched[0].title, abstract: s2, doi: matched[0].doi || doi, detail };
    return { status: 'no_abstract', title: matched[0].title, detail: `${detail}; Semantic Scholar: no abstract`, doi: matched[0].doi || doi };
  }
  return { status: failed === steps.length ? 'error' : 'not_found', detail };
}

const JUDGE_SYSTEM = [
  'You check whether a cited paper supports a claim made by another paper.',
  'Use only the cited text provided (an abstract or passages from the cited paper). Never assume details it does not give.',
  'Verdicts: "supported" when the abstract clearly supports the claim;',
  '"partial" when it supports only part of the claim or only indirectly;',
  '"not_supported" when it contradicts the claim or clearly does not cover it.',
  'Respond with JSON: {"verdict": "supported" | "partial" | "not_supported", "reason": "one short sentence"}.',
].join(' ');

async function judge(claim, evidence) {
  const { data } = await completeJSON({
    system: JUDGE_SYSTEM,
    prompt: `Claim: ${claim}\n\nCited paper text: ${evidence}`,
    maxTokens: 800, // reasoning models use part of this budget for thinking
    validate: (d) =>
      ['supported', 'partial', 'not_supported'].includes(d.verdict) && typeof d.reason === 'string'
        ? true
        : 'verdict must be supported, partial or not_supported, with a reason',
  });
  return data;
}

// Several claims are judged in one LLM call. One call per claim made long reports take many minutes,
// because every call waits for the model and many are rate limited. Each item is still judged on its own.
const BATCH_SIZE = 4; // small batches keep each request under free-tier token limits
const JUDGE_CONCURRENCY = 3;
const EVIDENCE_CHARS = 1500; // evidence per claim sent to the judge in a batch
const VERDICTS = ['supported', 'partial', 'not_supported'];

const BATCH_SYSTEM = [
  'You check whether cited papers support claims made by another paper.',
  'You receive several numbered items. Judge each item only from its own cited text, and never assume details it does not give.',
  'Verdicts: \"supported\" when the cited text clearly supports the claim;',
  '\"partial\" when it supports only part of the claim or only indirectly;',
  '\"not_supported\" when it contradicts the claim or clearly does not cover it.',
  'Respond with JSON: {\"results\": [{\"id\": <item number>, \"verdict\": \"supported\" | \"partial\" | \"not_supported\", \"reason\": \"one short sentence\"}]} with exactly one result for every item.',
].join(' ');

// Returns a Map from item id to { verdict, reason }. Throws if the reply is unusable,
// so the caller can judge those items one by one instead.
async function judgeBatch(items) {
  const prompt = items
    .map((it) => `Item ${it.id}\nClaim: ${it.claim}\n\nCited paper text: ${String(it.evidence).slice(0, EVIDENCE_CHARS)}`)
    .join('\n\n---\n\n');
  const { data } = await completeJSON({
    system: BATCH_SYSTEM,
    prompt,
    maxTokens: 600 + 250 * items.length, // reasoning models use part of this budget for thinking
    validate: (d) => {
      if (!d || !Array.isArray(d.results)) return 'expected a results list';
      const ok = items.every((it) =>
        d.results.some((r) => Number(r && r.id) === it.id && VERDICTS.includes(r.verdict) && typeof r.reason === 'string')
      );
      return ok ? true : 'every item needs a verdict (supported, partial or not_supported) and a reason';
    },
  });
  const out = new Map();
  for (const it of items) {
    const r = data.results.find((x) => Number(x && x.id) === it.id);
    out.set(it.id, { verdict: r.verdict, reason: r.reason });
  }
  return out;
}

// Reason text for a row whose reference was not confirmed, including what each source reported.
function withDetail(found) {
  const base = REASONS[found.status] || REASONS.not_found;
  return found.detail ? `${base} Checked: ${found.detail}.`.slice(0, 500) : base;
}

async function produceCitations(paper) {
  const refs = paper.references || [];
  const claims = collectClaims(cleanForClaims(bodyText(paper)), refs);

  // Each reference is looked up once, even if several claims cite it.
  const lookups = new Map();
  const getLookup = (ref) => {
    if (!lookups.has(ref.index)) lookups.set(ref.index, lookupAbstract(ref));
    return lookups.get(ref.index);
  };
  // Open-access full text is fetched at most once per reference, and only for references that were found.
  const fullTexts = new Map();
  const getFullText = (ref, found) => {
    if (!fullTexts.has(ref.index)) {
      fullTexts.set(ref.index, fetchFullText({ doi: found.doi || ref.doi || extractDoi(ref.raw), raw: ref.raw }));
    }
    return fullTexts.get(ref.index);
  };

  console.log(`[analysis] citations ${paper._id}: ${refs.length} references, ${claims.length} claims to check`);

  // Phase 1: find the evidence for each claim. Lookups are cached per reference, so this is quick.
  const prepared = await mapLimit(claims, CONCURRENCY, async ({ claim, ref }) => {
    const found = await getLookup(ref);
    const referenceStatus = found.status === 'confirmed' || found.status === 'no_abstract' ? 'confirmed' : found.status;
    const unverifiable = { verdict: 'unverifiable', reason: withDetail(found), referenceStatus, sourceLevel: 'abstract_only' };
    if (found.status !== 'confirmed' && found.status !== 'no_abstract') return { claim, unverifiable };
    // Prefer open-access full text: the judge reads the passages that best match the claim.
    const chunks = await getFullText(ref, found);
    const passages = chunks ? evidenceFor(claim, chunks) : '';
    const evidence = passages || found.abstract;
    if (!evidence) return { claim, unverifiable };
    return { claim, evidence, referenceStatus, sourceLevel: passages ? 'full_text' : 'abstract_only' };
  });

  // Phase 2: judge the claims that have evidence, several per LLM call.
  const toJudge = prepared.map((p, id) => ({ ...p, id })).filter((p) => !p.unverifiable);
  const batches = [];
  for (let i = 0; i < toJudge.length; i += BATCH_SIZE) batches.push(toJudge.slice(i, i + BATCH_SIZE));
  const verdicts = new Map();
  let judged = 0;
  await mapLimit(batches, JUDGE_CONCURRENCY, async (batch) => {
    let got = new Map();
    try {
      got = await judgeBatch(batch);
    } catch (err) {
      console.error(`[analysis] citations ${paper._id}: batch judge failed, judging one by one: ${err && err.message}`);
    }
    for (const item of batch) {
      if (got.has(item.id)) {
        verdicts.set(item.id, got.get(item.id));
        continue;
      }
      try {
        verdicts.set(item.id, await judge(item.claim, item.evidence));
      } catch (err) {
        console.error(`[analysis] citations ${paper._id}: judge failed: ${err && err.message}`);
        verdicts.set(item.id, null);
      }
    }
    judged += batch.length;
    console.log(`[analysis] citations ${paper._id}: ${judged} of ${toJudge.length} claims judged`);
  });

  const results = prepared.map((p, id) => {
    if (p.unverifiable) return p.unverifiable;
    const v = verdicts.get(id);
    if (!v) {
      return {
        verdict: 'unverifiable',
        reason: 'The claim could not be judged because the AI check failed. Try running the analysis again.',
        referenceStatus: p.referenceStatus,
        sourceLevel: p.sourceLevel,
      };
    }
    return { verdict: v.verdict, reason: v.reason, referenceStatus: p.referenceStatus, sourceLevel: p.sourceLevel };
  });

  // Every reference in the list gets an existence check, even when no citing sentence was found for it.
  // This is free (no LLM call), so it covers the whole reference list, not just the claims.
  const claimedIndexes = new Set(claims.map((c) => c.ref.index));
  const unclaimed = refs.filter((r) => !claimedIndexes.has(r.index));
  const existence = await mapLimit(unclaimed, 2, async (ref) => getLookup(ref));
  console.log(`[analysis] citations ${paper._id}: reference existence checked for ${unclaimed.length} uncited references`);

  await Citation.deleteMany({ paper: paper._id });
  const docs = claims.map(({ claim, ref }, i) => ({
    paper: paper._id,
    claimText: claim.slice(0, 1000),
    citedReference: ref.raw.slice(0, 500),
    sourceLevel: results[i].sourceLevel || 'abstract_only',
    verdict: results[i].verdict,
    referenceStatus: results[i].referenceStatus,
    checkVersion: CHECK_VERSION,
    colour: VERDICT_TO_COLOUR[results[i].verdict],
    reason: String(results[i].reason || '').slice(0, 500),
  }));
  const existenceDocs = unclaimed.map((ref, i) => {
    const found = existence[i];
    const confirmed = found.status === 'confirmed' || found.status === 'no_abstract';
    return {
      paper: paper._id,
      claimText: 'Reference list entry: no citing sentence was found in the text to check it against.',
      citedReference: ref.raw.slice(0, 500),
      sourceLevel: 'abstract_only',
      verdict: 'unverifiable',
      referenceStatus: confirmed ? 'confirmed' : found.status,
      checkVersion: CHECK_VERSION,
      colour: VERDICT_TO_COLOUR.unverifiable,
      reason: confirmed
        ? 'The reference was found in a free scholarly database, but no sentence in the text cites it, so no claim was checked.'
        : withDetail(found).slice(0, 500),
    };
  });
  const all = [...docs, ...existenceDocs];
  if (all.length) await Citation.insertMany(all);
}

module.exports = { produceCitations, supportPercent, lookupAbstract, extractDoi, CHECK_VERSION };