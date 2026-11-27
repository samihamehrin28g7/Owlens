// Use after middleware/auth.js. Admin accounts manage the site; they cannot use member features
// (upload, analysis, AI, compare, sharing, feedback, billing checkout). Members are unaffected.
module.exports = function requireMember(req, res, next) {
  if (req.user && req.user.role !== 'admin') return next();
  return res.status(403).json({ message: 'Admin accounts manage the site and cannot use member features. Sign in with a member account.' });
};
