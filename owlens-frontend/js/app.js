/* Owlens frontend - vanilla JS. Screens return [html, bind(el)]; the router mounts them into #app. */
(function () {
  const O = window.Owlens, M = O.mock, api = O.api, C = O.config;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const e = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');
  const go = (s) => { location.hash = '#/' + s; };
  const enter = (ev) => ev.key === 'Enter' || ev.key === ' ';
  let user = C.USE_MOCK ? { name: 'Avery Morgan', role: 'user' } : { name: '', role: 'user' };
  let authed = C.USE_MOCK;
  let otpStep = null; // { email } while the login code is being entered
  let pollTimer = null; // dashboard polling while a paper is processing
  let billing = null; // current plan + monthly usage from the server (sidebar usage card)
  const loadBilling = async () => { if (C.USE_MOCK || !authed) return; try { billing = await api.billingMe(); } catch (x) { /* sidebar shows a neutral state */ } };
  const money = (n, cur) => `${!cur || cur === 'BDT' ? C.CURRENCY : cur + ' '}${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const cap = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
  const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
  const PROTECTED = new Set(['dashboard', 'analysis', 'admin', 'profile', 'audit', 'messages', 'content', 'compare', 'table', 'review', 'related', 'references', 'adminuser', 'usage', 'failed', 'feedback', 'billing']);
  const ADMIN_ONLY = new Set(['admin', 'audit', 'messages', 'content', 'adminuser', 'usage', 'failed', 'feedback', 'billing']);
  const MEMBER_ONLY = new Set(['dashboard', 'analysis', 'plans', 'compare', 'table', 'help', 'review', 'related', 'references']); // admins are redirected away from these
  const roleLabel = (r) => (r === 'admin' ? 'Administrator' : 'Member');

  const icon = (n) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${O.icons[n]}</svg>`;
  const logo = (c) => `<div class="logo ${c ? 'logo--compact' : ''}" aria-label="Owlens"><img class="logo__img" src="assets/owlens-logo-wordmark.svg" alt="Owlens" /></div>`;
  const bg = (v, extra = '') => `<div class="background background--${v}${extra ? ` background--${extra}` : ''}" aria-hidden="true"><span class="paint-wash paint-wash--one"></span><span class="paint-wash paint-wash--two"></span>${v === 'landing' || v === 'dashboard' ? '<span class="paper-fragments"><i></i><i></i><i></i></span>' : ''}</div>`;
  const initials = (n) => (n || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const signOutLocal = () => { api.logout(); billing = null; authed = C.USE_MOCK; user = { name: '', role: 'user' }; };
  const pages = O.pagesFactory({
    $, $$, e, icon, logo, bg, sidebar, bindSidebar, go, api, C,
    setUser: (p) => { user = { ...user, ...p }; }, signOutLocal,
  });

  function sidebar(active) {
    let items = [['dashboard', 'home', 'Dashboard', 'dashboard'], ['plans', 'plans', 'Plans', 'plans'], ['compare', 'file', 'Compare', 'compare'], ['table', 'search', 'Comparison table', 'table'], ['help', 'help', 'Help', 'help']];
    if (user.role === 'admin') items.push(['admin', 'panel', 'Admin', 'admin'], ['messages', 'help', 'Messages', 'messages'], ['audit', 'search', 'Audit log', 'audit'], ['content', 'file', 'Site content', 'content'], ['usage', 'spark', 'Usage and cost', 'usage'], ['billing', 'plans', 'Billing', 'billing'], ['feedback', 'check', 'Feedback', 'feedback'], ['failed', 'alert', 'Failed papers', 'failed']);
    if (user.role === 'admin') items = items.filter(([k]) => !['dashboard', 'plans', 'compare', 'table', 'help'].includes(k)); // admins do not use member features
    if (user.role !== 'admin') items.push(['account', 'user', 'Log out', 'logout']); // admins get a Log out button at the bottom instead
    const b = billing, pct = b && b.papersLimit ? Math.min(100, Math.round((b.papersUsed / b.papersLimit) * 100)) : 0;
    const usage = b ? `<strong>${e(b.plan.name)} plan</strong><span>${b.papersUsed} of ${b.papersLimit} papers used this month</span>${pct >= 80 ? '<em class="usage-warn">Almost at this month’s limit</em>' : ''}` : '<strong>Your plan</strong><span>Loading usage…</span>';
    return `<aside class="glass sidebar"><div class="sidebar__head">${logo(1)}<button type="button" data-collapse aria-label="Collapse sidebar">${icon('panel')}</button></div>
      <nav aria-label="Workspace navigation">${items.map(([k, i, l, to]) => `<button class="${k === active || (k === 'dashboard' && active === 'analysis') ? 'active' : ''}" type="button" data-go="${to}">${icon(i)}<span>${l}</span></button>`).join('')}</nav>
      <div class="sidebar__bottom">${user.role === 'admin' ? `<button class="sidebar-logout" type="button" data-go="logout">${icon('user')}<span>Log out</span></button>` : `<section class="usage-card"><div>${usage}</div><div class="usage-progress"><span style="width:${pct}%"></span></div><button type="button" data-go="plans">View plans ${icon('arrow')}</button></section>`}
      <button class="profile" type="button" data-go="profile" aria-label="Your profile and usage"><span class="avatar">${e(initials(user.name))}</span><span><strong>${e(user.name)}</strong><small>${e(roleLabel(user.role))}</small></span>${icon('chevron')}</button></div></aside>`;
  }
  function bindSidebar(el, main, wide) {
    const a = $('.sidebar', el), b = $('[data-collapse]', el);
    b.onclick = () => {
      const c = a.classList.toggle('sidebar--collapsed');
      $(main, el).classList.toggle(wide, c);
      b.setAttribute('aria-label', c ? 'Expand sidebar' : 'Collapse sidebar');
    };
  }

  /* ---------- Loading ---------- */
  const loading = () => [`<main class="screen loading-screen" aria-label="Loading Owlens">${bg('loading')}<section class="glass loading-card">${logo()}<div class="loading-card__heading"><div><p class="eyebrow">Preparing your workspace</p><h1>Reading your library</h1></div><strong>72%</strong></div><div class="progress" role="progressbar" aria-label="Reading your library" aria-valuenow="72" aria-valuemin="0" aria-valuemax="100"><span></span></div><p class="loading-note"><span></span> Finding the threads that matter most</p></section></main>`, () => { }];

  /* ---------- Landing ---------- */
  const landing = () => [`<main class="screen landing-screen">${bg('landing')}<div class="landing-shell">
    <nav class="glass top-nav" aria-label="Main navigation">${logo(1)}<div class="nav-links"><a href="#/plans">Plans</a><a href="#/help">Help</a><button class="nav-login" type="button" data-go="login">Log in</button><button class="button button--nav" type="button" data-go="signup">Sign up ${icon('arrow')}</button></div><button class="menu-button" type="button" aria-expanded="false" aria-label="Open navigation">${icon('menu')}</button></nav>
    <section class="hero"><p class="eyebrow hero__eyebrow"><span></span> AI research, made reliable</p><h1>Read papers faster.<br><em>Trust citations more.</em></h1><p class="hero__subtitle">Owlens turns complex research into clear, verifiable insights, so you can spend less time sorting and more time thinking.</p>
      <div class="glass upload-zone" role="button" tabindex="0"><input type="file" name="paper" accept=".pdf,application/pdf"><span class="upload-zone__icon">${icon('upload')}</span><span class="upload-zone__copy"><strong>Drop your research paper here</strong><small>PDF files up to ${C.MAX_UPLOAD_MB} MB</small></span><span class="button upload-zone__button">Upload paper ${icon('arrow')}</span></div></section>
    <section class="features" id="features" aria-label="Owlens features">${M.features.map((f) => `<article class="glass feature-card feature-card--${f.color}"><div class="feature-card__top"><span class="feature-card__icon">${icon(f.icon)}</span><span class="feature-card__number">${f.number}</span></div><h2>${f.title}</h2><p>${f.description}</p><a href="#/${f.title.toLowerCase()}">Learn more ${icon('arrow')}</a></article>`).join('')}</section>
    <footer id="footer"><p>Research with clarity.</p>${pages.footerLinks()}<span>© ${new Date().getFullYear()} Owlens.</span></footer></div></main>`, (el) => {
    const links = $('.nav-links', el), mb = $('.menu-button', el);
    const setMenu = (o) => { links.classList.toggle('nav-links--open', o); mb.setAttribute('aria-expanded', o); mb.setAttribute('aria-label', o ? 'Close navigation' : 'Open navigation'); mb.innerHTML = icon(o ? 'close' : 'menu'); };
    mb.onclick = () => setMenu(!links.classList.contains('nav-links--open'));
    $$('a, button', links).forEach((x) => x.addEventListener('click', () => setMenu(false)));
    const zone = $('.upload-zone', el), input = $('input', zone);
    const setFile = (f) => {
      const n = f ? f.name : '';
      $('.upload-zone__copy strong', el).textContent = n || 'Drop your research paper here';
      $('.upload-zone__copy small', el).textContent = n ? 'Ready to analyze' : `PDF files up to ${C.MAX_UPLOAD_MB} MB`;
      $('.upload-zone__button', el).innerHTML = `${n ? 'Analyze paper' : 'Upload paper'} ${icon('arrow')}`;
    };
    // Papers can only be uploaded after logging in, so guests are sent to the login screen first.
    zone.onclick = (ev) => { if (!authed) return go('login'); if (ev.target !== input) input.click(); };
    zone.onkeydown = (ev) => { if (enter(ev)) { ev.preventDefault(); if (!authed) return go('login'); input.click(); } };
    // Guests never get a file selected here: any attempt sends them to log in, and the file is cleared.
    input.onchange = () => { if (!authed) { input.value = ''; return go('login'); } setFile(input.files[0]); };
    zone.ondragover = (ev) => ev.preventDefault();
    zone.ondrop = (ev) => { ev.preventDefault(); if (!authed) return go('login'); const f = ev.dataTransfer.files[0]; if (f) { input.files = ev.dataTransfer.files; setFile(f); } };
  }];

  /* ---------- Login / Signup ---------- */
  const badEmail = (v) => v.length > 0 && !v.includes('.');
  const emailMsg = 'Enter a complete email address, like name@gmail.com.';
  const otpScreen = (email) => [`<main class="screen auth-screen">${bg('login')}<button class="auth-logo" type="button" data-go="landing">${logo()}</button>
    <section class="glass auth-card"><div class="auth-card__heading"><p class="eyebrow">Check your email</p><h1>Enter your login code.</h1><p>We sent a 6-digit code to ${e(email)}. It expires in 10 minutes.</p></div>
    <form>
      <label class="field"><span>Login code</span><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required placeholder="6-digit code"></label>
      <button class="button auth-submit" type="submit">Verify and log in ${icon('arrow')}</button></form>
    <p class="auth-terms"><button type="button" data-otp-resend class="nav-login">Send me a new code</button> · <button type="button" data-otp-back class="nav-login">Use a different account</button></p><p class="form-status" role="status" data-otp-status></p></section></main>`, (el) => {
    const status = $('[data-otp-status]', el);
    $('[data-otp-resend]', el).onclick = async () => {
      status.textContent = 'Sending…';
      try { const r = await api.resendLoginCode({ email }); status.textContent = r.message || 'A new code has been sent.'; }
      catch (x) { status.textContent = x.message; }
    };
    $('[data-otp-back]', el).onclick = () => { otpStep = null; if (location.hash === '#/login') route(); else go('login'); };
    $('form', el).onsubmit = async (ev) => {
      ev.preventDefault();
      const code = $('input[name=code]', el).value.trim();
      try { const r = await api.verifyLoginCode({ email, code }); user = { ...user, ...r.user }; authed = true; otpStep = null; await loadBilling(); go(user.role === 'admin' ? 'admin' : 'dashboard'); }
      catch (x) { alert(x.message); }
    };
  }];

  const auth = (mode) => {
    if (otpStep) return otpScreen(otpStep.email); // after either log in or sign up
    const login = mode === 'login', em = login && C.USE_MOCK ? 'avery123@gmail.com' : '', err = badEmail(em);
    return [`<main class="screen auth-screen">${bg('login')}<button class="auth-logo" type="button" data-go="landing">${logo()}</button>
    <section class="glass auth-card"><div class="auth-card__heading"><p class="eyebrow">${login ? 'Welcome back' : 'Start exploring'}</p><h1>${login ? 'Continue your research.' : 'Create your workspace.'}</h1><p>${login ? 'Your papers and insights are right where you left them.' : 'A clearer way to read, question, and verify research.'}</p></div>
    <div class="auth-tabs" role="tablist" aria-label="Account access"><button type="button" role="tab" aria-selected="${login}" data-go="login">Log in</button><button type="button" role="tab" aria-selected="${!login}" data-go="signup">Sign up</button></div>
    <form>${login ? '' : '<label class="field"><span>Name</span><input type="text" name="name" autocomplete="name" placeholder="Your full name"></label>'}
      <label class="field ${err ? 'field--error' : ''}"><span>Email address</span><input type="email" name="email" autocomplete="email" value="${em}" placeholder="you@gmail.com" aria-invalid="${err}">${err ? `<small>${emailMsg}</small>` : ''}</label>
      <label class="field"><span>Password</span><span class="password-input"><input type="password" name="password" autocomplete="${login ? 'current-password' : 'new-password'}" value="${login && C.USE_MOCK ? 'owlens2025' : ''}" placeholder="${login ? 'Your password' : 'Create a password'}"><button type="button" data-toggle-pw aria-label="Show password">${icon('eye')}</button></span><small>At least 8 characters</small></label>
      <button class="button auth-submit" type="submit">${login ? 'Log in to Owlens' : 'Create my account'} ${icon('arrow')}</button></form>
    <p class="auth-terms">By continuing, you agree to our Terms of Service and Privacy Policy.</p></section></main>`, (el) => {
      const inp = $('input[type=email]', el), pw = $('input[name=password]', el), tg = $('[data-toggle-pw]', el);
      inp.oninput = () => {
        const bad = badEmail(inp.value), lab = inp.closest('label'), s = $('small', lab);
        lab.classList.toggle('field--error', bad); inp.setAttribute('aria-invalid', bad);
        if (bad && !s) lab.insertAdjacentHTML('beforeend', `<small>${emailMsg}</small>`);
        if (!bad && s) s.remove();
      };
      tg.onclick = () => { const show = pw.type === 'password'; pw.type = show ? 'text' : 'password'; tg.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); };
      $('form', el).onsubmit = async (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target));
        try {
          const r = await (login ? api.login(d) : api.signup(d));
          // Password checked (log in) or account created (sign up): a code was emailed, so show the code step first.
          if (r && r.otpRequired) { otpStep = { email: r.email }; return route(); }
          if (r && r.user) user = { ...user, ...r.user }; authed = true; await loadBilling(); go(user.role === 'admin' ? 'admin' : 'dashboard');
        }
        catch (x) { alert(x.message); }
      };
    }];
  };

  /* ---------- Dashboard ---------- */
  const STATES = ['default', 'dropped', 'processing', 'error', 'empty'];
  const dashboard = async () => {
    const papers = await api.papers();
    let state = papers.length === 0 && !C.USE_MOCK ? 'empty' : 'default', search = '', tag = '';
    let errMsg = { title: `This file is over ${C.MAX_UPLOAD_MB} MB.`, text: 'Choose a smaller PDF to continue.' };
    const pctOf = (p) => (p.progress && Number.isFinite(p.progress.percent) ? p.progress.percent : 0);
    const allTags = () => [...new Set(papers.flatMap((p) => p.tags || []))].sort();
    const tagBar = () => {
      const tags = allTags();
      return tags.length ? `<div class="tag-bar" role="group" aria-label="Filter papers by tag"><button type="button" data-tag="" aria-pressed="${!tag}">All</button>${tags.map((x) => `<button type="button" data-tag="${e(x)}" aria-pressed="${tag === x}">${e(x)}</button>`).join('')}</div>` : '';
    };
    const list = () => papers.filter((p) => p.title.toLowerCase().includes(search.toLowerCase()) && (!tag || (p.tags || []).includes(tag))).map((p) => { const ready = p.status === 'Ready', failed = p.status === 'Failed'; return `<article class="glass paper-card" tabindex="0" ${ready ? 'data-ready' : ''} ${p.id ? `data-id="${e(p.id)}"` : ''}><span class="paper-card__icon">${icon('file')}</span><div class="paper-card__copy"><div><h3>${e(p.title)}</h3><span class="badge ${ready ? 'badge--ready' : failed ? 'badge--failed' : 'badge--processing'}">${p.status}</span></div><p>${e(p.meta)}</p>${ready || failed ? '' : `<div class="paper-progress"><span style="width:${pctOf(p)}%"></span><small>${pctOf(p)}%</small></div>`}</div>${ready ? `<button class="paper-open" type="button">Open analysis ${icon('arrow')}</button>` : failed ? (p.id ? '<button class="paper-open" type="button" data-retry-paper="' + e(p.id) + '">Retry</button>' : '<span class="time-left">Upload again to retry</span>') : `<span class="time-left">${e((p.progress && p.progress.step) || 'Working')}</span>`}${p.id ? `<button class="paper-delete" type="button" data-delete="${e(p.id)}" aria-label="Delete ${e(p.title)}">${icon('close')}</button>` : ''}</article>`; }).join('');
    const upload = () => state === 'dropped' ? `<section class="glass dropped-card"><span class="file-icon">${icon('file')}</span><div><strong>transformer-research-notes.pdf</strong><p>18.4 MB · PDF</p></div><span class="file-check">${icon('check')}</span><button class="button" type="button" data-state="processing">Analyze paper ${icon('arrow')}</button></section>`
      : state === 'processing' ? `<section class="glass processing-card"><div class="processing-card__head"><div><p class="eyebrow">Uploading your paper</p><h2>Sending the file to Owlens</h2></div></div><div class="processing-bar processing-bar--indeterminate" role="progressbar" aria-label="Uploading"><span></span></div><p class="loading-note"><span></span> Once uploaded, the paper appears below with its real progress.</p></section>`
        : `${state === 'error' ? `<div class="glass error-toast" role="alert"><span>${icon('alert')}</span><div><strong>${e(errMsg.title)}</strong><p>${e(errMsg.text)}</p></div><button type="button" data-pick>Try again</button></div>` : ''}<div class="glass dashboard-upload" role="button" tabindex="0" data-pick><input type="file" name="paper" accept=".pdf,application/pdf"><span class="dashboard-upload__icon">${icon('upload')}</span><div><strong>Drop your research paper here</strong><p>PDF files up to ${C.MAX_UPLOAD_MB} MB</p></div><span class="button dashboard-upload__button">Upload paper ${icon('arrow')}</span></div>`;
    const body = () => state === 'empty' ? `<section class="glass empty-card"><span>${icon('file')}</span><h2>No papers yet.</h2><p>Upload your first paper to get started.</p><button class="button" type="button" data-state="default">${icon('upload')} Upload paper</button></section>`
      : `${upload()}${tagBar()}<section class="papers-section"><div class="papers-heading"><div><h2>Your papers</h2><p>${papers.length} papers in your library</p></div><div class="papers-tools"><label class="glass search-field">${icon('search')}<input type="search" value="${e(search)}" placeholder="Search papers"></label>${C.SHOW_PREVIEW_CONTROLS ? '<button type="button" data-state="empty">Preview empty state</button>' : ''}</div></div><div class="paper-list">${list()}</div></section>`;
    const switcher = C.SHOW_PREVIEW_CONTROLS ? `<div class="state-switcher glass" aria-label="Preview dashboard state">${STATES.map((s) => `<button class="${s === 'default' ? 'active' : ''}" type="button" data-state="${s}">${s === 'default' ? 'Upload' : s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>` : '';
    const html = `<main class="screen dashboard-screen" id="dashboard">${bg('dashboard')}${sidebar('dashboard')}<div class="dashboard-main"><header class="dashboard-header"><div><p class="breadcrumb">Workspace <span>/</span> Dashboard</p><h1>${greeting()}, ${e(user.name.split(' ')[0])}.</h1><p>Pick up where you left off, or start with a new paper.</p></div><button class="button new-paper" type="button" data-state="default">${icon('plus')} New paper</button></header>
      ${switcher}${body()}</div></main>`;
    return [html, (el) => {
      const sw = $('.state-switcher', el);
      const setState = (s) => {
        state = s;
        if (sw) $$('button', sw).forEach((b) => b.classList.toggle('active', b.dataset.state === s));
        const anchor = sw || $('.dashboard-header', el);
        let n = anchor.nextElementSibling; while (n) { const x = n.nextElementSibling; n.remove(); n = x; }
        anchor.insertAdjacentHTML('afterend', body());
      };
      const handle = (f) => {
        if (!f) return;
        const tooBig = f.size > C.MAX_UPLOAD_MB * 1024 * 1024;
        if (tooBig || !/\.pdf$/i.test(f.name)) {
          errMsg = tooBig ? { title: `This file is over ${C.MAX_UPLOAD_MB} MB.`, text: 'Choose a smaller PDF to continue.' } : { title: 'Only PDF files are accepted.', text: 'Choose a PDF to continue.' };
          return setState('error');
        }
        setState('processing');
        api.upload(f)
          .then(async () => { await loadBilling(); if (!C.USE_MOCK && current === 'dashboard') route(); })
          .catch((x) => { errMsg = { title: 'We could not upload that file.', text: x.message }; setState('error'); });
      };
      clearInterval(pollTimer);
      if (!C.USE_MOCK && papers.some((p) => p.status === 'Processing')) {
        // Refresh the real progress every 2 seconds; reload the screen once nothing is processing any more.
        pollTimer = setInterval(async () => {
          if (current !== 'dashboard') return clearInterval(pollTimer);
          try {
            const fresh = await api.papers();
            if (!fresh.some((p) => p.status === 'Processing')) { clearInterval(pollTimer); if (current === 'dashboard') route(); return; }
            papers.splice(0, papers.length, ...fresh);
            const l = $('.paper-list', el); if (l) l.innerHTML = list();
          } catch (x) { clearInterval(pollTimer); }
        }, 2000);
      }
      const pick = () => $('.dashboard-upload input', el).click();
      bindSidebar(el, '.dashboard-main', 'dashboard-main--wide');
      el.addEventListener('click', (ev) => {
        const t = ev.target, st = t.closest('[data-state]');
        const rt = t.closest('[data-retry-paper]');
        if (rt) { ev.stopPropagation(); return api.retryPaper(rt.dataset.retryPaper).then(() => route()).catch((x) => alert(x.message)); }
        const del = t.closest('[data-delete]');
        if (del) {
          ev.stopPropagation();
          if (!confirm('Delete this paper and all of its analysis? This cannot be undone.')) return;
          return api.deletePaper(del.dataset.delete).then(() => route()).catch((x) => alert(x.message));
        }
        const tg = t.closest('[data-tag]');
        if (tg) { tag = tg.dataset.tag; return setState(state); }
        if (st) return setState(st.dataset.state);
        if (t.closest('[data-pick]')) { if (t.tagName !== 'INPUT') pick(); return; }
        const card = t.closest('.paper-card[data-ready]'); if (card) go(card.dataset.id ? 'analysis/' + card.dataset.id : 'analysis');
      });
      el.addEventListener('keydown', (ev) => {
        if (!enter(ev)) return;
        if (ev.target.matches('[data-pick]')) { ev.preventDefault(); pick(); }
        else if (ev.target.matches('.paper-card[data-ready]')) go(ev.target.dataset.id ? 'analysis/' + ev.target.dataset.id : 'analysis');
      });
      el.addEventListener('change', (ev) => { if (ev.target.type === 'file') { handle(ev.target.files[0]); ev.target.value = ''; } });
      el.addEventListener('input', (ev) => { if (ev.target.type === 'search') { search = ev.target.value; $('.paper-list', el).innerHTML = list(); } });
      el.addEventListener('dragover', (ev) => { if (ev.target.closest('.dashboard-upload')) ev.preventDefault(); });
      el.addEventListener('drop', (ev) => { if (ev.target.closest('.dashboard-upload')) { ev.preventDefault(); handle(ev.dataTransfer.files[0]); } });
    }];
  };

  /* ---------- Analysis ---------- */
  const TABS = [['summary', 'Summary'], ['gaps', 'Research Gaps'], ['citations', 'Citations'], ['chat', 'Chat'], ['accuracy', 'Accuracy Report'], ['elements', 'Elements']];
  const heading = (t, p, pill) => `<div class="analysis-section__heading"><div><h2>${t}</h2><p>${p}</p></div>${pill}</div>`;
  const SUMMARY = 'The paper introduces the Transformer, an architecture based entirely on attention mechanisms that removes recurrence and convolution from sequence modeling. On major machine translation benchmarks, it achieves stronger quality while training significantly faster and enabling greater parallelization.';
  // Splits the answer into paragraphs and keeps line breaks, so it reads like written text.
  const paras = (t) => String(t || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${e(x).replace(/\n/g, '<br>')}</p>`).join('') || `<p>${e(t)}</p>`;
  const aiMsg = (t, src, id, cur) => `<div class="message message--ai"><span class="message__avatar">${logo(1)}</span><div>${paras(t)}${src ? `<span class="source-chip">${e(src)}</span>` : ''}${id && !C.USE_MOCK ? pages.fbRow('chat', id, cur || null) : ''}</div></div>`;

  // Which stored part of the analysis each tab depends on (chat only needs the paper itself).
  const TAB_PART = { summary: 'summaries', gaps: 'gaps', citations: 'citations', accuracy: 'accuracy', elements: 'elements' };
  const PART_LABEL = { summaries: 'summaries', gaps: 'research gaps', citations: 'citation checks', accuracy: 'the accuracy report', elements: 'tables, equations and figures' };

  const analysis = async (id) => {
    let tab = 'summary', S, M = O.mock, J = null, poll = null, tags = [];
    let title = 'Attention Is All You Need', subtitle = 'Vaswani et al. · 2017 · 15 pages';
    if (!C.USE_MOCK) {
      let paper = null;
      try { paper = await api.paper(id); } catch (x) { /* not found / not yours */ }
      if (!paper || paper.status !== 'ready') throw { redirect: 'dashboard' };
      title = paper.title;
      tags = paper.tags || [];
      subtitle = `${paper.pageCount} pages · ${paper.referenceCount} references detected · ${Math.round((paper.wordCount || 0) / 100) / 10}k words`;
      try { M = await api.analysis(id); } catch (x) { alert(x.message); throw { redirect: 'dashboard' }; }
      J = M.job;
      // First visit: start the background analysis. It reports real progress, so the page opens at once.
      if (J && J.status === 'idle') { try { await api.runAnalysis(id); M = await api.analysis(id); J = M.job; } catch (x) { alert(x.message); } }
    }
    const partState = (k) => {
      if (!J || !TAB_PART[k]) return 'done';
      const st = J.parts[TAB_PART[k]];
      return J.status === 'failed' && st !== 'done' ? 'failed' : st; // a part that never ran because an earlier one failed is also failed
    };
    const gapCount = () => M.gapGroups.reduce((n, g) => n + g.items.length, 0);
    const readMinutes = () => Math.max(1, Math.round(M.summarySections.map((s) => String(s.body || '').split(/\s+/).length).reduce((a, b) => a + b, 0) / 200));
    // What the section splitter found. Shown so a missing conclusion can be told apart from a paper that lacks one.
    const sectionsNote = () => {
      const found = (M.sectionsFound || []).filter((x) => x.key !== 'front_matter');
      if (!found.length) return '';
      const keys = found.map((x) => x.key);
      const missing = [];
      if (!keys.some((k) => k === 'limitations' || k === 'future_work')) missing.push('Limitations');
      if (!keys.includes('conclusion')) missing.push('Conclusion');
      const list = found.map((x) => `${e(x.title)} (${x.wordCount} words)`).join(', ');
      return `<div class="sections-note glass"><p><strong>Sections detected:</strong> ${list}</p>${missing.length ? `<p>${missing.join(' and ')} not detected as a heading. If the paper has one under an unusual title, a "Not stated" result may come from extraction, not the paper.</p>` : ''}</div>`;
    };
    const ratingOf = (kind, ref) => { const f = (M.feedback || []).find((x) => x.kind === kind && x.refId === String(ref)); return f ? f.rating : null; };
    const chatHistoryHtml = () => (M.chat || []).map((m) => m.role === 'user'
      ? `<div class="message message--user"><p>${e(m.content)}</p></div>`
      : aiMsg(m.content, m.sourceSection ? `Source: ${m.sourceSection}` : '', m._id, ratingOf('chat', m._id))).join('')
      || '<p class="chat-empty">Ask a question about this paper to start.</p>';
    // Suggestion chips come from this paper's own results, so they never mention another paper.
    const suggestions = () => {
      const out = ['What is the main contribution?', 'What methods does the paper use?', 'What are the limitations?'];
      if (!C.USE_MOCK) {
        const table = (M.visualElements || []).find((v) => v.type === 'Table' && v.locate);
        if (table) out.push(`What does ${String(table.locate).replace(/\s+/g, ' ').slice(0, 60)} show?`);
        else if (M.gapGroups.some((g) => g.title === 'Future Work' && g.items.length)) out.push('What future work do the authors suggest?');
      }
      return out;
    };
    const reset = () => { S = { open: 'Abstract', copied: false, cf: 'All', ef: 'All' }; };
    const viewLink = (text, page) => `<button type="button" class="view-link" data-locate data-text="${e(text || '')}" ${page ? `data-page="${page}"` : ''}>View in paper ${icon('arrow')}</button>`;
    // Shown instead of a tab's content until its part of the analysis really exists.
    const statusPanel = (k) => {
      const st = partState(k), label = PART_LABEL[TAB_PART[k]];
      if (st === 'failed') return `<section class="glass status-panel" role="alert"><span>${icon('alert')}</span><h2>Could not finish ${label}</h2><p>${e(J.error || 'Something went wrong.')}</p><button class="button" type="button" data-retry>Retry analysis ${icon('arrow')}</button></section>`;
      return `<section class="glass status-panel" role="status"><div class="spinner"></div><h2>${st === 'running' ? 'Generating' : 'Waiting to generate'} ${label}…</h2><p>This can take a minute or two for a long paper. You can use the Chat tab meanwhile.</p></section>`;
    };
    const views = {
      summary: () => `<section class="analysis-section">${heading('Paper summary', 'Five focused sections, generated from the full paper', `<span class="read-pill">${readMinutes()} min read</span>`)}${sectionsNote()}<div class="summary-list">${M.summarySections.map((s, i) => { const o = S.open === s.title; return `<article class="glass summary-card ${o ? 'summary-card--open' : ''}"><button type="button" data-open="${s.title}" aria-expanded="${o}"><span class="summary-card__index">${String(i + 1).padStart(2, '0')}</span><span><strong>${s.title}</strong><small>${s.subtitle}</small></span><span class="accordion-toggle">${o ? '−' : '+'}</span></button>${o ? `<div class="summary-card__body"><p>${pages.glossarize(s.body || SUMMARY, M.glossary)}</p>${(s.inferredParagraph || (s.inferred || []).length) ? `<div class="inferred-block"><p class="inferred-block__label">AI-inferred from the full text. Not stated by the authors.</p>${s.inferredParagraph ? `<p>${e(s.inferredParagraph)}</p>` : ''}${(s.inferred || []).length ? `<p class="inferred-block__label">Points with supporting quotes:</p><ul>${s.inferred.map((p) => `<li>${e(p.text)}<small>Based on the ${e(p.section)} section: “${e(p.quote)}”</small></li>`).join('')}</ul>` : ''}</div>` : ''}<button type="button" data-copy>${icon('file')} ${S.copied ? 'Copied' : 'Copy summary'}</button>${C.USE_MOCK ? '' : pages.fbRow('summary', s.key, ratingOf('summary', s.key))}</div>` : ''}</article>`; }).join('')}</div>${C.USE_MOCK ? '' : pages.glossaryHtml(M.glossary)}</section>`,
      gaps: () => `<section class="analysis-section">${heading('Research gaps', `${gapCount()} gaps grouped by how they could shape future research`, `<span class="read-pill">${gapCount()} gaps found</span>`)}${gapCount() === 0 ? '<p class="chat-empty">No research gaps were found in this paper.</p>' : ''}<div class="gaps-grid">${M.gapGroups.map((g) => `<article class="glass gap-card gap-card--${g.color}"><div class="gap-card__head"><span>${icon(g.title === 'Limitations' ? 'alert' : g.title === 'Future Work' ? 'arrow' : 'spark')}</span><h3>${g.title}</h3></div><ol>${g.items.map((it, i) => { const t = typeof it === 'string' ? { text: it } : it; return `<li><span>${i + 1}</span><div><p>${t.text}</p>${t.source ? `<blockquote class="gap-source">“${t.source}”</blockquote>` : ''}${t.low ? '<small class="low-conf">Low confidence: uncertain</small>' : ''}</div>${C.USE_MOCK ? '' : viewLink(t.locate || t.text)}</li>`; }).join('') || '<li><span>–</span><p>None found in this paper.</p></li>'}</ol></article>`).join('')}</div></section>`,
      citations: () => { const f = ['All', 'Supported', 'Partial', 'Not supported', 'Unverifiable']; return `<section class="analysis-section"><div class="glass citation-verdict"><div><p class="eyebrow">Overall verdict</p><h2>Citation Support: ${M.citationSupport == null ? 'N/A' : M.citationSupport + '%'}</h2><p>${M.citationChecked || ''}</p></div><div class="citation-gauge" aria-label="${M.citationSupport == null ? 'No verifiable citations' : M.citationSupport + ' percent citation support'}"><span>${M.citationSupport == null ? '–' : M.citationSupport}<small>${M.citationSupport == null ? '' : '%'}</small></span></div></div><div class="citation-filters" aria-label="Filter citations">${f.map((x) => `<button class="filter-${x.toLowerCase().replace(' ', '-')} ${S.cf === x ? 'active' : ''}" type="button" data-cf="${x}"><span></span>${x}</button>`).join('')}</div><div class="citation-list">${M.citations.length ? '' : '<p class="chat-empty">No citations were detected in this paper.</p>'}${M.citations.filter((c) => S.cf === 'All' || c.verdict === S.cf).map((c) => `<article class="glass citation-card citation-card--${c.color}"><div class="citation-card__top"><span class="citation-id">${c.id}</span><span class="citation-status status-${c.color}">${c.verdict}</span><span class="access-chip">${c.access}</span></div><blockquote>“${c.claim}”</blockquote><div class="citation-reason"><strong>Why this verdict</strong><p>${c.reason}</p></div><div class="citation-card__actions">${C.USE_MOCK ? '<a href="#paper">View in paper ' + icon('arrow') + '</a>' : viewLink(c.locate || c.claim)}${c.id === 'CO4' && C.USE_MOCK ? `<input type="file" name="citedPaper" accept=".pdf,application/pdf"><button type="button" data-cite-upload>${icon('upload')} Upload cited paper</button>` : ''}</div></article>`).join('')}</div></section>`; },
      chat: () => `<section class="analysis-section chat-section"><div class="glass chat-panel"><div class="chat-panel__head"><div><p class="eyebrow">Ask Owlens</p><h2>Grounded in this paper</h2></div><span class="sources-on"><i></i> Sources on</span></div><div class="suggestion-chips">${suggestions().map((s) => `<button type="button" data-suggest="${e(s)}">${e(s)}</button>`).join('')}</div><div class="conversation">${C.USE_MOCK ? `<div class="message message--user"><p>What makes the Transformer more efficient than recurrent models?</p></div>${aiMsg('The Transformer processes all positions in a sequence at once instead of stepping through them one by one. This parallelization shortens the path between related tokens and substantially reduces training time, while multi-head attention lets the model examine several relationships simultaneously.', 'Sources: §3.2, p. 4 · Table 1, p. 6')}<div class="message message--user"><p data-sent>Does the paper discuss any trade-offs?</p></div>` : chatHistoryHtml()}</div><div class="chat-composer"><div class="glass chat-input"><input name="question" placeholder="Ask a question about this paper…"><button type="button" data-send aria-label="Send question">${icon('arrow')}</button></div><p>Answers are AI-generated and may need verification.</p></div></div></section>`,
      accuracy: () => `<section class="analysis-section">${heading('Accuracy report', 'Eight dimensions evaluated against the paper’s available evidence', `<span class="estimate-pill">${icon('spark')} AI estimates</span>`)}<div class="glass estimate-banner">${icon('alert')}<p><strong>All scores are AI estimates.</strong> Use them as a guide, not a substitute for expert review.</p></div><div class="score-grid">${M.accuracyScores.map((s) => { const b = s.band.toLowerCase().replace(/\s+/g, '-'); const w = typeof s.score === 'number' ? s.score : 0; return `<article class="glass score-card"><div class="score-card__top"><h3>${s.title}</h3><strong>${s.score}</strong></div><div class="score-bar score-bar--${b}"><span style="width:${w}%"></span></div><div class="score-card__meta"><span class="band band--${b}"><i></i>${s.band}</span>${s.note ? `<p>${s.note}</p>` : ''}</div></article>`; }).join('')}</div><div class="score-legend glass"><strong>Score bands</strong><span class="legend-strong"><i></i>80–100 Strong</span><span class="legend-moderate"><i></i>50–79 Moderate</span><span class="legend-weak"><i></i>Below 50 Weak</span></div></section>`,
      elements: () => `<section class="analysis-section"><div class="elements-heading"><div><h2>Tables, equations &amp; figures</h2><p>${M.visualElements.length} visual elements found across the paper</p></div><div class="element-filters glass">${['All', 'Tables', 'Equations', 'Figures'].map((x) => `<button class="${S.ef === x ? 'active' : ''}" type="button" data-ef="${x}">${x}</button>`).join('')}</div></div>${M.visualElements.length ? '' : '<p class="chat-empty">No tables, equations or figures were detected.</p>'}<div class="elements-grid">${M.visualElements.filter((v) => S.ef === 'All' || v.type + 's' === S.ef).map((v, i) => `<article class="glass element-card"><div class="element-card__visual element-card__visual--${v.color}"><span>${v.type}</span><small>p. ${v.page}</small><i class="element-glyph element-glyph--${v.type.toLowerCase()}">${v.glyph || String(i + 1).padStart(2, '0')}</i></div><div class="element-card__body"><h3>${v.title}</h3><p>${v.description}</p>${C.USE_MOCK ? '<a href="#paper">View in paper ' + icon('arrow') + '</a>' : viewLink(v.locate || '', v.page)}</div></article>`).join('')}</div></section>`,
    };
    const tabHtml = (k) => (TAB_PART[k] && partState(k) !== 'done' ? statusPanel(k) : views[k]());
    // The header badge shows the real job state instead of always saying "ready".
    const badge = () => {
      if (!J) return '<span class="analysis-ready" data-badge><i></i> Analysis ready</span>';
      if (J.status === 'done') return '<span class="analysis-ready" data-badge><i></i> Analysis ready</span>';
      if (J.status === 'failed') return `<span class="analysis-ready analysis-ready--failed" data-badge><i></i> Analysis incomplete<button class="badge-retry" type="button" data-retry>Retry</button></span>`;
      return `<span class="analysis-ready analysis-ready--running" data-badge><i></i> Analysing… ${J.done} of ${J.total} parts done</span>`;
    };
    const tabLabel = (k, l) => `${l}${k === 'gaps' && partState('gaps') === 'done' ? `<span>${gapCount()}</span>` : ''}`;
    reset();
    const html = `<main class="screen analysis-screen">${bg('analysis-summary')}${sidebar('analysis')}<div class="analysis-main"><button class="back-link" type="button" data-go="dashboard">← Back to papers</button><header class="analysis-header"><div><p class="eyebrow">Paper analysis</p><div class="analysis-title-row"><h1>${e(title)}</h1>${badge()}</div><p>${e(subtitle)}</p>${C.USE_MOCK ? '' : `<form class="tag-form"><label class="field"><span>Tags, separated by commas (for example: nlp, thesis)</span><input name="tags" maxlength="300" value="${e(tags.join(', '))}"></label><button class="button" type="submit">Save tags</button><span class="form-status" role="status"></span></form>`}</div><div class="export-group"><button class="export-button" type="button" data-export="html">${icon('upload')} Printable report</button><button class="export-button export-button--ghost" type="button" data-export="txt">Text report</button><button class="export-button export-button--ghost" type="button" data-export="bib">BibTeX</button>${C.USE_MOCK ? '' : `<button class="export-button" type="button" data-share>${icon('file')} Share</button><button class="export-button" type="button" data-go="review/${id}">${icon('check')} Review as draft</button><button class="export-button" type="button" data-go="related/${id}">Related papers</button><button class="export-button" type="button" data-go="references/${id}">Format references</button>`}</div></header>
      <nav class="glass analysis-tabs" aria-label="Paper analysis sections">${TABS.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" type="button" data-tab="${k}">${tabLabel(k, l)}</button>`).join('')}</nav>${tabHtml('summary')}</div></main>`;
    return [html, (el) => {
      el.addEventListener('click', (ev) => {
        const fb = ev.target.closest('[data-fb-rating]');
        if (fb) return pages.feedbackClick(fb, id);
        const ex = ev.target.closest('[data-export]');
        if (ex) return pages.exportPaper(id, ex.dataset.export);
        if (ev.target.closest('[data-glossary]')) {
          return api.glossary(id).then((r) => { M.glossary = r.glossary; render(); }).catch((x) => alert(x.message));
        }
        if (ev.target.closest('[data-share]')) {
          return pages.openShare(id, (M.summarySections || []).filter((x) => x.key).map((x) => ({ key: x.key, label: x.title })));
        }
      });
      el.addEventListener('submit', (ev) => {
        if (!ev.target.matches('.tag-form')) return;
        ev.preventDefault();
        pages.saveTags(ev.target, id);
      });
      // Highlight text in the paper, then ask about just that passage: opens the chat with the passage filled in.
      pages.bindSelectionAsk(el, (text) => {
        const chatTab = $('[data-tab="chat"]', el);
        if (chatTab) chatTab.click();
        setTimeout(() => {
          const input = $('.chat-input input', el);
          if (!input) return;
          input.value = `About this passage: "${text}"\n\nMy question: `;
          input.focus();
        }, 60);
      });
      const nav = $('.analysis-tabs', el);
      const render = () => { let n = nav.nextElementSibling; while (n) { const x = n.nextElementSibling; n.remove(); n = x; } nav.insertAdjacentHTML('afterend', tabHtml(tab)); };
      const refreshChrome = () => {
        const b = $('[data-badge]', el); if (b) b.outerHTML = badge();
        $$('button[data-tab]', nav).forEach((btn) => { const k = btn.dataset.tab; btn.innerHTML = tabLabel(k, (TABS.find((t) => t[0] === k) || [])[1]); });
      };
      const setTab = (k) => {
        tab = k; reset();
        $$('button', nav).forEach((b) => b.classList.toggle('active', b.dataset.tab === k));
        $('.background', el).className = `background background--analysis-${k}`;
        render();
      };
      bindSidebar(el, '.analysis-main', 'analysis-main--wide');

      // Poll the server while the analysis runs; redraw only what really changed. Chat is never redrawn (it would erase typing).
      const startPolling = () => {
        clearInterval(poll);
        if (C.USE_MOCK || !J || (J.status !== 'running' && J.status !== 'idle')) return;
        poll = setInterval(async () => {
          if (!document.body.contains(el)) return clearInterval(poll);
          try {
            const before = JSON.stringify(J);
            const fresh = await api.analysis(id);
            const chat = M.chat; M = fresh; M.chat = chat; J = fresh.job;
            if (JSON.stringify(J) !== before) { refreshChrome(); if (tab !== 'chat') render(); }
            if (J.status === 'done' || J.status === 'failed') { clearInterval(poll); loadBilling(); }
          } catch (x) { clearInterval(poll); }
        }, 3000);
      };
      const retry = async () => {
        try { await api.runAnalysis(id); const chat = M.chat; M = await api.analysis(id); M.chat = chat; J = M.job; refreshChrome(); if (tab !== 'chat') render(); startPolling(); }
        catch (x) { alert(x.message); }
      };
      startPolling();

      const closeModal = () => { const m = $('.modal-backdrop', el); if (m) m.remove(); };
      // "View in paper": shows the page and the text around the passage, with a button to open the PDF there.
      const openSource = async (text, page) => {
        el.insertAdjacentHTML('beforeend', `<div class="modal-backdrop" data-close><section class="glass source-modal" role="dialog" aria-modal="true" aria-label="Source in paper"><button class="modal-close" type="button" data-close aria-label="Close">${icon('close')}</button><p class="eyebrow">Source in paper</p><h2>Looking for this passage…</h2></section></div>`);
        const box = $('.source-modal', el);
        let r;
        try { r = await api.locate(id, text, page); } catch (x) { r = { error: x.message }; }
        if (!document.body.contains(box)) return;
        const body = r.error ? `<p class="source-note">${e(r.error)}</p>`
          : !r.found ? '<p class="source-note">This passage could not be found in the extracted text of the paper. It may have been paraphrased by the AI.</p>'
            : `<div class="source-text">${r.before ? e(r.before) + ' ' : ''}${r.match ? `<mark>${e(r.match)}</mark>` : ''}${r.after ? ' ' + e(r.after) : ''}</div>${r.exact ? '' : '<p class="source-note">Closest match shown; the wording may differ slightly from the paper.</p>'}<div class="source-actions"><button class="button" type="button" data-open-pdf="${r.page}">Open PDF at page ${r.page} ${icon('arrow')}</button></div>`;
        box.innerHTML = `<button class="modal-close" type="button" data-close aria-label="Close">${icon('close')}</button><p class="eyebrow">Source in paper</p><h2>${r.found ? 'Page ' + r.page : 'Not found'}</h2>${body}`;
      };

      let sending = false;
      const send = async () => {
        if (sending) return;
        const inp = $('.chat-input input', el), q = inp.value.trim(); if (!q) return;
        const convo = $('.conversation', el), btn = $('[data-send]', el);
        const scroll = () => { convo.scrollTop = convo.scrollHeight; };
        const sent = $('[data-sent]', el); if (sent) sent.textContent = q; else { $('.chat-empty', el)?.remove(); convo.insertAdjacentHTML('beforeend', `<div class="message message--user"><p>${e(q)}</p></div>`); }
        inp.value = ''; sending = true; btn.disabled = true; inp.disabled = true;
        // Placeholder bubble so the user can see the question was received.
        convo.insertAdjacentHTML('beforeend', `<div class="message message--ai message--pending" role="status"><span class="message__avatar">${logo(1)}</span><div><p><span class="spinner spinner--inline"></span> Reading the paper…</p></div></div>`);
        scroll();
        let html;
        try {
          const r = await api.ask(id || 'current', q);
          html = r && r.answer ? aiMsg(r.answer, r.sources, r.messageId, null) : '';
        } catch (x) {
          // Errors (limit reached, AI provider down, ...) are shown in the chat itself, not in a pop-up that is easy to miss.
          html = `<div class="message message--ai message--error" role="alert"><span class="message__avatar">${icon('alert')}</span><div><p>${e(x.message)}</p></div></div>`;
        }
        const pending = $('.message--pending', el); if (pending) pending.remove();
        if (html) convo.insertAdjacentHTML('beforeend', html);
        sending = false; btn.disabled = false; inp.disabled = false; inp.focus(); scroll();
      };
      el.addEventListener('click', (ev) => {
        const t = ev.target, d = (k) => t.closest(`[data-${k}]`);
        if (d('tab')) return setTab(d('tab').dataset.tab);
        if (d('retry')) return retry();
        if (d('locate')) { const b = d('locate'); return openSource(b.dataset.text, b.dataset.page ? Number(b.dataset.page) : null); }
        if (d('open-pdf')) { const w = window.open('', '_blank'); return api.openPdf(id, Number(d('open-pdf').dataset.openPdf), w).catch((x) => alert(x.message)); }
        if (d('close') && (t.matches('.modal-backdrop') || t.closest('.modal-close'))) return closeModal();
        if (d('open')) { const k = d('open').dataset.open; S.open = S.open === k ? '' : k; return render(); }
        if (d('copy')) { S.copied = true; render(); try { navigator.clipboard && navigator.clipboard.writeText(((M.summarySections || []).find((x) => x.title === S.open) || {}).body || SUMMARY); } catch (x) { } return setTimeout(() => { S.copied = false; if (tab === 'summary') render(); }, 1600); }
        if (d('cf')) { S.cf = d('cf').dataset.cf; return render(); }
        if (d('ef')) { S.ef = d('ef').dataset.ef; return render(); }
        if (d('cite-upload')) return $('.citation-card__actions input', el).click();
        if (d('suggest')) { const i = $('.chat-input input', el); i.value = d('suggest').dataset.suggest; return i.focus(); }
        if (d('send')) return send();
        if (d('print')) window.print();
      });
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); if (ev.key === 'Enter' && ev.target.matches('.chat-input input')) send(); });
    }];
  };

  /* ---------- Plans ---------- */
  // Everything here comes from the server: plan names, prices, limits and feature lines are exactly what the administrator set.
  const plans = async () => {
    // Back from Stripe's payment page: activate the plan, then tidy the address bar.
    const sid = (location.hash.match(/[?&]session_id=(\w+)/) || [])[1];
    if (sid && authed && !C.USE_MOCK) { try { await api.confirmCheckout(sid); } catch (x) { /* the webhook may still activate it */ } history.replaceState(null, '', '#/plans'); }
    await loadBilling();
    const [planList, inv] = await Promise.all([api.plans(), authed ? api.invoices() : Promise.resolve([])]);
    const me = billing || (C.USE_MOCK ? await api.billingMe() : null);
    const isCurrent = (p) => !!me && String(me.plan.id) === String(p.id);
    const li = (a) => a.map((f) => `<li>${icon('check')}${e(f)}</li>`).join('');
    const card = (p) => {
      const cur = isCurrent(p);
      const button = cur ? '<button class="plan-button plan-button--disabled" type="button" disabled>Current plan</button>'
        : !authed && p.price > 0 ? `<button class="button plan-button" type="button" data-go="signup">Sign up to choose ${e(p.name)} ${icon('arrow')}</button>`
          : p.price <= 0 ? '<button class="plan-button plan-button--disabled" type="button" disabled>Free plan</button>'
            : `<button class="button plan-button" type="button" data-checkout="${e(p.id)}">Upgrade to ${e(p.name)} ${icon('arrow')}</button>`;
      return `<article class="glass pricing-card ${p.featured ? 'pricing-card--premium' : ''}">${p.featured ? '<span class="popular-ribbon">Most popular</span>' : ''}<div class="pricing-card__head"><div><p>${e(p.name)}</p><span>${e(p.description || '')}</span></div>${cur ? '<span class="current-pill">Current plan</span>' : ''}</div><div class="price"><strong>${p.currency === 'BDT' ? C.CURRENCY : e(p.currency) + ' '}${Number(p.price).toLocaleString('en-US')}</strong><span>/ month</span></div>${cur && me.renewsOn ? `<p>Active until ${fmtDate(me.renewsOn)}.</p>` : ''}<ul>${li(p.features)}</ul>${button}</article>`;
    };
    const modal = (p) => `<div class="modal-backdrop" data-close><section class="glass checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title"><button class="modal-close" type="button" data-close aria-label="Close checkout">${icon('close')}</button><span class="checkout-icon">${icon('spark')}</span><p class="eyebrow">Upgrade your plan</p><h2 id="checkout-title">${e(p.name)} monthly</h2><div class="checkout-summary"><span>${e(p.name)} membership</span><strong>${money(p.price, p.currency)} / month</strong></div>${me && me.sandbox ? '<p class="sandbox-note">Sandbox mode: this payment is simulated. No money is charged and no card details are collected.</p>' : `<p class="gateway-note">${icon('check')} Secure checkout by payment gateway</p>`}<button class="button checkout-pay" type="button" data-pay="${e(p.id)}">${me && me.sandbox ? 'Complete sandbox payment' : 'Pay ' + money(p.price, p.currency)} ${icon('arrow')}</button></section></div>`;
    const rows = inv.length
      ? inv.map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${e(r.plan)}</td><td>${money(r.amount, r.currency)}</td><td><span class="invoice-status invoice-status--${e(r.status)}">${cap(r.status)}</span></td></tr>`).join('')
      : '<tr><td colspan="4">No payments yet.</td></tr>';
    return [`<main class="screen workspace-screen plans-screen">${bg('plans')}${authed ? sidebar('plans') : ''}<div class="workspace-main"><header class="workspace-heading"><div><p class="eyebrow">Membership</p><h1>Plans &amp; billing</h1><p>Choose the level of research support that fits your work</p></div><span class="secure-pill">${icon('check')} ${me && me.sandbox ? 'Sandbox payments' : 'Billing secure'}</span></header>
      <div class="pricing-grid">${planList.map(card).join('') || '<p class="chat-empty">No plans are available yet.</p>'}</div>
      <section class="glass invoices-card"><div class="invoices-card__head"><div><h2>Payment history</h2><p>Your latest invoices and payment updates</p></div><button type="button" data-download ${inv.length ? '' : 'disabled'}>${icon('upload')} Download invoices</button></div><div class="table-scroll"><table><thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></section></div></main>`, (el) => {
      bindSidebar(el, '.workspace-main', 'workspace-main--wide');
      const close = () => { const m = $('.modal-backdrop', el); if (m) m.remove(); };
      el.addEventListener('click', async (ev) => {
        const t = ev.target;
        const co = t.closest('[data-checkout]'), pay = t.closest('[data-pay]'), dl = t.closest('[data-download]');
        if (co) { const p = planList.find((x) => String(x.id) === co.dataset.checkout); if (p) el.insertAdjacentHTML('beforeend', modal(p)); }
        else if (pay) {
          pay.disabled = true;
          try { const r = await api.checkout(pay.dataset.pay); if (r && r.url) { window.location.assign(r.url); return; } close(); route(); } catch (x) { pay.disabled = false; alert(x.message); }
        } else if (dl) { try { await api.downloadInvoices(); } catch (x) { alert(x.message); } }
        else if (t.closest('[data-close]') && (t.matches('.modal-backdrop') || t.closest('.modal-close'))) close();
      });
    }];
  };

  /* ---------- Help ---------- */
  const help = async () => {
    const faqs = await pages.faqPairs();
    let open = 0, q = '';
    const list = () => faqs.filter(([x]) => x.toLowerCase().includes(q.toLowerCase())).map(([x, a], i) => `<article class="glass faq-item"><button type="button" data-faq="${i}" aria-expanded="${open === i}"><span>${x}</span><i>${open === i ? '−' : '+'}</i></button>${open === i ? `<p>${a}</p>` : ''}</article>`).join('');
    const legend = [['green', 'Supported', 'The source directly supports the claim.'], ['yellow', 'Partially supported', 'Only part of the claim is supported.'], ['red', 'Not supported', 'The source does not support the claim.'], ['grey', 'Unverifiable', 'The source is not currently available.']];
    return [`<main class="screen workspace-screen help-screen">${bg('help')}${sidebar('help')}<div class="workspace-main"><header class="workspace-heading help-heading"><div><p class="eyebrow">Support center</p><h1>Help &amp; FAQ</h1><p>Find quick answers about papers, citations, and your account.</p></div><label class="glass help-search">${icon('search')}<input placeholder="Search help articles"></label></header>
      <div class="help-layout"><section class="faq-list">${list()}</section><aside class="help-aside"><section class="glass color-legend"><h2>Citation colour legend</h2>${legend.map(([c, l, t]) => `<div><i class="dot-${c}"></i><span><strong>${l}</strong><small>${t}</small></span></div>`).join('')}</section><section class="glass contact-card"><span>${icon('help')}</span><h2>Still need help?</h2><p>Our support team is ready to help you move forward.</p><button class="button" type="button" data-go="contact">Contact support ${icon('arrow')}</button></section></aside></div></div></main>`, (el) => {
      bindSidebar(el, '.workspace-main', 'workspace-main--wide');
      const fl = $('.faq-list', el);
      fl.onclick = (ev) => { const b = ev.target.closest('[data-faq]'); if (!b) return; const i = +b.dataset.faq; open = open === i ? -1 : i; fl.innerHTML = list(); };
      $('.help-search input', el).oninput = (ev) => { q = ev.target.value; fl.innerHTML = list(); };
    }];
  };

  /* ---------- Admin / Denied ---------- */
  const admin = async () => {
    const [ov, users, planList] = await Promise.all([api.adminOverview(), api.users(), api.adminPlans()]);
    let q = '';
    const n = (v) => Number(v).toLocaleString('en-US');
    const tok = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(v));
    const stats = [
      ['Total users', n(ov.totalUsers), `${n(ov.newUsersThisMonth)} new this month · ${n(ov.activeUsers30d)} active in 30 days`],
      ['Papers analysed', n(ov.papersAnalysed), `${n(ov.papersAnalysedThisMonth)} this month · ${n(ov.totalPapers)} uploaded`],
      ['Revenue', money(ov.revenue, ov.currency), `${money(ov.revenueThisMonth, ov.currency)} this month`],
      ov.apiCost != null ? ['API cost', money(ov.apiCost, ov.currency), `${tok(ov.tokens)} AI tokens used`] : ['AI tokens used', tok(ov.tokens), 'Set COST_PER_1K_TOKENS in .env to show cost'],
      ['Failure rate', ov.failureRate == null ? '—' : (ov.failureRate * 100).toFixed(1) + '%', `${n(ov.failedPapers)} of ${n(ov.totalPapers)} papers failed to process or analyse`],
    ];
    const rows = () => users.filter((u) => `${u.name} ${u.email} ${u.role} ${u.status}`.toLowerCase().includes(q.toLowerCase())).map((u) => `<tr><td><strong>${e(u.name)}</strong><small>${e(u.email)}</small></td><td><span class="role-pill">${e(u.role)}</span></td><td><span class="user-status user-status--${e(u.status)}">${cap(u.status)}</span></td><td><button type="button" data-detail="${e(u.id)}">Details</button> ${String(u.id) === String(user.id) ? '<small>You</small>' : `<button type="button" data-role="${e(u.id)}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button> <button type="button" data-user="${e(u.id)}">${u.status === 'suspended' ? 'Restore' : 'Suspend'}</button>`}</td></tr>`).join('') || '<tr><td colspan="4">No users match.</td></tr>';

    // Chart drawn from the real monthly counts
    const series = ov.series, counts = series.map((s) => s.count), total = counts.reduce((a, b) => a + b, 0);
    const top = Math.max(...counts) <= 3 ? 3 : Math.ceil(Math.max(...counts) / 3) * 3;
    const pts = counts.map((c, i) => [series.length === 1 ? 350 : (i * 700) / (series.length - 1), 230 - (c / top) * 200]);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    const range = `${series[0].label} ${series[0].year} to ${series[series.length - 1].label} ${series[series.length - 1].year}`;
    const planCards = planList.map((p) => `<form class="plan-edit" data-plan="${e(p.id)}"><h3>${e(p.name)}</h3><div class="plan-edit__row"><label>Price (${e(p.currency)})<input name="price" type="number" min="0" step="any" value="${p.price}" required></label><label>Papers / month<input name="papersPerMonth" type="number" min="0" step="1" value="${p.papersPerMonth}" required></label><label>Chat / paper<input name="chatMessagesPerPaper" type="number" min="0" step="1" value="${p.chatMessagesPerPaper == null ? '' : p.chatMessagesPerPaper}" placeholder="Unlimited"></label></div><label>Tagline<input name="description" type="text" maxlength="200" value="${e(p.description)}"></label><label>Feature lines (one per line)<textarea name="features">${e((p.features || []).join('\n'))}</textarea></label><div class="plan-edit__foot"><button type="submit">Save plan</button><span aria-live="polite"></span></div></form>`).join('');

    return [`<main class="screen workspace-screen admin-screen">${bg('admin')}${sidebar('admin')}<div class="workspace-main workspace-main--wide"><header class="admin-header"><div><p class="admin-badge">ADMIN · RESTRICTED ACCESS</p><h1>Operations overview</h1><p>Monitor platform health, usage, and member access</p></div><span class="live-pill"><i></i> Updated ${new Date(ov.generatedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} <button type="button" data-refresh>Refresh</button></span></header>
      <section class="admin-stats">${stats.map(([l, v, c]) => `<article class="glass admin-stat"><p>${l}</p><strong>${e(v)}</strong><small>${e(c)}</small></article>`).join('')}</section>
      <section class="glass chart-card"><div class="chart-card__head"><div><h2>Analysis volume</h2><p>${e(range)}</p></div><strong>${n(total)} <span>analyses completed in this period</span></strong></div><div class="chart-wrap"><div class="y-axis"><span>${top}</span><span>${Math.round((top * 2) / 3)}</span><span>${Math.round(top / 3)}</span><span>0</span></div><svg viewBox="0 0 700 230" preserveAspectRatio="none" role="img" aria-label="Analyses completed per month: ${e(series.map((s) => s.label + ' ' + s.count).join(', '))}"><defs><linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00E0B8" stop-opacity=".35"/><stop offset="1" stop-color="#00E0B8" stop-opacity="0"/></linearGradient></defs><path class="chart-area" d="${line} L${pts[pts.length - 1][0]} 230 L${pts[0][0]} 230Z"/><path class="chart-line" d="${line}"/></svg><div class="x-axis">${series.map((s) => `<span>${s.label}</span>`).join('')}</div></div>${total === 0 ? '<p class="chart-empty">No analyses have been completed in this period yet.</p>' : ''}</section>
      <section class="glass users-card"><div class="users-card__head"><div><h2>User management</h2><p>Manage account access</p></div><label>${icon('search')}<input placeholder="Search users"></label></div><div class="table-scroll"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows()}</tbody></table></div></section>
      <section class="plans-admin"><h2>Plans</h2><p>Price, limits and feature lines saved here are exactly what members see on the Plans page and what the server enforces.</p><div class="plan-edit-grid">${planCards || '<p>No plans yet. Run npm run seed:plans.</p>'}</div></section></div></main>`, (el) => {
      bindSidebar(el, '.workspace-main', 'workspace-main--wide');
      const tb = $('tbody', el);
      $('.users-card input', el).oninput = (ev) => { q = ev.target.value; tb.innerHTML = rows(); };
      $('[data-refresh]', el).onclick = () => route();
      tb.onclick = async (ev) => {
        const dt = ev.target.closest('[data-detail]'); if (dt) { go('adminuser/' + dt.dataset.detail); return; }
        const rl = ev.target.closest('[data-role]');
        if (rl) {
          const u = users.find((x) => String(x.id) === rl.dataset.role), next = u.role === 'admin' ? 'user' : 'admin';
          if (next === 'user' && !confirm(`Remove admin rights from ${u.email}?`)) return;
          try { await api.setUserRole(u.id, next); u.role = next; tb.innerHTML = rows(); } catch (x) { alert(x.message); }
          return;
        }
        const b = ev.target.closest('[data-user]'); if (!b) return;
        const u = users.find((x) => String(x.id) === b.dataset.user), next = u.status === 'suspended' ? 'active' : 'suspended';
        try { await api.setUserStatus(u.id, next); u.status = next; tb.innerHTML = rows(); } catch (x) { alert(x.message); }
      };
      $$('form.plan-edit', el).forEach((f) => {
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          const d = Object.fromEntries(new FormData(f)), msg = $('.plan-edit__foot span', f);
          msg.className = ''; msg.textContent = 'Saving…';
          try {
            await api.updatePlan(f.dataset.plan, {
              price: Number(d.price), papersPerMonth: Number(d.papersPerMonth),
              chatMessagesPerPaper: d.chatMessagesPerPaper === '' ? null : Number(d.chatMessagesPerPaper),
              description: d.description, features: d.features.split('\n').map((x) => x.trim()).filter(Boolean),
            });
            msg.textContent = 'Saved';
          } catch (x) { msg.className = 'err'; msg.textContent = x.message; }
        };
      });
    }];
  };
  const denied = () => [`<main class="screen denied-screen">${bg('admin')}<section class="glass denied-card"><span>${icon('alert')}</span><p class="admin-badge">ADMIN · RESTRICTED ACCESS</p><h1>You don’t have permission to view this page.</h1><p>This attempt has been logged.</p><button class="button" type="button" data-go="dashboard">Return to dashboard</button></section></main>`, () => { }];

  /* ---------- Router, theme, preview controls ---------- */
  const SCREENS = { loading, landing, login: () => auth('login'), signup: () => auth('signup'), dashboard, analysis, plans, help, admin, denied, ...pages.screens };
  const PREVIEW = ['loading', 'landing', 'login', 'dashboard', 'analysis', 'plans', 'help', 'admin', 'denied'];
  let nav = 0, current = 'landing';

  async function route() {
    const m = location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?/), param = m && m[2], t = ++nav;
    let name = m && SCREENS[m[1]] ? m[1] : m ? 'notfound' : 'landing';
    if (!C.USE_MOCK) {
      if (PROTECTED.has(name) && !authed) return go('login');
      if ((name === 'login' || name === 'signup') && authed) return go(user.role === 'admin' ? 'admin' : 'dashboard');
      if (name === 'analysis' && !param) return go('dashboard');
      if (ADMIN_ONLY.has(name) && user.role !== 'admin') name = 'denied'; // UI only; the server enforces this
      if (MEMBER_ONLY.has(name) && user.role === 'admin') return go('admin');
    }
    if (!C.USE_MOCK && authed && PROTECTED.has(name) && name !== 'plans') await loadBilling();
    let html, bind;
    try { [html, bind] = await SCREENS[name](param); }
    catch (x) { if (x && x.redirect) return go(x.redirect); throw x; }
    if (t !== nav) return;
    current = name;
    const old = $('.screen', app); if (old) old.remove();
    app.insertAdjacentHTML('beforeend', html);
    bind(app.lastElementChild);
    $$('.preview-tabs button', app).forEach((b) => b.classList.toggle('active', b.dataset.go === name));
    window.scrollTo(0, 0);
  }

  function setTheme(th) {
    document.documentElement.dataset.theme = th; O.store.set('owlens_theme', th);
    const b = $('.theme-toggle', app); if (!b) return;
    b.setAttribute('aria-label', `Switch to ${th === 'light' ? 'dark' : 'light'} mode`);
    b.innerHTML = candleIcon(th === 'light');
  }

  /* Candle theme toggle: lit for day, blown out with a curl of smoke for night */
  function candleIcon(lit) {
    const body = lit
      ? '<rect x="7" y="15" width="10" height="14" rx="2" fill="#fff" stroke="#b9a7f0" stroke-width="1.6"/>'
      : '<rect x="7" y="15" width="10" height="14" rx="2" fill="#d3cbf0" stroke="#7b5fd0" stroke-width="1.6"/>';
    const wick = `<line x1="12" y1="11.5" x2="12" y2="15" stroke="${lit ? '#1b1b2f' : '#e6e0fa'}" stroke-width="1.5" stroke-linecap="round"/>`;
    const top = lit
      ? '<circle cx="12" cy="8" r="7.5" fill="#ffe9a6"/><path class="candle-flame" d="M12 2.2c2.4 2.4 3.4 4.4 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.2.6-2.2 1.4-3.2.2 1 .6 1.6 1.1 1.8C11 5.6 11.2 4 12 2.2z" fill="#ff9a3c"/><path class="candle-flame" d="M12 6.4c1 1 1.5 1.9 1.5 2.7a1.5 1.5 0 0 1-3 0c0-.6.6-1.4 1.5-2.7z" fill="#ffd23f"/>'
      : '<path class="candle-smoke" d="M12 13c-3-2.2 3-3.6 0-6.2-2.2-1.9 1.2-3.4 0-5.3" fill="none" stroke="#b9a7f0" stroke-width="1.5" stroke-linecap="round"/>';
    return `<svg class="candle-icon" viewBox="0 0 24 32" width="20" height="26" aria-hidden="true" focusable="false">${top}${wick}${body}</svg>`;
  }

  async function init() {
    const tabs = C.SHOW_PREVIEW_CONTROLS
      ? `<div class="preview-tabs">${PREVIEW.map((s) => `<button type="button" data-go="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div><span class="control-divider"></span>`
      : '';
    app.innerHTML = `<aside class="preview-controls glass" aria-label="Display settings">${tabs}<button class="theme-toggle" type="button"></button></aside>`;
    $('.theme-toggle', app).onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    setTheme(O.store.get('owlens_theme') === 'dark' ? 'dark' : 'light');
    document.addEventListener('click', (ev) => {
      const g = ev.target.closest('[data-go]');
      if (g && g.dataset.go === 'logout') { ev.preventDefault(); api.logout(); billing = null; authed = C.USE_MOCK; user = { name: '', role: 'user' }; return go('landing'); }
      if (g) { ev.preventDefault(); return go(g.dataset.go); }
      const a = ev.target.closest('a[href^="#"]');
      if (a && !a.getAttribute('href').startsWith('#/')) {
        // In-page links (Plans, Help, Learn more). Scroll the window to the target's position on the page,
        // which works even when the target sits inside a screen container.
        ev.preventDefault();
        const t = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)));
        if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 20, behavior: 'smooth' });
      }
    });
    app.addEventListener('pointermove', (ev) => {
      const r = document.documentElement.style;
      r.setProperty('--mouse-x', `${(ev.clientX / innerWidth - 0.5) * 12}px`);
      r.setProperty('--mouse-y', `${(ev.clientY / innerHeight - 0.5) * 12}px`);
    });
    window.addEventListener('hashchange', route);
    window.addEventListener('owlens:unauthorized', () => { authed = false; user = { name: '', role: 'user' }; go('login'); });
    try { user = { ...user, ...(await api.me()) }; authed = true; } catch (x) { }
    route();
  }
  init();
})();