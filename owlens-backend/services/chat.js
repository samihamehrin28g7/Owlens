// FR-07: answers from the most relevant passages only, and saves the conversation.
const { ChatMessage } = require('../models');
const { complete, LLMError } = require('./llm');
const { chunkSections, retrieve } = require('./analysisText');
const { WRITING_STYLE, tidyForWriting } = require('./writingStyle');

// The model sometimes adds markdown; the app shows plain text, so remove it.
const plainReply = (t) => String(t || '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/__(.+?)__/g, '$1')
  .replace(/^\s*#{1,6}\s*/gm, '')
  .replace(/^\s*[-*•]\s+/gm, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const SYSTEM = [
  'You answer questions about one research paper.',
  'Use only the numbered passages you are given. Never guess.',
  'If the passages do not contain the answer, reply exactly: This is not stated in the paper.',
  'The passages are the best matches found, so answer from them whenever they help, even if the wording differs from the question.',
  'The title of the paper is given with each question. For questions about the topic or what the paper is about, answer from the title and the abstract or introduction passages.',
  'Keep answers under 150 words and in plain English.',
  WRITING_STYLE,
].join(' ');

async function answerQuestion(paper, user, question) {
  // Greetings have no words the paper search can use, so answer them directly.
  if (/^\s*(hi+|hello|hey|yo|good (morning|afternoon|evening))\W*$/i.test(question)) {
    return { answer: 'Hi! Ask me any question about this paper and I will answer from its text.', sourceSection: '' };
  }
  // Recent turns give follow-up questions their context. The history must start with a user turn.
  let history = await ChatMessage.find({ paper: paper._id, user: user._id })
    .sort({ timestamp: -1 })
    .limit(6)
    .lean();
  history = history.reverse();
  while (history.length && history[0].role !== 'user') history.shift();

  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  const passages = retrieve(question, chunkSections(paper.sections), 6, lastUser ? lastUser.content : '');
  if (!passages.length) return { answer: 'This is not stated in the paper.', sourceSection: '' };

  const context = passages.map((p, i) => `[${i + 1}] (${p.section})\n${tidyForWriting(p.text)}`).join('\n\n');
  const messages = [
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: `Title of the paper: ${paper.title || 'unknown'}\n\nPassages from the paper:\n\n${context}\n\nQuestion: ${question}` },
  ];

  const reply = await complete({ system: SYSTEM, messages, maxTokens: 2000 }); // reasoning models spend part of this thinking
  if (!String(reply.text || '').trim()) throw new LLMError('bad_response', 'empty chat reply');
  const answer = plainReply(reply.text) || 'This is not stated in the paper.';
  const sources = [...new Set(passages.slice(0, 3).map((p) => p.section))].join(', ');
  return { answer, sourceSection: sources };
}

module.exports = { answerQuestion };
