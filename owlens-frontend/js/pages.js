/* Owlens: extra screens and helpers. Covers About, Terms, Privacy, Contact, Profile, the 404 page,
 * feedback buttons, report export, and the admin tools (site content, contact messages, audit log).
 * Loaded before app.js. app.js calls Owlens.pagesFactory(ui) with its own helpers so these screens
 * use the same sidebar, backgrounds, icons and router as the rest of the app. */
(function () {
  const O = window.Owlens;

  O.pagesFactory = function (ui) {
    const { $, $$, e, icon, logo, bg, sidebar, bindSidebar, go, api, C } = ui;

    const dateTime = (d) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
    const paragraphs = (t) => String(t || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    const setStatus = (el, text, kind) => { if (!el) return; el.className = 'form-status' + (kind ? ' ' + kind : ''); el.textContent = text; };
    // Disables a button and shows a short label while a request runs. Restores the original content afterwards.
    const busy = (btn, on, text) => {
      if (on) { btn.dataset.idle = btn.innerHTML; btn.innerHTML = text; btn.disabled = true; }
      else { btn.innerHTML = btn.dataset.idle || btn.innerHTML; btn.disabled = false; }
    };
    const alertErr = (x) => alert(x.message);

    const footerLinks = () => '<nav class="footer-links" aria-label="Site pages"><a href="#/about">About</a><a href="#/contact">Contact</a><a href="#/help">FAQ</a><a href="#/terms">Terms</a><a href="#/privacy">Privacy</a></nav>';
    const pageFooter = () => `<footer class="page-footer">${footerLinks()}<span>© ${new Date().getFullYear()} Owlens.</span></footer>`;
    const publicHeader = () => `<nav class="glass top-nav" aria-label="Main navigation">${logo(1)}<div class="nav-links"><button class="nav-login" type="button" data-go="login">Log in</button><button class="button button--nav" type="button" data-go="signup">Sign up ${icon('arrow')}</button></div></nav>`;
    const pageShell = (inner) => `<main class="screen page-screen">${bg('landing')}${publicHeader()}<section class="page-body">${inner}</section>${pageFooter()}</main>`;
    const sectionCards = (list) => (list || []).map((s) => `<article class="glass page-card"><h2>${e(s.heading)}</h2>${paragraphs(s.body).map((p) => `<p>${e(p)}</p>`).join('')}</article>`).join('');
    const ADMIN_BG = { usage: 'usage', audit: 'audit', messages: 'messages', content: 'content', billing: 'billing', feedback: 'feedback', failed: 'failed' };
    const adminShell = (key, title, sub, body) => `<main class="screen workspace-screen">${bg(ADMIN_BG[key] || 'admin')}${sidebar(key)}<div class="workspace-main workspace-main--wide"><header class="admin-header"><div><p class="admin-badge">ADMIN · RESTRICTED ACCESS</p><h1>${title}</h1><p>${sub}</p></div></header>${body}</div></main>`;

    /* ---------- Public pages ---------- */

    async function staticPage(key) {
      let c;
      try { c = await api.content(key); }
      catch (x) { c = { title: 'This page is unavailable', intro: x.message, sections: [] }; }
      const html = pageShell(`<p class="eyebrow">Owlens</p><h1>${e(c.title)}</h1>${c.intro ? `<p class="page-intro">${e(c.intro)}</p>` : ''}${sectionCards(c.sections)}`);
      return [html, () => {}];
    }

    async function contact() {
      let c;
      try { c = await api.content('contact'); }
      catch (x) { c = { title: 'Contact us', intro: '', sections: [] }; }
      const email = c.email ? `<p class="page-intro">You can also write to <a href="mailto:${e(c.email)}">${e(c.email)}</a>.</p>` : '';
      const form = `<section class="glass page-card"><h2>Send us a message</h2>
        <form class="contact-form" novalidate>
          <div class="form-grid">
            <label class="field"><span>Name</span><input name="name" maxlength="100" autocomplete="name" required></label>
            <label class="field"><span>Email address</span><input type="email" name="email" maxlength="254" autocomplete="email" required></label>
            <label class="field field--wide"><span>Subject</span><input name="subject" maxlength="150"></label>
            <label class="field field--wide"><span>Message</span><textarea name="message" maxlength="3000" required placeholder="How can we help?"></textarea></label>
          </div>
          <label class="hp" aria-hidden="true">Leave this field empty<input name="website" tabindex="-1" autocomplete="off"></label>
          <div class="form-actions"><button class="button" type="submit">Send message ${icon('arrow')}</button><span class="form-status" role="status"></span></div>
        </form></section>`;
      const html = pageShell(`<p class="eyebrow">Get in touch</p><h1>${e(c.title)}</h1>${c.intro ? `<p class="page-intro">${e(c.intro)}</p>` : ''}${email}${form}${sectionCards(c.sections)}`);
      return [html, (el) => {
        const f = $('.contact-form', el);
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          const btn = $('button[type=submit]', f), st = $('.form-status', f);
          const d = Object.fromEntries(new FormData(f));
          busy(btn, true, 'Sending…'); setStatus(st, '');
          try { const r = await api.sendContact(d); f.reset(); setStatus(st, r.message, 'ok'); }
          catch (x) { setStatus(st, x.message, 'err'); }
          finally { busy(btn, false); }
        };
      }];
    }

    const notFound = () => [pageShell(`<section class="not-found"><p class="eyebrow">Error 404</p><h1>We couldn’t find that page.</h1><p class="page-intro">The link may be out of date, or the page may have moved.</p><button class="button" type="button" data-go="landing">Back to home ${icon('arrow')}</button></section>`), () => {}];

    /* ---------- Profile (signed in) ---------- */

    const usageHtml = (u) => {
      if (!u) return '<p class="page-intro">Usage is unavailable right now. Try again in a moment.</p>';
      const max = Math.max(1, ...u.months.map((m) => m.papers));
      const chats = u.months.reduce((s, m) => s + m.chats, 0);
      return `<p class="usage-line"><strong>${e(u.plan.name)} plan</strong> · ${u.papersUsed} of ${u.papersLimit} papers used this month</p>
        <div class="usage-progress"><span style="width:${u.percent}%"></span></div>
        ${u.ai ? `<p class="usage-line">AI extras this month: <strong>${u.ai.used}</strong> of ${u.ai.limit} used (glossaries, comparison tables and reviews).</p>` : ''}
        ${u.warning ? `<p class="usage-warning" role="status">You have used ${u.percent}% of this month’s papers. Upgrade before you reach the limit to keep uploading.</p>` : ''}
        <h3 class="usage-subhead">Papers uploaded, last six months</h3>
        <div class="usage-bars" aria-label="Papers uploaded per month">${u.months.map((m) => `<div><b>${m.papers}</b><span style="height:${Math.round((m.papers / max) * 90)}px"></span><small>${e(m.label)}</small></div>`).join('')}</div>
        <p class="page-intro">Chat questions asked in the last six months: ${chats}.</p>`;
    };

    async function profile() {
      const [p, usage] = await Promise.all([api.profile(), api.usage().catch(() => null)]);
      const html = `<main class="screen workspace-screen">${bg('dashboard', 'profile')}${sidebar('profile')}<div class="workspace-main">
        <header class="workspace-heading"><div><p class="eyebrow">Your account</p><h1>Profile</h1><p>Keep your details up to date, check your usage, or delete your account.</p></div></header>
        <section class="glass page-card"><h2>Personal details</h2>
          <form class="profile-form">
            <div class="form-grid">
              <label class="field"><span>Full name</span><input name="name" maxlength="100" required value="${e(p.name)}"></label>
              <label class="field"><span>Email address</span><input value="${e(p.email)}" disabled></label>
              <label class="field"><span>Institution</span><input name="institution" maxlength="150" value="${e(p.institution)}" placeholder="University or organisation"></label>
              <label class="field"><span>Research field</span><input name="researchField" maxlength="100" value="${e(p.researchField)}" placeholder="For example, machine learning"></label>
            </div>
            <div class="form-actions"><button class="button" type="submit">Save changes ${icon('arrow')}</button><span class="form-status" role="status"></span></div>
          </form></section>
        <section class="glass page-card"><h2>Plan and usage</h2>${usageHtml(usage)}</section>
        <section class="glass page-card danger-zone"><h2>Delete account</h2>
          <p>This permanently deletes your account, your uploaded papers and their analyses, your chat history and your feedback. Payment records are kept for accounting but are no longer linked to you. Audit records of account changes are kept for security. This cannot be undone.</p>
          <form class="delete-form">
            <div class="form-grid">
              <label class="field"><span>Your password</span><input type="password" name="password" autocomplete="current-password" required></label>
              <label class="field"><span>Type DELETE to confirm</span><input name="confirm" autocomplete="off" required></label>
            </div>
            <div class="form-actions"><button class="button button--danger" type="submit">Delete my account</button><span class="form-status" role="status"></span></div>
          </form></section>
      </div></main>`;
      return [html, (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const pf = $('.profile-form', el), st = $('.profile-form .form-status', el);
        pf.onsubmit = async (ev) => {
          ev.preventDefault();
          const btn = $('button[type=submit]', pf), d = Object.fromEntries(new FormData(pf));
          busy(btn, true, 'Saving…'); setStatus(st, '');
          try { const r = await api.saveProfile(d); ui.setUser({ name: r.name }); setStatus(st, 'Saved.', 'ok'); }
          catch (x) { setStatus(st, x.message, 'err'); }
          finally { busy(btn, false); }
        };
        const df = $('.delete-form', el), dst = $('.delete-form .form-status', el);
        df.onsubmit = async (ev) => {
          ev.preventDefault();
          const d = Object.fromEntries(new FormData(df));
          if (d.confirm !== 'DELETE') return setStatus(dst, 'Type DELETE in capital letters to confirm.', 'err');
          if (!confirm('Delete your account and all your papers? This cannot be undone.')) return;
          const btn = $('button[type=submit]', df);
          busy(btn, true, 'Deleting…'); setStatus(dst, '');
          try { await api.deleteAccount(d); ui.signOutLocal(); alert('Your account has been deleted.'); go('landing'); }
          catch (x) { setStatus(dst, x.message, 'err'); busy(btn, false); }
        };
      }];
    }

    /* ---------- Admin tools added later: member detail, usage, failed papers, feedback, billing ---------- */

    const admNum = (v) => Number(v || 0).toLocaleString('en-US');
    const admTokens = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(v || 0));
    const admMoney = (v, cur) => `${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}${cur ? ' ' + cur : ''}`;
    const admStat = (label, value, note) => `<article class="glass admin-stat"><p>${e(label)}</p><strong>${e(value)}</strong><small>${e(note || '')}</small></article>`;
    const admEmpty = (cols, text) => `<tr><td colspan="${cols}">${e(text)}</td></tr>`;

    async function adminUserScreen(id) {
      const d = await api.adminUser(id);
      const u = d.user;
      const papers = d.papers.map((p) => `<tr><td>${e(p.title)}</td><td>${e(p.status)}</td><td>${dateTime(p.createdAt)}</td></tr>`).join('') || admEmpty(3, 'No papers uploaded.');
      const usage = d.usage.map((x) => `<tr><td><code>${e(x.action)}</code></td><td>${admNum(x.tokensUsed)}</td><td>${dateTime(x.createdAt)}</td></tr>`).join('') || admEmpty(3, 'No AI usage yet.');
      const body = `<section class="admin-stats">${admStat('Plan', d.plan, 'Current subscription')}${admStat('Papers uploaded', admNum(d.papersCount), 'All time')}${admStat('AI tokens used', admTokens(d.tokensUsed), 'All time')}${admStat('Last activity', d.lastActivity ? dateTime(d.lastActivity) : '—', 'Last AI request or upload')}</section>
        <section class="glass users-card"><h2>Account</h2>
          <p><strong>${e(u.name)}</strong> · ${e(u.email)}</p>
          <p>Role: ${e(u.role)} · Status: ${e(u.status)} · Joined ${dateTime(u.createdAt)}</p>
          <p>Institution: ${e(d.institution || '—')} · Research field: ${e(d.researchField || '—')}</p>
        </section>
        <div class="admin-two">
          <section class="glass users-card"><h2>Recent papers</h2><div class="admin-table-wrap"><table><thead><tr><th>Title</th><th>Status</th><th>Uploaded</th></tr></thead><tbody>${papers}</tbody></table></div></section>
          <section class="glass users-card"><h2>Recent AI usage</h2><div class="admin-table-wrap"><table><thead><tr><th>Action</th><th>Tokens</th><th>When</th></tr></thead><tbody>${usage}</tbody></table></div></section>
        </div>
        <p><button class="button" type="button" data-go="admin">Back to user management</button></p>`;
      return [adminShell('admin', 'Member details', e(u.email), body), (el) => { bindSidebar(el, '.workspace-main', 'workspace-main--wide'); }];
    }

    async function adminUsageScreen() {
      const body = `<section class="glass users-card"><form class="audit-filter usage-filter"><label class="field"><span>Period</span><select name="days"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="90">Last 90 days</option></select></label></form><div class="usage-body"><p>Loading usage…</p></div></section>`;
      return [adminShell('usage', 'Usage and cost', 'AI tokens used by the platform, per day, per action and per member.', body), (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const box = $('.usage-body', el);
        const load = async (days) => {
          const u = await api.adminUsage(days);
          const max = Math.max(1, ...u.byDay.map((d) => d.tokens));
          const bars = u.byDay.length
            ? `<div class="usage-bars">${u.byDay.map((d) => `<div class="usage-bar" title="${e(d.day)}: ${admNum(d.tokens)} tokens"><span style="height:${Math.max(3, Math.round((d.tokens / max) * 100))}%"></span><small>${e(d.day.slice(5))}</small></div>`).join('')}</div>`
            : '<p class="chat-empty">No AI usage in this period.</p>';
          box.innerHTML = `<div class="admin-stats">${admStat('AI tokens', admTokens(u.totalTokens), `Last ${u.days} days`)}${admStat('AI calls', admNum(u.calls), 'Summaries, chat, review and other AI steps')}${admStat('API cost', u.apiCost == null ? '—' : admMoney(u.apiCost), u.apiCost == null ? 'Set COST_PER_1K_TOKENS in .env to show cost' : 'Estimated from COST_PER_1K_TOKENS')}</div>
            <h2>Tokens per day</h2>${bars}
            <div class="admin-two">
              <div><h2>By action</h2><div class="admin-table-wrap"><table><thead><tr><th>Action</th><th>Calls</th><th>Tokens</th></tr></thead><tbody>${u.byAction.map((a) => `<tr><td><code>${e(a.action)}</code></td><td>${admNum(a.calls)}</td><td>${admNum(a.tokens)}</td></tr>`).join('') || admEmpty(3, 'No data.')}</tbody></table></div></div>
              <div><h2>Top members</h2><div class="admin-table-wrap"><table><thead><tr><th>Member</th><th>Calls</th><th>Tokens</th></tr></thead><tbody>${u.topUsers.map((m) => `<tr><td><button type="button" class="view-link" data-detail="${e(m.id)}">${e(m.name)}</button><small>${e(m.email)}</small></td><td>${admNum(m.calls)}</td><td>${admNum(m.tokens)}</td></tr>`).join('') || admEmpty(3, 'No data.')}</tbody></table></div></div>
            </div>`;
        };
        $('.usage-filter', el).onchange = (ev) => load(ev.target.value).catch(alertErr);
        box.onclick = (ev) => { const b = ev.target.closest('[data-detail]'); if (b) go('adminuser/' + b.dataset.detail); };
        load(30).catch(alertErr);
      }];
    }

    async function adminFailedScreen() {
      const body = `<section class="glass users-card"><div class="users-card__head"><div><h2>Failed analyses</h2><p>Papers that could not be processed or analysed. Retry needs the original PDF to still be on the server.</p></div></div><div class="admin-table-wrap"><table><thead><tr><th>Paper</th><th>Owner</th><th>Error</th><th>When</th><th>Action</th></tr></thead><tbody class="failed-rows"></tbody></table></div><div class="form-actions"><span class="form-status" role="status"></span></div></section>`;
      return [adminShell('failed', 'Failed papers', 'Uploads that could not be processed or analysed, newest first.', body), (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const tb = $('.failed-rows', el), st = $('.form-status', el);
        let list = [];
        const render = () => {
          tb.innerHTML = list.map((p) => `<tr><td><strong>${e(p.title)}</strong><small>${e(p.fileName || '—')}</small></td><td>${e(p.userName)}<small>${e(p.userEmail)}</small></td><td>${e(p.error)}</td><td>${dateTime(p.createdAt)}</td><td><button type="button" data-retry="${e(p.id)}">Retry</button> <button type="button" data-delete="${e(p.id)}">Delete</button></td></tr>`).join('')
            || '<tr><td colspan="5">No failed papers.</td></tr>';
        };
        const load = async () => { list = await api.adminFailed(); render(); };
        tb.onclick = async (ev) => {
          const r = ev.target.closest('[data-retry]'), d = ev.target.closest('[data-delete]');
          try {
            if (r) {
              setStatus(st, 'Retrying…');
              await api.retryFailed(r.dataset.retry);
              setStatus(st, 'Retry started. Refresh in a minute to see the result.', 'ok');
              await load();
            } else if (d) {
              if (!confirm('Delete this paper and its file permanently?')) return;
              await api.deleteFailed(d.dataset.delete);
              setStatus(st, 'Paper deleted.', 'ok');
              await load();
            }
          } catch (x) { setStatus(st, x.message, 'err'); }
        };
        load().catch(alertErr);
      }];
    }

    async function adminFeedbackScreen() {
      const f = await api.adminFeedback();
      const card = (label, t) => admStat(label, `${admNum(t.up)} up · ${admNum(t.down)} down`, `${admNum(t.up + t.down)} ratings`);
      const what = (x) => (x.kind === 'chat' ? 'Chat answer' : `Summary: ${x.refId}`);
      const body = `<section class="admin-stats">${card('Summaries', f.summary)}${card('Chat answers', f.chat)}</section>
        <section class="glass users-card"><h2>Recent thumbs-down</h2><p>Newest first. Use it to spot weak summaries or chat answers.</p><div class="admin-table-wrap"><table><thead><tr><th>When</th><th>Paper</th><th>What was rated</th><th>Member</th></tr></thead><tbody>${f.recentDown.map((x) => `<tr><td>${dateTime(x.updatedAt)}</td><td>${e(x.paperTitle)}</td><td>${e(what(x))}</td><td>${e(x.userEmail)}</td></tr>`).join('') || admEmpty(4, 'No thumbs-down yet.')}</tbody></table></div></section>`;
      return [adminShell('feedback', 'Feedback', 'Thumbs ratings members have given on summaries and chat answers.', body), (el) => { bindSidebar(el, '.workspace-main', 'workspace-main--wide'); }];
    }

    async function adminBillingScreen() {
      const b = await api.adminBilling();
      const payments = b.payments.map((p) => `<tr><td>${dateTime(p.paidAt)}</td><td>${e(p.userEmail)}</td><td>${admMoney(p.amount, p.currency)}</td><td>${e(p.status)}</td></tr>`).join('') || admEmpty(4, 'No payments yet.');
      const subs = b.subscriptions.map((s) => `<tr><td>${dateTime(s.startDate)}</td><td>${e(s.userName)}<small>${e(s.userEmail)}</small></td><td>${e(s.planName)}</td><td>${e(s.status)}</td><td>${dateTime(s.endDate)}</td></tr>`).join('') || admEmpty(5, 'No subscriptions yet.');
      const body = `<section class="admin-stats">${admStat('Paid', admMoney(b.paid.amount, b.currency), `${admNum(b.paid.count)} payments`)}${admStat('Failed', admNum(b.failed.count), `${admMoney(b.failed.amount, b.currency)} attempted`)}${admStat('Refunded', admMoney(b.refunded.amount, b.currency), `${admNum(b.refunded.count)} refunds`)}</section>
        <section class="glass users-card"><h2>Recent payments</h2><div class="admin-table-wrap"><table><thead><tr><th>When</th><th>Member</th><th>Amount</th><th>Status</th></tr></thead><tbody>${payments}</tbody></table></div></section>
        <section class="glass users-card"><h2>Plan subscriptions</h2><p>Newest first. Each row is one subscription record.</p><div class="admin-table-wrap"><table><thead><tr><th>Started</th><th>Member</th><th>Plan</th><th>Status</th><th>Ends</th></tr></thead><tbody>${subs}</tbody></table></div></section>`;
      return [adminShell('billing', 'Billing', 'Payments received and plan subscriptions, newest first.', body), (el) => { bindSidebar(el, '.workspace-main', 'workspace-main--wide'); }];
    }

    /* ---------- Admin tools ---------- */

    async function audit() {
      const state = { page: 1, action: '', outcome: '', q: '' };
      const rowsHtml = (list) => list.map((x) => `<tr><td>${dateTime(x.createdAt)}</td><td>${e(x.actorEmail || '—')}</td><td><code>${e(x.action)}</code></td><td>${e([x.targetType, x.targetId].filter(Boolean).join(' · ') || '—')}</td><td>${e(x.outcome)}</td><td>${e(x.ip || '—')}</td></tr>`).join('')
        || '<tr><td colspan="6">No entries match this filter.</td></tr>';
      const body = `<section class="glass users-card">
        <form class="audit-filter">
          <label class="field"><span>Member email</span><input name="q" placeholder="for example name@mail.com"></label>
          <label class="field"><span>Action starts with</span><input name="action" placeholder="for example user.suspend"></label>
          <label class="field"><span>Outcome</span><select name="outcome"><option value="">Any</option><option value="success">Success</option><option value="denied">Denied</option><option value="failed">Failed</option></select></label>
          <div class="form-actions"><button class="button" type="submit">Apply filter</button></div>
        </form>
        <div class="admin-table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Outcome</th><th>IP</th></tr></thead><tbody class="audit-rows"></tbody></table></div>
        <div class="form-actions pager"><button class="button" type="button" data-prev>Newer</button><button class="button" type="button" data-next>Older</button><span class="form-status" data-pg></span></div>
      </section>`;
      return [adminShell('audit', 'Audit log', 'Every admin change and every denied admin attempt, newest first.', body), (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const load = async () => {
          const r = await api.audit(state);
          $('.audit-rows', el).innerHTML = rowsHtml(r.entries);
          const last = Math.max(1, Math.ceil(r.total / r.pageSize));
          $('[data-pg]', el).textContent = `Page ${r.page} of ${last} · ${r.total} entries`;
          $('[data-prev]', el).disabled = r.page <= 1;
          $('[data-next]', el).disabled = r.page >= last;
        };
        $('.audit-filter', el).onsubmit = (ev) => {
          ev.preventDefault();
          const d = Object.fromEntries(new FormData(ev.target));
          state.action = d.action.trim(); state.outcome = d.outcome; state.q = (d.q || '').trim(); state.page = 1;
          load().catch(alertErr);
        };
        $('[data-prev]', el).onclick = () => { state.page -= 1; load().catch(alertErr); };
        $('[data-next]', el).onclick = () => { state.page += 1; load().catch(alertErr); };
        load().catch(alertErr);
      }];
    }

    async function messages() {
      const list = await api.messages();
      const rows = list.map((m) => `<tr data-id="${e(m.id)}">
          <td>${dateTime(m.createdAt)}</td>
          <td><strong>${e(m.name)}</strong><small>${e(m.email)}</small></td>
          <td>${e(m.subject || '—')}<details><summary>Read message</summary><p class="msg-body">${e(m.message)}</p></details>
            <div class="msg-reply"><button type="button" class="msg-reply__open" data-reply-open>Reply</button>
              <form class="msg-reply__form" data-reply-form hidden>
                <label class="msg-reply__label">Reply to ${e(m.name)} (${e(m.email)})<textarea name="reply" rows="5" maxlength="5000" placeholder="Write your reply. It is sent to ${e(m.email)} by email."></textarea></label>
                <div class="msg-reply__actions"><button type="submit" class="button" data-reply-send>Send reply</button><button type="button" class="msg-reply__cancel" data-reply-cancel>Cancel</button><span class="form-status" role="status"></span></div>
              </form></div></td>
          <td><select data-status aria-label="Message status">${['new', 'read', 'replied'].map((s) => `<option value="${s}" ${s === m.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
        </tr>`).join('') || '<tr><td colspan="4">No messages yet.</td></tr>';
      const body = `<section class="glass users-card"><div class="admin-table-wrap"><table><thead><tr><th>Received</th><th>From</th><th>Subject and message</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="page-intro">Press Reply to write back. The reply is emailed to the sender and the message is marked as replied. You can also change the status yourself.</p></section>`;
      return [adminShell('messages', 'Contact messages', `${list.length} message${list.length === 1 ? '' : 's'} received`, body), (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        el.addEventListener('change', (ev) => {
          const s = ev.target.closest('[data-status]');
          if (!s) return;
          api.setMessageStatus(s.closest('tr').dataset.id, s.value).catch(alertErr);
        });
        // Reply: open the box, write, and send. The server emails the sender and marks the message as replied.
        el.addEventListener('click', (ev) => {
          const open = ev.target.closest('[data-reply-open]'), cancel = ev.target.closest('[data-reply-cancel]');
          if (!open && !cancel) return;
          const box = (open || cancel).closest('.msg-reply'), form = $('[data-reply-form]', box);
          form.hidden = !open;
          $('[data-reply-open]', box).hidden = !!open;
          if (open) $('textarea', form).focus();
        });
        el.addEventListener('submit', async (ev) => {
          const form = ev.target.closest('[data-reply-form]');
          if (!form) return;
          ev.preventDefault();
          const row = form.closest('tr'), st = $('.form-status', form), send = $('[data-reply-send]', form), text = $('textarea', form).value.trim();
          if (!text) return setStatus(st, 'Write a reply first.', 'err');
          busy(send, true, 'Sending…'); setStatus(st, '');
          try {
            const r = await api.replyMessage(row.dataset.id, text);
            $('[data-status]', row).value = 'replied';
            $('textarea', form).value = '';
            setStatus(st, r && r.delivered === false ? 'Marked as replied. Email is not set up on this server, so nothing was sent.' : 'Reply sent.', 'ok');
            setTimeout(() => { form.hidden = true; $('[data-reply-open]', row).hidden = false; setStatus(st, ''); }, 2200);
          } catch (x) { setStatus(st, x.message, 'err'); }
          busy(send, false);
        });
      }];
    }

    const CONTENT_LABELS = { about: 'About page', terms: 'Terms of service', privacy: 'Privacy policy', contact: 'Contact page', faq: 'FAQ' };
    async function content() {
      const list = await api.adminContent();
      const cards = list.map((c) => `<section class="glass users-card content-card" data-key="${c.key}">
          <h2>${CONTENT_LABELS[c.key] || c.key}</h2>
          <p class="page-intro">Edit as JSON. ${c.key === 'faq'
            ? 'Keep it a list of items with "q" (question) and "a" (answer).'
            : 'Keep the same shape: "title", "intro", and "sections" (each with "heading" and "body"). Separate paragraphs with a blank line.'}</p>
          <textarea spellcheck="false" rows="14" aria-label="${CONTENT_LABELS[c.key] || c.key} JSON">${e(JSON.stringify(c.content, null, 2))}</textarea>
          <div class="form-actions"><button class="button" type="button" data-save>Save</button><span class="form-status" role="status"></span></div>
        </section>`).join('');
      return [adminShell('content', 'Site content', 'Edit the About, Terms, Privacy, Contact and FAQ text. Changes show on the site straight away.', cards), (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        el.addEventListener('click', async (ev) => {
          const btn = ev.target.closest('[data-save]');
          if (!btn) return;
          const card = btn.closest('[data-key]'), key = card.dataset.key, st = $('.form-status', card);
          let value;
          try { value = JSON.parse($('textarea', card).value); }
          catch (x) { return setStatus(st, 'That is not valid JSON. Check for missing commas, brackets or quotes.', 'err'); }
          busy(btn, true, 'Saving…'); setStatus(st, '');
          try { await api.saveContent(key, value); setStatus(st, 'Saved.', 'ok'); }
          catch (x) { setStatus(st, x.message, 'err'); }
          finally { busy(btn, false); }
        });
      }];
    }

    /* ---------- Feedback and export (used on the analysis screen) ---------- */

    // Thumbs-style buttons. current is 'up', 'down' or null.
    const fbRow = (kind, refId, current) => {
      const btn = (rating, label) => `<button type="button" data-fb-kind="${kind}" data-fb-ref="${e(refId)}" data-fb-rating="${rating}" aria-pressed="${current === rating}">${label}</button>`;
      return `<div class="feedback-row" role="group" aria-label="Was this helpful?"><span>Helpful?</span>${btn('up', 'Yes')}${btn('down', 'No')}</div>`;
    };

    // Pressing the active rating clears it. Reverts the buttons if the server refuses the change.
    async function feedbackClick(btn, paperId) {
      const row = btn.closest('.feedback-row');
      const before = $('[aria-pressed="true"]', row);
      const rating = btn.getAttribute('aria-pressed') === 'true' ? null : btn.dataset.fbRating;
      $$('button', row).forEach((b) => b.setAttribute('aria-pressed', 'false'));
      if (rating) btn.setAttribute('aria-pressed', 'true');
      try { await api.setFeedback(paperId, btn.dataset.fbKind, btn.dataset.fbRef, rating); }
      catch (x) {
        $$('button', row).forEach((b) => b.setAttribute('aria-pressed', 'false'));
        if (before) before.setAttribute('aria-pressed', 'true');
        alertErr(x);
      }
    }

    async function exportPaper(id, kind) {
      if (C.USE_MOCK) return alert('Export works once Owlens is connected to the server.');
      const files = { html: 'report.html', txt: 'report.txt', bib: 'references.bib' };
      // Open the window before the request, or the browser may block it as a pop-up.
      const win = kind === 'html' ? window.open('', '_blank') : null;
      try {
        const blob = await api.download(`/papers/${encodeURIComponent(id)}/export/${files[kind]}`);
        const url = URL.createObjectURL(blob);
        if (kind === 'html') { if (win) win.location.href = url; else window.open(url, '_blank'); }
        else {
          const a = document.createElement('a');
          a.href = url; a.download = files[kind];
          document.body.appendChild(a); a.click(); a.remove();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (x) {
        if (win) win.close();
        alertErr(x);
      }
    }

    async function faqPairs() {
      try { return (await api.content('faq')).map((x) => [x.q, x.a]); }
      catch (x) { return (O.mock && O.mock.faqs) || []; }
    }

    /* ---------- Feature pages (linked from the landing page's Learn more buttons) ---------- */

    const FEATURE_PAGES = {
      understand: {
        eyebrow: 'Feature 01', title: 'Understand',
        intro: 'Read a research paper in minutes, not hours. Owlens gives you the shape of the paper first, then lets you ask about the parts you care about.',
        sections: [
          { heading: 'Focused summaries', body: 'Owlens writes five short summaries from the full paper: the abstract, methodology, findings, limitations and conclusion.\n\nEach summary is an AI estimate. Open the paper to check the details that matter to you.' },
          { heading: 'Ask the paper', body: 'Ask questions in the chat. Answers are based on the paper and point to the section they came from, so you can go straight to the source.' },
        ],
      },
      discover: {
        eyebrow: 'Feature 02', title: 'Discover',
        intro: 'Find what the paper leaves open. Owlens lists the gaps the authors mention, and the ones a careful reader would notice.',
        sections: [
          { heading: 'Research gaps', body: 'Limitations, unanswered questions, missing areas and future work, grouped together so you can scan them quickly.' },
          { heading: 'See the evidence', body: 'Each gap links to the passage it came from. Use "View in paper" to check the wording yourself before you rely on it.' },
        ],
      },
      verify: {
        eyebrow: 'Feature 03', title: 'Verify',
        intro: 'Check whether the paper’s citations really support what it claims. Each citation gets a colour so the weak spots stand out.',
        sections: [
          { heading: 'Citation check', body: 'Owlens compares each claim with the reference it cites, where that source can be accessed. Some sources are not available, and those are marked as unverifiable rather than guessed.' },
          { heading: 'What the colours mean', body: 'Green: the source supports the claim.\n\nYellow: only part of the claim is supported.\n\nRed: the source does not support the claim.\n\nGrey: the source could not be checked.' },
        ],
      },
    };

    function featurePage(key) {
      const f = FEATURE_PAGES[key];
      const html = pageShell(`<p class="eyebrow">${e(f.eyebrow)}</p><h1>${e(f.title)}</h1><p class="page-intro">${e(f.intro)}</p>${sectionCards(f.sections)}
        <section class="glass page-card"><h2>Try it on your own paper</h2><p>Create a free account, upload a PDF, and the analysis starts in the background.</p><div class="form-actions"><button class="button" type="button" data-go="signup">Get started ${icon('arrow')}</button></div></section>`);
      return async () => [html, () => {}];
    }

    /* ---------- Batch 1: version comparison, sharing, shared views, tags, ask about a selection ---------- */

    // Each change is one block: the earlier wording and the later wording side by side.
    // Unchanged text is folded into one line, so the differences are easy to find.
    function renderDiff(r) {
      const [earlier, later] = r.titles;
      const changes = r.segments.filter((s) => s.type === 'change');
      const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      const summary = changes.length === 0
        ? 'The two versions are identical.'
        : `${plural(changes.length, 'place')} changed: ${plural(r.stats.added, 'sentence')} added, ${plural(r.stats.removed, 'sentence')} removed, and ${r.stats.same} unchanged.`;

      let n = 0;
      const blocks = r.segments.map((seg) => {
        if (seg.type === 'same') return `<p class="diff-gap">${plural(seg.count, 'unchanged sentence')}</p>`;
        n++;
        const column = (heading, items, cls) => items.length
          ? `<div class="change-col change-col--${cls}"><h3>${heading}</h3>${items.map((t) => `<p>${e(t)}</p>`).join('')}</div>`
          : `<div class="change-col change-col--${cls}"><h3>${heading}</h3><p class="change-none">Nothing here. This was added or removed as a whole.</p></div>`;
        const word = (w) => w.t === 'same' ? e(w.text) : w.t === 'del' ? `<del class="word-del">${e(w.text)}</del>` : `<ins class="word-ins">${e(w.text)}</ins>`;
        const body = seg.rewrites && seg.rewrites.length
          ? `<p class="change-key">Words removed from the earlier version are <del class="word-del">struck through</del>. Words added in the later version are <ins class="word-ins">highlighted</ins>.</p>${seg.rewrites.map((tokens) => `<p class="change-sentence">${tokens.map(word).join(' ')}</p>`).join('')}`
          : `<div class="change-grid">${column('Earlier version', seg.removed, 'removed')}${column('Later version', seg.added, 'added')}</div>`;
        return `<article class="glass change-block"><p class="eyebrow">Change ${n}</p>${body}</article>`;
      }).join('');

      // Plain-English explanation (AI). If it is unavailable, the exact changes below still work.
      const x = r.explanation;
      const plainPart = x
        ? `<section class="glass page-card plain-summary" aria-label="In simple words"><h2>In simple words</h2><p class="page-intro">${e(x.overview)}</p>
            <div class="plain-list">${x.changes.map((c, i) => `<article class="plain-item"><span class="plain-item__number">${i + 1}</span><div><h3>${e(c.title)}</h3><p>${e(c.explanation)}</p></div></article>`).join('')}</div>
            ${x.total > x.changes.length ? `<p class="diff-gap">Showing the first ${x.changes.length} of ${x.total} changes. The exact changes below include all of them.</p>` : ''}</section>`
        : (r.explanationError ? `<p class="form-status err" role="status">${e(r.explanationError)}</p>` : '');

      return `${plainPart}<section class="glass page-card compare-summary"><h2>Summary</h2><p class="page-intro">${summary}</p>
        <div class="compare-legend"><p><strong>Earlier version:</strong> ${e(earlier)}</p><p><strong>Later version:</strong> ${e(later)}</p></div></section>
        <h2 class="compare-section-title">Exact changes</h2>
        <section class="diff-list" aria-label="Exact changes">${blocks || '<p>The two versions are identical.</p>'}</section>`;
    }

    async function compareScreen() {
      const ready = (await api.papers()).filter((p) => p.status === 'Ready');
      const opts = ready.map((p) => `<option value="${e(p.id)}">${e(p.title)}</option>`).join('');
      const body = ready.length < 2
        ? '<section class="glass page-card"><h2>You need two finished papers</h2><p>Upload and analyse at least two papers, or two versions of your own draft, to compare them.</p></section>'
        : `<section class="glass page-card"><h2>Choose two versions</h2>
            <form class="compare-form"><div class="form-grid">
              <label class="field"><span>Earlier version</span><select name="a">${opts}</select></label>
              <label class="field"><span>Later version</span><select name="b">${opts}</select></label>
            </div><div class="form-actions"><button class="button" type="submit">Compare ${icon('arrow')}</button><span class="form-status" role="status"></span></div></form></section>
           <div class="compare-result"></div>`;
      const html = `<main class="screen workspace-screen">${bg('dashboard', 'compare')}${sidebar('compare')}<div class="workspace-main">
        <header class="workspace-heading"><div><p class="eyebrow">Working with drafts</p><h1>Compare versions</h1><p>See what changed between two versions of a paper or draft, sentence by sentence.</p></div></header>${body}</div></main>`;
      return [html, (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const f = $('.compare-form', el);
        if (!f) return;
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          const btn = $('button[type=submit]', f), st = $('.form-status', f), d = Object.fromEntries(new FormData(f));
          if (d.a === d.b) return setStatus(st, 'Choose two different papers.', 'err');
          busy(btn, true, 'Comparing…'); setStatus(st, '');
          try { $('.compare-result', el).innerHTML = renderDiff(await api.compare(d.a, d.b)); }
          catch (x) { setStatus(st, x.message, 'err'); }
          finally { busy(btn, false); }
        };
      }];
    }

    const reportBody = (m) => `${m.sections.map((s) => `<article class="glass page-card"><h2>${e(s.label)}</h2>${paragraphs(s.body).map((p) => `<p>${e(p)}</p>`).join('')}</article>`).join('')}
      <article class="glass page-card"><h2>Research gaps</h2>${m.gapGroups.map((g) => `<h3 class="shared-sub">${e(g.label)}</h3>${g.items.length ? `<ul class="shared-list">${g.items.map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : '<p>None found in this paper.</p>'}`).join('')}</article>
      <article class="glass page-card"><h2>Citation support</h2><p>${m.support == null ? 'No checkable citations were found.' : `${e(m.support)}% of the ${e(m.checkable)} checkable citations are supported by the sources Owlens could access.`}</p></article>`;

    // Public page for a shared link. The token is read from the #fragment, so it is not sent in the page request.
    async function sharedScreen(token) {
      let r;
      try { r = await api.sharedView(token); }
      catch (x) { return [pageShell(`<p class="eyebrow">Shared with you</p><h1>This link is not available</h1><p class="page-intro">${e(x.message)}</p>`), () => {}]; }
      const head = `<p class="eyebrow">Shared from Owlens · available until ${e(dateTime(r.expiresAt))}</p><h1>${e(r.title)}</h1><p class="page-intro">${e(r.notice)}</p>`;
      const body = r.kind === 'summary'
        ? `<article class="glass page-card"><h2>${e(r.section)}</h2>${paragraphs(r.body).map((p) => `<p>${e(p)}</p>`).join('')}</article>`
        : reportBody(r.report);
      return [pageShell(head + body), () => {}];
    }

    const closeShare = () => { const b = $('.share-backdrop'); if (b) b.remove(); };

    // Owner's share dialog: create a link (one summary section or the whole report), copy it, or revoke earlier links.
    function openShare(paperId, sections) {
      closeShare();
      const opts = [['report', 'Whole report'], ...sections.map((s) => [`summary:${s.key}`, `Summary: ${s.label}`])]
        .map(([v, l]) => `<option value="${e(v)}">${e(l)}</option>`).join('');
      document.body.insertAdjacentHTML('beforeend', `<div class="modal-backdrop share-backdrop" data-share-close>
        <section class="glass share-modal" role="dialog" aria-modal="true" aria-label="Share this paper">
          <button class="modal-close" type="button" data-share-close aria-label="Close">${icon('close')}</button>
          <p class="eyebrow">Share</p><h2>Create a read-only link</h2>
          <p class="page-intro">Anyone with the link can read it without logging in. It shows the text only, not the PDF or the chat. The link stops working when it expires or when you revoke it.</p>
          <form class="share-form"><div class="form-grid">
            <label class="field"><span>What to share</span><select name="what">${opts}</select></label>
            <label class="field"><span>Link expires after</span><select name="days"><option value="1">1 day</option><option value="7" selected>7 days</option><option value="30">30 days</option></select></label>
          </div><div class="form-actions"><button class="button" type="submit">Create link</button><span class="form-status" role="status"></span></div></form>
          <div class="share-result"></div>
          <h3 class="usage-subhead">Your links for this paper</h3><div class="share-list"></div>
        </section></div>`);
      const box = $('.share-backdrop');
      const sectionLabel = (key) => ((sections.find((s) => s.key === key) || {}).label || key);
      const loadList = async () => {
        const list = await api.shares(paperId);
        $('.share-list', box).innerHTML = list.length
          ? list.map((l) => `<div class="share-row"><span>${l.kind === 'report' ? 'Whole report' : 'Summary: ' + e(sectionLabel(l.section))}</span><small>${l.active ? 'Expires ' + e(dateTime(l.expiresAt)) : (l.revokedAt ? 'Revoked' : 'Expired')}</small>${l.active ? `<button type="button" data-revoke="${e(l.id)}">Revoke</button>` : ''}</div>`).join('')
          : '<p class="page-intro">You have not shared this paper yet.</p>';
      };
      box.addEventListener('click', async (ev) => {
        if (ev.target === box || ev.target.closest('.modal-close')) return closeShare();
        const rv = ev.target.closest('[data-revoke]');
        if (rv) { try { await api.revokeShare(rv.dataset.revoke); await loadList(); } catch (x) { alert(x.message); } return; }
        const cp = ev.target.closest('[data-copy-link]');
        if (cp) {
          const input = $('.share-result input', box);
          input.select();
          try { await navigator.clipboard.writeText(input.value); } catch (x) { document.execCommand('copy'); }
          cp.textContent = 'Copied';
        }
      });
      box.querySelector('.share-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target, btn = $('button[type=submit]', f), st = $('.form-status', f), d = Object.fromEntries(new FormData(f));
        const body = d.what === 'report' ? { kind: 'report' } : { kind: 'summary', section: d.what.replace('summary:', '') };
        body.days = Number(d.days);
        busy(btn, true, 'Creating…'); setStatus(st, '');
        try {
          const r = await api.createShare(paperId, body);
          const url = location.href.split('#')[0] + r.hash;
          $('.share-result', box).innerHTML = `<div class="share-link"><input readonly value="${e(url)}" aria-label="Share link"><button class="button" type="button" data-copy-link>Copy link</button></div><p class="page-intro">Expires ${e(dateTime(r.expiresAt))}.</p>`;
          await loadList();
        } catch (x) { setStatus(st, x.message, 'err'); }
        finally { busy(btn, false); }
      };
      loadList().catch(alertErr);
    }

    // Tags: comma-separated, saved to the paper.
    async function saveTags(form, paperId) {
      const btn = $('button[type=submit]', form), st = $('.form-status', form), input = $('input[name=tags]', form);
      const tags = input.value.split(',').map((t) => t.trim()).filter(Boolean);
      busy(btn, true, 'Saving…'); setStatus(st, '');
      try { const r = await api.setTags(paperId, tags); input.value = r.tags.join(', '); setStatus(st, 'Saved.', 'ok'); }
      catch (x) { setStatus(st, x.message, 'err'); }
      finally { busy(btn, false); }
    }

    // Highlight some text in the paper to get an "Ask about this" button. onAsk receives the selected text.
    function bindSelectionAsk(el, onAsk) {
      let btn = null;
      const hide = () => { if (btn) { btn.remove(); btn = null; } };
      el.addEventListener('mouseup', (ev) => {
        hide();
        if (ev.target.closest('.chat-panel, .modal-backdrop, .tag-form, .export-group')) return;
        setTimeout(() => {
          const sel = window.getSelection();
          const text = sel ? sel.toString().trim() : '';
          if (!sel || !sel.rangeCount || text.length < 8 || text.length > 600) return;
          const rect = sel.getRangeAt(0).getBoundingClientRect();
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ask-selection';
          btn.textContent = 'Ask about this';
          btn.style.top = (rect.bottom + window.scrollY + 8) + 'px';
          btn.style.left = (rect.left + window.scrollX) + 'px';
          document.body.appendChild(btn);
          btn.onclick = () => { hide(); sel.removeAllRanges(); onAsk(text); };
        }, 0);
      });
    }

    /* ---------- Batch 2: glossary, draft review, comparison table ---------- */

    // Wraps defined terms in the summary text in <abbr>, so the definition shows when the word is hovered.
    // The text is escaped first, so nothing from the paper can inject HTML.
    const glossarize = (text, terms) => {
      const safe = e(text);
      if (!terms || !terms.length) return safe;
      const map = new Map(terms.map((t) => [t.term.toLowerCase(), t.definition]));
      const pattern = [...map.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const re = new RegExp(`(?<!\\w)(${pattern})(?!\\w)`, 'gi');
      return safe.replace(re, (m) => `<abbr class="term" title="${e(map.get(m.toLowerCase()) || '')}">${m}</abbr>`);
    };

    const glossaryHtml = (terms) => (terms && terms.length
      ? `<section class="glass page-card glossary-card"><h2>Key terms</h2><p class="page-intro">Hover over a highlighted word in the summaries to see its definition. Definitions are AI-generated, so check them against the paper.</p><dl class="glossary-list">${terms.map((t) => `<div><dt>${e(t.term)}</dt><dd>${e(t.definition)}</dd></div>`).join('')}</dl></section>`
      : `<div class="ai-extra glass"><div><strong>Key terms</strong><p>Build a glossary of the paper’s technical terms. Hover over them in the summaries to see short definitions.</p></div><button class="button" type="button" data-glossary>Build glossary <small>(uses 1 AI extra)</small></button></div>`);

    const reviewBody = (r) => {
      const list = (items) => (items.length ? `<ul class="shared-list">${items.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : '<p class="page-intro">Nothing to report here.</p>');
      const claims = r.unclearClaims.length
        ? `<ul class="shared-list">${r.unclearClaims.map((c) => `<li><strong>“${e(c.claim)}”</strong><br>${e(c.issue)}</li>`).join('')}</ul>`
        : '<p class="page-intro">Nothing to report here.</p>';
      return `<section class="glass page-card"><h2>Structure</h2>${list(r.structure)}</section>
        <section class="glass page-card"><h2>Unclear or unsupported claims</h2>${claims}</section>
        <section class="glass page-card"><h2>Statements that may need a citation</h2>${list(r.missingCitations)}</section>
        <section class="glass page-card"><h2>Reference list</h2>${list(r.referenceIssues)}</section>`;
    };

    async function reviewScreen(id) {
      let paper = null;
      try { paper = await api.paper(id); } catch (x) { /* not found or not yours */ }
      if (!paper) return [pageShell('<h1>Paper not found</h1><p class="page-intro">It may have been deleted.</p>'), () => {}];
      let ai = {};
      try { ai = await api.aiCached(id); } catch (x) { /* show the run button instead */ }
      const idle = `<section class="glass page-card"><h2>Review this draft</h2><p>Owlens reads the draft the way a supervisor would. It checks structure, unclear or unsupported claims, statements that may need a citation, and the reference list. This uses 1 AI extra. It is an AI estimate, so use it as a checklist rather than a verdict.</p>
        <div class="form-actions"><button class="button" type="button" data-review-run>Review draft ${icon('arrow')} <small>(uses 1 AI extra)</small></button><span class="form-status" role="status"></span></div></section>`;
      const done = (r) => `${reviewBody(r)}<div class="form-actions"><button class="button" type="button" data-review-refresh>Review again <small>(uses 1 AI extra)</small></button></div>`;
      const html = `<main class="screen workspace-screen">${bg('dashboard')}${sidebar('review')}<div class="workspace-main">
        <button class="back-link" type="button" data-go="analysis/${e(id)}">← Back to paper</button>
        <header class="workspace-heading"><div><p class="eyebrow">Draft review</p><h1>${e(paper.title)}</h1><p>Feedback on your own draft: structure, claims, citations and references.</p></div></header>
        <div class="review-body">${ai.review ? done(ai.review) : idle}</div></div></main>`;
      return [html, (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const box = $('.review-body', el);
        const run = async (btn, refresh) => {
          busy(btn, true, 'Reviewing…');
          try { box.innerHTML = done((await api.review(id, refresh)).review); }
          catch (x) { busy(btn, false); alertErr(x); }
        };
        el.addEventListener('click', (ev) => {
          const first = ev.target.closest('[data-review-run]');
          if (first) return run(first, false);
          const again = ev.target.closest('[data-review-refresh]');
          if (again) return run(again, true);
        });
      }];
    }

    const tableHtml = (r) => `<section class="glass page-card table-card"><h2>Side by side</h2>
      <p class="page-intro">${r.generated ? `${r.generated} new paper${r.generated === 1 ? '' : 's'} read. ` : 'Loaded from saved results. '}The AI extracted these fields. Check every value against the paper before you use it.</p>
      <div class="table-wrap"><table class="compare-table"><thead><tr><th>Paper</th><th>Dataset</th><th>Method</th><th>Metric</th><th>Result</th></tr></thead>
      <tbody>${r.rows.map((x) => `<tr><th>${e(x.title)}</th><td>${e(x.dataset)}</td><td>${e(x.method)}</td><td>${e(x.metric)}</td><td>${e(x.result)}</td></tr>`).join('')}</tbody></table></div></section>`;

    async function tableScreen() {
      const ready = (await api.papers()).filter((p) => p.status === 'Ready');
      const body = ready.length < 2
        ? '<section class="glass page-card"><h2>You need two finished papers</h2><p>Analyse at least two papers to build a comparison table.</p></section>'
        : `<section class="glass page-card"><h2>Choose 2 to 5 papers</h2><p>Owlens reads each paper once and fills in its dataset, method, metric and result. Each paper it reads for the first time uses 1 AI extra. Results are saved, so building the table again costs nothing.</p>
            <form class="table-form"><div class="check-list">${ready.map((p) => `<label class="check-row"><input type="checkbox" name="paper" value="${e(p.id)}"><span>${e(p.title)}</span></label>`).join('')}</div>
            <div class="form-actions"><button class="button" type="submit">Build table ${icon('arrow')}</button><span class="form-status" role="status"></span></div></form></section><div class="table-result"></div>`;
      const html = `<main class="screen workspace-screen">${bg('dashboard', 'table')}${sidebar('table')}<div class="workspace-main">
        <header class="workspace-heading"><div><p class="eyebrow">Working with several papers</p><h1>Comparison table</h1><p>Several papers side by side on dataset, method, metric and result.</p></div></header>${body}</div></main>`;
      return [html, (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const f = $('.table-form', el);
        if (!f) return;
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          const btn = $('button[type=submit]', f), st = $('.form-status', f);
          const ids = $$('input[name=paper]:checked', f).map((x) => x.value);
          if (ids.length < 2 || ids.length > 5) return setStatus(st, 'Choose between 2 and 5 papers.', 'err');
          busy(btn, true, 'Building…'); setStatus(st, '');
          try { $('.table-result', el).innerHTML = tableHtml(await api.tables(ids)); }
          catch (x) { setStatus(st, x.message, 'err'); }
          finally { busy(btn, false); }
        };
      }];
    }

    /* ---------- Batch 3: related papers and citation formatter ---------- */

    const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
    const relatedList = (items) => (items.length
      ? `<ol class="related-list">${items.map((r) => {
          const link = safeUrl(r.url);
          const meta = [r.authors.join(', '), r.year, r.venue].filter(Boolean).join(' · ');
          return `<li>${link ? `<a href="${e(link)}" target="_blank" rel="noopener noreferrer">${e(r.title)}</a>` : `<strong>${e(r.title)}</strong>`}<small>${e(meta)}</small></li>`;
        }).join('')}</ol>`
      : '<p class="page-intro">No related papers were found for this title.</p>');

    async function relatedScreen(id) {
      let paper = null;
      try { paper = await api.paper(id); } catch (x) { /* not found */ }
      if (!paper) return [pageShell('<h1>Paper not found</h1><p class="page-intro">It may have been deleted.</p>'), () => {}];
      let cached = null;
      try { cached = await api.relatedCached(id); } catch (x) { /* show the search button */ }
      const results = (c) => `<section class="glass page-card"><h2>Related papers</h2><p class="page-intro">Source: ${e(c.source)}. Results are saved, so opening this page again does not search.</p>${relatedList(c.related)}
        <div class="form-actions"><button class="button" type="button" data-related-refresh>Search again</button></div></section>`;
      const idle = `<section class="glass page-card"><h2>Find related papers</h2><p>Searches OpenAlex for papers on the same topic, or Semantic Scholar if OpenAlex is unavailable. The paper’s title is sent to those services. The search is free, and the results are saved for this paper.</p>
        <div class="form-actions"><button class="button" type="button" data-related-run>Find related papers ${icon('arrow')}</button><span class="form-status" role="status"></span></div></section>`;
      const html = `<main class="screen workspace-screen">${bg('dashboard')}${sidebar('related')}<div class="workspace-main">
        <button class="back-link" type="button" data-go="analysis/${e(id)}">← Back to paper</button>
        <header class="workspace-heading"><div><p class="eyebrow">Related papers</p><h1>${e(paper.title)}</h1><p>Other papers on a similar topic, to widen your reading.</p></div></header>
        <div class="related-box">${cached && cached.related ? results(cached) : idle}</div></div></main>`;
      return [html, (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const box = $('.related-box', el);
        const run = async (btn, refresh) => {
          busy(btn, true, 'Searching…');
          try { box.innerHTML = results({ ...(await api.related(id, refresh)) }); }
          catch (x) { busy(btn, false); alertErr(x); }
        };
        el.addEventListener('click', (ev) => {
          const first = ev.target.closest('[data-related-run]');
          if (first) return run(first, false);
          const again = ev.target.closest('[data-related-refresh]');
          if (again) return run(again, true);
        });
      }];
    }

    const REF_STYLES = [['apa', 'APA 7'], ['ieee', 'IEEE'], ['harvard', 'Harvard']];
    const REF_NOTES = {
      not_matched: 'Not matched in CrossRef. Check this reference by hand.',
      error: 'The lookup failed. Try again later.',
      not_checked: 'Not checked yet.',
    };

    async function referencesScreen(id) {
      let paper = null;
      try { paper = await api.paper(id); } catch (x) { /* not found */ }
      if (!paper) return [pageShell('<h1>Paper not found</h1><p class="page-intro">It may have been deleted.</p>'), () => {}];
      const opts = REF_STYLES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
      const html = `<main class="screen workspace-screen">${bg('dashboard')}${sidebar('references')}<div class="workspace-main">
        <button class="back-link" type="button" data-go="analysis/${e(id)}">← Back to paper</button>
        <header class="workspace-heading"><div><p class="eyebrow">Citation formatter</p><h1>${e(paper.title)}</h1><p>Format this paper’s references in APA, IEEE or Harvard style.</p></div></header>
        <section class="glass page-card">
          <div class="ref-tools">
            <label class="field"><span>Style</span><select name="style">${opts}</select></label>
            <button class="button" type="button" data-ref-match>Find DOIs and format</button>
            <button class="button button--ghost" type="button" data-ref-download>Download as text</button>
          </div>
          <p class="page-intro">Each reference is matched to a DOI through CrossRef, a free service, then formatted from the details it returns. References that cannot be matched are kept exactly as written and flagged. Check every entry before you use it.</p>
          <p class="form-status" role="status" data-ref-status></p>
          <ol class="ref-list" aria-live="polite"></ol>
        </section></div></main>`;
      return [html, (el) => {
        bindSidebar(el, '.workspace-main', 'workspace-main--wide');
        const list = $('.ref-list', el), status = $('[data-ref-status]', el), sel = $('select[name=style]', el);
        let entries = [];
        const paint = () => {
          list.innerHTML = entries.length
            ? entries.map((x) => `<li class="ref-entry ref-entry--${e(x.status)}"><p>${e(x.text)}</p>${x.status !== 'matched' ? `<small>${e(REF_NOTES[x.status] || '')}</small>` : ''}</li>`).join('')
            : '<li><p class="page-intro">This paper has no reference list to format.</p></li>';
        };
        const load = async () => {
          const r = await api.references(id, sel.value);
          entries = r.entries;
          status.textContent = r.checked
            ? `${r.matchedCount} of ${r.total} references matched to a DOI.${r.truncated ? ' Only the first 60 are formatted.' : ''}`
            : 'Not checked yet. Press “Find DOIs and format” to match the references.';
          paint();
        };
        sel.onchange = () => load().catch(alertErr);
        el.addEventListener('click', async (ev) => {
          const m = ev.target.closest('[data-ref-match]');
          if (m) {
            busy(m, true, 'Matching…');
            try { await api.matchReferences(id, false); await load(); }
            catch (x) { alertErr(x); }
            finally { busy(m, false); }
          }
          if (ev.target.closest('[data-ref-download]')) {
            const text = entries.map((x) => x.text).join('\n\n') + '\n';
            const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
            const a = document.createElement('a');
            a.href = url; a.download = `references-${sel.value}.txt`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
          }
        });
        load().catch(alertErr);
      }];
    }

    return {
      screens: {
        about: () => staticPage('about'),
        terms: () => staticPage('terms'),
        privacy: () => staticPage('privacy'),
        contact,
        profile,
        notfound: notFound,
        understand: featurePage('understand'),
        discover: featurePage('discover'),
        verify: featurePage('verify'),
        compare: compareScreen,
        table: tableScreen,
        review: reviewScreen,
        related: relatedScreen,
        references: referencesScreen,
        shared: sharedScreen,
        audit,
        messages,
        content,
        adminuser: adminUserScreen,
        usage: adminUsageScreen,
        failed: adminFailedScreen,
        feedback: adminFeedbackScreen,
        billing: adminBillingScreen,
      },
      faqPairs, fbRow, feedbackClick, exportPaper, footerLinks, openShare, saveTags, bindSelectionAsk,
      glossarize, glossaryHtml,
    };
  };
})();
