const mongoose = require('mongoose');
const { Schema } = mongoose;

// FR-07. Chat history is kept per paper and per user.
const chatMessageSchema = new Schema({
  paper: { type: Schema.Types.ObjectId, ref: 'Paper', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true, maxlength: 4000 },
  sourceSection: String, // section the answer was drawn from
  timestamp: { type: Date, default: Date.now },
});

chatMessageSchema.index({ paper: 1, timestamp: 1 });

module.exports = mongoose.model('ChatMessage', chatMessageSchema);
