// Shared writing rules for every piece of generated text that a student reads.
// Keeps summaries, gaps, glossary entries and chat answers in one clear, consistent voice.
const WRITING_STYLE = [
  'Write like a clear, careful tutor: short, direct sentences in plain English.',
  'Lead with the main point. Do not open with filler such as "This section discusses", "The paper talks about" or "In conclusion".',
  'Use the active voice and say who did what, for example "The authors tested the model on three datasets".',
  'Keep one idea per sentence, and cut any word that adds nothing.',
  'Explain a technical term in a few words the first time it appears, or leave it out.',
  'Do not repeat the same phrase within a passage, and do not add praise, filler or stacked hedges such as "may potentially".',
  'Write plain prose only: no bullet points, headings, bold text or labels.',
].join(' ');

// Cleans raw PDF text before it is given to the model: joins words broken across lines,
// restores ligatures, removes citation brackets such as [12], and collapses spacing.
// The stored text is not changed; this only affects what the model reads.
function tidyForWriting(text) {
  return String(text || '')
    .replace(/(\w)-\s*\n\s*(\w)/g, '$1$2') // hyphenated line breaks: "appli-\ncation" -> "application"
    .replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬀ/g, 'ff').replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl')
    .replace(/\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\]/g, '') // citation markers
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([.,;:])/g, '$1') // space left behind by a removed citation
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

module.exports = { WRITING_STYLE, tidyForWriting };
