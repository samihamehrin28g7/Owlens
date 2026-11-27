const mongoose = require('mongoose');
const { Schema } = mongoose;

// Cached results of the AI extras, one document per paper. A result is generated once and reused,
// so opening the page again costs nothing. Regenerating (refresh) uses one AI extra again.
const paperAiSchema = new Schema({
  paper: { type: Schema.Types.ObjectId, ref: 'Paper', required: true, unique: true },
  glossary: { type: [Schema.Types.Mixed], default: [] },   // [{ term, definition }]
  translation: { type: Schema.Types.Mixed, default: null }, // { abstract, methodology, ..., generatedAt }
  review: { type: Schema.Types.Mixed, default: null },      // { structure, unclearClaims, missingCitations, referenceIssues, generatedAt }
  extraction: { type: Schema.Types.Mixed, default: null },  // { dataset, method, metric, result, generatedAt }
  related: { type: Schema.Types.Mixed, default: null },     // { source, items, fetchedAt } from OpenAlex / Semantic Scholar
  citationMatches: { type: [Schema.Types.Mixed], default: null }, // [{ index, status, meta }] from CrossRef
});

module.exports = mongoose.model('PaperAi', paperAiSchema);
