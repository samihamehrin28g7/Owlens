// Removes page furniture from extracted text before claims are read out of it.
// Used only for claim extraction, so stored text and page offsets are not changed.

// Lines that are clearly not part of the argument: author notes, journal footers, page numbers, keyword lists.
const FURNITURE = [
  /extended author information/i,
  /\b(?:19|20)\d{2}\)\s*\d+:\d+\s*[–-]\s*\d+/,            // journal footer, e.g. "Education and Information Technologies (2025) 30:4493–4518"
  /^\s*\d{1,4}\s+\d{3,6}\s*$/,                           // page header such as "123 4494"
  /^\s*(?:keywords?|key words?)\b/i,                      // keyword list
  /^\s*(?:page\s+)?\d{1,4}\s*(?:of\s+\d{1,4})?\s*$/i,     // bare page number
];

const normalise = (line) => line.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

function cleanForClaims(text) {
  const lines = String(text || '').split(/\r?\n/);

  // Running headers and footers repeat on many pages, so a short line seen 3+ times is dropped.
  const counts = new Map();
  for (const line of lines) {
    const k = normalise(line);
    if (k && line.length <= 150) counts.set(k, (counts.get(k) || 0) + 1);
  }

  const kept = lines.filter((line) => {
    const t = line.trim();
    if (!t) return true;
    if (FURNITURE.some((re) => re.test(t))) return false;
    if (t.length <= 150 && (counts.get(normalise(t)) || 0) >= 3) return false;
    return true;
  });
  return kept.join('\n');
}

module.exports = { cleanForClaims };
