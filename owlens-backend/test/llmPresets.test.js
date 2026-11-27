const test = require('node:test');
const assert = require('node:assert');

// Free providers must use their own address and never the paid Anthropic one.
async function callWith(env) {
  const saved = { ...process.env };
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }], usage: {} }) };
  };
  Object.assign(process.env, env);
  for (const k of ['LLM_BASE_URL', 'LLM_MODEL']) if (!(k in env)) delete process.env[k];
  try {
    delete require.cache[require.resolve('../services/llm')];
    const llm = require('../services/llm');
    const configured = llm.isConfigured();
    if (!configured) return { calls, text: '', configured };
    const r = await llm.complete({ system: 's', prompt: 'p' });
    return { calls, text: r.text, configured };
  } finally {
    global.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}

test('default provider is Groq, not Anthropic', async () => {
  const r = await callWith({ LLM_PROVIDER: '', LLM_API_KEY: 'k' });
  assert.ok(r.calls[0].url.startsWith('https://api.groq.com/openai/v1'));
  assert.strictEqual(r.text, 'ok');
});

test('Gemini uses its OpenAI-compatible address', async () => {
  const r = await callWith({ LLM_PROVIDER: 'gemini', LLM_API_KEY: 'k' });
  assert.ok(r.calls[0].url.startsWith('https://generativelanguage.googleapis.com/v1beta/openai'));
});

test('Ollama runs locally without a key', async () => {
  const r = await callWith({ LLM_PROVIDER: 'ollama', LLM_API_KEY: '' });
  assert.ok(r.calls[0].url.startsWith('http://localhost:11434/v1'));
  assert.strictEqual(r.configured, true);
});

test('Groq is not configured without a key', async () => {
  const r = await callWith({ LLM_PROVIDER: 'groq', LLM_API_KEY: '' });
  assert.strictEqual(r.configured, false);
});
