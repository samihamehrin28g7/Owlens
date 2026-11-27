// AI-inferred content for limitations or conclusions the paper does not state.
// Nothing here is the authors' words. Points must quote text that actually exists in the paper,
// and the paragraph is an unverified interpretation. Both are labelled as such in the UI.
const { Summary } = require('../models');
const { completeJSON } = require('./llm');

const MAX_POINTS = 3;
const CHUNK_CHARS = 10000;     // size of one chunk sent to the model for points
const MAX_REQUESTS = 5;        // up to ~50k characters; kept small so free-tier token limits are not hit
const PARAGRAPH_CHARS = 20000; // text sent for the written paragraph (60k was over free-tier request limits)
const MIN_QUOTE_CHARS = 20;
const EXCLUDED = ['references', 'acknowledgements', 'appendix'];

const PRIORITY = {
  limitations: ['limitations', 'discussion', 'conclusion', 'future_work', 'results'],
  conclusion: ['conclusion', 'discussion', 'future_work', 'results'],
};
const PART_HINT = {
  limitations: 'limitations, weaknesses, threats to validity or constraints',
  conclusion: 'conclusions or main takeaways',
};

const POINT_SYSTEM = [
  'You help students with a research paper whose text does not clearly state the requested part.',
  'Use only the section text you are given. If it supports no point, return an empty list.',
  'Each point needs a short quote copied word for word from that text. Never invent quotes.',
  'Respond with a JSON object: {"points": [{"text": "one plain English sentence", "quote": "exact words copied from the text"}]}.',
].join(' ');

const PARAGRAPH_SYSTEM = [
  'You help students with a research paper.',
  'Read the paper text and write 2 to 4 sentences about the requested part, in your own words.',
  'Start with "Based on the full text," and make clear this is your reading, not the authors\' statement.',
  'If the text does not discuss the part, say that it is not clearly stated.',
  'Respond with a JSON object: {"paragraph": "..."}.',
  'Apart from the required opening phrase, lead with the main point, use the active voice, and keep sentences short and plain.',
].join(' ');

// Matching only. Removes PDF artefacts so the same words compare equal:
// ligatures (ﬁ -> fi), curly quotes, dash variants, hyphenated line breaks, extra spaces, case, and punctuation.
const canon = (s) =>
  String(s)
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .toLowerCase();
const key = (s) => canon(s).replace(/[^\p{L}\p{N}]+/gu, '');

function chunksOf(sections) {
  const out = [];
  for (const s of sections) {
    if (EXCLUDED.includes(s.key) || !s.content || !s.content.trim()) continue;
    let buf = '';
    const flush = () => { if (buf.trim()) out.push({ key: s.key, title: s.title, text: buf.trim() }); buf = ''; };
    for (const para of s.content.split(/\n\s*\n/)) {
      let p = para;
      while (p.length > CHUNK_CHARS) {
        flush();
        out.push({ key: s.key, title: s.title, text: p.slice(0, CHUNK_CHARS) });
        p = p.slice(CHUNK_CHARS);
      }
      if ((buf + '\n\n' + p).length > CHUNK_CHARS) flush();
      buf += (buf ? '\n\n' : '') + p;
    }
    flush();
  }
  return out;
}

function prioritise(chunks, part) {
  const order = PRIORITY[part] || [];
  const rank = (c) => { const i = order.indexOf(c.key); return i === -1 ? order.length : i; };
  return chunks.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
}

async function askPoints(part, chunk) {
  const { data } = await completeJSON({
    system: POINT_SYSTEM,
    prompt: `Part to address: ${PART_HINT[part]}\n\nSection: ${chunk.title}\n\n${chunk.text}`,
    maxTokens: 800,
    validate: (d) =>
      d && Array.isArray(d.points) && d.points.every((p) => p && typeof p.text === 'string' && typeof p.quote === 'string')
        ? true
        : 'points must be a list of {text, quote}',
  });
  return data.points;
}

// A point is kept only if its quote really appears in the chunk it came from.
// The section label is set from that chunk, so a wrong section name from the model does not drop it.
function judge(points, chunk, stats) {
  const body = key(chunk.text);
  for (const p of points) {
    stats.returned++;
    if (!p.text.trim()) { stats.dropped.empty = (stats.dropped.empty || 0) + 1; continue; }
    const q = key(p.quote);
    if (q.length < MIN_QUOTE_CHARS) { stats.dropped.quoteTooShort = (stats.dropped.quoteTooShort || 0) + 1; continue; }
    if (!body.includes(q)) { stats.dropped.quoteNotFound = (stats.dropped.quoteNotFound || 0) + 1; continue; }
    if (key(p.section || '') !== key(chunk.title)) stats.relabelled++;
    stats.kept.push({ text: p.text.trim().slice(0, 400), section: chunk.title.slice(0, 120), quote: p.quote.trim().slice(0, 400) });
  }
}

async function inferPoints(part, sections) {
  const chunks = prioritise(chunksOf(sections), part).slice(0, MAX_REQUESTS);
  const stats = { requests: 0, failed: 0, returned: 0, relabelled: 0, kept: [], dropped: {} };
  for (const chunk of chunks) {
    if (stats.kept.length >= MAX_POINTS) break;
    stats.requests++;
    try {
      judge(await askPoints(part, chunk), chunk, stats);
    } catch (err) {
      stats.failed++;
      console.error(`[analysis] inferred ${part}: section "${chunk.title}" failed: ${err.message}`);
    }
  }
  const seen = new Set();
  const unique = stats.kept.filter((p) => { const k = key(p.quote); if (seen.has(k)) return false; seen.add(k); return true; });
  const final = unique.slice(0, MAX_POINTS);
  console.log(`[analysis] inferred ${part}: requests=${stats.requests} failed=${stats.failed} returned=${stats.returned} kept=${final.length} relabelled=${stats.relabelled} dropped=${JSON.stringify(stats.dropped)}`);
  return final;
}

async function writeParagraph(part, sections) {
  let text = '';
  for (const c of prioritise(chunksOf(sections), part)) {
    if ((text + c.text).length > PARAGRAPH_CHARS) break;
    text += `[${c.title}]\n${c.text}\n\n`;
  }
  if (!text) return '';
  const { data } = await completeJSON({
    system: PARAGRAPH_SYSTEM,
    prompt: `Part: ${PART_HINT[part]}\n\nPaper text:\n\n${text}`,
    maxTokens: 500,
    validate: (d) => (d && typeof d.paragraph === 'string' ? true : 'paragraph must be a string'),
  });
  return data.paragraph.trim().slice(0, 1200);
}

// `parts` lists summary parts whose stored text is "Not stated in the paper".
async function produceInferred(paper, parts) {
  const sections = paper.sections || [];
  if (!parts.length || !sections.length) return;

  for (const part of parts) {
    let points = [];
    let paragraph = '';
    try { points = await inferPoints(part, sections); } catch (err) { console.error(`[analysis] inferred ${part} points skipped:`, err.message); }
    try { paragraph = await writeParagraph(part, sections); } catch (err) { console.error(`[analysis] inferred ${part} paragraph skipped:`, err.message); }
    await Summary.updateOne(
      { paper: paper._id, sectionType: part },
      { $set: { inferred: points, inferredParagraph: paragraph } }
    );
  }
}

module.exports = { produceInferred, key };