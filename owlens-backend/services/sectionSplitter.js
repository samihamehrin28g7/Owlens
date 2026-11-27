// Heuristic, dependency-free section splitter for academic papers (FR-03).
// It is deliberately conservative: when unsure, text stays inside the surrounding section.

const CANON = [
  ['abstract', /^abstract$/],
  ['introduction', /^introduction$/],
  ['related_work', /^(related works?|background|literature review|background and related work|prior work)$/],
  ['methodology', /^(methodology|methods?|materials and methods|methods and materials|experimental (setup|design|methods?)|research design|(proposed |our )?(approach|method)|model architecture)$/],
  ['results', /^(results?|findings|results and discussion|experiments?|experimental results|evaluation|empirical results)$/],
  ['discussion', /^discussion$/],
  ['limitations', /^(limitations?|limitations and future work|threats to validity)$/],
  ['conclusion', /^(conclusions?|concluding remarks|conclusions? and future work|summary and conclusions?|summary)$/],
  ['future_work', /^(future work|future directions)$/],
  ['acknowledgements', /^acknowledge?ments?$/],
  ['references', /^(references|bibliography|works cited)$/],
  ['appendix', /^(appendix|appendices|supplementary)\b.*$/],
];

const NUM_PREFIX = /^(?:(?:\d{1,2}(?:\.\d{1,2})*|[IVX]{1,5})[.)]?\s+)?(.+?)[\s:.]*$/;
const INLINE_ABSTRACT = /^abstract\s*[—–:.\-]\s*(\S.*)$/i;
const titleCase = (s) => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());

function classifyLine(line) {
  const t = line.trim();
  if (!t || t.length > 80) return null;

  const inline = t.match(INLINE_ABSTRACT);
  if (inline) return { key: 'abstract', title: 'Abstract', rest: inline[1] };

  const m = t.match(NUM_PREFIX);
  if (!m) return null;
  const heading = m[1].trim();
  const norm = heading.toLowerCase().replace(/\s+/g, ' ');
  for (const [key, re] of CANON) {
    if (re.test(norm)) return { key, title: key === 'appendix' ? titleCase(heading) : titleCase(norm) };
  }

  // Top-level numbered heading such as "3 Model Architecture" (sub-sections like 3.1 stay in their parent)
  if (/^\d{1,2}\.?\s+[A-Z][A-Za-z]/.test(t) && !/^\d{1,2}\.\d/.test(t)) {
    const words = heading.split(/\s+/).length;
    if (words <= 10 && !/[.!?,;]$/.test(t)) return { key: 'other', title: heading };
  }
  return null;
}

function normalise(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/([a-z])-\n([a-z])/g, '$1$2') // re-join words hyphenated across lines
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
}

const words = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);

function splitSections(rawText) {
  const lines = normalise(rawText).split('\n');
  const sections = [];
  let current = { key: 'front_matter', title: 'Front matter', lines: [] };
  let inReferences = false;

  const close = () => {
    const content = current.lines.join('\n').trim();
    if (content || current.key !== 'front_matter') {
      sections.push({ key: current.key, title: current.title, content, wordCount: words(content) });
    }
  };

  for (const line of lines) {
    const h = classifyLine(line);
    // Once the reference list starts, only an appendix can end it (reference titles can look like headings).
    if (h && inReferences && h.key !== 'appendix') {
      current.lines.push(line);
      continue;
    }
    if (h) {
      close();
      current = { key: h.key, title: h.title, lines: h.rest ? [h.rest] : [] };
      inReferences = h.key === 'references';
    } else {
      current.lines.push(line);
    }
  }
  close();
  return sections.filter((s) => s.content || s.key === 'references');
}

function guessTitle(rawText, metaTitle, fallback) {
  if (
    metaTitle && metaTitle.length >= 8 && metaTitle.length <= 300 &&
    !/^(untitled|microsoft word)/i.test(metaTitle) && !/\.(docx?|pdf|tex|dvi|indd)$/i.test(metaTitle)
  ) return metaTitle;

  const lines = normalise(rawText).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4);
  if (!lines.length) return fallback;
  let title = lines[0];
  const second = lines[1];
  if (
    second && title.length < 70 && second.length < 90 &&
    !/[,@\d]/.test(second) && !classifyLine(second) && !/^abstract/i.test(second)
  ) title += ' ' + second;
  title = title.replace(/\s+/g, ' ').trim();
  return title.length >= 4 && title.length <= 300 ? title : fallback;
}

module.exports = { splitSections, guessTitle, classifyLine };
