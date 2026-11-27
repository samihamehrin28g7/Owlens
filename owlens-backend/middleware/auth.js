const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const { User } = require('../models');
const asyncHandler = require('../utils/asyncHandler');

// Verifies the Bearer JWT, then loads the user fresh from the DB so that
// suspensions and role changes take effect immediately (not after token expiry).
module.exports = asyncHandler(async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ message: 'Please log in to continue.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
  }

  const user = await User.findById(payload.sub);
  if (!user) return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
  if (user.status === 'suspended') {
    return res.status(403).json({ message: 'This account is suspended. Contact support.' });
  }

  req.user = user;
  next();
});
