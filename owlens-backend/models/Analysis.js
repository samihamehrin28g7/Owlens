const mongoose = require('mongoose');
const { Schema } = mongoose;

const SECTION_TYPES = ['abstract', 'methodology', 'findings', 'limitations', 'conclusion'];
const GAP_TYPES = ['limitation', 'unanswered_question', 'missing_area', 'future_work'];
const VERDICTS = ['supported', 'partial', 'not_supported', 'unverifiable'];
const SOURCE_LEVELS = ['full_text', 'abstract_only', 'user_supplied'];
const ELEMENT_TYPES = ['table', 'equation', 'figure'];
const METRICS = [
  'citation_support', // percentage
  'methodology_evidence',
  'numerical_consistency',
  'reproducibility',
  'claim_evidence_match',
  'research_question',
  'research_contribution',
  'writing_quality',
];

// Appendix A colour legend. Colour is derived from verdict.
const COLOUR_BY_VERDICT = {
  supported: 'green',
  partial: 'yellow',
  not_supported: 'red',
  unverifiable: 'grey',
};

const paperRef = { type: Schema.Types.ObjectId, ref: 'Paper', required: true, index: true };

// FR-04
const summarySchema = new Schema({
  paper: paperRef,
  sectionType: { type: String, enum: SECTION_TYPES, required: true },
  content: { type: String, default: 'Not stated in the paper' },
  // AI-inferred points, only for parts the paper does not state. Each quote is checked against the paper.
  inferred: { type: [{ text: String, section: String, quote: String }], default: [] },
  inferredParagraph: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});
summarySchema.index({ paper: 1, sectionType: 1 }, { unique: true });

// FR-05
const researchGapSchema = new Schema({
  paper: paperRef,
  gapType: { type: String, enum: GAP_TYPES, required: true },
  description: { type: String, required: true },
  sourcePassage: String,
  lowConfidence: { type: Boolean, default: false },
});
researchGapSchema.index({ paper: 1, gapType: 1 });

// FR-06, FR-12
const citationSchema = new Schema({
  paper: paperRef,
  claimText: { type: String, required: true },
  citedReference: { type: String, required: true },
  sourceLevel: { type: String, enum: SOURCE_LEVELS, required: true },
  verdict: { type: String, enum: VERDICTS, required: true },
  // Whether the cited reference exists in a free scholarly database, separate from the claim check
  referenceStatus: { type: String, enum: ['confirmed', 'not_found', 'error'] },
  // Which version of the checker produced this row. Older rows are re-checked automatically.
  checkVersion: { type: Number, default: 0 },
  colour: { type: String, enum: Object.values(COLOUR_BY_VERDICT) },
  reason: String,
  createdAt: { type: Date, default: Date.now },
});

// Keep colour consistent with verdict on every save
citationSchema.pre('validate', function (next) {
  if (this.isModified('verdict') || !this.colour) {
    this.colour = COLOUR_BY_VERDICT[this.verdict];
  }
  next();
});
citationSchema.index({ paper: 1, verdict: 1 });

// FR-08
const accuracyScoreSchema = new Schema({
  paper: paperRef,
  metricName: { type: String, enum: METRICS, required: true },
  value: {
    type: Number,
    min: 0,
    max: 100,
    default: null, // null means "not enough information" (FR-08 exception)
  },
  explanation: String,
});
accuracyScoreSchema.index({ paper: 1, metricName: 1 }, { unique: true });

// FR-11
const extractedElementSchema = new Schema({
  paper: paperRef,
  elementType: { type: String, enum: ELEMENT_TYPES, required: true },
  pageNumber: { type: Number, min: 1, required: true },
  content: { type: String, required: true }, // table rows/cols as JSON string, LaTeX, or figure caption + description
  linkedParagraph: String,
  confidence: { type: String, enum: ['high', 'low'], default: 'high' },
});
extractedElementSchema.index({ paper: 1, elementType: 1 });

module.exports = {
  Summary: mongoose.model('Summary', summarySchema),
  ResearchGap: mongoose.model('ResearchGap', researchGapSchema),
  Citation: mongoose.model('Citation', citationSchema),
  AccuracyScore: mongoose.model('AccuracyScore', accuracyScoreSchema),
  ExtractedElement: mongoose.model('ExtractedElement', extractedElementSchema),
  constants: { SECTION_TYPES, GAP_TYPES, VERDICTS, SOURCE_LEVELS, ELEMENT_TYPES, METRICS, COLOUR_BY_VERDICT },
};
