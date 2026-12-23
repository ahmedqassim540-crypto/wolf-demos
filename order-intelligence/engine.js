/* WOLF Order Intelligence — browser port of the Revenue Shield rules and
 * product matching (woi/shield.py, woi/matching.py). Decimal arithmetic uses
 * BigInt fixed point (18 places) — no floating point for money.
 * A parity test (tests/test_parity.py) runs the same orders through both
 * engines and compares every finding and amount. */
(function (root) {
  'use strict';
  const SCALE = 18n;
  const ONE = 10n ** SCALE;

  // ---------------- fixed-point decimal
  function dec(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'bigint') return v;
    let s = String(v).trim();
    if (!/^-?\d*(\.\d*)?$/.test(s) || s === '-' || s === '.' || s === '') return null;
    let neg = s.startsWith('-'); if (neg) s = s.slice(1);
    let [i, f = ''] = s.split('.');
    if (f.length > Number(SCALE)) f = f.slice(0, Number(SCALE));
    const n = BigInt((i || '0') + f.padEnd(Number(SCALE), '0'));
    return neg ? -n : n;
  }
  const add = (a, b) => a + b, sub = (a, b) => a - b;
  const mul = (a, b) => divRound(a * b, ONE);
  const div = (a, b) => divRound(a * ONE, b);
  function divRound(n, d) {           // half away from zero, like ROUND_HALF_UP
    const neg = (n < 0n) !== (d < 0n);
    const an = n < 0n ? -n : n, ad = d < 0n ? -d : d;
    let q = an / ad; const r = an % ad;
    if (r * 2n >= ad) q += 1n;
    return neg ? -q : q;
  }
  const abs = a => (a < 0n ? -a : a);
  function quantize(a, places) {
    if (a === null) return null;
    const f = 10n ** (SCALE - BigInt(places));
    return divRound(a, f) * f;
  }
  function str(a) {
    if (a === null || a === undefined) return null;
    const neg = a < 0n; let s = (neg ? -a : a).toString().padStart(Number(SCALE) + 1, '0');
    let i = s.slice(0, -Number(SCALE)), f = s.slice(-Number(SCALE)).replace(/0+$/, '');
    return (neg ? '-' : '') + i + (f ? '.' + f : '');
  }
  const D = dec, ZERO = 0n;
  const MINOR = { USD: 2, EUR: 2, GBP: 2, SAR: 2, AED: 2, QAR: 2, OMR: 3, KWD: 3, BHD: 3, JOD: 3, EGP: 2,
    TRY: 2, INR: 2, CNY: 2, JPY: 0, KES: 2, ETB: 2, SOS: 2, ZAR: 2, CAD: 2, AUD: 2 };
  const minor = c => (MINOR[(c || '').toUpperCase()] ?? 2);
  const q = (a, cur) => quantize(a, minor(cur));

  const NON_OVERRIDABLE = new Set(['missing_po_number', 'missing_currency', 'unknown_product',
    'unconfirmed_match', 'duplicate_document', 'unconfirmed_field', 'unknown_customer', 'no_lines',
    'unreadable_pages', 'invalid_quantity', 'unparsed_amount', 'missing_unit', 'missing_grand_total', 'line_arithmetic', 'subtotal_mismatch', 'grand_total_mismatch', 'tax_arithmetic', 'invalid_discount']);
  const CATEGORY = {"unconfirmed_field": "ocr_confidence", "unreadable_pages": "ocr_confidence", "unparsed_amount": "ocr_confidence", "missing_po_number": "data_missing", "missing_currency": "data_missing", "unknown_customer": "data_missing", "missing_po_date": "data_missing", "no_lines": "data_missing", "unknown_product": "data_missing", "unconfirmed_match": "data_missing", "missing_unit": "data_missing", "missing_fx": "data_missing", "missing_cost": "data_missing", "no_agreed_price": "data_missing", "missing_grand_total": "data_missing", "line_arithmetic": "source_discrepancy", "subtotal_mismatch": "source_discrepancy", "tax_arithmetic": "source_discrepancy", "grand_total_mismatch": "source_discrepancy", "negative_freight": "source_discrepancy", "invalid_quantity": "source_discrepancy", "duplicate_document": "source_discrepancy", "possible_duplicate_po": "source_discrepancy", "amended_po": "source_discrepancy", "fractional_quantity": "source_discrepancy", "quantity_outlier": "source_discrepancy", "tax_rate_differs": "source_discrepancy", "price_below_agreement": "financial_risk", "price_above_agreement": "financial_risk", "negative_margin": "financial_risk", "low_margin": "financial_risk", "currency_mismatch": "financial_risk", "price_currency_mismatch": "financial_risk", "unit_mismatch": "financial_risk"};
  const UNIT_SYNONYMS = [['EA', 'EACH', 'PC', 'PCS', 'PIECE', 'NOS', 'حبة', 'قطعة'], ['BOX', 'BX'],
    ['PK', 'PACK', 'PKT'], ['CTN', 'CARTON', 'كرتون'], ['DRM', 'DRUM'], ['RL', 'ROLL', 'RLS'], ['KG', 'KGS'],
    ['M', 'MTR', 'METER'], ['SET', 'SETS'], ['L', 'LTR', 'LITRE', 'LITER']].map(g => new Set(g));
  function sameUnit(a, b) {
    if (!a || !b) return false; a = a.toUpperCase(); b = b.toUpperCase();
    return a === b || UNIT_SYNONYMS.some(g => g.has(a) && g.has(b));
  }
  const val = f => (f && typeof f === 'object' ? f.value : f);

  function evaluate(order, master, settings, context) {
    const s = Object.assign({ price_tolerance_pct: '0', margin_floor_pct: '15', qty_max: '100000' }, settings || {});
    const ctx = context || {};
    const findings = [];
    function addF(code, severity, kind, msg, line, amount, detail) {
      const det = {};
      for (const [k, v] of Object.entries(detail || {})) det[k] = typeof v === 'bigint' ? str(v) : v;
      findings.push({ code, severity, kind, line: line ?? null, message: msg,
        amount: amount === undefined || amount === null ? null : str(amount), detail: det,
        overridable: severity !== 'info' && !NON_OVERRIDABLE.has(code), category: CATEGORY[code] || 'source_discrepancy' });
    }
    const hdr = order.header || {};
    const cur = val(hdr.currency);
    const custCode = order.customer_code;
    const customer = custCode ? (master.customers || {})[custCode] : null;
    const products = master.products || {}, prices = master.prices || {};
    const fx = {}; for (const [k, v] of Object.entries(master.fx || {})) fx[k] = D(v);
    const tolMoney = div(10n ** (SCALE - BigInt(minor(cur))), D('2'));

    if (ctx.duplicate_of) addF('duplicate_document', 'critical', 'confirmed', 'Same file was already imported', null, null, { duplicate_of: ctx.duplicate_of });
    if (ctx.amendment_of) addF('amended_po', 'warning', 'possible', 'PO number already imported for this customer — treat as amendment and review changes', null, null, { amendment_of: ctx.amendment_of });
    if (ctx.business_duplicate_of) addF('possible_duplicate_po', 'critical', 'possible', 'Another document has the same customer, PO number and totals', null, null, { duplicate_of: ctx.business_duplicate_of });
    if ((order.unreadable_pages || []).length) addF('unreadable_pages', 'critical', 'possible', 'Some pages could not be read; enter their lines manually', null, null, { pages: order.unreadable_pages });
    if (!val(hdr.po_number)) addF('missing_po_number', 'critical', 'possible', 'PO number not found in the document');
    if (!cur) addF('missing_currency', 'critical', 'possible', "Currency not stated in the document — confirm it; it is never assumed");
    if (!custCode) addF('unknown_customer', 'critical', 'possible', 'Customer not identified');
    if (!val(hdr.po_date)) addF('missing_po_date', 'warning', 'possible', 'PO date missing or ambiguous');
    for (const [key, f] of Object.entries(hdr)) {
      if (f && typeof f === 'object' && ['uncertain', 'ambiguous', 'suggested'].includes(f.status) && !f.confirmed) {
        const crit = ['po_number', 'currency', 'po_date'].includes(key);
        addF('unconfirmed_field', crit ? 'critical' : 'warning', 'possible', `Header field '${key}' needs confirmation (${f.status})`, null, null, { field: key });
      }
    }
    if (customer && cur && customer.currency && customer.currency !== cur)
      addF('currency_mismatch', 'critical', 'confirmed', "PO currency differs from the customer's contract currency", null, null, { po_currency: cur, contract_currency: customer.currency });

    const lines = order.lines || [];
    if (!lines.length) addF('no_lines', 'critical', 'possible', 'No order lines were extracted');
    const computed = [], lineExp = {};
    let sumPrinted = ZERO, sumCalc = ZERO, lineArith = ZERO, totalCost = ZERO, costComplete = true;

    for (const ln of lines) {
      const key = ln.key;
      const qty = D(val(ln.quantity)), price = D(val(ln.unit_price));
      const disc = D(val(ln.discount_pct)) ?? ZERO;
      const printed = D(val(ln.line_total));
      const unit = val(ln.unit);
      const m = ln.match || {}; const sku = m.sku;
      const exp = [];
      for (const fname of ['quantity', 'unit_price', 'line_total', 'sku', 'unit', 'discount_pct']) {
        const f = ln[fname];
        if (f && typeof f === 'object' && ['uncertain', 'ambiguous'].includes(f.status) && !f.confirmed)
          addF('unconfirmed_field', 'critical', 'possible', `Line field '${fname}' read with low confidence — confirm against source`, key, null, { field: fname });
      }
      if (m.status === 'unknown' || (!sku && m.status !== 'needs_confirmation'))
        addF('unknown_product', 'critical', 'possible', 'Product not found in catalog or customer aliases', key);
      else if (m.status === 'needs_confirmation')
        addF('unconfirmed_match', 'critical', 'possible', 'Product match is a suggestion — a person must confirm it', key, null, { suggestions: (m.suggestions || []).map(x => x.sku) });
      if (qty === null || qty <= 0n) addF('invalid_quantity', 'critical', 'confirmed', 'Quantity missing, zero or negative', key);
      else if (qty > D(s.qty_max)) addF('quantity_outlier', 'warning', 'possible', 'Quantity above configured maximum', key, null, { qty });
      if (disc < ZERO || disc > D('100') || (price !== null && price < ZERO))
        addF('invalid_discount','critical','confirmed','Invalid price or discount',key);
      if (price === null || printed === null) addF('unparsed_amount', 'critical', 'possible', 'Unit price or line total missing or unreadable', key);
      const prod = sku ? products[sku] : null;
      if (prod && unit && !sameUnit(unit, prod.unit))
        addF('unit_mismatch', 'critical', 'confirmed', 'Order unit differs from catalog unit — quantity meaning is unclear', key, null, { po_unit: unit, catalog_unit: prod.unit });
      else if (prod && !unit) addF('missing_unit', 'critical', 'possible', 'Unit not stated on the line', key);
      if (prod && qty !== null && qty % ONE !== 0n && ['EA', 'BOX', 'PK', 'PC', 'DRM', 'RL', 'SET', 'CTN'].includes((prod.unit || '').toUpperCase()))
        addF('fractional_quantity', 'warning', 'possible', 'Fractional quantity for a countable unit', key, null, { qty });
      let calc = null;
      if (qty !== null && price !== null) {
        const gross = mul(qty, price);
        calc = q(sub(gross, div(mul(gross, disc), D('100'))), cur);
        if (printed !== null) {
          const diff = sub(printed, calc);
          if (abs(diff) > tolMoney) {
            addF('line_arithmetic', 'critical', 'confirmed', 'Line total does not equal quantity x price - discount', key, abs(diff), { printed, calculated: calc });
            exp.push(abs(diff)); lineArith = add(lineArith, diff);
          }
        }
      }
      const net = calc !== null ? calc : printed;
      if (net !== null) sumPrinted = add(sumPrinted, printed ?? net);
      if (net !== null) sumCalc = add(sumCalc, net);
      const agreed = custCode && sku ? prices[`${custCode}|${sku}`] : null;
      if (agreed && price !== null && qty !== null) {
        const ap = D(agreed.price);
        if (agreed.currency && cur && agreed.currency !== cur)
          addF('price_currency_mismatch', 'critical', 'confirmed', 'Agreed price is in another currency', key, null, { agreed_currency: agreed.currency, po_currency: cur });
        else {
          const tol = div(mul(ap, D(s.price_tolerance_pct)), D('100'));
          const eff = sub(price, div(mul(price, disc), D('100')));
          if (eff < sub(ap, tol)) {
            const gap = q(mul(sub(ap, eff), qty), cur);
            addF('price_below_agreement', 'critical', 'confirmed', 'Net unit price (after discount) is below the agreed customer price', key, gap, { po_price: price, discount_pct: disc, net_unit_price: eff, agreed_price: ap });
            exp.push(gap);
          } else if (eff > add(ap, tol))
            addF('price_above_agreement', 'warning', 'confirmed', 'PO unit price is above the agreed price — confirm with the customer before invoicing', key, null, { po_price: price, agreed_price: ap });
        }
      } else if (sku && custCode && !agreed)
        addF('no_agreed_price', 'warning', 'possible', 'No agreed price on file for this customer and product', key);
      let costCur = null, margin = null, marginPct = null;
      if (prod && prod.cost !== null && prod.cost !== undefined && prod.cost !== '' && net !== null && qty !== null) {
        const cc = prod.cost_currency || 'USD';
        if (cur && fx[cc] !== undefined && fx[cur] !== undefined) {
          const unitCost = mul(div(D(prod.cost), fx[cc]), fx[cur]);
          costCur = q(mul(unitCost, qty), cur);
        } else if (cur) addF('missing_fx', 'warning', 'possible', 'No declared exchange rate to compare cost and price', key);
      }
      if (costCur === null) {
        if (prod && net !== null) {
          costCostIncomplete();
          if (!(prod.cost !== null && prod.cost !== undefined && prod.cost !== ''))
            addF('missing_cost', 'warning', 'possible', 'No cost basis for this product — margin not computed', key);
        }
      } else {
        totalCost = add(totalCost, costCur);
        margin = sub(net, costCur);
        marginPct = net !== 0n ? quantize(div(mul(margin, D('100')), net), 2) : null;
        if (margin < 0n) { addF('negative_margin', 'critical', 'confirmed', 'Line sells below cost', key, abs(margin), { margin, margin_pct: marginPct }); exp.push(abs(margin)); }
        else if (marginPct !== null && marginPct < D(s.margin_floor_pct))
          addF('low_margin', 'warning', 'possible', 'Margin below configured floor', key, null, { margin_pct: marginPct, floor_pct: D(s.margin_floor_pct) });
      }
      if (exp.length) lineExp[key] = exp.reduce((a, b) => (a > b ? a : b));
      computed.push({ key, net: str(net), cost: str(costCur), margin: str(margin), margin_pct: str(marginPct) });
    }
    function costCostIncomplete() { costComplete = false; }

    const tot = order.totals || {};
    if (String(order.method || '').includes('ocr')) {
      for (const key of ['subtotal','tax']) {
        if (D(val(tot[key])) === null) addF('unconfirmed_field','critical','possible','Check missing scanned amount against the original',null,null,{field:key});
      }
    }
    for (const [key, f] of Object.entries(tot)) {
      if (f && ['uncertain','ambiguous','suggested'].includes(f.status) && !f.confirmed)
        addF('unconfirmed_field', 'critical', 'possible', 'Check total against source', null, null, {field:key});
    }
    const pSub = D(val(tot.subtotal)), pTax = D(val(tot.tax)), pTaxPct = D(val(tot.tax_pct));
    const pFreight = D(val(tot.freight)) ?? ZERO, pHdisc = D(val(tot.header_discount)) ?? ZERO;
    const pGrand = D(val(tot.grand_total));
    if (pFreight < 0n) addF('negative_freight', 'critical', 'confirmed', 'Freight is negative');
    let residual = ZERO;
    if (pSub !== null && lines.length && abs(sub(pSub, sumPrinted)) > tolMoney)
      addF('subtotal_mismatch', 'critical', 'confirmed', 'Subtotal does not equal the sum of line totals', null, null,
        { printed: pSub, calculated: sumPrinted, explained_by_lines: lineArith !== 0n && abs(sub(sub(sumPrinted, pSub), lineArith)) <= tolMoney });
    const base = pSub !== null ? pSub : sumPrinted;
    let rate = pTaxPct;
    if (rate === null && customer && customer.tax_rate !== null && customer.tax_rate !== undefined && customer.tax_rate !== '') rate = D(customer.tax_rate);
    if (customer && pTaxPct !== null && customer.tax_rate !== null && customer.tax_rate !== undefined && customer.tax_rate !== '' && D(customer.tax_rate) !== pTaxPct)
      addF('tax_rate_differs', 'warning', 'possible', "Tax rate on PO differs from the customer's profile", null, null, { po_rate: pTaxPct, profile_rate: D(customer.tax_rate) });
    const calcTax = rate !== null ? q(div(mul(base, rate), D('100')), cur) : null;
    if (pTax !== null && calcTax !== null && abs(sub(pTax, calcTax)) > tolMoney)
      addF('tax_arithmetic', 'critical', 'confirmed', 'Tax amount does not match the tax rate', null, abs(sub(pTax, calcTax)), { printed: pTax, calculated: calcTax });
    const taxUsed = pTax !== null ? pTax : (calcTax ?? ZERO);
    const calcGrand = sub(add(add(base, taxUsed), pFreight), pHdisc);
    if (pGrand !== null) {
      if (abs(sub(pGrand, calcGrand)) > tolMoney)
        addF('grand_total_mismatch', 'critical', 'confirmed', 'Grand total does not equal subtotal + tax + freight - discount', null, abs(sub(pGrand, calcGrand)), { printed: pGrand, calculated: calcGrand });
      if (rate !== null && lines.length) {
        const trueTax = q(div(mul(sumCalc, rate), D('100')), cur);
        const trueGrand = sub(add(add(sumCalc, trueTax), pFreight), pHdisc);
        const extra = sub(abs(sub(pGrand, trueGrand)), abs(lineArith));
        if (extra > tolMoney) residual = extra;
      }
    } else {
      const flat = String(order.method || '').startsWith('csv');
      addF('missing_grand_total', flat ? 'warning' : 'critical', 'possible', 'Grand total not found on document' + (flat ? '' : ' — check that no page is missing'));
    }
    let marginTotal = null;
    if (lines.length && costComplete && totalCost !== 0n) marginTotal = sub(sumCalc, totalCost);
    const exposure = Object.values(lineExp).reduce(add, ZERO) + residual;
    return {
      findings, computed,
      summary: {
        critical: findings.filter(f => f.severity === 'critical').length,
        warning: findings.filter(f => f.severity === 'warning').length,
        confirmed_exposure: str(q(exposure, cur)), lines_with_exposure: Object.keys(lineExp).length,
        net_lines: str(sumCalc), cost_lines: costComplete ? str(totalCost) : null, margin_lines: str(marginTotal),
        margin_complete: costComplete, calculated_grand_total: str(calcGrand), currency: cur,
      },
    };
  }

  function blocking(findings, overrides) {
    const ov = new Set((overrides || []).map(o => `${o.code}|${o.line ?? ''}`));
    return findings.filter(f => f.severity === 'critical' && !(f.overridable && ov.has(`${f.code}|${f.line ?? ''}`)));
  }

  // ---------------- matching (port of woi/matching.py)
  function fold(s) {
    s = (s || '').normalize('NFKC').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
    s = s.toLowerCase().replace(/[^\p{L}\p{N}_%]+/gu, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  // difflib.SequenceMatcher.ratio() without junk heuristics (inputs < 200 chars)
  function ratio(a, b) {
    if (!a.length && !b.length) return 1;
    const b2j = new Map(); [...b].forEach((c, j) => { if (!b2j.has(c)) b2j.set(c, []); b2j.get(c).push(j); });
    function longest(alo, ahi, blo, bhi) {
      let bi = alo, bj = blo, bs = 0; let j2len = new Map();
      for (let i = alo; i < ahi; i++) {
        const nj = new Map();
        for (const j of b2j.get(a[i]) || []) {
          if (j < blo) continue; if (j >= bhi) break;
          const k = (j2len.get(j - 1) || 0) + 1; nj.set(j, k);
          if (k > bs) { bi = i - k + 1; bj = j - k + 1; bs = k; }
        }
        j2len = nj;
      }
      return [bi, bj, bs];
    }
    let matches = 0; const stack = [[0, a.length, 0, b.length]];
    while (stack.length) {
      const [alo, ahi, blo, bhi] = stack.pop();
      const [i, j, k] = longest(alo, ahi, blo, bhi);
      if (k) { matches += k; if (alo < i && blo < j) stack.push([alo, i, blo, j]); if (i + k < ahi && j + k < bhi) stack.push([i + k, ahi, j + k, bhi]); }
    }
    return 2 * matches / (a.length + b.length);
  }
  const tokens = s => new Set(fold(s).split(' ').filter(t => t.length > 1));
  function similarity(a, b) {
    const fa = fold(a), fb = fold(b); if (!fa || !fb) return 0;
    const seq = ratio(fa, fb); const ta = tokens(a), tb = tokens(b);
    const inter = [...ta].filter(t => tb.has(t)).length; const uni = new Set([...ta, ...tb]).size;
    const jac = ta.size && tb.size ? inter / uni : 0; const cover = ta.size ? inter / ta.size : 0;
    return Math.round((0.4 * seq + 0.3 * jac + 0.3 * cover) * 10000) / 10000;
  }
  const normCode = s => fold(s || '').replace(/ /g, '').replace(/[^0-9a-z]/g, '');
  function matchLine(skuRaw, description, customerCode, products, aliases) {
    const ca = (aliases || {})[customerCode || ''] || {};
    if (skuRaw) {
      if (products[skuRaw]) return { sku: skuRaw, method: 'exact', status: 'confirmed', suggestions: [] };
      if (ca[skuRaw] && products[ca[skuRaw]]) return { sku: ca[skuRaw], method: 'alias', status: 'confirmed', suggestions: [] };
      const nc = normCode(skuRaw);
      for (const sku of Object.keys(products)) if (nc && normCode(sku) === nc)
        return { sku: null, method: 'fuzzy', status: 'needs_confirmation', suggestions: [{ sku, score: 0.99, description: products[sku].description, reason: 'code differs only in punctuation' }] };
    }
    const scored = [];
    for (const [sku, p] of Object.entries(products)) {
      const sd = description ? similarity(description, p.description) : 0;
      const sc = skuRaw ? ratio(normCode(skuRaw), normCode(sku)) : 0;
      const score = Math.max(sd, sc * 0.9);
      if (score >= 0.45) scored.push({ sku, score: Math.round(score * 1000) / 1000, description: p.description });
    }
    scored.sort((x, y) => y.score - x.score);
    if (scored.length) return { sku: null, method: 'fuzzy', status: 'needs_confirmation', suggestions: scored.slice(0, 3) };
    return { sku: null, method: 'none', status: 'unknown', suggestions: [] };
  }

  const api = { evaluate, blocking, matchLine, similarity, fold, dec, str, quantize };
  root.WOIEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
