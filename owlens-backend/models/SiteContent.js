const mongoose = require('mongoose');
const { Schema } = mongoose;

// Editable site text (About, Terms, Privacy, Contact, FAQ). One document per key.
// When no document exists yet, the defaults in services/siteDefaults.js are shown.
const siteContentSchema = new Schema({
  key: { type: String, required: true, unique: true },
  value: { type: Schema.Types.Mixed, required: true },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('SiteContent', siteContentSchema);
