// Sends one short JSON request to the AI provider (the same kind the summaries use) and prints the result.
// Run: npm run test:ai   (does not need MongoDB; uses the settings in .env)
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { completeJSON, LLMError } = require('../services/llm');

(async () => {
  console.log('Provider:', process.env.LLM_PROVIDER || '(default groq)');
  console.log('Model:', process.env.LLM_MODEL || '(default for the provider)');
  console.log('Key set:', process.env.LLM_API_KEY ? 'yes' : 'NO');
  try {
    const r = await completeJSON({
      system: 'Respond with a JSON object only.',
      prompt: 'Return {"ok": "yes"}.',
      maxTokens: 800,
      validate: (d) => (d && d.ok ? true : 'expected {"ok": ...}'),
    });
    console.log('SUCCESS. Reply:', JSON.stringify(r.data));
  } catch (err) {
    console.log('FAILED.', err instanceof LLMError ? `Type: ${err.code}` : '');
    console.log('Message for users:', err.userMessage || err.message);
    console.log('Details:', err.message);
  }
})();
