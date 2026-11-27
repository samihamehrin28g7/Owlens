// Public read of the editable site pages (About, Terms, Privacy, Contact, FAQ).
const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { SiteContent } = require('../models');
const { KEYS, defaultFor } = require('../services/siteDefaults');

const router = express.Router();

router.get('/:key', asyncHandler(async (req, res) => {
  const key = req.params.key;
  if (!KEYS.includes(key)) return res.status(404).json({ message: 'Page not found.' });
  const doc = await SiteContent.findOne({ key }).lean();
  res.json({ key, content: doc ? doc.value : defaultFor(key), updatedAt: doc ? doc.updatedAt : null });
}));

module.exports = router;
