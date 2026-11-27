/* Owlens API layer.
 *
 * USE_MOCK = false -> every call goes to the real server (all groups below exist now).
 * USE_MOCK = true  -> everything resolves from the sample data in data.js (no backend needed; prototype only).
 */
(function () {
  const O = (window.Owlens = window.Owlens || {});
  const M = O.mock;
  const C = (O.config = {
    API_BASE: '/api',
    USE_MOCK: false,
    SHOW_PREVIEW_CONTROLS: false, // prototype only: screen switcher and "Preview empty state" button. Theme toggle is always shown.
    MAX_UPLOAD_MB: 20, // must match MAX_PDF_BYTES on the server (FR-03)
    CURRENCY: '৳', // plans are priced in BDT
  });

  // Which groups of endpoints exist on the server today.
  const LIVE = { auth: true, papers: true, chat: true, billing: true, admin: true };

  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
    remove: (k) => { try { localStorage.removeItem(k); } catch (e) {} },
  };
  O.store = store;

  async function req(path, opt = {}) {
    const isForm = opt.body instanceof FormData;
    const headers = { ...(opt.headers || {}) };
    if (!isForm) headers['Content-Type'] = 'application/json';
    const token = store.get('owlens_token');
    if (token) headers.Authorization = 'Bearer ' + token;

    let res;
    try {
      res = await fetch(C.API_BASE + path, {
        method: opt.method || 'GET',
        headers,
        body: opt.body ? (isForm ? opt.body : JSON.stringify(opt.body)) : undefined,
      });
    } catch (err) {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }

    if (res.status === 401 && !path.startsWith('/auth/')) {
      // session expired or token invalid: drop it and let the app send the user to the login screen
      store.remove('owlens_token');
      window.dispatchEvent(new Event('owlens:unauthorized'));
    }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || res.statusText || 'Request failed');
    return res.json();
  }

  // pick(mock, real, group): real call only when mocks are off AND that endpoint group exists on the server
  const pick = (mock, real, group) => (C.USE_MOCK || !LIVE[group] ? Promise.resolve(mock) : real());
  // Turns the server's analysis into the shape the analysis screen already draws (the same shape as the sample data).
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const GAP_META = { limitation: ['Limitations', 'magenta'], unanswered_question: ['Unanswered Questions', 'violet'], missing_area: ['Missing Areas', 'blue'], future_work: ['Future Work', 'teal'] };
  const VERDICT = { supported: ['Supported', 'green'], partial: ['Partial', 'yellow'], not_supported: ['Not supported', 'red'], unverifiable: ['Unverifiable', 'grey'] };
  const ACCESS = { full_text: 'Full text', abstract_only: 'Abstract only', user_supplied: 'User-supplied' };
  const METRIC_NAMES = { citation_support: 'Citation Support', methodology_evidence: 'Methodology Evidence', numerical_consistency: 'Numerical Consistency', reproducibility: 'Reproducibility', claim_evidence_match: 'Claim-Evidence Match', research_question: 'Research Question', research_contribution: 'Research Contribution', writing_quality: 'Writing Quality' };
  const SUMMARY_PARTS = [['abstract', 'Abstract', 'Core premise and outcome'], ['methodology', 'Methodology', 'Architecture and evaluation'], ['findings', 'Findings', 'Results and discussion'], ['limitations', 'Limitations', 'Constraints and future work'], ['conclusion', 'Conclusion', 'Author conclusion']];
  const ELEMENT_COLOURS = ['magenta', 'blue', 'aqua', 'yellow', 'violet', 'orange'];
  const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  const shapeAnalysis = (r) => {
    const citations = r.citations || [];
    // Reference-only rows are existence checks, not claims, so they are counted separately.
    const claimRows = citations.filter((c) => !String(c.claimText || '').startsWith('Reference list entry'));
    const verifiable = claimRows.filter((c) => c.verdict !== 'unverifiable').length;
    // Count each cited reference once: existence is checked per reference, the claim check per claim.
    const refStatus = new Map();
    citations.forEach((c) => { if (!refStatus.has(c.citedReference)) refStatus.set(c.citedReference, c.referenceStatus); });
    const refTotal = refStatus.size;
    const refConfirmed = [...refStatus.values()].filter((s) => s === 'confirmed').length;
    return {
      summarySections: SUMMARY_PARTS.map(([key, title, subtitle]) => {
        const found = (r.summaries || []).find((s) => s.sectionType === key);
        return { key, title, subtitle, body: found ? found.content : 'Not stated in the paper', inferred: (found && found.inferred) || [], inferredParagraph: (found && found.inferredParagraph) || '' };
      }),
      gapGroups: Object.entries(GAP_META).map(([type, [title, color]]) => ({
        title, color,
        items: (r.gaps || []).filter((g) => g.gapType === type).map((g) => ({
          text: esc(g.description), source: esc(g.sourcePassage || ''), locate: g.sourcePassage || '', low: !!g.lowConfidence,
        })),
      })),
      gapCount: (r.gaps || []).length,
      citations: citations.map((c, i) => ({
        id: 'CO' + (i + 1), verdict: VERDICT[c.verdict][0], access: ACCESS[c.sourceLevel] || '',
        claim: esc(c.claimText), locate: c.claimText, reason: esc(c.reason || ''), color: VERDICT[c.verdict][1],
      })),
      citationSupport: r.citationSupport,
      sectionsFound: r.sectionsFound || [],
      citationChecked: `${refConfirmed} of ${refTotal} references were found in free scholarly databases. ${verifiable} of ${claimRows.length} claims were checked against the cited paper's text.`,
      accuracyScores: Object.keys(METRIC_NAMES).map((k) => {
        const a = (r.accuracy || []).find((x) => x.metricName === k);
        const has = !!a && typeof a.value === 'number';
        return {
          title: METRIC_NAMES[k],
          score: has ? a.value : '—',
          band: has ? (a.value >= 80 ? 'Strong' : a.value >= 50 ? 'Moderate' : 'Weak') : 'Not enough information',
          note: a && a.explanation ? esc(a.explanation) : undefined,
        };
      }),
      visualElements: (r.elements || []).map((el, i) => {
        let description;
        if (el.elementType === 'table') {
          let t = { columns: [], rows: [] };
          try { t = JSON.parse(el.content); } catch (x) { /* keep empty */ }
          description = `${t.columns.length} columns, ${t.rows.length} rows.` + (el.confidence === 'low' ? ' Layout unclear: check the values against the paper.' : '');
        } else if (el.elementType === 'equation') {
          description = el.content;
        } else {
          description = 'Caption only. The figure image has not been analysed.';
        }
        return {
          type: capitalise(el.elementType), page: el.pageNumber, title: esc(el.linkedParagraph || ''), locate: el.linkedParagraph || '',
          description: esc(description), color: ELEMENT_COLOURS[i % ELEMENT_COLOURS.length],
        };
      }),
      chat: r.chat || [],
      feedback: r.feedback || [],
      glossary: (r.ai && r.ai.glossary) || [],
      job: r.job || null,
    };
  };
  const saveToken = (r) => { if (r && r.token) store.set('owlens_token', r.token); return r; };

  // ----- shaping server data for the existing screens -----
  const STATUS = { ready: 'Ready', processing: 'Processing', failed: 'Failed' };
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const toCard = (p) => ({
    id: p.id,
    tags: p.tags || [],
    title: p.title,
    status: STATUS[p.status] || p.status,
    progress: p.progress || null, // real extraction progress { percent, step } while processing
    meta:
      p.status === 'ready' ? `Uploaded ${fmtDate(p.uploadedAt)} · ${plural(p.pageCount, 'page')} · ${plural(p.referenceCount, 'reference')}`
      : p.status === 'failed' ? p.failureReason || 'Processing failed'
      : (p.progress && p.progress.step) || 'Starting',
  });

  const user = { name: 'Avery Morgan', email: 'avery123@gmail.com', role: 'user' };
  // Prototype-only sample data (used when USE_MOCK is true)
  const mockPlans = [
    { id: 'free', name: 'Free', price: 0, currency: 'BDT', description: 'For getting started', featured: false, features: M.planFeatures.Free },
    { id: 'premium', name: 'Premium', price: 500, currency: 'BDT', description: 'For active research', featured: true, features: M.planFeatures.Premium },
  ];
  const mockBilling = { plan: mockPlans[0], papersUsed: 2, papersLimit: 3, renewsOn: null, sandbox: true };
  const mockInvoices = [{ date: '2025-05-01', plan: 'Premium', amount: 500, currency: 'BDT', status: 'paid' }];
  const mockUsers = [{ id: '1', name: 'Avery Morgan', email: 'avery123@gmail.com', role: 'user', status: 'active' }];
  const mockOverview = {
    generatedAt: new Date().toISOString(), currency: 'BDT', totalUsers: 1, newUsersThisMonth: 1, activeUsers30d: 1, papersAnalysed: 0,
    papersAnalysedThisMonth: 0, totalPapers: 0, revenue: 0, revenueThisMonth: 0, tokens: 0, apiCost: null, failedPapers: 0, failureRate: null,
    series: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'].map((label) => ({ label, year: 2025, count: 0 })),
  };

  // Authenticated binary download (CSV) or PDF fetch: the Authorization header cannot be sent by a plain link.
  async function fetchBlob(path) {
    const token = store.get('owlens_token');
    let res;
    try { res = await fetch(C.API_BASE + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); }
    catch (err) { throw new Error('Could not reach the server. Check your connection and try again.'); }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Request failed');
    return res.blob();
  }

  O.api = {
    // AUTH      POST /auth/login | POST /auth/signup | GET /auth/me
    login: (b) => pick({ user }, () => req('/auth/login', { method: 'POST', body: b }), 'auth').then(saveToken),
    signup: (b) => pick({ user }, () => req('/auth/signup', { method: 'POST', body: b }), 'auth').then(saveToken),
    resendLoginCode: (b) => pick({ ok: true }, () => req('/auth/resend-otp', { method: 'POST', body: b }), 'auth'),
    verifyLoginCode: (b) => pick({ user }, () => req('/auth/verify-otp', { method: 'POST', body: b }), 'auth').then(saveToken),
    me: () => pick(user, () => req('/auth/me'), 'auth'),
    logout: () => store.remove('owlens_token'),

    // PAPERS
    papers: () => pick(M.papers, () => req('/papers').then((r) => r.papers.map(toCard)), 'papers'),
    paper: (id) => pick(null, () => req('/papers/' + encodeURIComponent(id)).then((r) => r.paper), 'papers'),
    // GET returns stored results + the real job state; POST .../analysis/run starts or resumes the background job.
    analysis: (id) => pick(null, () => Promise.all([
      req('/papers/' + encodeURIComponent(id) + '/analysis'),
      req('/papers/' + encodeURIComponent(id) + '/ai').catch(() => ({})), // cached glossary and translation, if any
    ]).then(([r, ai]) => shapeAnalysis({ ...r, ai })), 'papers'),
    runAnalysis: (id) => pick({ started: true }, () => req('/papers/' + encodeURIComponent(id) + '/analysis/run', { method: 'POST' }), 'papers'),
    upload: (file) => {
      if (C.USE_MOCK || !LIVE.papers) return Promise.resolve({ ok: true });
      const f = new FormData(); f.append('file', file);
      return req('/papers', { method: 'POST', body: f });
    },
    retryPaper: (id) => pick({ ok: true }, () => req(`/papers/${encodeURIComponent(id)}/retry`, { method: 'POST' }), 'papers'),
    deletePaper: (id) => pick({ deleted: true }, () => req('/papers/' + encodeURIComponent(id), { method: 'DELETE' }), 'papers'),
    // "View in paper": page number + surrounding text for a passage; and the original PDF opened at a page.
    locate: (id, text, page) => pick({ found: false }, () => req(`/papers/${encodeURIComponent(id)}/locate`, { method: 'POST', body: { text, page: page || null } }), 'papers'),
    openPdf: async (id, page, win) => {
      try {
        const blob = await fetchBlob(`/papers/${encodeURIComponent(id)}/file`);
        const url = URL.createObjectURL(blob);
        const target = url + (page ? '#page=' + page : '');
        if (win && !win.closed) win.location.href = target; else window.open(target, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
      } catch (err) { if (win && !win.closed) win.close(); throw err; }
    },

    // CHAT      POST /papers/:id/chat {question} -> {answer, sources}
    ask: (id, question) => pick(null, () => req(`/papers/${encodeURIComponent(id)}/chat`, { method: 'POST', body: { question } }), 'papers'),

    // BILLING   GET /plans | GET /billing/me | GET /billing/invoices(.csv) | POST /billing/checkout {planId}
    plans: () => pick(mockPlans, () => req('/plans').then((r) => r.plans), 'billing'),
    billingMe: () => pick(mockBilling, () => req('/billing/me'), 'billing'),
    invoices: () => pick(mockInvoices, () => req('/billing/invoices').then((r) => r.invoices), 'billing'),
    downloadInvoices: async () => {
      const blob = await fetchBlob('/billing/invoices.csv');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'owlens-invoices.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    },
    checkout: (planId) => pick({ ok: true }, () => req('/billing/checkout', { method: 'POST', body: { planId } }), 'billing'),
    confirmCheckout: (sessionId) => pick({ ok: true }, () => req('/billing/confirm?session_id=' + encodeURIComponent(sessionId)), 'billing'), // after returning from Stripe

    // ADMIN     GET /admin/overview | GET /admin/users | PATCH /admin/users/:id | GET/PATCH /admin/plans
    adminOverview: () => pick(mockOverview, () => req('/admin/overview'), 'admin'),
    users: () => pick(mockUsers, () => req('/admin/users').then((r) => r.users), 'admin'),
    setUserStatus: (id, status) => pick({ ok: true }, () => req('/admin/users/' + encodeURIComponent(id), { method: 'PATCH', body: { status } }), 'admin'),
    adminPlans: () => pick(mockPlans, () => req('/admin/plans').then((r) => r.plans), 'admin'),
    updatePlan: (id, body) => pick({ plan: body }, () => req('/admin/plans/' + encodeURIComponent(id), { method: 'PATCH', body }).then((r) => r.plan), 'admin'),
  };
  // Pages, account, feedback, export and admin tools (added with pages.js)
  Object.assign(O.api, {
    content: (key) => req('/content/' + encodeURIComponent(key)).then((r) => r.content),
    sendContact: (b) => req('/contact', { method: 'POST', body: b }),
    profile: () => req('/profile'),
    saveProfile: (b) => req('/profile', { method: 'PATCH', body: b }),
    usage: () => req('/profile/usage'),
    deleteAccount: (b) => req('/profile', { method: 'DELETE', body: b }),
    setFeedback: (paperId, kind, refId, rating) => req(`/papers/${encodeURIComponent(paperId)}/feedback`, { method: 'PUT', body: { kind, refId, rating } }),
    download: (path) => fetchBlob(path),
    audit: (p) => {
      const q = new URLSearchParams();
      Object.entries(p).forEach(([k, v]) => { if (v) q.set(k, v); });
      return req('/admin/audit?' + q.toString());
    },
    messages: () => req('/admin/messages').then((r) => r.messages),
    setMessageStatus: (id, status) => req('/admin/messages/' + encodeURIComponent(id), { method: 'PATCH', body: { status } }),
    replyMessage: (id, reply) => req('/admin/messages/' + encodeURIComponent(id) + '/reply', { method: 'POST', body: { reply } }),
    adminContent: () => req('/admin/content').then((r) => r.content),
    saveContent: (key, value) => req('/admin/content/' + encodeURIComponent(key), { method: 'PATCH', body: value }),
    // Admin tools added later: member detail, role change, usage, failed papers, feedback, billing
    adminUser: (id) => req('/admin/users/' + encodeURIComponent(id) + '/detail'),
    setUserRole: (id, role) => req('/admin/users/' + encodeURIComponent(id), { method: 'PATCH', body: { role } }),
    adminUsage: (days) => req('/admin/usage?days=' + encodeURIComponent(days)),
    adminFailed: () => req('/admin/failed-papers').then((r) => r.papers),
    retryFailed: (id) => req('/admin/failed-papers/' + encodeURIComponent(id) + '/retry', { method: 'POST' }),
    deleteFailed: (id) => req('/admin/failed-papers/' + encodeURIComponent(id), { method: 'DELETE' }),
    adminFeedback: () => req('/admin/feedback'),
    adminBilling: () => req('/admin/billing'),
  });
  // Batch 1: tags, version comparison, sharing and shared views
  Object.assign(O.api, {
    setTags: (id, tags) => req(`/papers/${encodeURIComponent(id)}/tags`, { method: 'PATCH', body: { tags } }),
    compare: (a, b) => req('/compare', { method: 'POST', body: { a, b, explain: true } }),
    createShare: (id, body) => req(`/papers/${encodeURIComponent(id)}/shares`, { method: 'POST', body }),
    shares: (id) => req(`/papers/${encodeURIComponent(id)}/shares`).then((r) => r.shares),
    revokeShare: (id) => req('/shares/' + encodeURIComponent(id), { method: 'DELETE' }),
    sharedView: (token) => req('/shared/' + encodeURIComponent(token)),
  });
  // Batch 2: AI extras (glossary, draft review) and the comparison table
  const aiPath = (id, what) => `/papers/${encodeURIComponent(id)}/ai${what ? '/' + what : ''}`;
  Object.assign(O.api, {
    relatedCached: (id) => req(`/papers/${encodeURIComponent(id)}/related`),
    related: (id, refresh) => req(`/papers/${encodeURIComponent(id)}/related`, { method: 'POST', body: { refresh: !!refresh } }),
    references: (id, style) => req(`/papers/${encodeURIComponent(id)}/references?style=${encodeURIComponent(style)}`),
    matchReferences: (id, refresh) => req(`/papers/${encodeURIComponent(id)}/references/match`, { method: 'POST', body: { refresh: !!refresh } }),
    aiCached: (id) => req(aiPath(id)),
    glossary: (id, refresh) => req(aiPath(id, 'glossary'), { method: 'POST', body: { refresh: !!refresh } }),
    review: (id, refresh) => req(aiPath(id, 'review'), { method: 'POST', body: { refresh: !!refresh } }),
    tables: (paperIds) => req('/tables', { method: 'POST', body: { paperIds } }),
  });
})();
