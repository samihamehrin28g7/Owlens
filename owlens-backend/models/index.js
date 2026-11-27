const User = require('./User');
const Paper = require('./Paper');
const Analysis = require('./Analysis');
const ChatMessage = require('./Chat');
const Billing = require('./Billing');
const AuditLog = require('./AuditLog');
const Feedback = require('./Feedback');
const ContactMessage = require('./ContactMessage');
const SiteContent = require('./SiteContent');
const SharedLink = require('./SharedLink');
const PaperAi = require('./PaperAi');

module.exports = {
  User,
  Paper,
  ...Analysis,
  ChatMessage,
  ...Billing,
  AuditLog,
  Feedback,
  ContactMessage,
  SiteContent,
  SharedLink,
  PaperAi,
};
