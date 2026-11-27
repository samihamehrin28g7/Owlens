const { audit } = require('../utils/audit');

// Use after middleware/auth.js. NFR-S4: non-admin access is denied and logged.
module.exports = async function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  await audit(req, {
    action: 'admin.access_denied',
    targetType: 'route',
    targetId: `${req.method} ${req.originalUrl}`,
    outcome: 'denied',
  });
  return res.status(403).json({ message: 'You do not have permission to view this page.' });
};
