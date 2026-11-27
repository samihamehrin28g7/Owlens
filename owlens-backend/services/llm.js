// The ONLY file that talks to an AI provider (NFR-M2).
// Feature code (summaries, gaps, citations, chat, report) imports { complete, completeJSON } from here,
// so switching provider or model is a .env change (LLM_PROVIDER / LLM_MODEL / LLM_API_KEY), not a code change.
// Settings are read at call time, so they can be changed without touching callers.

const DEFAULT_MODELS = { anthropic: 'claude-sonnet-4-6', openai: 'gpt-4o-mini' };

// FREE options. All three speak the OpenAI chat format, so they use the 'openai' adapter
// with a different address. Groq and Gemini need a free API key (no card). Ollama runs on
// this computer and needs no key at all. The default is Groq, so the paid Anthropic API is
// never used unless LLM_PROVIDER is changed on purpose.
const PRESETS = {
  groq: { adapter: 'openai', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b', needsKey: true },
  gemini: { adapter: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash', needsKey: true },
  ollama: { adapter: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', needsKey: false },
};
const DEFAULT_PROVIDER = 'groq';

const USER_MESSAGES = {
  not_configured: 'The AI service is not configured yet. Please contact the administrator.',
  timeout: 'The AI service took too long to respond. Please try again.',
  network: 'Could not reach the AI service. Please try again.',
  rate_limited: 'The AI service is busy right now. Please try again in a moment.',
  auth: 'The AI service rejected our credentials. Please contact the administrator.',
  provider_error: 'The AI service had a problem. Please try again.',
  bad_request: 'The AI request could not be processed.',
  bad_response: 'The AI returned an answer we could not read. Please try again.',
};

class LLMError extends Error {
  constructor(code, detail, { retryable = false, status, retryAfterMs, cause } = {}) {
    super(`${code}${detail ? `: ${detail}` : ''}`);
    this.name = 'LLMError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.cause = cause;
    this.userMessage = USER_MESSAGES[code] || USER_MESSAGES.provider_error; // safe to show in the UI
  }
}

const num = (name, dflt) => {
  const v = process.env[name];
  return v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : dflt;
};

function config() {
  const provider = (process.env.LLM_PROVIDER || DEFAULT_PROVIDER).toLowerCase();
  const preset = PRESETS[provider];
  return {
    provider,
    adapter: preset ? preset.adapter : provider,
    needsKey: preset ? preset.needsKey : true,
    apiKey: process.env.LLM_API_KEY,
    model: process.env.LLM_MODEL || (preset ? preset.model : DEFAULT_MODELS[provider]),
    baseUrl: (process.env.LLM_BASE_URL || (preset ? preset.baseUrl : '')).replace(/\/+$/, ''), // optional: proxies / other OpenAI-compatible providers
    // Local models (Ollama) on a CPU can take several minutes for one long reply, so they get a longer default.
    // Hosted providers are capped at 90 s per attempt, so a stuck call fails fast and is retried instead of
    // hanging the whole analysis for minutes. Local models (Ollama) keep their long limit.
    timeoutMs: provider === 'ollama'
      ? num('LLM_TIMEOUT_MS', 600_000)
      : Math.min(num('LLM_TIMEOUT_MS', 60_000), 90_000),
    maxRetries: num('LLM_MAX_RETRIES', 2),
    maxTokens: num('LLM_MAX_TOKENS', 2000),
    backoffMs: num('LLM_BACKOFF_MS', 800),
  };
}

/* ---------------- Provider adapters: the only provider-specific code ---------------- */
const ADAPTERS = {
  anthropic: {
    url: (c) => `${c.baseUrl || 'https://api.anthropic.com'}/v1/messages`,
    headers: (c) => ({ 'content-type': 'application/json', 'x-api-key': c.apiKey, 'anthropic-version': '2023-06-01' }),
    body: (c, r) => ({ model: c.model, max_tokens: r.maxTokens, system: r.system, messages: r.messages, temperature: r.temperature }),
    parse: (d) => ({
      text: (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''),
      usage: { inputTokens: d.usage?.input_tokens || 0, outputTokens: d.usage?.output_tokens || 0 },
      truncated: d.stop_reason === 'max_tokens',
    }),
  },
  openai: {
    url: (c) => `${c.baseUrl || 'https://api.openai.com/v1'}/chat/completions`,
    headers: (c) => ({ 'content-type': 'application/json', authorization: `Bearer ${c.apiKey || 'not-needed'}` }),
    body: (c, r) => ({
      model: c.model,
      max_tokens: r.maxTokens,
      temperature: r.temperature,
      messages: [...(r.system ? [{ role: 'system', content: r.system }] : []), ...r.messages],
      ...(r.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      // gpt-oss models on Groq think before answering, and that thinking uses up max_tokens. Low effort leaves
      // room for the real answer, so replies are not cut off and re-sent.
      ...(c.provider === 'groq' && /gpt-oss/i.test(c.model) ? { reasoning_effort: 'low' } : {}),
    }),
    parse: (d) => ({
      text: d.choices?.[0]?.message?.content || '',
      usage: { inputTokens: d.usage?.prompt_tokens || 0, outputTokens: d.usage?.completion_tokens || 0 },
      truncated: d.choices?.[0]?.finish_reason === 'length',
    }),
  },
};

/* ---------------- Concurrency limit ---------------- */
// Analysis runs several features at once. Without a cap, dozens of requests hit the provider together,
// the free tier answers with HTTP 429, and the retries leave summaries waiting for minutes.
// At most LLM_MAX_CONCURRENCY requests are in flight; the rest wait in order.
let inFlight = 0;
const waiting = [];
// A local model handles one request at a time, so queuing more than one only makes each wait longer.
const maxConcurrent = () => {
  const provider = (process.env.LLM_PROVIDER || DEFAULT_PROVIDER).toLowerCase();
  return Math.max(1, num('LLM_MAX_CONCURRENCY', provider === 'ollama' ? 1 : 2));
};
function acquireSlot() {
  if (inFlight < maxConcurrent()) { inFlight++; return Promise.resolve(); }
  return new Promise((resolve) => waiting.push(resolve));
}
function releaseSlot() {
  const next = waiting.shift();
  if (next) next(); // hand the slot straight to the next waiting request
  else inFlight--;
}

/* ---------------- One HTTP attempt, with a hard timeout ---------------- */
async function attempt(c, adapter, req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), c.timeoutMs); // covers connecting AND reading the body
  try {
    const res = await fetch(adapter.url(c), {
      method: 'POST',
      headers: adapter.headers(c),
      body: JSON.stringify(adapter.body(c, req)),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300); // logged, never shown to users
      console.error(`[llm] ${c.provider} answered HTTP ${res.status}: ${detail}`); // terminal only, never shown to users
      const retryAfter = Number(res.headers.get('retry-after'));
      const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 30_000) : undefined;
      const opts = { status: res.status, retryAfterMs };
      if (res.status === 401 || res.status === 403) throw new LLMError('auth', detail, opts);
      if (res.status === 429) throw new LLMError('rate_limited', detail, { ...opts, retryable: true });
      if (res.status === 408 || res.status >= 500) throw new LLMError('provider_error', detail, { ...opts, retryable: true });
      // Groq rejects JSON-mode replies that are not valid JSON (e.g. unescaped LaTeX backslashes). Retrying usually works.
      if (/json_validate_failed|failed to generate json/i.test(detail)) throw new LLMError('bad_request', detail, { ...opts, retryable: true });
      throw new LLMError('bad_request', detail, opts);
    }

    return adapter.parse(await res.json());
  } catch (err) {
    if (err instanceof LLMError) throw err;
    if (err.name === 'AbortError') throw new LLMError('timeout', `no response within ${c.timeoutMs} ms`, { retryable: true });
    throw new LLMError('network', err.message, { retryable: true, cause: err });
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- complete(): plain text, with retries on transient failures ---------------- */
// opts: { system?, prompt? | messages?, maxTokens?, temperature?, jsonMode? }
// returns { text, usage: { inputTokens, outputTokens }, model, truncated }
async function complete(opts = {}) {
  const c = config();
  const adapter = ADAPTERS[c.adapter];
  if (!adapter) throw new LLMError('not_configured', `unknown LLM_PROVIDER "${c.provider}"`);
  if (c.needsKey && !c.apiKey) throw new LLMError('not_configured', 'LLM_API_KEY is empty');

  const req = {
    system: opts.system,
    messages: opts.messages || [{ role: 'user', content: String(opts.prompt || '') }],
    maxTokens: opts.maxTokens || c.maxTokens,
    temperature: opts.temperature, // left undefined unless the caller asks, so newer models that restrict it still work
    jsonMode: !!opts.jsonMode,
  };

  for (let n = 0; ; n++) {
    try {
      // Each HTTP attempt takes a slot only while it runs, so waiting between retries does not block others.
      await acquireSlot();
      let out;
      try {
        out = await attempt(c, adapter, req);
      } finally {
        releaseSlot();
      }
      require('./usageTracker').addTokens((out.usage && out.usage.inputTokens || 0) + (out.usage && out.usage.outputTokens || 0));
      return { ...out, model: c.model };
    } catch (err) {
      if (!(err instanceof LLMError) || !err.retryable || n >= c.maxRetries) throw err;
      const delay = err.retryAfterMs ?? c.backoffMs * 2 ** n * (0.5 + Math.random()); // exponential backoff + jitter
      console.warn(`[llm] ${err.code} (attempt ${n + 1}/${c.maxRetries + 1}), retrying in ${Math.round(delay)} ms`);
      await sleep(delay);
    }
  }
}

/* ---------------- Safe JSON extraction ---------------- */
// Accepts: raw JSON, ```json fenced JSON, or JSON surrounded by chatter. Throws SyntaxError if nothing parses.
function extractJSON(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new SyntaxError('empty reply');

  const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(unfenced); } catch (_) { /* fall through to scanning */ }

  // Find the first balanced {...} or [...] (string-aware), then parse just that.
  const start = unfenced.search(/[{[]/);
  if (start === -1) throw new SyntaxError('no JSON found in reply');
  const open = unfenced[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < unfenced.length; i++) {
    const ch = unfenced[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return JSON.parse(unfenced.slice(start, i + 1));
  }
  throw new SyntaxError('JSON in reply is incomplete');
}

/* ---------------- completeJSON(): asks for JSON, parses it, repairs it if needed ---------------- */
// opts: { system?, prompt? | messages?, maxTokens?, validate?(value) => (undefined | true | 'what is wrong'), parseRetries? }
// returns { data, usage, model }. Throws LLMError('bad_response') if it still fails after the repair attempts.
async function completeJSON(opts = {}) {
  const { validate, parseRetries = 2 } = opts;
  const system = [opts.system, 'Respond with a single valid JSON value and nothing else: no markdown fences, no commentary.']
    .filter(Boolean)
    .join('\n\n');
  let messages = opts.messages || [{ role: 'user', content: String(opts.prompt || '') }];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let lastProblem = 'unknown';

  for (let n = 0; n <= parseRetries; n++) {
    const r = await complete({ system, messages, maxTokens: opts.maxTokens, temperature: opts.temperature, jsonMode: true });
    usage.inputTokens += r.usage.inputTokens;
    usage.outputTokens += r.usage.outputTokens;

    try {
      const data = extractJSON(r.text);
      const problem = validate ? validate(data) : undefined;
      if (problem && problem !== true) throw new Error(String(problem));
      return { data, usage, model: r.model };
    } catch (err) {
      lastProblem = r.truncated ? 'the reply was cut off before the JSON finished' : err.message;
      const hint = r.truncated ? 'Make the answer shorter so it fits.' : 'Fix it.';
      messages = [
        ...messages,
        { role: 'assistant', content: r.text || '(empty)' }, // Anthropic rejects empty assistant turns
        { role: 'user', content: `That reply was not usable: ${lastProblem}. ${hint} Reply again with only the corrected JSON.` },
      ];
    }
  }
  throw new LLMError('bad_response', lastProblem);
}

const isConfigured = () => {
  const provider = (process.env.LLM_PROVIDER || DEFAULT_PROVIDER).toLowerCase();
  const preset = PRESETS[provider];
  if (preset && !preset.needsKey) return true; // Ollama: only needs the server running
  return !!(process.env.LLM_API_KEY && (preset || ADAPTERS[provider]));
};

module.exports = { complete, completeJSON, extractJSON, isConfigured, LLMError };