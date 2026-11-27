# Owlens Backend (Node.js + Express + MongoDB Atlas)

One server does everything: it exposes the REST API under `/api` **and** serves the `owlens-frontend` folder,
so the browser and API share one origin (no CORS setup, nothing hard-coded to `localhost`).

## 1. Setup
1. Install Node.js 18+.
2. Create a free **MongoDB Atlas** cluster (Database Access -> add a user; Network Access -> allow your IP, or `0.0.0.0/0` for a hosted demo). See "Troubleshooting" if you move to another network.
3. `cp .env.example .env` and fill in:
   - `MONGO_URI` - the Atlas `mongodb+srv://...` string, ending in `/owlens`
   - `JWT_SECRET` - `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. `npm install`
5. `npm run seed:plans` (creates Free and Premium, priced in BDT)
6. `npm run create:admin -- you@example.com "Your Name"` (prompts for a password; only way to get an admin account)
7. Choose a **free** AI provider and add it to `.env` (no paid service is needed):
   - **Groq (default, recommended):** sign up at https://console.groq.com (no card), create an API key, and set `LLM_PROVIDER=groq` and `LLM_API_KEY=<your key>`. Free limits are per minute and per day; long papers with many citations can hit the daily limit, so spread your testing over a day or two.
   - **Google Gemini:** create a key in Google AI Studio (https://aistudio.google.com), then set `LLM_PROVIDER=gemini` and `LLM_API_KEY`. Check the current free model name in AI Studio and set it in `LLM_MODEL` if the default is retired.
   - **Ollama (fully offline, no key):** install Ollama, run `ollama pull llama3.1`, leave Ollama running, and set `LLM_PROVIDER=ollama`. It is slower and needs a reasonably powerful computer.
8. `npm start`, then open the URL printed in the console. The UI is at `/`, the API at `/api`.

The server refuses to start if `MONGO_URI` or `JWT_SECRET` is missing, and in production it refuses a localhost database.

## 2. Deploying (e.g. Render / Railway)
- Root directory: repository root. Build: `cd owlens-backend && npm install`. Start: `cd owlens-backend && npm start`.
- Set `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET` as environment variables (never commit them). `PORT` is provided by the host.
- In production, add the host's outgoing IP addresses to Atlas Network Access (instead of `0.0.0.0/0`).
- **Uploaded PDFs live on disk** (`UPLOAD_DIR`). Free tiers wipe the disk on each deploy: the paper record then still exists but its file is gone. Attach a persistent disk and point `UPLOAD_DIR` at it. (Extracted text is stored in MongoDB, so analysis does not depend on the file.)

## 3. API (implemented so far)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/signup` | `{name,email,password}` -> `{token,user}` (201). Password 8-72 chars. A duplicate email gets the same generic error as other failures (no account lookup is revealed). |
| POST | `/api/auth/login` | `{email,password}` -> `{token,user}`. Wrong credentials: generic 401. Suspended: 403. 10 failures / 15 min / IP -> 429. |
| GET | `/api/auth/me` | Bearer token -> user. |
| POST | `/api/papers` | multipart field `file`. PDF only, <= 20 MB, checked by content (`%PDF-`). Returns 202 + paper (`processing`). |
| GET | `/api/papers` | Your papers, newest first. |
| GET | `/api/papers/:id` | Paper with `sections` and `references`. 404 if it is not yours. |
| POST | `/api/papers/:id/retry` | Re-run extraction on a `failed` paper. |
| DELETE | `/api/papers/:id` | Deletes file + all related records (`deletePaperCascade`). |
| GET | `/api/papers/:id/analysis` | Stored results plus the real job state `{status, parts, done, total, error}`. Never blocks on the AI. |
| POST | `/api/papers/:id/analysis/run` | Starts (or resumes) the background analysis. Parts already stored are skipped; failed parts are retried. |
| POST | `/api/papers/:id/locate` | `{text, page?}` -> `{found, page, before, match, after}`. Powers "View in paper". |
| GET | `/api/papers/:id/file` | The original PDF, owner only (opened at a page by "View in paper"). |
| GET | `/api/plans` | Active plans; the feature list is built from the stored limits plus the admin's feature lines. |
| GET | `/api/billing/me` | Current plan and papers used this month. |
| GET | `/api/billing/invoices` / `invoices.csv` | Payment history (JSON / CSV download). |
| POST | `/api/billing/checkout` | `{planId}`. **Sandbox only**: records a simulated payment and activates the plan for 30 days. |
| GET | `/api/admin/overview` | Admin only. Real totals, revenue, tokens/cost, failure rate and 6-month analysis series. |
| GET / PATCH | `/api/admin/users`, `/api/admin/users/:id` | Admin only. Search; suspend/restore; change role. Audited. |
| GET / PATCH | `/api/admin/plans`, `/api/admin/plans/:id` | Admin only. Price, limits, tagline and feature lines. Audited. |
| POST | `/api/papers/:id/chat` | `{question}` -> `{answer, sources}`. Answers only from the paper and saves both messages. |
| GET | `/api/health` | Liveness + DB state. |

Tokens: HS256 JWT, 24 h (`JWT_EXPIRES_IN`). The user is re-loaded from the DB on every request, so a suspension takes effect immediately.

Papers stuck in `processing` (for example after a crash) are marked `failed` after 10 minutes. This is checked at startup and every 5 minutes, and the user can retry.

## 3a. Analysis (FR-04 to FR-08, FR-11)
- **Summaries**: one LLM call for the five SRS parts, built from the matching sections. A part with no source text is "Not stated in the paper".
- **Research gaps**: one LLM call over limitations, future work, discussion and conclusion. Each gap has a type, a description and a short source phrase.
- **Citations**: in-text citations are found in numeric ([3]) and author-year (Vaswani et al., 2017) style and matched to the reference list. Each cited paper is looked up in **OpenAlex** (no key needed; set `CONTACT_EMAIL` in `.env` to use its faster polite pool). Its abstract is judged against the claim: supported (green), partial (yellow), not supported (red), or unverifiable (grey, when no abstract is found). Citation Support % = supported / verifiable.
- **Accuracy report**: Citation Support is calculated from the citation checks. The other seven metrics are AI estimates from the paper text, and the UI marks them as estimates.
- **Elements**: tables are found from their captions and converted by the LLM; equations are lines ending in an equation number and are converted to LaTeX; figures are taken from their captions only.
- **Chat**: the question is matched to the paper's passages by shared words, and the LLM answers only from those passages. The last six messages are used as context.

Generation runs once per paper in the background (`services/analysisRunner.js`) and is stored. Each part is stored with a timestamp on the paper (`analysis.summaries`, `analysis.gaps`, ...), so a failed part is retried on the next request. The browser opens the analysis screen at once, starts the job with `POST .../analysis/run` and polls `GET .../analysis` every 3 seconds. Each part is `idle | pending | running | done | failed`, and a job that was running when the server restarted is reported as failed so it can be retried.

When the AI provider fails (timeout, rate limit, bad key), the API returns 503 with a readable message and nothing half-saved is marked as done.

## 3b. Real data on the screens
- **Dashboard progress** comes from `Paper.progress` (`{percent, step}`), written by `paperProcessor.js` at each stage. No time estimate is shown because none can be known.
- **Admin dashboard**: every figure is a database query. "Papers analysed" = papers whose analysis finished; the chart groups those by the month they finished; "Failure rate" = papers that failed to process or analyse / all papers. API cost needs `COST_PER_1K_TOKENS` in `.env`; without it the card shows tokens used. Tokens are recorded per task by `services/usageTracker.js`.
- **Plans**: the pricing cards, checkout and sidebar usage card all read the `Plan` documents, so edits made in Admin -> Plans show up everywhere. Re-running `npm run seed:plans` never overwrites admin edits.

## 4. Code map
- `config/env.js` - validated settings. `config/db.js` - Mongo connection.
- `models/` - Mongoose models (SRS 3.4) incl. `AuditLog`. `utils/audit.js` writes to it; `middleware/requireAdmin.js` logs denied access.
- `services/paperService.js` - ownership check + cascade delete (uses a transaction on Atlas/replica sets; falls back to ordered deletes on a standalone mongod).
- `services/pdfExtract.js` + `pdfWorker.js` - PDF text extraction. Parsing runs in a worker thread so the 60-second timeout actually stops it.
- `services/sectionSplitter.js`, `referenceParser.js`, `paperProcessor.js` - FR-03 pipeline (text -> sections -> references; `processing` -> `ready`/`failed`). Scanned PDFs fail with a clear message until OCR (FR-11) exists.
- `services/analysisText.js` - pure text helpers (citation matching, captions, page markers, chat retrieval). Unit-tested without a database.
- `services/analysisCore.js`, `summaries.js`, `gaps.js`, `citations.js`, `accuracy.js`, `elements.js`, `chat.js` - the analysis features. `routes/analysis.js` exposes them.
- `services/llm.js` - the only file that calls an AI provider. Free presets: `groq`, `gemini`, `ollama` (default `groq`). The paid `anthropic` adapter is still in the file but is only used if `LLM_PROVIDER=anthropic` is set on purpose. `completeJSON()` asks for JSON, parses it safely, repairs bad replies, retries transient errors with backoff, and enforces a timeout. Switch provider/model via `.env` (`LLM_PROVIDER=anthropic|openai`, `LLM_MODEL`, `LLM_BASE_URL`).

## 5. Tests
`npm test` runs offline unit tests for the section splitter, reference parser, analysis text helpers, LLM module and free-provider presets (all stub `fetch`; no key or network needed).
These do **not** cover the HTTP routes, MongoDB or PDF extraction; test those with the checklist in the root README.

## 7. Not built yet (planned work)
- **FR-12 full-text citation retrieval** (open-access PDFs via Unpaywall/arXiv/PMC/CORE) and uploading a cited paper. Citations are currently checked on abstracts only, and every citation shows source level "Abstract only".
- **FR-11 figure images**: figures are listed from their captions, without describing the image. Reading figure content needs page rendering and a vision model.
- **Table accuracy**: tables come from text extraction, which loses some layout. The LLM marks uncertain tables as low confidence. Check them against the paper before relying on them.
- **Real payment gateway**: checkout is a sandbox simulation (`PAYMENT_MODE=sandbox`). Stripe / SSLCommerz / bKash with signed webhooks is not built.
- **Export (FR-10)**.

Plan limits are enforced: uploads (papers per month, counted from `UsageLog`) and chat messages per paper. Both return HTTP 402 with a readable message.

## 6. Troubleshooting

**Works on one network but not on another (home Wi-Fi vs hotspot).**
Atlas only accepts connections from IP addresses on its Network Access list. Each network has a different public IP, so the server cannot reach the database from a new network. Fix: in Atlas, go to Network Access, click Add IP Address, choose "Add Current IP Address" while on that network, and save. For development you can use `0.0.0.0/0` instead, but then the database accepts connections from anywhere, so do not keep that for a real deployment.

**`querySrv ECONNREFUSED` or `ENOTFOUND` in the console.**
The network's DNS blocks the SRV lookup that `mongodb+srv://` needs. Use the standard `mongodb://` connection string from Atlas (Connect -> Drivers, choose "I'm not using the SRV" / standard connection string), or try another DNS server.

**Fonts or background images missing.**
They come from Google Fonts and Unsplash. Without internet access the app still works, but without those styles.
