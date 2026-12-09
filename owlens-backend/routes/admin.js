// FR-14: administrator dashboard API. Every route needs a login AND the admin role;
// denied attempts and every change are written to the audit log (NFR-S4).
const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const asyncHandler = require('../utils/asyncHandler');
const { audit } = require('../utils/audit');
const { SMTP, isProd } = require('../config/env');
const { User, Paper, Payment, UsageLog, Plan } = require('../models');
const fs = require('fs/promises');
const { Feedback, Subscription } = require('../models');
const { deletePaperCascade } = require('../services/paperService');
const { processPaper } = require('../services/paperProcessor');
const { waitUntil } = require('@vercel/functions');

const router = express.Router();
router.use(auth, requireAdmin);

const COST_PER_1K_TOKENS = Number(process.env.COST_PER_1K_TOKENS) || 0;
const MONTHS = 6;
const startOfMonth = (d, back = 0) =>
  new Date(d.getFullYear(), d.getMonth() - back, 1);

router.get('/overview', asyncHandler(async (req, res) => {
  const now = new Date();
  const thisMonth = startOfMonth(now);
  const since30 = new Date(now.getTime() - 30 * 864e5);
  const chartFrom = startOfMonth(now, MONTHS - 1);

  const [
    totalUsers,
    newUsers,
    activeIds,
    totalPapers,
    analysedTotal,
    analysedThisMonth,
    failedPapers,
    revenueAll,
    revenueMonth,
    tokensAll,
    seriesRaw,
    planCurrency,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ createdAt: { $gte: thisMonth } }),
    UsageLog.distinct('user', { createdAt: { $gte: since30 } }),
    Paper.countDocuments(),
    Paper.countDocuments({ 'analysis.accuracy': { $exists: true } }),
    Paper.countDocuments({ 'analysis.accuracy': { $gte: thisMonth } }),
    Paper.countDocuments({
      $or: [
        { status: 'failed' },
        { 'analysisJob.status': 'failed' },
      ],
    }),
    Payment.aggregate([
      { $match: { status: 'paid' } },
      { $group: { _id: null, sum: { $sum: '$amount' } } },
    ]),
    Payment.aggregate([
      { $match: { status: 'paid', paidAt: { $gte: thisMonth } } },
      { $group: { _id: null, sum: { $sum: '$amount' } } },
    ]),
    UsageLog.aggregate([
      { $group: { _id: null, tokens: { $sum: '$tokensUsed' } } },
    ]),
    Paper.aggregate([
      { $match: { 'analysis.accuracy': { $gte: chartFrom } } },
      {
        $group: {
          _id: {
            y: { $year: '$analysis.accuracy' },
            m: { $month: '$analysis.accuracy' },
          },
          n: { $sum: 1 },
        },
      },
    ]),
    Plan.findOne({ price: { $gt: 0 } }).select('currency').lean(),
  ]);

  const series = [];

  for (let i = MONTHS - 1; i >= 0; i--) {
    const d = startOfMonth(now, i);
    const hit = seriesRaw.find(
      (r) => r._id.y === d.getFullYear() && r._id.m === d.getMonth() + 1
    );

    series.push({
      label: d.toLocaleString('en-US', { month: 'short' }),
      year: d.getFullYear(),
      count: hit ? hit.n : 0,
    });
  }

  const tokens = (tokensAll[0] && tokensAll[0].tokens) || 0;

  res.json({
    generatedAt: now,
    currency: (planCurrency && planCurrency.currency) || 'BDT',
    totalUsers,
    newUsersThisMonth: newUsers,
    activeUsers30d: activeIds.length,
    papersAnalysed: analysedTotal,
    papersAnalysedThisMonth: analysedThisMonth,
    totalPapers,
    revenue: (revenueAll[0] && revenueAll[0].sum) || 0,
    revenueThisMonth: (revenueMonth[0] && revenueMonth[0].sum) || 0,
    tokens,
    apiCost: COST_PER_1K_TOKENS
      ? (tokens / 1000) * COST_PER_1K_TOKENS
      : null,
    failedPapers,
    failureRate: totalPapers ? failedPapers / totalPapers : null,
    series,
  });
}));

const publicUser = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  createdAt: u.createdAt,
});

router.get('/users', asyncHandler(async (req, res) => {
  const q = typeof req.query.q === 'string'
    ? req.query.q.trim().slice(0, 100)
    : '';

  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const filter = q
    ? {
        $or: [
          { name: new RegExp(escaped, 'i') },
          { email: new RegExp(escaped, 'i') },
        ],
      }
    : {};

  const users = await User.find(filter)
    .sort({ createdAt: -1 })
    .limit(200);

  res.json({ users: users.map(publicUser) });
}));

router.patch('/users/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: 'User not found.' });
  }

  const target = await User.findById(req.params.id);

  if (!target) {
    return res.status(404).json({ message: 'User not found.' });
  }

  if (String(target._id) === String(req.user._id)) {
    return res.status(400).json({
      message: 'You cannot change your own role or status.',
    });
  }

  const { status, role } = req.body || {};
  const changes = {};

  if (status !== undefined) {
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({
        message: 'Status must be active or suspended.',
      });
    }

    changes.status = status;
  }

  if (role !== undefined) {
    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({
        message: 'Role must be user or admin.',
      });
    }

    changes.role = role;
  }

  if (!Object.keys(changes).length) {
    return res.status(400).json({ message: 'Nothing to change.' });
  }

  const before = {
    status: target.status,
    role: target.role,
  };

  Object.assign(target, changes);
  await target.save();

  await audit(req, {
    action: changes.role && !changes.status
      ? 'user.role_change'
      : changes.status === 'suspended'
        ? 'user.suspend'
        : 'user.restore',
    targetType: 'user',
    targetId: target._id,
    details: {
      from: before,
      to: changes,
      email: target.email,
    },
  });

  res.json({ user: publicUser(target) });
}));

// ----- Plans -----
const adminPlan = (p) => ({
  id: p._id,
  name: p.name,
  price: p.price,
  currency: p.currency,
  description: p.description || '',
  featured: !!p.featured,
  papersPerMonth: p.papersPerMonth,
  chatMessagesPerPaper:
    p.chatMessagesPerPaper == null ? null : p.chatMessagesPerPaper,
  features: p.features || [],
  active: p.active !== false,
  aiExtrasPerMonth:
    p.aiExtrasPerMonth == null ? 10 : p.aiExtrasPerMonth,
});

router.get('/plans', asyncHandler(async (req, res) => {
  res.json({
    plans: (await Plan.find().sort({ price: 1 })).map(adminPlan),
  });
}));

router.patch('/plans/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: 'Plan not found.' });
  }

  const plan = await Plan.findById(req.params.id);

  if (!plan) {
    return res.status(404).json({ message: 'Plan not found.' });
  }

  const b = req.body || {};

  const num = (v, min, name) => {
    const n = Number(v);

    if (!Number.isFinite(n) || n < min) {
      const e = new Error(
        `${name} must be a number of at least ${min}.`
      );
      e.status = 400;
      e.expose = true;
      throw e;
    }

    return n;
  };

  const before = adminPlan(plan);

  if (b.price !== undefined) {
    plan.price = num(b.price, 0, 'Price');
  }

  if (b.papersPerMonth !== undefined) {
    plan.papersPerMonth = Math.floor(
      num(b.papersPerMonth, 0, 'Papers per month')
    );
  }

  if (b.chatMessagesPerPaper !== undefined) {
    plan.chatMessagesPerPaper =
      b.chatMessagesPerPaper === null || b.chatMessagesPerPaper === ''
        ? null
        : Math.floor(
            num(
              b.chatMessagesPerPaper,
              0,
              'Chat messages per paper'
            )
          );
  }

  if (b.aiExtrasPerMonth !== undefined) {
    plan.aiExtrasPerMonth = Math.floor(
      num(b.aiExtrasPerMonth, 0, 'AI extras per month')
    );
  }

  if (b.description !== undefined) {
    plan.description = String(b.description).slice(0, 200);
  }

  if (b.features !== undefined) {
    if (!Array.isArray(b.features)) {
      return res.status(400).json({
        message: 'Features must be a list.',
      });
    }

    plan.features = b.features
      .map((f) => String(f).trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 12);
  }

  await plan.save();

  await audit(req, {
    action: 'plan.update',
    targetType: 'plan',
    targetId: plan._id,
    details: {
      name: plan.name,
      before,
      after: adminPlan(plan),
    },
  });

  res.json({ plan: adminPlan(plan) });
}));

// ----- Editable site content -----
const { SiteContent, ContactMessage, AuditLog } = require('../models');
const {
  KEYS,
  defaultFor,
  validateContent,
  cleanContent,
} = require('../services/siteDefaults');

router.get('/content', asyncHandler(async (req, res) => {
  const docs = await SiteContent.find({
    key: { $in: KEYS },
  }).lean();

  res.json({
    content: KEYS.map((key) => {
      const d = docs.find((x) => x.key === key);

      return {
        key,
        content: d ? d.value : defaultFor(key),
        updatedAt: d ? d.updatedAt : null,
      };
    }),
  });
}));

router.patch('/content/:key', asyncHandler(async (req, res) => {
  const key = req.params.key;

  if (!KEYS.includes(key)) {
    return res.status(404).json({ message: 'Page not found.' });
  }

  const problem = validateContent(key, req.body);

  if (problem) {
    return res.status(400).json({ message: problem });
  }

  const value = cleanContent(key, req.body);

  await SiteContent.updateOne(
    { key },
    { $set: { value, updatedAt: new Date() } },
    { upsert: true }
  );

  await audit(req, {
    action: 'content.update',
    targetType: 'content',
    targetId: key,
  });

  res.json({ key, content: value });
}));

// ----- Contact form messages -----
const MESSAGE_STATUSES = ['new', 'read', 'replied'];

router.get('/messages', asyncHandler(async (req, res) => {
  const filter = MESSAGE_STATUSES.includes(req.query.status)
    ? { status: req.query.status }
    : {};

  const messages = await ContactMessage.find(filter)
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  res.json({
    messages: messages.map((m) => ({
      id: m._id,
      name: m.name,
      email: m.email,
      subject: m.subject,
      message: m.message,
      status: m.status,
      createdAt: m.createdAt,
    })),
  });
}));

router.patch('/messages/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: 'Message not found.' });
  }

  const status = req.body && req.body.status;

  if (!MESSAGE_STATUSES.includes(status)) {
    return res.status(400).json({
      message: 'Status must be new, read or replied.',
    });
  }

  const m = await ContactMessage.findByIdAndUpdate(
    req.params.id,
    { status },
    { new: true }
  );

  if (!m) {
    return res.status(404).json({ message: 'Message not found.' });
  }

  res.json({ id: m._id, status: m.status });
}));

// Emails a reply to the person who wrote through the Contact form.
router.post('/messages/:id/reply', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: 'Message not found.' });
  }

  const text = typeof (req.body && req.body.reply) === 'string'
    ? req.body.reply.trim()
    : '';

  if (!text) {
    return res.status(400).json({ message: 'Write a reply first.' });
  }

  if (text.length > 5000) {
    return res.status(400).json({
      message: 'The reply is too long (5000 characters at most).',
    });
  }

  const m = await ContactMessage.findById(req.params.id);

  if (!m) {
    return res.status(404).json({ message: 'Message not found.' });
  }

  const quoted = String(m.message || '')
    .split('\n')
    .map((l) => '> ' + l)
    .join('\n');

  const mail = {
    from: SMTP.from,
    to: m.email,
    subject: 'Re: ' + (m.subject || 'your message to Owlens'),
    text:
      text +
      '\n\n--\nOn ' +
      new Date(m.createdAt).toUTCString() +
      ', you wrote:\n' +
      quoted,
  };

  let delivered = true;

  if (!SMTP.host) {
    if (isProd) {
      return res.status(503).json({
        message:
          'Email is not set up on the server (SMTP_HOST is empty), so the reply could not be sent.',
      });
    }

    console.log(
      '[contact reply] SMTP_HOST is not set. Reply to ' +
      m.email +
      ':\n' +
      mail.text
    );

    delivered = false;
  } else {
    try {
      const nodemailer = require('nodemailer');

      const transport = nodemailer.createTransport({
        host: SMTP.host,
        port: SMTP.port,
        secure: SMTP.port === 465,
        auth: SMTP.user
          ? { user: SMTP.user, pass: SMTP.pass }
          : undefined,
      });

      await transport.sendMail(mail);
    } catch (err) {
      console.error(
        '[contact reply] could not send email:',
        err.message
      );

      await audit(req, {
        action: 'message.reply',
        targetType: 'message',
        targetId: m._id,
        outcome: 'failed',
      });

      return res.status(502).json({
        message:
          'The email could not be sent. Check the SMTP settings on the server.',
      });
    }
  }

  m.status = 'replied';
  await m.save();

  await audit(req, {
    action: 'message.reply',
    targetType: 'message',
    targetId: m._id,
  });

  res.json({
    id: m._id,
    status: m.status,
    delivered,
  });
}));

// ----- Audit log viewer -----
const escapeRe = (s) =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/audit', asyncHandler(async (req, res) => {
  const pageSize = 50;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const filter = {};

  if (
    typeof req.query.action === 'string' &&
    req.query.action.trim()
  ) {
    filter.action = {
      $regex:
        '^' +
        escapeRe(req.query.action.trim().slice(0, 100)),
    };
  }

  if (['success', 'denied', 'failed'].includes(req.query.outcome)) {
    filter.outcome = req.query.outcome;
  }

  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    filter.actorEmail = {
      $regex: escapeRe(req.query.q.trim().slice(0, 100)),
      $options: 'i',
    };
  }

  const [total, entries] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
  ]);

  res.json({
    page,
    pageSize,
    total,
    entries: entries.map((a) => ({
      id: a._id,
      createdAt: a.createdAt,
      actorEmail: a.actorEmail,
      action: a.action,
      targetType: a.targetType,
      targetId: a.targetId,
      outcome: a.outcome,
      ip: a.ip,
    })),
  });
}));

// ----- Member detail -----
router.get('/users/:id/detail', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: 'User not found.' });
  }

  const user = await User.findById(req.params.id);

  if (!user) {
    return res.status(404).json({ message: 'User not found.' });
  }

  const [
    subscription,
    papers,
    paperCount,
    usage,
    usageTotal,
  ] = await Promise.all([
    Subscription.findOne({
      user: user._id,
      status: 'active',
    })
      .sort({ startDate: -1 })
      .populate('plan', 'name')
      .lean(),

    Paper.find({ user: user._id })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('title status createdAt')
      .lean(),

    Paper.countDocuments({ user: user._id }),

    UsageLog.find({ user: user._id })
      .sort({ createdAt: -1 })
      .limit(15)
      .lean(),

    UsageLog.aggregate([
      { $match: { user: user._id } },
      {
        $group: {
          _id: null,
          tokens: { $sum: '$tokensUsed' },
        },
      },
    ]),
  ]);

  res.json({
    user: publicUser(user),
    institution: user.institution || '',
    researchField: user.researchField || '',
    plan:
      subscription && subscription.plan
        ? subscription.plan.name
        : 'No active plan',
    papersCount: paperCount,
    tokensUsed: (usageTotal[0] && usageTotal[0].tokens) || 0,
    lastActivity: usage[0]
      ? usage[0].createdAt
      : papers[0]
        ? papers[0].createdAt
        : null,
    papers: papers.map((p) => ({
      id: p._id,
      title: p.title,
      status: p.status,
      createdAt: p.createdAt,
    })),
    usage: usage.map((u) => ({
      action: u.action,
      tokensUsed: u.tokensUsed,
      createdAt: u.createdAt,
    })),
  });
}));

// ----- Usage and cost over a period -----
router.get('/usage', asyncHandler(async (req, res) => {
  const days = Math.min(
    90,
    Math.max(1, parseInt(req.query.days, 10) || 30)
  );

  const since = new Date(Date.now() - days * 864e5);
  const match = {
    $match: {
      createdAt: { $gte: since },
    },
  };

  const [byDay, byAction, byUser, totals] = await Promise.all([
    UsageLog.aggregate([
      match,
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt',
            },
          },
          tokens: { $sum: '$tokensUsed' },
          calls: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),

    UsageLog.aggregate([
      match,
      {
        $group: {
          _id: '$action',
          tokens: { $sum: '$tokensUsed' },
          calls: { $sum: 1 },
        },
      },
      { $sort: { tokens: -1 } },
    ]),

    UsageLog.aggregate([
      match,
      {
        $group: {
          _id: '$user',
          tokens: { $sum: '$tokensUsed' },
          calls: { $sum: 1 },
        },
      },
      { $sort: { tokens: -1 } },
      { $limit: 10 },
    ]),

    UsageLog.aggregate([
      match,
      {
        $group: {
          _id: null,
          tokens: { $sum: '$tokensUsed' },
          calls: { $sum: 1 },
        },
      },
    ]),
  ]);

  const members = await User.find({
    _id: { $in: byUser.map((u) => u._id) },
  })
    .select('name email')
    .lean();

  const totalTokens = (totals[0] && totals[0].tokens) || 0;

  res.json({
    days,
    totalTokens,
    calls: (totals[0] && totals[0].calls) || 0,
    apiCost: COST_PER_1K_TOKENS
      ? (totalTokens / 1000) * COST_PER_1K_TOKENS
      : null,

    byDay: byDay.map((d) => ({
      day: d._id,
      tokens: d.tokens,
      calls: d.calls,
    })),

    byAction: byAction.map((a) => ({
      action: a._id,
      tokens: a.tokens,
      calls: a.calls,
    })),

    topUsers: byUser.map((u) => {
      const m = members.find(
        (x) => String(x._id) === String(u._id)
      );

      return {
        id: u._id,
        name: m ? m.name : 'Deleted user',
        email: m ? m.email : '—',
        tokens: u.tokens,
        calls: u.calls,
      };
    }),
  });
}));

// ----- Failed analyses -----
const failedFilter = {
  $or: [
    { status: 'failed' },
    { 'analysisJob.status': 'failed' },
  ],
};

router.get('/failed-papers', asyncHandler(async (req, res) => {
  const papers = await Paper.find(failedFilter)
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('user', 'name email')
    .lean();

  res.json({
    papers: papers.map((p) => ({
      id: p._id,
      title: p.title,
      fileName: p.originalFileName || '',
      status: p.status,
      error:
        p.failureReason ||
        (p.analysisJob && p.analysisJob.error) ||
        'No error message was saved.',
      userName: p.user ? p.user.name : 'Deleted user',
      userEmail: p.user ? p.user.email : '—',
      createdAt: p.createdAt,
    })),
  });
}));

router.post(
  '/failed-papers/:id/retry',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: 'Paper not found.' });
    }

    const paper = await Paper.findOne({
      _id: req.params.id,
      ...failedFilter,
    });

    if (!paper) {
      return res.status(404).json({
        message: 'Failed paper not found.',
      });
    }

    try {
      await fs.access(paper.filePath);
    } catch (e) {
      return res.status(409).json({
        message:
          'The original PDF is no longer on the server, so this paper cannot be retried. Delete it instead.',
      });
    }

    await Paper.updateOne(
      { _id: paper._id },
      {
        $set: {
          status: 'processing',
          uploadedAt: new Date(),
          progress: {
            percent: 5,
            step: 'Uploading',
          },
        },
        $unset: {
          failureReason: '',
        },
      }
    );

    await audit(req, {
      action: 'paper.retry',
      targetType: 'paper',
      targetId: paper._id,
      details: { title: paper.title },
    });

    res.status(202).json({ ok: true });

    // Keep the background processing alive on Vercel.
    waitUntil(
      processPaper(paper._id).catch((e) => {
        console.error('[processPaper]', e);
      })
    );
  })
);

router.delete(
  '/failed-papers/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: 'Paper not found.' });
    }

    const paper = await Paper.findOne({
      _id: req.params.id,
      ...failedFilter,
    })
      .select('user title')
      .lean();

    if (!paper) {
      return res.status(404).json({
        message: 'Failed paper not found.',
      });
    }

    const result = await deletePaperCascade(
      paper._id,
      paper.user
    );

    if (!result.deleted) {
      return res.status(404).json({
        message: 'Failed paper not found.',
      });
    }

    await audit(req, {
      action: 'paper.delete',
      targetType: 'paper',
      targetId: paper._id,
      details: {
        title: paper.title,
        owner: String(paper.user),
      },
    });

    res.json({ deleted: true });
  })
);

// ----- Feedback -----
router.get('/feedback', asyncHandler(async (req, res) => {
  const [counts, recentDown] = await Promise.all([
    Feedback.aggregate([
      {
        $group: {
          _id: {
            kind: '$kind',
            rating: '$rating',
          },
          n: { $sum: 1 },
        },
      },
    ]),

    Feedback.find({ rating: 'down' })
      .sort({ updatedAt: -1 })
      .limit(50)
      .populate('paper', 'title')
      .populate('user', 'email')
      .lean(),
  ]);

  const tally = (kind) => ({
    up:
      (
        counts.find(
          (c) =>
            c._id.kind === kind &&
            c._id.rating === 'up'
        ) || {}
      ).n || 0,

    down:
      (
        counts.find(
          (c) =>
            c._id.kind === kind &&
            c._id.rating === 'down'
        ) || {}
      ).n || 0,
  });

  res.json({
    summary: tally('summary'),
    chat: tally('chat'),

    recentDown: recentDown.map((f) => ({
      id: f._id,
      kind: f.kind,
      refId: f.refId,
      paperTitle: f.paper
        ? f.paper.title
        : 'Deleted paper',
      userEmail: f.user
        ? f.user.email
        : '—',
      updatedAt: f.updatedAt,
    })),
  });
}));

// ----- Billing -----
router.get('/billing', asyncHandler(async (req, res) => {
  const [
    totals,
    payments,
    subscriptions,
    planCurrency,
  ] = await Promise.all([
    Payment.aggregate([
      {
        $group: {
          _id: '$status',
          sum: { $sum: '$amount' },
          n: { $sum: 1 },
        },
      },
    ]),

    Payment.find()
      .sort({ paidAt: -1 })
      .limit(50)
      .populate('user', 'email')
      .lean(),

    Subscription.find()
      .sort({ startDate: -1 })
      .limit(50)
      .populate('user', 'name email')
      .populate('plan', 'name')
      .lean(),

    Plan.findOne({ price: { $gt: 0 } })
      .select('currency')
      .lean(),
  ]);

  const byStatus = (st) => {
    const t = totals.find((x) => x._id === st);

    return {
      count: t ? t.n : 0,
      amount: t ? t.sum : 0,
    };
  };

  res.json({
    currency:
      (planCurrency && planCurrency.currency) || 'BDT',

    paid: byStatus('paid'),
    failed: byStatus('failed'),
    refunded: byStatus('refunded'),

    payments: payments.map((p) => ({
      id: p._id,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      paidAt: p.paidAt,
      userEmail: p.user ? p.user.email : '—',
    })),

    subscriptions: subscriptions.map((s) => ({
      id: s._id,
      status: s.status,
      startDate: s.startDate,
      endDate: s.endDate,
      planName: s.plan ? s.plan.name : '—',
      userName: s.user ? s.user.name : 'Deleted user',
      userEmail: s.user ? s.user.email : '—',
    })),
  });
}));

module.exports = router;
module.exports = router;
