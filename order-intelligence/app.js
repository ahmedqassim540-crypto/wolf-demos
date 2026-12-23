/* WOLF Order Intelligence — UI. All text is inserted with textContent
 * (never innerHTML) so document content cannot inject markup. */
(function () {
  'use strict';
  const API = globalThis.WOI_API, T = (...a) => I18N.t(...a);
  const $ = sel => document.querySelector(sel);
  const state = { user: null, view: 'dashboard', orderId: null, status: null };

  // Text between U+2066 and U+2069 (e.g. a file type or a command option inside an Arabic sentence)
  // is shown in its own left-to-right element, which every browser lays out correctly.
  function ltrRuns(str) {
    if (str.indexOf('\u2066') < 0) return [document.createTextNode(str)];
    return str.split(/\u2066([^\u2069]*)\u2069/).map((part, i) => {
      if (i % 2 === 0) return document.createTextNode(part);
      const b = document.createElement('bdi'); b.dir = 'ltr'; b.textContent = part; return b;
    });
  }
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), ev => {
        let r;
        try { r = v(ev); } catch (e) { if (!e || !e.shown) toast(T('error') + ': ' + I18N.err(e && e.message), true); return; }
        if (r && typeof r.catch === 'function') r.catch(e => { if (!e || !e.shown) toast(T('error') + ': ' + I18N.err(e && e.message), true); });
      });
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false)
      el.append(...(kid instanceof Node ? [kid] : ltrRuns(String(kid))));
    return el;
  }
  const v = f => (f && typeof f === 'object' ? f.value : f);
  function money(amount, cur) {
    if (amount === null || amount === undefined || amount === '') return '—';
    try {
      if (cur) return new Intl.NumberFormat(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { style: 'currency', currency: cur, currencyDisplay: 'code' }).format(Number(amount));
    } catch (e) { /* unknown currency code */ }
    return String(amount) + (cur ? ' ' + cur : '');
  }
  const dt = ts => new Date(ts * 1000).toLocaleString(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

  function toast(msg, bad) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = 'toast'), 3800);
  }
  async function run(fn, okMsg) {
    try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
    catch (e) { toast(T('error') + ': ' + I18N.err(e.message), true); if (e.status === 401) showLogin(); try { e.shown = true; } catch (x) { /* frozen */ } throw e; }
  }
  function download(blob, name) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name || 'export' });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  // Human names for how a document was read (raw engine ids stay in exports and the audit log).
  function methodLabel(m) {
    m = String(m || '');
    if (!m) return '';
    if (m.startsWith('pdf-ocr')) return T('m_scan_pdf');
    if (m.startsWith('ocr')) return T('m_image');
    if (m.startsWith('pdf')) return T('m_text_pdf');
    if (m.startsWith('xlsx')) return T('m_excel');
    if (m.startsWith('csv')) return T('m_csv');
    if (m.startsWith('eml') || m.startsWith('email')) return T('m_email');
    if (m.startsWith('manual')) return T('m_manual');
    return m;
  }
  const OPTIONAL = ['delivery_date', 'ship_to', 'buyer_name', 'header_discount', 'freight', 'discount_pct'];
  const positive = x => x !== null && x !== undefined && x !== '' && Number(x) > 0;
  function badge(status) { return h('span', { class: 'badge b-' + status, text: T('st_' + status) || status }); }
  function stBadge(s) { return h('span', { class: 'pill p-' + s, text: T(s) }); }

  // ------------------------------------------------------------- shell
  function applyLang() {
    document.documentElement.lang = I18N.lang; document.documentElement.dir = I18N.lang === 'ar' ? 'rtl' : 'ltr';
    // static text outside the app (demo footer) follows the language too
    document.querySelectorAll('[data-t]').forEach(el => { el.textContent = T(el.dataset.t); });
  }
  // Light or dark: the user's choice is kept in this browser; otherwise the system setting is followed.
  function theme() {
    let t = null; try { t = localStorage.getItem('woi_theme'); } catch (e) { /* private mode */ }
    if (t !== 'dark' && t !== 'light') t = (globalThis.matchMedia && globalThis.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    return t;
  }
  function applyTheme() { document.documentElement.dataset.theme = theme(); }
  function toggleTheme() {
    const t = theme() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('woi_theme', t); } catch (e) { /* private mode: this page only */ }
    document.documentElement.dataset.theme = t; render();
  }
  function shell(content) {
    const nav = ['dashboard', 'inbox', 'orders', 'review', 'master', 'settings', 'audit'];
    const root = $('#app'); root.replaceChildren();
    if (API.mode === 'demo') root.append(h('div', { class: 'demo-banner', role: 'note' }, T('demo_banner'), ' ',
      h('button', { class: 'link', onclick: async () => { await API.reset(); state.orderId = null; go('dashboard'); } }, T('reset_demo'))));
    root.append(h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'logo', 'aria-hidden': 'true' }, 'W'), h('div', {}, h('strong', {}, T('app')), h('small', {}, T('tagline')))),
      h('nav', { 'aria-label': 'Main' }, nav.map(n => h('button', { class: 'nav' + (state.view === n ? ' on' : ''), 'aria-current': state.view === n ? 'page' : null, onclick: () => go(n) }, T(n)))),
      h('div', { class: 'who' },
        h('button', { class: 'ghost', onclick: () => { I18N.set(I18N.lang === 'ar' ? 'en' : 'ar'); applyLang(); render(); }, lang: I18N.lang === 'ar' ? 'en' : 'ar' }, T('language')),
        h('button', { class: 'ghost', onclick: toggleTheme, 'aria-pressed': String(theme() === 'dark'), title: T('theme_toggle') }, theme() === 'dark' ? T('theme_light') : T('theme_dark')),
        state.user ? h('span', { class: 'muted' }, h('bdi', {}, state.user.username), ' · ', T('role_' + state.user.role)) : null,
        state.user ? h('button', { class: 'ghost', onclick: async () => { await API.logout(); state.user = null; showLogin(); } }, T('signout')) : null)));
    root.append(h('main', { id: 'main', tabindex: '-1' }, content));
  }
  // Views are mirrored in the address (#orders, #order/12) so the browser and phone Back
  // button move between screens instead of leaving the app.
  const VIEWS = ['dashboard', 'inbox', 'orders', 'review', 'master', 'settings', 'audit', 'order'];
  function fromHash() {
    const m = /^#([a-z]+)(?:\/(\d+))?$/.exec(location.hash || '');
    if (!m || !VIEWS.includes(m[1]) || (m[1] === 'order' && !m[2])) return null;
    return { view: m[1], id: m[2] ? Number(m[2]) : undefined };
  }
  function hashFor(view) { return '#' + view + (view === 'order' && state.orderId ? '/' + state.orderId : ''); }
  function toTop() { document.documentElement.scrollTop = 0; document.body.scrollTop = 0; }
  function go(view, id) {
    state.view = view; if (id !== undefined) state.orderId = id;
    const hsh = hashFor(view);
    try { if (location.hash !== hsh) history.pushState({ view, id: state.orderId }, '', hsh); } catch (e) { /* file:// or sandbox */ }
    return render().then(toTop);
  }
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* ignore */ }
  window.addEventListener('popstate', () => {
    if (!state.user) return;
    const s = fromHash() || { view: 'dashboard' };
    state.view = s.view; if (s.id !== undefined) state.orderId = s.id;
    render().then(toTop);
  });

  async function render() {
    applyLang();
    shell(h('p', { class: 'muted' }, T('loading')));
    let content;
    try {
      if (state.view === 'order' && state.orderId) content = await viewOrder(state.orderId);
      else if (state.view === 'inbox') content = await viewInbox();
      else if (state.view === 'orders') content = await viewOrders();
      else if (state.view === 'master') content = await viewMaster();
      else if (state.view === 'settings') content = await viewSettings();
      else if (state.view === 'audit') content = await viewAudit();
      else if (state.view === 'review') content = await viewReview();
      else content = await viewDashboard();
    } catch (e) {
      if (e.status === 401) return showLogin();
      if (state.view === 'order' && e.status === 404) { state.view = 'orders'; state.orderId = null; try { history.replaceState({ view: 'orders' }, '', '#orders'); } catch (x) { /* ignore */ } return render(); }
      content = h('div', { class: 'card bad' }, T('error') + ': ' + I18N.err(e.message));
    }
    shell(content);
  }

  // ------------------------------------------------------------- auth
  function showLogin() {
    applyLang();
    const u = h('input', { id: 'u', autocomplete: 'username', required: true, value: API.mode === 'demo' ? 'demo' : '' });
    const p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password', required: true, value: API.mode === 'demo' ? 'demo-password' : '' });
    const form = h('form', { class: 'card narrow', onsubmit: async e => {
      e.preventDefault();
      const r = await run(() => API.login(u.value, p.value)); state.user = r.user; go('dashboard');
    } }, h('h1', {}, T('signin')), h('label', { for: 'u' }, T('username')), u, h('label', { for: 'p' }, T('password')), p,
      h('button', { class: 'primary', type: 'submit' }, T('signin')));
    shell(form);
  }
  function showSetup() {
    applyLang();
    const u = h('input', { id: 'su', value: 'admin', required: true });
    const p = h('input', { id: 'sp', type: 'password', minlength: '10', required: true, autocomplete: 'new-password' });
    const cb = h('input', { id: 'ss', type: 'checkbox', checked: true });
    shell(h('form', { class: 'card narrow', onsubmit: async e => {
      e.preventDefault();
      await run(() => API.setup({ username: u.value, password: p.value, sample_data: cb.checked }));
      const r = await run(() => API.login(u.value, p.value)); state.user = r.user; go('inbox');
    } }, h('h1', {}, T('setup_title')), h('p', {}, T('setup_text')),
      h('label', { for: 'su' }, T('username')), u, h('label', { for: 'sp' }, T('password') + ' (10+)'), p,
      h('label', { class: 'check' }, cb, T('sample_data')), h('button', { class: 'primary', type: 'submit' }, T('create_admin'))));
  }

  // ------------------------------------------------------------- dashboard
  async function viewDashboard() {
    const orders = await API.orders();
    const by = s => orders.filter(o => o.status === s);
    const review = by('in_review');
    const blocked = review.filter(o => o.blocking > 0);
    const expo = {};
    for (const o of review) { const c = o.summary.currency || '?'; expo[c] = (expo[c] || 0) + Number(o.summary.confirmed_exposure || 0); }
    const tiles = [[T('in_review'), review.length, ''], [T('blocked'), blocked.length, blocked.length ? 'warn' : ''],
      [T('approved'), by('approved').length, 'ok'], [T('rejected'), by('rejected').length, '']];
    return h('section', {},
      h('h1', {}, T('dashboard')),
      h('div', { class: 'tiles' }, tiles.map(([l, n, c]) => h('div', { class: 'tile ' + c }, h('span', {}, l), h('strong', {}, String(n))))),
      h('div', { class: 'card' }, h('h2', {}, T('exposure')), h('p', { class: 'muted' }, T('exposure_note')),
        Object.values(expo).some(a => a > 0) ? h('ul', { class: 'plain' }, Object.entries(expo).filter(([, a]) => a > 0).map(([c, a]) => h('li', {}, h('strong', {}, money(a.toFixed(2), c === '?' ? null : c)), c === '?' ? ' (' + T('not_in_doc') + ': ' + T('currency') + ')' : ''))) : h('p', {}, '—'),
        h('p', { class: 'muted small' }, T('no_fx_conversion'))),
      h('div', { class: 'card' }, h('h2', {}, T('blocked')), blocked.length ? ordersTable(blocked.slice(0, 8)) : h('p', { class: 'muted' }, T('no_findings'))),
      state.status ? h('p', { class: 'muted small' }, `v${state.status.version} · ${API.mode === 'demo' ? T('demo_engine') : (state.status.ocr ? T('ocr_on') + ': ' + state.status.ocr : T('ocr_none'))}`) : null);
  }

  function ordersTable(list) {
    if (!list.length) return h('p', { class: 'muted' }, T('empty_orders'));
    return h('div', { class: 'tablewrap' }, h('table', {},
      h('thead', {}, h('tr', {}, [T('order'), T('customer'), T('po_number'), T('file'), T('status'), T('critical'), T('exposure'), ''].map(x => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, list.map(o => h('tr', {},
        h('td', {}, '#' + o.id), h('td', {}, o.customer_code || T('unknown')), h('td', {}, o.po_number || '—'),
        h('td', { class: 'ellip', title: o.filename }, o.filename), h('td', {}, stBadge(o.status)),
        h('td', {}, o.blocking ? h('span', { class: 'pill p-bad' }, String(o.blocking)) : '0'),
        h('td', {}, positive(o.summary.confirmed_exposure) ? money(o.summary.confirmed_exposure, o.summary.currency) : '—'),
        h('td', {}, h('button', { class: 'small', onclick: () => go('order', o.id) }, T('open'))))))));
  }

  async function viewOrders() {
    const orders = await API.orders();
    const sel = h('select', { 'aria-label': T('status'), onchange: () => body.replaceChildren(ordersTable(sel.value ? orders.filter(o => o.status === sel.value) : orders)) },
      h('option', { value: '' }, T('all')), ['in_review', 'approved', 'rejected'].map(s => h('option', { value: s }, T(s))));
    const body = h('div', {}, ordersTable(orders));
    return h('section', {}, h('h1', {}, T('orders')), h('div', { class: 'row' }, sel), body);
  }

  // ------------------------------------------------------------- inbox
  async function viewInbox() {
    const docs = await API.documents();
    const input = h('input', { type: 'file', multiple: true, id: 'files', class: 'sr', accept: '.pdf,.png,.jpg,.jpeg,.tif,.tiff,.xlsx,.csv,.eml,.txt',
      onchange: () => importFiles([...input.files]) });
    const drop = h('label', { for: 'files', class: 'drop', tabindex: '0',
      ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: e => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files]); },
      onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } } }, T('drop'));
    const log = h('ul', { class: 'plain small', 'aria-live': 'polite' });
    async function importFiles(files) {
      for (const f of files) {
        log.append(h('li', {}, `${f.name} …`));
        try {
          const r = await API.upload(f);
          const kids = r.children ? ` → ${r.children.map(c => c.filename + ': ' + T(c.status)).join(', ')}` : '';
          log.lastChild.textContent = `${f.name}: ${T(r.status)}${r.reason ? ' — ' + I18N.err(r.reason) : ''}${r.duplicate_of ? ' (#' + r.duplicate_of + ')' : ''}${kids}`;
        } catch (e) { log.lastChild.textContent = `${f.name}: ${T('error')} — ${I18N.err(e.message)}`; }
      }
      setTimeout(render, 600);
    }
    return h('section', {}, h('h1', {}, T('inbox')),
      h('div', { class: 'card' }, h('h2', {}, T('upload')), input, drop, h('div', { class: 'row' },
        h('button', { onclick: async () => { await run(() => API.samples()); render(); } }, T('load_samples'))), log,
        API.mode === 'demo' ? h('p', { class: 'muted small' }, T('demo_inbox_note')) : null),
      h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['#', T('file'), T('type'), T('method'), T('status'), T('order'), ''].map(x => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, docs.map(d => h('tr', { class: d.parent_id ? 'child' : '' },
          h('td', {}, String(d.id)), h('td', { class: 'ellip', title: d.filename }, (d.parent_id ? '↳ ' : '') + d.filename),
          h('td', {}, d.kind === 'image' ? T('kind_image') : (d.kind || '').toUpperCase()), h('td', {}, methodLabel(d.method)), h('td', { class: d.error ? 'wrap' : '' }, T(d.status), d.error ? h('div', { class: 'small bad' }, I18N.err(d.error)) : null),
          h('td', {}, d.order_id ? '#' + d.order_id : ''), h('td', {}, d.order_id ? h('button', { class: 'small', onclick: () => go('order', d.order_id) }, T('open')) : null))))))));
  }

  // ------------------------------------------------------------- order review
  async function viewOrder(id) {
    const [{ order, report, history }, master] = await Promise.all([API.order(id), API.master()]);
    const ex = await API.extraction(order.document_id).catch(() => null);
    const d = order.data, cur = v(d.header.currency) || (d.header.currency && d.header.currency.value_suggested) || null;
    const editable = order.status === 'in_review' && ['admin', 'reviewer', 'approver'].includes(state.user.role);
    const canApprove = order.status === 'in_review' && ['admin', 'approver'].includes(state.user.role);
    const edits = { header: {}, totals: {}, lines: {}, confirm: [] };
    let hl = null;

    // --- source pane
    const srcLines = [];
    for (const p of (ex && ex.pages) || []) {
      if (p.unreadable) srcLines.push(h('div', { class: 'srcline bad' }, `${T('page')} ${p.page}: ${T('ocr_none')}`));
      for (const l of p.lines) srcLines.push(h('div', { class: 'srcline', 'data-k': `${l.page}:${l.idx}`, dir: 'auto' },
        h('span', { class: 'ln' }, `${l.page}.${l.idx}`), l.text, l.conf !== null && l.conf !== undefined ? h('span', { class: 'conf' + (l.conf < 0.9 ? ' low' : '') }, ` ${Math.round(l.conf * 100)}%`) : null));
    }
    const pageImgs = {};
    function highlight(page, line) {
      if (hl) hl.classList.remove('hl');
      hl = srcPane.querySelector(`[data-k="${page}:${line}"]`);
      if (hl) { hl.classList.add('hl'); hl.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      const pg = ((ex && ex.pages) || []).find(p => p.page === page);
      const ln = pg && pg.lines.find(l => l.idx === line);
      for (const pw of Object.values(pageImgs)) pw.box.style.display = 'none';
      const wrap = pageImgs[page];
      if (wrap && ln && ln.box) {
        const k = 100 / (pg.width || 595);
        Object.assign(wrap.box.style, { display: 'block', left: ln.box[0] * k + '%', width: (ln.box[2] - ln.box[0]) * k + '%' });
        const img = wrap.img; const kh = img.naturalWidth ? 100 / (pg.width || 595) * img.naturalWidth / img.naturalHeight : k * 0.7071;
        Object.assign(wrap.box.style, { top: ln.box[1] * kh + '%', height: Math.max((ln.box[3] - ln.box[1]) * kh, 0.8) + '%' });
        wrap.el.scrollIntoView({ block: 'nearest' });
      }
    }
    const kind = ex && ex.kind;
    const pageViews = (API.pageUrl && ['pdf', 'image'].includes(kind) ? (ex.pages || []) : []).map(p => {
      const img = h('img', { src: API.pageUrl(order.document_id, p.page), alt: `${T('page')} ${p.page}`, loading: 'lazy' });
      const box = h('div', { class: 'hlbox', 'aria-hidden': 'true' });
      const el = h('div', { class: 'pageimg' }, img, box);
      pageImgs[p.page] = { el, img, box };
      return el;
    });
    const srcPane = h('div', { class: 'srcpane' },
      pageViews.length ? h('details', { open: true }, h('summary', {}, T('page_view')), pageViews) : null,
      API.sourceUrl && kind === 'pdf' && API.mode !== 'demo' ? h('details', {}, h('summary', {}, T('source') + ' (original)'),
        h('iframe', { src: API.sourceUrl(order.document_id), title: T('source'), class: 'srcframe' })) : null,
      h('div', { class: 'srctext' }, srcLines.length ? srcLines : h('p', { class: 'muted' }, '—')));

    // --- field editor helpers
    function fieldInput(scope, key, f, lineKey) {
      const status = f && f.status ? f.status : 'missing';
      const input = h('input', { value: v(f) ?? (f && f.value_suggested) ?? '', disabled: !editable, 'aria-label': T(key), dir: 'auto',
        oninput: () => { if (scope === 'lines') { (edits.lines[lineKey] ||= {})[key] = input.value; } else edits[scope][key] = input.value; } ,
        onfocus: () => f && f.page && highlight(f.page, f.line) });
      const needs = ['uncertain', 'ambiguous', 'suggested'].includes(status) && !(f && f.confirmed);
      const conf = needs && editable ? h('button', { class: 'small', type: 'button', onclick: () => {
        edits.confirm.push(scope === 'lines' ? `${lineKey}.${key}` : `${scope}.${key}`); conf.disabled = true; conf.textContent = T('confirmed');
      } }, T('confirm')) : null;
      const cands = f && f.candidates ? h('div', { class: 'small muted' }, f.candidates.join(' / ')) : null;
      const optMissing = status === 'missing' && OPTIONAL.includes(key) && !v(f);
      return h('div', { class: 'fld' + (needs ? ' needs' : '') }, input, h('div', { class: 'meta' }, optMissing ? h('span', { class: 'badge' }, T('st_not_on_doc')) : badge(status === 'confirmed' || (f && f.confirmed) ? 'confirmed' : status),
        f && f.verified ? h('span', { class: 'badge b-confirmed', title: f.verified }, T('verified') + ': ' + f.verified) : null,
        f && f.conf !== null && f.conf !== undefined && f.conf < 1 ? h('span', { class: 'small muted' }, Math.round(f.conf * 100) + '%') : null,
        f && f.page ? h('button', { class: 'link small', type: 'button', onclick: () => highlight(f.page, f.line) }, `${T('page')} ${f.page}`) : null, conf, cands));
    }

    const hdrKeys = ['po_number', 'po_date', 'delivery_date', 'currency', 'buyer_name', 'ship_to'];
    const custSel = h('select', { disabled: !editable, 'aria-label': T('customer'), dir: 'auto' }, h('option', { value: '' }, T('unknown')),
      Object.entries(master.customers).map(([c, x]) => h('option', { value: c, selected: c === d.customer_code }, `${c} — ${x.name}`)));
    const headerBox = h('div', { class: 'grid2' },
      h('label', { class: 'wide' }, T('customer'), custSel, d.customer_suggestions && d.customer_suggestions.length && !d.customer_code ? h('div', { class: 'small muted' }, T('suggestions') + ': ' + d.customer_suggestions.map(s => `${s.code} (${Math.round(s.score * 100)}%)`).join(', ')) : null),
      hdrKeys.map(k => h('label', {}, T(k), fieldInput('header', k, d.header[k]))));

    const byLine = {}; for (const f of report.findings) if (f.line) (byLine[f.line] ||= []).push(f);
    const comp = {}; for (const c of report.computed) comp[c.key] = c;
    const lineRows = d.lines.map(l => {
      const m = l.match || {};
      let matchCell;
      if (m.status === 'confirmed') matchCell = h('div', {}, h('strong', {}, m.sku), h('div', { class: 'small muted' }, I18N.t('m_' + m.method) === 'm_' + m.method ? (m.method || '') : I18N.t('m_' + m.method)));
      else {
        const remember = h('input', { type: 'checkbox', checked: !!v(l.sku) });
        const pick = h('select', { 'aria-label': T('choose_product'), disabled: !editable }, h('option', { value: '' }, T('choose_product')),
          (m.suggestions || []).map(s => h('option', { value: s.sku }, `${s.sku} (${Math.round(s.score * 100)}%)`)),
          h('option', { disabled: true }, '──'), Object.keys(master.products).map(s => h('option', { value: s }, s)));
        matchCell = h('div', {}, h('span', { class: 'pill p-bad' }, m.status === 'unknown' ? T('unknown') : T('st_suggested')), pick,
          editable ? h('label', { class: 'check small' }, remember, T('remember_alias')) : null,
          editable ? h('button', { class: 'small', type: 'button', onclick: async () => {
            if (!pick.value) return;
            await run(() => API.confirmMatch(order.id, order.version, l.key, pick.value, remember.checked), T('saved')); render();
          } }, T('confirm')) : null);
      }
      const c = comp[l.key] || {};
      const issues = (byLine[l.key] || []).map(f => h('span', { class: 'pill ' + (f.severity === 'critical' ? 'p-bad' : 'p-warn'), title: I18N.fdesc(f.code, f.message) || I18N.f(f.code) }, I18N.f(f.code)));
      return h('tr', { onclick: () => l.source && highlight(l.source.page, l.source.line) },
        h('th', { scope: 'row' }, l.key), ...['sku', 'description', 'quantity', 'unit', 'unit_price', 'discount_pct', 'line_total'].map(k => h('td', {}, fieldInput('lines', k, l[k], l.key))),
        h('td', { class: 'wrap' }, matchCell), h('td', { class: 'small' }, c.margin_pct !== null && c.margin_pct !== undefined ? c.margin_pct + '%' : '—'), h('td', {}, issues));
    });
    const linesBox = h('div', { class: 'tablewrap' }, h('table', { class: 'lines' },
      h('thead', {}, h('tr', {}, ['#', T('sku'), T('description'), T('quantity'), T('unit'), T('unit_price'), T('discount_pct'), T('line_total'), T('match'), T('margin'), T('col_check')].map(x => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, lineRows)));
    const totKeys = ['subtotal', 'tax_pct', 'tax', 'freight', 'header_discount', 'grand_total'];
    const totalsBox = h('div', { class: 'grid3' }, totKeys.map(k => h('label', {}, T(k), fieldInput('totals', k, d.totals[k]))));

    // --- shield
    const ovKey = new Set(report.overrides.map(o => `${o.code}|${o.line ?? ''}`));
    const sorted = [...report.findings].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1));
    const shieldBox = h('div', { class: 'card shield' }, h('h2', {}, T('shield')),
      h('div', { class: 'tiles small' },
        h('div', { class: 'tile ' + (report.summary.critical ? 'warn' : 'ok') }, h('span', {}, T('critical')), h('strong', {}, String(report.summary.critical))),
        h('div', { class: 'tile' }, h('span', {}, T('warning')), h('strong', {}, String(report.summary.warning))),
        h('div', { class: 'tile' }, h('span', {}, T('exposure')), h('strong', {}, money(report.summary.confirmed_exposure, cur))),
        h('div', { class: 'tile' }, h('span', {}, T('margin')), h('strong', {}, report.summary.margin_complete ? money(report.summary.margin_lines, cur) : '—'))),
      report.summary.margin_complete ? null : h('p', { class: 'small muted' }, T('margin_incomplete')),
      h('p', { class: 'small muted' }, T('exposure_note')),
      sorted.length ? h('ul', { class: 'findings' }, sorted.map(f => {
        const done = ovKey.has(`${f.code}|${f.line ?? ''}`);
        return h('li', { class: f.severity + (done ? ' overridden' : '') },
          h('div', {}, h('strong', {}, I18N.f(f.code)), f.line ? ` · ${f.line}` : '', ' ', h('span', { class: 'pill p-' + (f.kind === 'confirmed' ? 'bad' : 'warn') }, T('kind_' + f.kind)),
            f.category ? h('span', { class: 'pill' }, T('cat_' + f.category)) : null,
            f.amount ? h('span', { class: 'amt' }, ' ' + money(f.amount, cur)) : null),
          I18N.fdesc(f.code, f.message) ? h('div', { class: 'small muted' }, I18N.fdesc(f.code, f.message)) : null, Object.entries(f.detail || {}).some(([, x]) => x !== false) ? h('div', { class: 'small detail', dir: 'auto' }, Object.entries(f.detail).filter(([, x]) => x !== false).map(([k, x]) => x === true ? h('span', { class: 'kv' }, I18N.t('d_' + k) === 'd_' + k ? k : I18N.t('d_' + k)) : h('span', { class: 'kv' }, (I18N.t('d_' + k) === 'd_' + k ? k : I18N.t('d_' + k)) + ': ', h('bdi', { class: 'mono' }, k === 'field' ? T(x) : /price/.test(k) && x !== null && x !== '' && !isNaN(Number(x)) ? Number(x).toFixed(2) : Array.isArray(x) ? x.join(', ') : (typeof x === 'object' ? JSON.stringify(x) : String(x)))))) : null,
          done ? h('div', { class: 'small' }, '✓ ' + T('override') + ': ' + report.overrides.find(o => o.code === f.code && (o.line ?? null) === (f.line ?? null)).reason) :
            (canApprove && f.overridable && f.severity === 'critical' ? h('button', { class: 'small', onclick: async () => {
              const reason = prompt(T('override_reason')); if (!reason) return;
              await run(() => API.override(order.id, f.code, f.line, reason), T('saved')); render();
            } }, T('override')) : null));
      })) : h('p', {}, T('no_findings')),
      report.context && report.context.changes && report.context.changes.length ? h('div', {}, h('h3', {}, T('changes')),
        h('ul', { class: 'plain small mono', dir: 'ltr' }, report.context.changes.map(c => h('li', {}, `${c.sku}: ${c.change}${c.from !== undefined ? ` ${c.from} → ${c.to}` : c.qty ? ' qty ' + c.qty : ''}`)))) : null);

    // --- add-line form (inline, replaces browser prompts)
    const alKeys = ['sku', 'description', 'quantity', 'unit', 'unit_price'];
    const alIn = {};
    const addForm = h('form', { class: 'card addline', hidden: true, onsubmit: async ev => {
      ev.preventDefault();
      const al = {}; for (const k of alKeys) al[k] = alIn[k].value.trim();
      if (!al.sku && !al.description) { alIn.sku.focus(); toast(T('add_line_need'), true); return; }
      await run(() => API.edit(order.id, order.version, { add_line: al }), T('saved')); render();
    } },
      h('h3', {}, T('add_line')),
      h('div', { class: 'grid3' }, alKeys.map(k => h('label', {}, T(k), alIn[k] = h('input', { name: k, inputmode: /quantity|price/.test(k) ? 'decimal' : null, autocomplete: 'off' })))),
      h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'submit' }, T('add_line')),
        h('button', { type: 'button', onclick: () => { addForm.hidden = true; addForm.reset(); } }, T('cancel'))));

    // --- actions
    const actions = h('div', { class: 'actions' },
      editable ? h('button', { class: 'primary', onclick: async () => {
        const e = JSON.parse(JSON.stringify(edits));
        if (custSel.value !== (d.customer_code || '')) e.customer_code = custSel.value;
        await run(() => API.edit(order.id, order.version, e), T('saved')); render();
      } }, T('save')) : null,
      editable ? h('button', { 'aria-expanded': 'false', onclick: ev => {
        const open = addForm.hidden; addForm.hidden = !open; ev.currentTarget.setAttribute('aria-expanded', String(open));
        if (open) addForm.querySelector('input').focus();
      } }, T('add_line')) : null,
      editable && d.unreadable_pages && d.unreadable_pages.length ? h('button', { onclick: async () => { await run(() => API.edit(order.id, order.version, { unreadable_resolved: true, note: 'unreadable pages entered manually' }), T('saved')); render(); } }, T('unreadable_manual')) : null,
      editable && API.mode !== 'demo' ? h('button', { onclick: async () => { await run(() => API.reprocess(order.id), T('saved')); render(); } }, T('reprocess')) : null,
      canApprove ? h('button', { class: 'approve', disabled: report.blocking.length > 0, title: report.blocking.length ? T('blocking_n', report.blocking.length) : T('ready'),
        onclick: async () => { await run(() => API.approve(order.id), T('approved')); render(); } }, T('approve')) : null,
      canApprove ? h('button', { class: 'danger', onclick: async () => { const r = prompt(T('reject_reason')); if (!r) return; await run(() => API.reject(order.id, r), T('rejected')); render(); } }, T('reject')) : null,
      h('span', { class: 'sep' }),
      ['csv', 'xlsx', 'json', 'woo-dryrun'].map(fmt => h('button', { class: 'small', onclick: async () => {
        const r = await run(() => API.exportFile(order.id, fmt));
        if (r.blob) download(r.blob, r.name); else download(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' }), `order-${order.id}-woocommerce-dry-run.json`);
      } }, T('exp_' + fmt))));

    const stParts = [`v${order.version}`];
    if (order.approved_by) stParts.push(`${T('approved_by')} ${order.approved_by}`);
    const stNote = report.blocking.length ? h('strong', { class: 'bad' }, T('blocking_n', report.blocking.length)) : (order.status === 'in_review' ? h('strong', { class: 'ok' }, T('ready')) : null);
    const statusLine = h('div', { class: 'statusline' }, stBadge(order.status), ' ' + stParts.join(' · ') + (stNote ? ' · ' : ''), stNote);

    return h('section', {},
      h('div', { class: 'row between' }, h('h1', {}, T('order'), ' ', h('bdi', {}, '#' + order.id), ' · ', h('bdi', {}, v(d.header.po_number) || '—')), h('button', { class: 'ghost', onclick: () => go('orders') }, T('back_orders'))),
      statusLine,
      h('div', { class: 'split' },
        h('div', { class: 'card' }, h('h2', {}, T('source')), h('p', { class: 'small muted' }, `${methodLabel(d.method)}${(d.warnings || []).length ? ' · ' + d.warnings.join('; ') : ''}`), srcPane),
        h('div', { class: 'review-col' }, shieldBox, h('div', { class: 'card' }, h('h2', {}, T('extraction')), headerBox, h('h3', {}, T('lines')), linesBox, h('h3', {}, T('totals')), totalsBox, actions, editable ? addForm : null))),
      h('details', { class: 'card' }, h('summary', {}, T('history')), h('ul', { class: 'plain small' }, history.map(x => h('li', {}, [`v${x.version}`, dt(x.at), x.user, x.note].filter(Boolean).join(' · '))))));
  }

  // ------------------------------------------------------------- master data
  async function viewMaster() {
    const m = await API.master();
    const isAdmin = state.user.role === 'admin';
    function form(fields, save) {
      const LBL = { sku: 'code', customer_code: 'customer' };
      const ins = fields.map(f => h('input', { placeholder: T(LBL[f] || f), 'aria-label': T(LBL[f] || f), name: f, dir: 'auto' }));
      return isAdmin ? h('form', { class: 'row wrap', onsubmit: async e => {
        e.preventDefault(); const b = {}; ins.forEach(i => (b[i.name] = i.value));
        if (b.aliases !== undefined) b.aliases = b.aliases.split(',').map(s => s.trim()).filter(Boolean);
        await run(() => save(b), T('saved')); render();
      } }, ins, h('button', { type: 'submit' }, T('add'))) : null;
    }
    const tbl = (cols, rows) => h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map(c => h('th', { scope: 'col' }, T(c))))),
      h('tbody', {}, rows.map(r => h('tr', { dir: 'auto' }, r.map(x => h('td', {}, x ?? '')))))));
    return h('section', {}, h('h1', {}, T('master')),
      h('div', { class: 'card' }, h('h2', {}, T('customers')), tbl(['code', 'name', 'currency', 'tax_rate', 'date_format', 'aliases'],
        Object.entries(m.customers).map(([c, x]) => [c, x.name, x.currency, x.tax_rate, x.date_format, (x.aliases || []).join(', ')])),
        form(['code', 'name', 'currency', 'tax_rate', 'date_format', 'aliases'], API.saveCustomer)),
      h('div', { class: 'card' }, h('h2', {}, T('products')), tbl(['code', 'description', 'unit', 'cost', 'cost_currency'],
        Object.entries(m.products).map(([s, p]) => [s, p.description, p.unit, p.cost, p.cost_currency])),
        form(['sku', 'description', 'unit', 'cost', 'cost_currency'], API.saveProduct)),
      h('div', { class: 'card' }, h('h2', {}, T('prices')), tbl(['customer', 'code', 'price', 'currency'],
        Object.entries(m.prices).map(([k, p]) => [...k.split('|'), p.price, p.currency])),
        form(['customer_code', 'sku', 'price', 'currency'], API.savePrice)),
      h('div', { class: 'card' }, h('h2', {}, T('aliases_fx')),
        tbl(['customer', 'sku', 'match'], Object.entries(m.aliases).flatMap(([c, a]) => Object.entries(a).map(([al, s]) => [c, al, s]))),
        tbl(['currency', 'price'], Object.entries(m.fx).map(([c, r]) => [c, T('per_usd', r)]))));
  }

  // ------------------------------------------------------------- settings
  async function viewSettings() {
    const s = await API.settings();
    const isAdmin = state.user.role === 'admin';
    const ins = {};
    const num = k => (ins[k] = h('input', { value: s[k] ?? '', disabled: !isAdmin, inputmode: 'decimal', id: 's_' + k }), h('label', { for: 's_' + k }, T(k), ins[k]));
    const fe = h('input', { type: 'checkbox', checked: s.four_eyes === '1', disabled: !isAdmin });
    const lan = h('input', { type: 'checkbox', checked: s.lan_enabled === '1', disabled: !isAdmin || API.mode === 'demo' });
    const users = isAdmin && API.mode !== 'demo' ? await API.users() : [];
    const nu = h('input', { placeholder: T('username'), 'aria-label': T('username') }), np = h('input', { type: 'password', placeholder: T('password'), 'aria-label': T('password'), autocomplete: 'new-password' });
    const nr = h('select', { 'aria-label': T('role') }, ['viewer', 'reviewer', 'approver', 'admin'].map(r => h('option', { value: r }, T('role_' + r))));
    const restoreIn = h('input', { type: 'file', accept: '.zip', 'aria-label': T('restore') });
    return h('section', {}, h('h1', {}, T('settings')),
      h('div', { class: 'card' }, h('h2', {}, T('thresholds')), h('div', { class: 'grid3' }, num('price_tolerance_pct'), num('margin_floor_pct'), num('qty_max')),
        h('label', { class: 'check' }, fe, T('four_eyes')),
        h('h3', {}, T('lan')), h('label', { class: 'check' }, lan, T('lan')), h('p', { class: 'small muted' }, T('lan_text')),
        isAdmin ? h('button', { class: 'primary', onclick: async () => {
          await run(() => API.saveSettings({ price_tolerance_pct: ins.price_tolerance_pct.value, margin_floor_pct: ins.margin_floor_pct.value, qty_max: ins.qty_max.value, four_eyes: fe.checked ? '1' : '0', lan_enabled: lan.checked ? '1' : '0' }), T('saved'));
        } }, T('save')) : null),
      isAdmin && API.mode !== 'demo' ? h('div', { class: 'card' }, h('h2', {}, T('backup')),
        h('button', { onclick: async () => { const r = await run(() => API.backup()); download(r.blob, r.name); } }, T('make_backup')),
        h('div', { class: 'row' }, restoreIn, h('button', { onclick: async () => { if (!restoreIn.files[0]) return; await run(() => API.restore(restoreIn.files[0]), T('saved')); render(); } }, T('restore')))) : null,
      isAdmin && API.mode !== 'demo' ? h('div', { class: 'card' }, h('h2', {}, T('users')),
        h('ul', { class: 'plain' }, users.map(u => h('li', {}, h('bdi', {}, u.username), ` · ${T('role_' + u.role)}${u.active ? '' : ' (' + T('inactive') + ')'}`))),
        h('div', { class: 'row wrap' }, nu, np, nr, h('button', { onclick: async () => { await run(() => API.addUser({ username: nu.value, password: np.value, role: nr.value }), T('saved')); render(); } }, T('add_user')))) : null);
  }

  async function viewReview() {
    const q = await API.reviewQueue();
    return h('section', {}, h('h1', {}, T('review')), h('p', { class: 'muted' }, T('review_text')),
      q.length ? h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, [T('order'), T('po_number'), T('field'), T('value'), T('status'), T('confidence'), ''].map(x => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, q.map(x => h('tr', {}, h('td', {}, '#' + x.order_id), h('td', {}, x.po_number || '—'),
          h('td', {}, ['header', 'totals'].includes(x.where) ? T(x.field) : `${x.where} · ${T(x.field)}`), h('td', { dir: 'auto' }, x.value ?? '—'), h('td', {}, badge(x.status)),
          h('td', {}, x.conf !== null && x.conf !== undefined ? Math.round(x.conf * 100) + '%' : '—'),
          h('td', {}, h('button', { class: 'small', onclick: () => go('order', x.order_id) }, T('open'))))))))) : h('p', {}, T('empty_queue')));
  }

  function auditAction(a) { const t = I18N.t('a_' + a); return t === 'a_' + a ? a : t; }
  function auditDetail(js) {
    let d; try { d = JSON.parse(js || '{}'); } catch (e) { return js || ''; }
    if (!d || typeof d !== 'object') return '';
    const parts = [];
    if (d.filename) parts.push(d.filename);
    if (d.fmt) parts.push(String(d.fmt).toUpperCase());
    if (d.reason) parts.push(d.reason);
    if (d.code) parts.push(I18N.f(d.code));
    if (d.note) parts.push(d.note);
    if (d.document_id && !parts.length) parts.push(T('file') + ' #' + d.document_id);
    return parts.length ? parts.join(' · ') : '';
  }
  async function viewAudit() {
    const a = await API.audit();
    return h('section', {}, h('h1', {}, T('audit')),
      h('p', { class: a.chain_ok ? 'ok' : 'bad' }, a.chain_ok ? '✓ ' + T('chain_ok') : `✗ ${T('chain_bad')} ${a.first_bad}`),
      h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, [T('when'), T('who'), T('action'), T('detail')].map(x => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, a.entries.map(e => h('tr', {}, h('td', { class: 'nowrap' }, dt(e.at)), h('td', {}, e.user || ''), h('td', {}, auditAction(e.action), e.entity_id ? h('span', { class: 'muted' }, ' ', h('bdi', {}, '#' + e.entity_id)) : null),
          h('td', { class: 'small ellip', dir: 'auto', title: e.detail_json }, auditDetail(e.detail_json)))))))));
  }

  // ------------------------------------------------------------- boot
  async function boot() {
    applyTheme();
    applyLang();
    try {
      state.status = await API.status();
      if (state.status.needs_setup) return showSetup();
      const start = fromHash();
      if (start) { state.view = start.view; if (start.id !== undefined) state.orderId = start.id; }
      try { const me = await API.me(); state.user = me.user; } catch (e) { return showLogin(); }
      try { history.replaceState({ view: state.view, id: state.orderId }, '', hashFor(state.view)); } catch (e) { /* ignore */ }
      render();
    } catch (e) { shell(h('div', { class: 'card bad' }, T('cannot_reach') + ': ' + e.message)); }
  }
  globalThis.WOI_APP = { boot, render, go };
  document.addEventListener('DOMContentLoaded', boot);
})();
