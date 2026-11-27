// Citation diagnostic report for Owlens. Read-only: it never changes the database.
//
// Run from the owlens-backend folder:
//   node scripts/citationReport.js --find "part of the paper title"   -> finds the paper and reports on it
//   node scripts/citationReport.js --recent 50                        -> lists the 50 most recent papers
//   node scripts/citationReport.js <24-character-paper-id>            -> reports on one paper by id
//   node scripts/citationReport.js                                    -> network and sample checks only

require('dotenv').config();
const mongoose = require('mongoose');

const SAMPLE_REFS = [
  { index: 1, raw: 'Vaswani, A., et al. Attention is all you need. Advances in Neural Information Processing Systems, 2017. doi:10.48550/arXiv.1706.03762' },
  { index: 2, raw: 'Devlin, J., et al. BERT: Pre-training of deep bidirectional transformers for language understanding. NAACL, 2019.' },
];

const HEADER = (t) => console.log(`\n==================== ${t} ====================`);
const short = (s, n = 110) => (String(s || '').length > n ? String(s).slice(0, n) + '…' : String(s || ''));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function checkNetwork() {
  HEADER('1. Network access from this machine');
  const urls = [
    'https://api.crossref.org/works/10.48550/arXiv.1706.03762',
    'https://api.openalex.org/works/https://doi.org/10.48550/arXiv.1706.03762',
    'https://api.semanticscholar.org/graph/v1/paper/search?query=attention&limit=1&fields=title',
    'https://api.unpaywall.org/v2/10.48550/arXiv.1706.03762?email=' + encodeURIComponent(process.env.CONTACT_EMAIL || 'test@example.com'),
  ];
  for (const url of urls) {
    const host = new URL(url).host;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Owlens/1.0' }, signal: AbortSignal.timeout(10000) });
      console.log(`  OK     HTTP ${res.status}  ${host}`);
    } catch (err) {
      const cause = err.cause ? err.cause.code || err.cause.message : err.message;
      console.log(`  FAILED ${host}  (${cause})`);
    }
  }
  console.log(`  OPENALEX_API_KEY set: ${Boolean(process.env.OPENALEX_API_KEY)}`);
  console.log(`  S2_API_KEY set:       ${Boolean(process.env.S2_API_KEY)}`);
  console.log(`  CONTACT_EMAIL set:    ${Boolean(process.env.CONTACT_EMAIL)}`);
  console.log(`  FULLTEXT_CHECK:       ${process.env.FULLTEXT_CHECK || '(on)'}`);
}

async function checkSampleLookups() {
  HEADER('2. Lookups for two well-known papers (expect status "confirmed")');
  const { lookupAbstract } = require('../services/citations');
  for (const ref of SAMPLE_REFS) {
    const r = await lookupAbstract(ref);
    console.log(`  ${short(ref.raw, 60)}`);
    console.log(`    status: ${r.status}`);
    if (r.title) console.log(`    title:  ${short(r.title, 90)}`);
    if (r.detail) console.log(`    detail: ${short(r.detail, 400)}`);
  }
}

async function connect() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set in .env');
  await mongoose.connect(process.env.MONGO_URI);
}

async function listPapers(query, limit) {
  const { Paper } = require('../models');
  return Paper.find(query).sort({ _id: -1 }).limit(limit).select('_id title status referenceCount').lean();
}

async function findPaper(text) {
  HEADER(`Papers whose title contains "${text}"`);
  const papers = await listPapers({ title: new RegExp(escapeRe(text), 'i') }, 20);
  if (!papers.length) console.log('  No paper matched. Try --recent 50 to see what is in the database.');
  for (const p of papers) console.log(`  ${p._id}  refs=${p.referenceCount}  status=${p.status}  "${short(p.title, 70)}"`);
  if (papers.length === 1) return papers[0]._id.toString();
  if (papers.length > 1) console.log('\n  More than one paper matched. Use a longer title, or copy the id of the one you want.');
  return null;
}

async function paperReport(paperId) {
  HEADER(`3. Stored results for paper ${paperId}`);
  const { Paper, Citation } = require('../models');
  const paper = await Paper.findById(paperId).select('title status referenceCount references').lean();
  if (!paper) {
    console.log('  No paper with that id.');
    return;
  }
  console.log(`  Title: ${short(paper.title, 100)}`);
  console.log(`  Status: ${paper.status}`);
  const refs = paper.references || [];
  console.log(`  References stored on the paper: ${refs.length} (referenceCount field: ${paper.referenceCount})`);

  console.log('\n  First 3 references as parsed:');
  refs.slice(0, 3).forEach((r) => console.log(`    [${r.index}] doi=${r.doi || '-'} year=${r.year || '-'}  ${short(r.raw, 110)}`));

  const rows = await Citation.find({ paper: paperId }).lean();
  console.log(`\n  Citation rows stored: ${rows.length}`);
  const count = (arr, key) => arr.reduce((m, x) => ((m[x[key]] = (m[x[key]] || 0) + 1), m), {});
  console.log('  By verdict:          ', count(rows, 'verdict'));
  console.log('  By source level:     ', count(rows, 'sourceLevel'));
  console.log('  By checker version:  ', count(rows, 'checkVersion'), '(current version is 5)');

  const refRows = new Map();
  rows.forEach((r) => { if (!refRows.has(r.citedReference)) refRows.set(r.citedReference, r.referenceStatus || '(none)'); });
  console.log(`  Distinct references: ${refRows.size}`);
  console.log('  Reference status:    ', [...refRows.values()].reduce((m, s) => ((m[s] = (m[s] || 0) + 1), m), {}));

  const reasons = rows.filter((r) => r.verdict === 'unverifiable').reduce((m, r) => {
    const key = short(r.reason, 160);
    m[key] = (m[key] || 0) + 1;
    return m;
  }, {});
  console.log('\n  Why claims are unverifiable (most common first):');
  Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([reason, n]) => console.log(`    ${n} x  ${reason}`));
}

(async () => {
  const [flag, value] = [process.argv[2], process.argv[3]];
  if (flag === '--recent') {
    await connect();
    HEADER('Recent papers');
    for (const p of await listPapers({}, Number(value) || 10)) console.log(`  ${p._id}  refs=${p.referenceCount}  status=${p.status}  "${short(p.title, 60)}"`);
    return;
  }

  await checkNetwork();
  await checkSampleLookups();

  if (flag === '--find') {
    if (!value) throw new Error('Give part of the paper title after --find, in quotes.');
    await connect();
    const id = await findPaper(value);
    if (id) await paperReport(id);
  } else if (flag) {
    await connect();
    await paperReport(flag);
  } else {
    console.log('\nTip: run with --find "part of the title" to report on a paper.');
  }
})()
  .catch((err) => { console.error('\nReport failed:', err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect().catch(() => {}));
