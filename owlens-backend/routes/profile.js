// Profile, plan usage history, and account deletion for the logged-in user.
const express = require('express');
const bcrypt = require('bcryptjs');
const auth = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { audit } = require('../utils/audit');
const { User, Paper, ChatMessage, UsageLog, Feedback, Subscription, Payment, ContactMessage, SharedLink } = require('../models');
const { deletePaperCascade } = require('../services/paperService');
const { getUserPlan, papersUsedThisMonth, checkAiQuota } = require('../services/billingService');

const router = express.Router();
router.use(auth);

const profileView = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  institution: u.institution || '',
  researchField: u.researchField || '',
  createdAt: u.createdAt,
});

router.get('/', (req, res) => res.json(profileView(req.user)));

router.patch('/', asyncHandler(async (req, res) => {
  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 100) return res.status(400).json({ message: 'Please enter your name (up to 100 characters).' });
  req.user.name = name;
  req.user.institution = typeof b.institution === 'string' ? b.institution.trim().slice(0, 150) : '';
  req.user.researchField = typeof b.researchField === 'string' ? b.researchField.trim().slice(0, 100) : '';
  await req.user.save();
  res.json(profileView(req.user));
}));

// Papers uploaded and chat questions asked per month (last six months), plus this month's plan usage.
router.get('/usage', asyncHandler(async (req, res) => {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const rows = await UsageLog.aggregate([
    { $match: { user: req.user._id, createdAt: { $gte: from }, action: { $in: ['upload', 'chat'] } } },
    { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' }, a: '$action' }, n: { $sum: 1 } } },
  ]);

  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const count = (action) => {
      const hit = rows.find((r) => r._id.y === y && r._id.m === m && r._id.a === action);
      return hit ? hit.n : 0;
    };
    months.push({ label: d.toLocaleString('en-US', { month: 'short' }), papers: count('upload'), chats: count('chat') });
  }

  const { plan } = await getUserPlan(req.user._id);
  const used = await papersUsedThisMonth(req.user._id);
  const limit = plan.papersPerMonth;
  res.json({
    plan: { name: plan.name },
    papersUsed: used,
    papersLimit: limit,
    percent: limit ? Math.min(100, Math.round((used / limit) * 100)) : 0,
    warning: limit > 0 && used / limit >= 0.8, // 80% of the monthly limit
    months,
    ai: { used: (await checkAiQuota(req.user._id, 0)).used, limit: (await checkAiQuota(req.user._id, 0)).limit },
  });
}));

// Deletes the account. Needs the current password and the word DELETE, so a stray request cannot remove it.
router.delete('/', asyncHandler(async (req, res) => {
  const b = req.body || {};
  if (b.confirm !== 'DELETE') return res.status(400).json({ message: 'Type DELETE to confirm.' });

  const user = await User.findById(req.user._id).select('+passwordHash');
  const ok = user && (await bcrypt.compare(typeof b.password === 'string' ? b.password : '', user.passwordHash));
  if (!ok) return res.status(400).json({ message: 'That password is not correct.' });

  await audit(req, { action: 'user.delete_self', targetType: 'user', targetId: user._id, details: { email: user.email } });

  const papers = await Paper.find({ user: user._id }).select('_id');
  for (const p of papers) await deletePaperCascade(p._id, user._id);

  await Promise.all([
    ChatMessage.deleteMany({ user: user._id }),
    UsageLog.deleteMany({ user: user._id }),
    Feedback.deleteMany({ user: user._id }),
    SharedLink.deleteMany({ owner: user._id }),
    Subscription.deleteMany({ user: user._id }),
    ContactMessage.deleteMany({ email: user.email }),
    Payment.updateMany({ user: user._id }, { $unset: { user: 1 } }), // keep for accounting, unlink from the person
  ]);
  await User.deleteOne({ _id: user._id });
  res.json({ deleted: true });
}));

module.exports = router;
