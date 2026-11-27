# Owlens

AI research assistant (SRS v1.0). `owlens-frontend/` = HTML + CSS + vanilla JS. `owlens-backend/` = Node.js + Express + MongoDB Atlas.
The backend serves the frontend, so you only run one thing. See `owlens-backend/README.md` for setup, API, deployment and troubleshooting.

## Status
| Area | State |
|---|---|
| FR-01 / FR-02 sign-up, login, JWT, suspension check | Done (needs your manual test) |
| FR-03 upload + text/section/reference extraction, list/open/delete | Done (needs your manual test); OCR and FR-11 deferred |
| `services/llm.js` | Done and unit-tested with stubbed HTTP. Uses a **free** provider (Groq by default; Gemini or Ollama also supported). **Not yet tried against a real key.** |
| FR-04 summaries, FR-05 research gaps, FR-06 citation checks (abstract level), FR-08 accuracy report, FR-07 chat, FR-11 tables/equations/figures (text-based) | Built, **needs your manual test with an API key** (see checklist items 10-13) |
| FR-12 full-text retrieval and cited-PDF upload, FR-11 figure image analysis (OCR/vision) | Not built (see `owlens-backend/README.md`, section 7) |
| FR-13 plans, FR-14 admin dashboard | Built on real data: plan limits enforced, admin overview/users/plans from the database, invoices CSV. Payments are a **sandbox simulation** (no real gateway). |
| FR-10 export | Not built (the Export button uses the browser's print dialog) |

## Manual test checklist (do this once after `npm install`)
1. Sign up with a new email -> you land on the dashboard. Reload the page -> still logged in.
2. Log out (sidebar), log in with a wrong password -> "Invalid email or password." Same message for an unknown email.
3. Sign up with a 5-character password -> server error shown. Sign up twice with one email -> "Could not create this account. Try logging in, or use a different email."
4. Upload a text-based PDF -> card shows Processing, then flips to Ready by itself with title, page and reference counts. Click it -> analysis screen with the real title.
5. Upload a `.txt` renamed to `.pdf` -> "This file is not a valid PDF." Upload a PDF over 20 MB -> size error. Upload a scanned PDF -> Failed with the OCR message.
6. Delete a paper (x button) -> confirm -> gone after reload. In Atlas, check its `papers` document and the file in `uploads/` are gone.
7. Suspend a user in Atlas (`status: "suspended"`) -> their login returns 403, and an already-open session is cut off on its next request.
8. Open `#/admin` as a normal user -> access denied, and an `admin.access_denied` document appears in `auditlogs` once the admin API exists (the UI-only guard shows the denied screen today).
9. Run the app on a different network (hotspot or another Wi-Fi) -> if the database is unreachable, see "Troubleshooting" in `owlens-backend/README.md`.
10. Open a ready paper -> the Summary tab shows five summaries taken from the paper (not the sample text). The first open can take 1-3 minutes; later opens are instant.
11. Research Gaps and Accuracy Report show real results. Citations show real verdicts with colours, and the Citation Support % matches the number of supported citations.
12. Elements shows the tables, equations and figures found by their captions. Figures are marked as caption-only.
13. Ask a question in Chat -> the answer cites a section. Ask something the paper does not cover -> "This is not stated in the paper." Reload -> the conversation is still there.

## Extra checks for the latest fixes
14. Upload a paper -> its card shows a growing percentage and the current step (Reading, Extracting, Detecting sections...), not a fixed 68%.
15. Open a ready paper -> the header says "Analysing... n of 5 parts done" and becomes "Analysis ready" only when all parts finish. Stop the AI key (or use a bad one) -> "Analysis incomplete" with a working Retry.
16. Chat tab -> suggestion chips are generic or built from this paper's own tables/gaps, never another paper's.
17. Research Gaps, Citations and Elements -> "View in paper" opens a window with the page number and surrounding text; "Open PDF at page N" opens the original PDF. Each gap shows its source passage.
18. Plans page -> cards show exactly what Admin -> Plans holds. Change a price/limit as admin, reload as a member: it matches. "Download invoices" saves a CSV after a sandbox payment.
19. Admin (`#/admin`, link in the sidebar for admins) -> cards, chart and user list match the database; the chart is empty on a fresh install.
20. As a Free user upload more papers than the plan allows -> the upload is refused with a clear message (HTTP 402).

## Security notes
- `.env` is git-ignored (root and backend) and is never committed. Use `.env.example` as the template.
- If a real database password or JWT secret was ever committed or shared, rotate it: in Atlas, Database Access -> Edit user -> new password; for the JWT secret, generate a new one (this logs every user out). Then remove the old value from Git history.
- The login screen does not pre-fill a demo email or password (only in mock mode, which is off).

---

## Release: pages, account tools, feedback and export

**Added**
- Public pages: About, Terms, Privacy, Contact (form saved to the database), FAQ (the existing Help page now reads its questions from the database), and a 404 page. All are linked from the footer.
- Editable site content: the About, Terms, Privacy, Contact and FAQ text is stored in MongoDB and edited under **Admin → Site content** (JSON form, validated on save).
- Admin tools: **Audit log** viewer (filter by action prefix and outcome, paged, newest first), and **Messages** (contact form inbox with new / read / replied status).
- Profile page: name, institution, research field, plan usage with an 80% warning, six-month usage history, and **Delete account** (requires the password and typing DELETE). Papers, analyses, chats, feedback and usage records are removed. Payments are kept without a link to the user. Audit entries are kept.
- Export of a ready paper: printable report (save as PDF from the browser), plain-text report, and BibTeX of the references. References are kept exactly as written in the paper; only year and DOI are split out.
- Feedback buttons (Yes / No) on each summary and on each chat answer. Stored per user, paper and item.

**Changed**
- `User` gained `institution` and `researchField`. `Payment.user` is now optional (cleared on account deletion).
- Chat answers now return `messageId`, and analysis responses include the user's `feedback`.
- JSON body limit raised from 100 kB to 300 kB for admin content edits.
- Unknown `#/` addresses show the 404 page instead of the home page.

**Set up and test (you need to run these on your own machine)**
1. `cd owlens-backend && npm install && npm start`, with MongoDB running (MongoDB Atlas free tier works).
2. Sign up, then make your account an admin in MongoDB (`role: "admin"`).
3. Check each page: footer links, Contact form (send a message, then see it in Admin → Messages), FAQ, 404 (any unknown `#/xyz`).
4. Edit a page under Admin → Site content and confirm it changes on the public page.
5. Upload a paper, wait for analysis, press Yes/No on a summary and a chat answer, then reload and confirm the choice is kept.
6. Export the paper in all three formats. Open the BibTeX file in a text editor and check the entries.
7. Create a throwaway account, use Profile → Delete account, and confirm the papers are gone.

**Not built yet (needs outside services or testing):** bKash / Nagad / Rocket payments, email verification and password reset, OCR for scanned PDFs, figure image analysis, full-text citation retrieval, two-factor login, and "sign out other devices". The FAQ and Privacy text describe only what is built.

**Content to review:** the Terms and Privacy text is a starting template. Read it, change it to match how you run the site, and have it checked before you publish it.

## Release: batch 1 (tags, version comparison, sharing, ask about a selection)

**Added**
- **Tags:** label each paper with comma-separated tags (topic or course). The dashboard shows a tag filter above the list. Set tags on the analysis page. Up to 10 tags per paper, lower case.
- **Version comparison:** pick two finished papers (or two versions of your draft) and see what changed, sentence by sentence. Added sentences are green and removed ones red. Comparisons are limited to 1500 sentences per paper.
- **Ask about a selection:** highlight 8 to 600 characters of a paper, click "Ask about this", and the chat opens with that passage filled in for you to ask about.
- **Read-only share links:** on the analysis page, click Share to create a link to one summary section or the whole report. Links last 1, 7 (default) or 30 days. Anyone with the link can read the text without logging in, but not the PDF or chat. You can revoke a link at any time. Only a hash of each token is stored.

**Changed**
- Account deletion also removes your share links. Deleting a paper removes its share links.
- Delete-account and paper-delete cascades cover the new SharedLink records.

**Test steps**
1. Tags: add two tags to a paper, reload, and check the filter buttons appear on the dashboard and show only matching papers.
2. Compare: upload two versions of a short text (or a paper and an edited copy), open Compare, and check removed and added sentences.
3. Ask about a selection: select a sentence in a summary, click "Ask about this", and check the chat input contains your passage.
4. Share: create a 1-day link for a summary section, open it in a private window, and check it shows only that section. Revoke it, reload the private window, and check it says the link is no longer available.

**Not included in batch 1:** glossary, literature comparison table, related papers, draft review, citation formatter, (these are batches 2 and 3).

## Release: batch 2 (AI extras)

These features call your AI provider, so each new result costs tokens. Every plan has a monthly allowance of AI extras (`aiExtrasPerMonth`, default 10 per plan, 5 on the Free fallback). A glossary, a draft review, or a paper's first comparison-table entry each uses one. Results are saved per paper, so opening them again is free. Profile → Plan and usage shows how many you have used. Admins can change the allowance through the plans API.

**Added**
- **Glossary with hover definitions:** on the analysis page, Build glossary asks the AI for 8 to 12 technical terms from the paper with short definitions. Those words in the summaries show the definition on hover. Definitions are AI-generated.
- **Comparison table:** a new Comparison table page takes 2 to 5 of your finished papers and shows dataset, method, metric and result side by side. Values are AI-extracted: check them against each paper. Missing values read "Not stated in the paper".
- **Draft review:** Review as draft (on the analysis page) checks your draft's structure, unclear or unsupported claims, statements that may need a citation, and the reference list. Treat the output as a checklist, not a verdict.

**Changed**
- Successful AI calls are always recorded in the usage log, even when the provider reports no token count, so the allowance stays accurate.
- The analysis screen loads the saved glossary with the paper.
- The admin plan API accepts `aiExtrasPerMonth`.

**Test steps**
1. Build a glossary for a paper, hover over a highlighted term in a summary, and check the definition appears. Reload and check the glossary loads without a charge (Profile → AI extras count does not rise).
2. Build a comparison table for 2 papers, check each cell against the paper, then build it again and check the count does not rise.
3. Review a draft you uploaded. Check the four lists make sense and that nothing claims a source you do not have.
4. Set an allowance to 0 (in the database or via the admin plans API), try a new AI action, and check you see the "used all AI extras" message.

**Not included:** the literature search, related papers, and citation formatter (batch 3).

## Release: batch 3 (related papers and citation formatter)

These features call free outside services: **OpenAlex** and **Semantic Scholar** (related papers), and **CrossRef** (DOI matching). None needs a paid key, but all three rate-limit requests, and each request has a timeout.

**Set one value before you use them:** `CONTACT_EMAIL` in `owlens-backend/.env`. These services ask for a contact address in each request. It is not shown to users.

**Added**
- **Related papers:** the Related papers button searches OpenAlex using the paper's title. If OpenAlex is unreachable or rate-limited, it falls back to Semantic Scholar. The title is sent to those services. Results are saved for each paper, and Search again refreshes them.
- **Citation formatter:** the Format references button opens a page where each reference is matched to a DOI through CrossRef, then formatted in APA 7, IEEE or Harvard style from the returned details. A reference is only rebuilt when its title matches the CrossRef title (at least 80% of its words). Anything else is kept exactly as written and flagged. You can download the list as a text file.

**Limits to know**
- Matching checks titles only. A correct DOI match is likely, but check every entry before you submit.
- At most 60 references per paper are matched, and the matches are saved, so the page costs nothing to reopen. Refreshing matches counts toward a limit of 10 runs per hour.
- Output is plain text. Italics for journal and book titles are not applied.

**Also fixed:** deleting a paper now also deletes its saved AI results (glossary, translation, review, comparison fields, related papers and reference matches). Before, those records were left behind.

**Test steps**
1. Find related papers for a paper and check the links open the right pages (they are DOI or OpenAlex links).
2. Format references in APA, then IEEE, then Harvard. Check the matched entries against the real records on CrossRef or the publisher's site.
3. Look for a flagged entry and confirm it is the one kept as written.
4. Download the list and open it in a text editor.
5. Delete a paper, then check it no longer appears in the saved data for your account.

**Not included:** nothing further. All three batches of the feature plan are now in place.
