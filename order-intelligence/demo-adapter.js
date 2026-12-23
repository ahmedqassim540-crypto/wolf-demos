/* Public-demo adapter: the same UI (app.js) and the same Revenue Shield
 * rules (engine.js), backed by synthetic data in this browser's
 * localStorage. There is NO server, NO OCR and NO network call here.
 * PDF/scan/email samples were pre-read by the installed engine at build time
 * (demo-data.js); CSV files are parsed in the browser. */
(function (root) {
  const E = root.WOIEngine, DATA = root.WOI_DEMO_DATA;
  const KEY = 'woi_demo_v1';
  const v = f => (f && typeof f === 'object' ? f.value : f);
  const clone = o => JSON.parse(JSON.stringify(o));
  const now = () => Date.now() / 1000;

  function fresh() {
    return { docs: [], orders: [], versions: {}, overrides: [], audit: [], master: clone(DATA.master),
      settings: { price_tolerance_pct: '0', margin_floor_pct: '15', qty_max: '100000', four_eyes: '0', lan_enabled: '0' }, seq: { doc: 0, order: 0 } };
  }
  let S;
  function load() { try { S = JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { S = null; } if (!S) { S = fresh(); seedSamples(); save(); } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage full or private mode: keep in memory */ } }
  function audit(action, entity, id, detail) { S.audit.unshift({ id: S.audit.length + 1, at: now(), user: 'demo', action, entity, entity_id: String(id ?? ''), detail_json: JSON.stringify(detail || {}) }); }
  const err = (status, msg) => { const e = new Error(msg); e.status = status; return e; };

  function businessKey(d) {
    const n = x => (x === null || x === undefined || x === '' ? null : E.str(E.dec(String(x))));
    return JSON.stringify(d.lines.map(l => [(l.match && l.match.sku) || v(l.sku) || '', n(v(l.quantity)), n(v(l.unit_price))]).sort());
  }
  function diffLines(a, b) {
    const idx = d => Object.fromEntries(d.lines.map(l => [(l.match && l.match.sku) || v(l.sku) || l.key, l]));
    const A = idx(a), B = idx(b), out = [];
    for (const k of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
      if (!A[k]) out.push({ sku: k, change: 'added', qty: v(B[k].quantity) });
      else if (!B[k]) out.push({ sku: k, change: 'removed', qty: v(A[k].quantity) });
      else for (const f of ['quantity', 'unit_price', 'unit']) if (v(A[k][f]) !== v(B[k][f])) out.push({ sku: k, change: f, from: v(A[k][f]), to: v(B[k][f]) });
    }
    return out;
  }
  function contextFor(o) {
    const ctx = {}, po = v(o.data.header.po_number);
    if (po && o.customer_code) {
      const others = S.orders.filter(x => x.customer_code === o.customer_code && v(x.data.header.po_number) === po && x.id < o.id && x.status !== 'rejected').sort((a, b) => b.id - a.id);
      const mine = businessKey(o.data);
      const dup = others.find(x => businessKey(x.data) === mine);
      if (dup) ctx.business_duplicate_of = dup.id;
      else if (others.length) { ctx.amendment_of = others[0].id; ctx.changes = diffLines(others[0].data, o.data); }
    }
    return ctx;
  }
  function evaluate(o) {
    const ctx = contextFor(o);
    const rep = E.evaluate(o.data, S.master, S.settings, ctx);
    rep.overrides = S.overrides.filter(x => x.order_id === o.id);
    rep.blocking = E.blocking(rep.findings, rep.overrides);
    rep.context = ctx;
    return rep;
  }
  function addOrder(doc, data, note) {
    const id = ++S.seq.order;
    const o = { id, document_id: doc.id, customer_code: data.customer_code, po_number: v(data.header.po_number), status: 'in_review', version: 1, data, updated_at: now(), updated_by: 'demo', approved_by: null };
    S.orders.push(o); S.versions[id] = [{ version: 1, user: 'demo', at: now(), note: note || 'extracted' }];
    doc.order_id = id; audit('order.extracted', 'order', id, { document_id: doc.id }); return o;
  }
  function addDoc(filename, kind, method, extraction, parent) {
    const d = { id: ++S.seq.doc, filename, kind, method, status: 'processed', imported_at: now(), imported_by: 'demo', parent_id: parent || null, extraction };
    S.docs.push(d); audit('document.import', 'document', d.id, { filename }); return d;
  }
  function seedSamples(only) {
    for (const s of DATA.samples) {
      if (only && S.docs.some(d => d.filename === s.filename)) continue;
      if (s.container) {
        const c = addDoc(s.filename, 'eml', 'eml', null); c.status = 'container';
        for (const ch of s.children) { const d = addDoc(ch.filename, ch.kind, ch.method, ch.extraction, c.id); addOrder(d, clone(ch.order)); }
      } else { const d = addDoc(s.filename, s.kind, s.method, s.extraction); addOrder(d, clone(s.order)); }
    }
  }
  function getOrder(id) { const o = S.orders.find(x => x.id === Number(id)); if (!o) throw err(404, 'Order not found'); return o; }
  function bump(o, data, note) {
    if (o.status !== 'in_review') throw err(409, `Order is ${o.status} and can no longer be edited`);
    S.overrides = S.overrides.filter(entry => entry.order_id !== o.id);
    o.data = data; o.version += 1; o.updated_at = now(); o.customer_code = data.customer_code; o.po_number = v(data.header.po_number);
    S.versions[o.id].push({ version: o.version, user: 'demo', at: now(), note }); audit('order.edit', 'order', o.id, { note }); save(); return { version: o.version };
  }
  // ---- validation (mirrors service.validate_value)
  const NUM = new Set(['quantity', 'unit_price', 'discount_pct', 'line_total', 'subtotal', 'tax', 'tax_pct', 'freight', 'header_discount', 'grand_total']);
  const CUR = /^(USD|EUR|GBP|SAR|AED|QAR|OMR|KWD|BHD|JOD|EGP|TRY|INR|CNY|JPY|KES|ETB|SOS|ZAR|CAD|AUD)$/;
  function validate(k, val) {
    if (val === null || val === undefined || val === '') return null;
    val = String(val).trim();
    if (NUM.has(k)) { const c = val.replace(/,/g, ''); if (E.dec(c) === null) throw err(400, `${k}: not a number`); return E.str(E.dec(c)); }
    if (k === 'po_date' || k === 'delivery_date') { if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) throw err(400, `${k}: use YYYY-MM-DD`); return val; }
    if (k === 'currency') { const c = val.toUpperCase(); if (!CUR.test(c)) throw err(400, 'currency: unknown code'); return c; }
    return val.slice(0, 300);
  }
  function setField(f, val) {
    const nf = Object.assign({}, f || {}); const old = nf.value;
    nf.value = val; nf.confirmed = true; nf.confirmed_by = 'demo'; nf.status = val !== old ? 'edited' : (nf.status || 'found');
    if (['uncertain', 'ambiguous', 'suggested'].includes(nf.status) && val !== null) nf.status = 'confirmed';
    if (val !== null) delete nf.value_suggested; return nf;
  }
  // ---- browser CSV import (flat PO export layout)
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  }
  function csvToOrder(rows) {
    const hdr = rows[0].map(c => c.trim().toLowerCase());
    const ix = n => { for (const k of n) { const i = hdr.indexOf(k); if (i >= 0) return i; } return -1; };
    const col = { po: ix(['po_number', 'po number']), buyer: ix(['buyer', 'customer']), date: ix(['po_date', 'date']), cur: ix(['currency']),
      sku: ix(['sku', 'item', 'code']), desc: ix(['description']), qty: ix(['quantity', 'qty']), unit: ix(['unit', 'uom']),
      price: ix(['unit_price', 'unit price', 'price']), disc: ix(['discount_pct', 'disc %']), total: ix(['line_total', 'line total', 'amount']) };
    if (col.qty < 0) throw err(400, 'CSV needs at least po_number and quantity columns (see sample CSV)');
    const first = rows[1] || [], g = (r, i) => (i >= 0 && r[i] !== undefined ? r[i].trim() : '');
    const F = (val, line) => (val ? { value: val, status: 'found', page: 1, line } : { value: null, status: 'missing' });
    const buyer = g(first, col.buyer);
    let cust = null;
    for (const [code, c] of Object.entries(S.master.customers)) if ([c.name, ...(c.aliases || [])].some(n => E.fold(n) === E.fold(buyer))) cust = code;
    const cur = g(first, col.cur).toUpperCase();
    const lines = rows.slice(1).map((r, i) => {
      const num = x => { const c = g(r, x).replace(/,/g, ''); return c && E.dec(c) !== null ? E.str(E.dec(c)) : null; };
      const l = { key: `L${i + 1}`, sku: F(g(r, col.sku) || null, i + 1), description: F(g(r, col.desc) || null, i + 1), quantity: F(num(col.qty), i + 1),
        unit: F(g(r, col.unit).toUpperCase() || null, i + 1), unit_price: F(num(col.price), i + 1), discount_pct: F(num(col.disc), i + 1), line_total: F(num(col.total), i + 1),
        source: { page: 1, line: i + 1, raw: r.join(',') } };
      l.match = E.matchLine(v(l.sku), v(l.description), cust, S.master.products, S.master.aliases);
      return l;
    }).filter(l => v(l.quantity) !== null);
    const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(g(first, col.date));
    const T = () => ({ value: null, status: 'missing' });
    return { customer_code: cust, customer_status: cust ? 'found' : 'missing', customer_suggestions: [],
      header: { po_number: F(g(first, col.po) || null, 1), po_date: dateOk ? F(g(first, col.date), 1) : { value: null, status: g(first, col.date) ? 'ambiguous' : 'missing' },
        delivery_date: T(), currency: CUR.test(cur) ? F(cur, 1) : { value: null, status: cur ? 'ambiguous' : 'missing' }, buyer_name: F(buyer || null, 1), ship_to: T(), revision: T() },
      lines, totals: { subtotal: T(), tax: T(), tax_pct: T(), freight: T(), header_discount: T(), grand_total: T() }, notes: [], unreadable_pages: [], method: 'csv (browser)', warnings: [] };
  }

  const readText = f => (f.text ? f.text() : new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsText(f); }));
  const ok = x => Promise.resolve(clone(x));
  const wrap = fn => (...a) => { try { return ok(fn(...a)); } catch (e) { return Promise.reject(e); } };
  load();
  root.WOI_API = {
    mode: 'demo',
    reset: wrap(() => { S = fresh(); seedSamples(); save(); return { ok: true }; }),
    status: wrap(() => ({ version: DATA.version, needs_setup: false, ocr: null, lan: false, demo: true })),
    setup: wrap(() => ({ ok: true })),
    login: wrap(() => ({ user: { id: 1, username: 'demo', role: 'admin' }, csrf: 'demo' })),
    me: wrap(() => ({ user: { id: 1, username: 'demo', role: 'admin' }, csrf: 'demo' })),
    logout: wrap(() => ({ ok: true })),
    documents: wrap(() => [...S.docs].reverse().map(d => { const o = S.orders.find(x => x.document_id === d.id); return Object.assign({}, d, { extraction: undefined, order_id: o ? o.id : null, order_status: o ? o.status : null }); })),
    upload: file => readText(file).then(text => {
      const name = file.name.replace(/^.*[\\/]/, '').slice(0, 120);
      if (!/\.csv$/i.test(name)) return { status: 'rejected', filename: name, reason: 'The public demo reads CSV in your browser only. PDF, scans, Excel and .eml are read by the installed app.' };
      if (file.size > 2 * 1024 * 1024) return { status: 'rejected', filename: name, reason: 'Demo limit is 2 MB' };
      if (S.docs.some(d => d.text === text)) return { status: 'duplicate', filename: name, duplicate_of: S.docs.find(d => d.text === text).id };
      const rows = parseCsv(text);
      if (rows.length < 2) return { status: 'failed', filename: name, reason: 'CSV has no data rows' };
      const data = csvToOrder(rows);
      const lines = rows.map((r, i) => ({ page: 1, idx: i, text: r.join(' | '), conf: null }));
      const d = addDoc(name, 'csv', 'csv (browser)', { kind: 'csv', pages: [{ page: 1, lines }] }); d.text = text;
      const o = addOrder(d, data); save();
      return { status: 'processed', filename: name, order_id: o.id, document_id: d.id };
    }).catch(e => ({ status: 'failed', filename: file.name, reason: e.message })),
    samples: wrap(() => { seedSamples(true); save(); return []; }),
    orders: wrap(() => [...S.orders].reverse().map(o => { const r = evaluate(o); const d = S.docs.find(x => x.id === o.document_id); return { id: o.id, document_id: o.document_id, customer_code: o.customer_code, po_number: o.po_number, status: o.status, version: o.version, updated_at: o.updated_at, filename: d.filename, method: d.method, summary: r.summary, blocking: r.blocking.length }; })),
    order: wrap(id => { const o = getOrder(id); return { order: o, report: evaluate(o), history: S.versions[o.id] }; }),
    extraction: wrap(docId => { const d = S.docs.find(x => x.id === Number(docId)); return (d && d.extraction) || {}; }),
    sourceUrl: null,
    edit: wrap((id, version, e) => {
      const o = getOrder(id); if (o.version !== version) throw err(409, 'Order changed; reload');
      const data = clone(o.data);
      if ('customer_code' in e) { if (e.customer_code && !S.master.customers[e.customer_code]) throw err(400, 'unknown customer'); data.customer_code = e.customer_code || null; }
      for (const [k, val] of Object.entries(e.header || {})) data.header[k] = setField(data.header[k], validate(k, val));
      for (const [k, val] of Object.entries(e.totals || {})) data.totals[k] = setField(data.totals[k], validate(k, val));
      for (const [key, fields] of Object.entries(e.lines || {})) {
        const l = data.lines.find(x => x.key === key); if (!l) throw err(400, 'line not found');
        for (const [k, val] of Object.entries(fields)) { l[k] = setField(l[k], validate(k, val)); if (k === 'sku') l.match = E.matchLine(v(l.sku), v(l.description), data.customer_code, S.master.products, S.master.aliases); }
      }
      for (const ref of e.confirm || []) {
        const [part, fld] = ref.split('.');
        const tgt = part === 'header' ? data.header : part === 'totals' ? data.totals : data.lines.find(x => x.key === part);
        if (!tgt || !tgt[fld]) throw err(400, `cannot confirm ${ref}`);
        const f = tgt[fld];
        if (f.status === 'suggested' && f.value_suggested != null) { f.value = f.value_suggested; delete f.value_suggested; }
        if ((f.value === null || f.value === '') && ['ambiguous', 'missing'].includes(f.status)) throw err(400, `${ref} has no value to confirm; enter it`);
        Object.assign(f, { confirmed: true, confirmed_by: 'demo', status: 'confirmed' });
      }
      if (e.add_line) {
        const n = Math.max(0, ...data.lines.map(l => Number(l.key.slice(1)))) + 1; const l = { key: `L${n}`, source: { raw: 'added manually' } };
        for (const k of ['sku', 'description', 'quantity', 'unit', 'unit_price', 'discount_pct', 'line_total']) l[k] = { value: validate(k, e.add_line[k]), status: 'edited', confirmed: true };
        l.match = E.matchLine(v(l.sku), v(l.description), data.customer_code, S.master.products, S.master.aliases); data.lines.push(l);
      }
      if (e.unreadable_resolved) data.unreadable_pages = [];
      return bump(o, data, e.note || 'review edit');
    }),
    confirmMatch: wrap((id, version, line, sku, remember) => {
      const o = getOrder(id); if (o.version !== version) throw err(409, 'Order changed; reload');
      if (!S.master.products[sku]) throw err(400, 'unknown SKU');
      const data = clone(o.data); const l = data.lines.find(x => x.key === line);
      l.match = { sku, method: 'manual', status: 'confirmed', confirmed_by: 'demo', suggestions: l.match.suggestions || [] };
      if (remember && v(l.sku) && data.customer_code && v(l.sku) !== sku) { (S.master.aliases[data.customer_code] ||= {})[v(l.sku)] = sku; audit('alias.create', 'sku_alias', `${data.customer_code}|${v(l.sku)}`, { sku }); }
      return bump(o, data, `match ${line} -> ${sku}`);
    }),
    override: wrap((id, code, line, reason) => {
      const o = getOrder(id); const r = evaluate(o);
      const f = r.findings.find(x => x.code === code && (x.line ?? null) === (line ?? null));
      if (!f) throw err(400, 'No such finding'); if (!f.overridable) throw err(400, 'This finding needs a data fix and cannot be overridden');
      if ((reason || '').trim().length < 8) throw err(400, 'Give a reason of at least 8 characters');
      S.overrides.push({ order_id: o.id, code, line: line ?? null, reason: reason.trim().slice(0, 500), user: 'demo', at: now() });
      audit('finding.override', 'order', o.id, { code, line, reason }); save(); return { ok: true };
    }),
    approve: wrap(id => { const o = getOrder(id); const r = evaluate(o); if (o.status !== 'in_review') throw err(409, `Order is ${o.status}`);
      if (r.blocking.length) throw err(403, `${r.blocking.length} unresolved critical finding(s) block approval`);
      o.status = 'approved'; o.approved_by = 'demo'; audit('order.approve', 'order', o.id, { version: o.version }); save(); return { ok: true }; }),
    reject: wrap((id, reason) => { const o = getOrder(id); if (o.status !== 'in_review') throw err(409, `Order is ${o.status}`); o.status = 'rejected'; audit('order.reject', 'order', o.id, { reason }); save(); return { ok: true }; }),
    reprocess: wrap(() => { throw err(400, 'Re-reading files needs the installed app'); }),
    exportFile: wrap((id, fmt) => {
      const o = getOrder(id); const r = evaluate(o); const d = o.data; const comp = Object.fromEntries(r.computed.map(c => [c.key, c]));
      const rows = d.lines.map(l => ({ po_number: v(d.header.po_number), customer_code: d.customer_code, line: l.key, sku: l.match.sku, customer_sku: v(l.sku), description: v(l.description),
        quantity: v(l.quantity), unit: v(l.unit), unit_price: v(l.unit_price), discount_pct: v(l.discount_pct), net: (comp[l.key] || {}).net, currency: v(d.header.currency), margin_pct: (comp[l.key] || {}).margin_pct }));
      const base = `order-${o.id}-v${o.version}-${o.status}`;
      const esc = s => { s = s === null || s === undefined ? '' : String(s); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      audit('order.export', 'order', o.id, { fmt });
      if (fmt === 'csv' || fmt === 'xlsx') {
        const cols = Object.keys(rows[0] || { po_number: 1 });
        const csv = '\ufeff' + [`# status,${o.status},order,${o.id},version,${o.version}`, cols.join(','), ...rows.map(x => cols.map(c => esc(x[c])).join(','))].join('\r\n');
        return { blob: new Blob([csv], { type: 'text/csv' }), name: base + (fmt === 'xlsx' ? '.csv' : '.csv') };
      }
      if (fmt === 'woo-dryrun') return { dry_run: true, would_send: false, approved: o.status === 'approved', note: 'No request is made. Live store writes are not part of V1.',
        payload: { status: 'pending', currency: v(d.header.currency), customer_note: `PO ${v(d.header.po_number)}`, line_items: rows.map(x => ({ sku: x.sku, quantity: x.quantity, subtotal: x.net, total: x.net })) } };
      return { blob: new Blob([JSON.stringify({ generator: 'WOLF Order Intelligence demo', status: o.status, proposed_sales_order: rows, summary: r.summary, findings: r.findings }, null, 1)], { type: 'application/json' }), name: base + '.json' };
    }),
    reviewQueue: wrap(() => {
      const out = [];
      for (const o of S.orders.filter(x => x.status === 'in_review')) {
        const d = o.data, po = v(d.header.po_number);
        const add = (where, k, f) => { if (f && typeof f === 'object' && ['uncertain', 'ambiguous', 'suggested'].includes(f.status) && !f.confirmed)
          out.push({ order_id: o.id, po_number: po, where, field: k, value: f.value ?? f.value_suggested ?? null, status: f.status, conf: f.conf ?? null }); };
        for (const [k, f] of Object.entries(d.header)) add('header', k, f);
        for (const l of d.lines) { for (const k of ['sku', 'description', 'quantity', 'unit', 'unit_price', 'discount_pct', 'line_total']) add(l.key, k, l[k]);
          if (l.match && l.match.status === 'needs_confirmation') out.push({ order_id: o.id, po_number: po, where: l.key, field: 'match', value: v(l.sku), status: 'suggested', conf: null }); }
        for (const [k, f] of Object.entries(d.totals)) add('totals', k, f);
      }
      return out.sort((a, b) => (a.conf ?? 2) - (b.conf ?? 2));
    }),
    master: wrap(() => S.master),
    saveCustomer: wrap(b => { if (!/^[A-Za-z0-9_-]{1,32}$/.test(b.code || '')) throw err(400, 'Customer code: letters, digits, - or _ only');
      S.master.customers[b.code] = { name: (b.name || b.code).slice(0, 200), currency: (b.currency || '').toUpperCase().slice(0, 3) || null, tax_rate: b.tax_rate || null, date_format: ['DMY', 'MDY'].includes(b.date_format) ? b.date_format : null, aliases: (b.aliases || []).slice(0, 20) }; save(); return { ok: true }; }),
    saveProduct: wrap(b => { if (!b.sku) throw err(400, 'SKU required'); S.master.products[b.sku] = { description: (b.description || '').slice(0, 300), unit: (b.unit || '').toUpperCase().slice(0, 10), cost: b.cost ? validate('unit_price', b.cost) : null, cost_currency: (b.cost_currency || 'USD').toUpperCase().slice(0, 3) }; save(); return { ok: true }; }),
    savePrice: wrap(b => { S.master.prices[`${b.customer_code}|${b.sku}`] = { price: validate('unit_price', b.price), currency: (b.currency || '').toUpperCase().slice(0, 3) }; save(); return { ok: true }; }),
    settings: wrap(() => S.settings),
    saveSettings: wrap(b => { for (const k of ['price_tolerance_pct', 'margin_floor_pct', 'qty_max']) if (b[k] !== undefined) S.settings[k] = validate('unit_price', b[k]);
      S.settings.four_eyes = b.four_eyes === '1' ? '1' : '0'; save(); return S.settings; }),
    users: wrap(() => []), addUser: wrap(() => { throw err(400, 'Users are managed in the installed app'); }),
    audit: wrap(() => ({ chain_ok: true, first_bad: null, entries: S.audit.slice(0, 300) })),
    backup: wrap(() => { throw err(400, 'Backup is part of the installed app'); }),
    restore: wrap(() => { throw err(400, 'Restore is part of the installed app'); }),
  };
})(globalThis);
