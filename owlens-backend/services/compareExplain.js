// Explains the differences between two versions in simple English, for students.
// Works from the changes found by services/compare.js, so the AI only describes what really changed.
const { completeJSON } = require('./llm');
const { WRITING_STYLE } = require('./writingStyle');

const MAX_CHANGES = 15;   // keeps the request small and the reply readable
const MAX_CHARS = 400;    // per sentence sent to the model
const SYSTEM = [
  'You explain the changes between two versions of a research paper to a student who finds dense academic English hard to follow.',
  'Use very simple, common words and short sentences. Prefer "use" to "utilize", "show" to "demonstrate", "about" to "regarding", and "change" to "modification".',
  'Say what was added, removed or changed, and what the change means for the paper. Do not copy the long sentences back.',
  'Use only the changes you are given. Do not add facts, numbers or claims that are not in them.',
  WRITING_STYLE,
  'Respond with a JSON object: {"overview": "two or three short sentences on how much changed overall", "changes": [{"title": "at most six words", "explanation": "one or two short sentences"}]}.',
  'Return one entry in "changes" for each change you are given, in the same order.',
].join(' ');

const clip = (t) => String(t || '').slice(0, MAX_CHARS);

// One readable "before / after" description per change, from the grouped segments.
function describeChanges(segments) {
  return segments
    .filter((s) => s.type === 'change')
    .map((s) => {
      if (s.rewrites && s.rewrites.length) {
        const before = s.rewrites.map((tokens) => tokens.filter((w) => w.t !== 'ins').map((w) => w.text).join(' ')).join(' ');
        const after = s.rewrites.map((tokens) => tokens.filter((w) => w.t !== 'del').map((w) => w.text).join(' ')).join(' ');
        return { before: clip(before), after: clip(after) };
      }
      return { before: clip(s.removed.join(' ')), after: clip(s.added.join(' ')) };
    });
}

async function explainChanges(segments) {
  const changes = describeChanges(segments);
  if (!changes.length) return { overview: 'The two versions are identical.', changes: [] };

  const shown = changes.slice(0, MAX_CHANGES);
  const prompt = shown
    .map((c, i) => `Change ${i + 1}\nEarlier version: ${c.before || '(nothing)'}\nLater version: ${c.after || '(nothing)'}`)
    .join('\n\n') + (changes.length > shown.length ? `\n\n(${changes.length - shown.length} more changes were not included.)` : '');

  const { data } = await completeJSON({
    system: SYSTEM,
    prompt,
    maxTokens: 4000, // reasoning models spend part of this thinking; 1500 ran out before the JSON finished
    validate: (d) =>
      typeof d.overview === 'string' && d.overview.trim() && Array.isArray(d.changes) && d.changes.length
        ? true
        : 'expected an overview and a list of changes',
  });

  return {
    overview: data.overview.trim(),
    changes: data.changes
      .filter((c) => c && typeof c.title === 'string' && typeof c.explanation === 'string')
      .slice(0, MAX_CHANGES)
      .map((c) => ({ title: c.title.trim(), explanation: c.explanation.trim() })),
    total: changes.length,
  };
}

module.exports = { explainChanges };
