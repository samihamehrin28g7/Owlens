// FR-13: which plan a user is on, and what that plan allows this month.
const { Plan, Subscription, UsageLog, ChatMessage } = require('../models');

const FALLBACK_FREE = { name: 'Free', price: 0, currency: 'BDT', papersPerMonth: 3, chatMessagesPerPaper: 20, aiExtrasPerMonth: 5, features: [], description: '' };
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };

// The list shown on the pricing cards. Limits come from the plan itself, so the cards can never
// disagree with what the administrator set.
function featureList(plan) {
  const out = [];
  out.push(`${plan.papersPerMonth} paper${plan.papersPerMonth === 1 ? '' : 's'} per month`);
  out.push(plan.chatMessagesPerPaper == null ? 'Unlimited chat messages per paper' : `${plan.chatMessagesPerPaper} chat messages per paper`);
  return out.concat(plan.features || []);
}

const publicPlan = (p) => ({
  id: p._id,
  name: p.name,
  price: p.price,
  currency: p.currency,
  description: p.description || '',
  featured: !!p.featured,
  papersPerMonth: p.papersPerMonth,
  chatMessagesPerPaper: p.chatMessagesPerPaper == null ? null : p.chatMessagesPerPaper,
  features: featureList(p),
});

// Current plan of a user: the active, unexpired subscription, otherwise the Free plan (FR-13: expiry returns to Free).
async function getUserPlan(userId) {
  await Subscription.updateMany({ user: userId, status: 'active', endDate: { $lt: new Date() } }, { $set: { status: 'expired' } });
  const sub = await Subscription.findOne({ user: userId, status: 'active' }).sort({ startDate: -1 }).populate('plan');
  if (sub && sub.plan && sub.plan.active !== false) return { plan: sub.plan, subscription: sub };
  const free = (await Plan.findOne({ name: 'Free' })) || FALLBACK_FREE;
  return { plan: free, subscription: null };
}

async function papersUsedThisMonth(userId) {
  return UsageLog.countDocuments({ user: userId, action: 'upload', createdAt: { $gte: monthStart() } });
}

async function checkPaperQuota(userId) {
  const { plan } = await getUserPlan(userId);
  const used = await papersUsedThisMonth(userId);
  return { allowed: used < plan.papersPerMonth, used, limit: plan.papersPerMonth, planName: plan.name };
}

// Batch 2 AI extras (glossary, comparison table, draft review) per month.
const AI_ACTIONS = ['glossary', 'table', 'review', 'compare'];
async function checkAiQuota(userId, needed = 1) {
  const { plan } = await getUserPlan(userId);
  const limit = Number.isFinite(plan.aiExtrasPerMonth) ? plan.aiExtrasPerMonth : 10;
  const used = await UsageLog.countDocuments({ user: userId, action: { $in: AI_ACTIONS }, createdAt: { $gte: monthStart() } });
  return { allowed: used + needed <= limit, used, limit, planName: plan.name };
}

async function checkChatQuota(userId, paperId) {
  const { plan } = await getUserPlan(userId);
  if (plan.chatMessagesPerPaper == null) return { allowed: true };
  const used = await ChatMessage.countDocuments({ paper: paperId, user: userId, role: 'user' });
  return { allowed: used < plan.chatMessagesPerPaper, used, limit: plan.chatMessagesPerPaper, planName: plan.name };
}

module.exports = { publicPlan, featureList, getUserPlan, papersUsedThisMonth, checkPaperQuota, checkChatQuota, checkAiQuota };
