const mongoose = require('mongoose');
const { Schema } = mongoose;

// Thumbs up / down on AI output. kind 'summary' (refId = section key) or 'chat' (refId = ChatMessage id).
// One rating per user, paper, kind and refId; choosing the same rating again clears it.
const feedbackSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  paper: { type: Schema.Types.ObjectId, ref: 'Paper', required: true },
  kind: { type: String, enum: ['summary', 'chat'], required: true },
  refId: { type: String, required: true, maxlength: 64 },
  rating: { type: String, enum: ['up', 'down'], required: true },
  updatedAt: { type: Date, default: Date.now },
});

feedbackSchema.index({ user: 1, paper: 1, kind: 1, refId: 1 }, { unique: true });

module.exports = mongoose.model('Feedback', feedbackSchema);
