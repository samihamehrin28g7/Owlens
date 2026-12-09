const mongoose = require('mongoose');
const { Schema } = mongoose;

const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB (FR-03, SRS 2.5). Keep in sync with config/env.js and the frontend.

// Heading-based section produced by services/sectionSplitter.js
const sectionSchema = new Schema(
  {
    key: { type: String, required: true }, // abstract, introduction, methodology, results, ... other
    title: { type: String, required: true },
    content: { type: String, default: '' },
    wordCount: { type: Number, default: 0 },
  },
  { _id: false }
);

// One entry of the paper's reference list (used by citation verification, FR-06)
const referenceSchema = new Schema(
  {
    index: { type: Number, required: true },
    raw: { type: String, required: true },
    year: Number,
    doi: String,
  },
  { _id: false }
);

// FR-03, FR-09, SRS 3.4 (Paper)
const paperSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, default: 'Untitled paper', trim: true, maxlength: 300 },
  originalFileName: { type: String, trim: true, maxlength: 300 },
  filePath: { type: String, required: true },
  pdfUrl: { type: String },
  fileSizeBytes: { type: Number, required: true, min: 1, max: MAX_PDF_BYTES },
  extractedText: { type: String, select: false }, // large field, loaded only when needed
  sections: { type: [sectionSchema], select: false }, // large, loaded on demand
  references: { type: [referenceSchema], default: [] },
  pageCount: { type: Number, default: 0 },
  wordCount: { type: Number, default: 0 },
  referenceCount: { type: Number, default: 0 }, // denormalised so the dashboard list stays light
  status: {
    type: String,
    enum: ['processing', 'ready', 'failed'],
    default: 'processing',
  },
  failureReason: { type: String, maxlength: 300 },
  // Real progress of the extraction job (services/paperProcessor.js)
  progress: {
    percent: { type: Number, default: 0, min: 0, max: 100 },
    step: { type: String, default: 'Uploading' },
  },
  // State of the AI analysis (services/analysisRunner.js). parts[x] = pending | running | done | failed
  analysisJob: { type: Schema.Types.Mixed, default: {} },
  uploadedAt: { type: Date, default: Date.now },
  // Collections and tags: free-text labels such as a topic or course code (see routes/papers.js)
  tags: { type: [String], default: [] },
  // [{ page, offset }]: where each PDF page starts in extractedText (for page numbers in the analysis)
  pageStarts: { type: [Schema.Types.Mixed], select: false, default: [] },
  // Timestamps of finished analysis parts (summaries, gaps, citations, ...). See services/analysisCore.js
  analysis: { type: Schema.Types.Mixed, default: {} },
});

paperSchema.index({ user: 1, uploadedAt: -1 }); // dashboard list
paperSchema.index({ status: 1, uploadedAt: 1 }); // stale-job sweep at startup

module.exports = mongoose.model('Paper', paperSchema);
module.exports.MAX_PDF_BYTES = MAX_PDF_BYTES;
