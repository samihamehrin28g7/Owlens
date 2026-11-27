const test = require('node:test');
const assert = require('node:assert');

process.env.LLM_API_KEY = 'test-key';
process.env.LLM_PROVIDER = 'anthropic';
process.env.LLM_BACKOFF_MS = '1';
process.env.LLM_TIMEOUT_MS = '200';
process.env.LLM_MAX_RETRIES = '2';
const llm = require('../services/llm');

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });

const ok = (text) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } }) });
const fail = (status, headers = {}) => ({ ok: false, status, headers: new Headers(headers), text: async () => 'boom' });

test('extractJSON: raw, fenced, chatter, nested braces in strings', () => {
  assert.deepStrictEqual(llm.extractJSON('{"a":1}'), { a: 1 });
  assert.deepStrictEqual(llm.extractJSON('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepStrictEqual(llm.extractJSON('Sure! Here you go:\n{"a":"x } y","b":[1,2]}\nHope it helps'), { a: 'x } y', b: [1, 2] });
  assert.deepStrictEqual(llm.extractJSON('Result: [1,2,3]'), [1, 2, 3]);
  assert.throws(() => llm.extractJSON('no json here'));
  assert.throws(() => llm.extractJSON('{"a": 1'));
  assert.throws(() => llm.extractJSON(''));
});

test('retries on 429 and 500 then succeeds', async () => {
  let calls = 0;
  globalThis.fetch = async () => (++calls < 3 ? fail(calls === 1 ? 429 : 500) : ok('hello'));
  const r = await llm.complete({ prompt: 'hi' });
  assert.strictEqual(r.text, 'hello');
  assert.strictEqual(calls, 3);
  assert.deepStrictEqual(r.usage, { inputTokens: 10, outputTokens: 5 });
});

test('does not retry auth errors', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return fail(401); };
  await assert.rejects(llm.complete({ prompt: 'hi' }), (e) => e.code === 'auth' && !!e.userMessage);
  assert.strictEqual(calls, 1);
});

test('gives up after maxRetries', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return fail(503); };
  await assert.rejects(llm.complete({ prompt: 'hi' }), (e) => e.code === 'provider_error');
  assert.strictEqual(calls, 3); // 1 try + 2 retries
});

test('times out a hung request', async () => {
  globalThis.fetch = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(llm.complete({ prompt: 'hi', maxTokens: 10 }), (e) => e.code === 'timeout');
});

test('completeJSON repairs a bad first reply and sums usage', async () => {
  const bodies = [];
  const replies = ['Here is some prose, no JSON', '{"summary":"ok"}'];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return ok(replies.shift()); };
  const r = await llm.completeJSON({ prompt: 'summarise', validate: (v) => (v.summary ? true : 'missing summary') });
  assert.deepStrictEqual(r.data, { summary: 'ok' });
  assert.deepStrictEqual(r.usage, { inputTokens: 20, outputTokens: 10 });
  assert.strictEqual(bodies.length, 2);
  assert.strictEqual(bodies[1].messages.length, 3); // user, assistant (bad), user (repair request)
  assert.match(bodies[1].messages[2].content, /not usable/);
  assert.match(bodies[0].system, /valid JSON/);
});

test('completeJSON runs the validator and fails with bad_response', async () => {
  globalThis.fetch = async () => ok('{"wrong":true}');
  await assert.rejects(llm.completeJSON({ prompt: 'x', validate: (v) => (v.summary ? true : 'missing summary'), parseRetries: 1 }), (e) => e.code === 'bad_response' && /missing summary/.test(e.message));
});

test('not configured', async () => {
  const key = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = '';
  await assert.rejects(llm.complete({ prompt: 'x' }), (e) => e.code === 'not_configured');
  assert.strictEqual(llm.isConfigured(), false);
  process.env.LLM_API_KEY = key;
});

test('openai adapter shape', async () => {
  process.env.LLM_PROVIDER = 'openai';
  let sent;
  globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body), headers: init.headers }; return { ok: true, status: 200, headers: new Headers(), json: async () => ({ choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) }; };
  const r = await llm.completeJSON({ system: 'sys', prompt: 'p' });
  assert.deepStrictEqual(r.data, { a: 1 });
  assert.match(sent.url, /chat\/completions$/);
  assert.strictEqual(sent.body.messages[0].role, 'system');
  assert.deepStrictEqual(sent.body.response_format, { type: 'json_object' });
  assert.match(sent.headers.authorization, /^Bearer /);
  process.env.LLM_PROVIDER = 'anthropic';
});
