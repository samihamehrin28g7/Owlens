// Counts the AI tokens used while a task runs and stores them as one UsageLog row
// (SRS 3.4 UsageLog). The admin dashboard reads these rows for usage and cost.
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

function addTokens(n) {
  const store = als.getStore();
  if (store && n > 0) store.tokens += n;
}

async function track({ user, paper, action }, fn) {
  const store = { tokens: 0 };
  let ok = false;
  try {
    const result = await als.run(store, fn);
    ok = true;
    return result;
  } finally {
    // A successful call always counts (even with no token count reported), so the plan allowance holds.
    // A failed call counts only if the provider did charge tokens for it.
    if (ok || store.tokens > 0) {
      const { UsageLog } = require('../models'); // loaded lazily so the LLM module stays usable without a database
      UsageLog.create({ user, paper, action, tokensUsed: store.tokens }).catch((e) => console.error('[usage]', e.message));
    }
  }
}

module.exports = { track, addTokens };
