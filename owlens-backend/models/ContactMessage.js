const mongoose = require('mongoose');
const { Schema } = mongoose;

// Messages from the public Contact form. Read and tracked by administrators in the admin panel.
const contactMessageSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  subject: { type: String, trim: true, maxlength: 150, default: '' },
  message: { type: String, required: true, maxlength: 3000 },
  status: { type: String, enum: ['new', 'read', 'replied'], default: 'new', index: true },
  ip: String,
  createdAt: { type: Date, default: Date.now, index: true },
});

module.exports = mongoose.model('ContactMessage', contactMessageSchema);
