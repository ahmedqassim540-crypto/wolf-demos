/*! WOLF Fleet Pro 1.1.0 (public demo build) — (c) WOLF Solutions. Demo build: product-only modules removed. */
var WFP = window.WFP = window.WFP || {}; WFP.BUILD = {"version":"1.1.0","demo":true,"demoVehicleCap":30,"buyUrl":"../buy/fleet-pro/","builtAt":"2026-12-23T16:27:21.135Z"};

/* ---- engine/core.js ---- */
/* WOLF Fleet Pro — core engine: namespace, money (integer minor units), dates, ids.
 * (c) WOLF Solutions. Shared by the product and the public demo.
 * All money is stored as integer minor units (e.g. cents) to avoid floating point drift.
 */
(function (root) {
  'use strict';
  var WFP = root.WFP = root.WFP || {};

  // ---------- currencies ----------
  // decimals per ISO 4217 for the currencies offered in settings.
  var CURRENCY_DECIMALS = {
    USD: 2, EUR: 2, GBP: 2, SAR: 2, AED: 2, QAR: 2, OMR: 3, KWD: 3, BHD: 3, JOD: 3,
    EGP: 2, TRY: 2, INR: 2, PKR: 2, KES: 2, ETB: 2, SOS: 2, ZAR: 2, NGN: 2, CAD: 2,
    AUD: 2, JPY: 0, CNY: 2, MAD: 2
  };
  function decimalsOf(cur) {
    var d = CURRENCY_DECIMALS[String(cur || '').toUpperCase()];
    return d === undefined ? 2 : d;
  }

  /** Parse a decimal string/number to integer minor units without float math.
   *  Returns null for empty/invalid input. Accepts "1,234.50", "-12.3", "١٢٣٫٤". */
  function parseMoney(input, currency) {
    if (input === null || input === undefined) return null;
    if (typeof input === 'number') {
      if (!isFinite(input)) return null;
      input = input.toFixed(Math.min(10, decimalsOf(currency) + 4));
    }
    var s = String(input).trim();
    if (!s) return null;
    s = normalizeDigits(s).replace(/\u066C/g, ',').replace('\u066B', '.');
    if (!/^[-+]?(?:(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(s)) return null;
    s = s.replace(/[\s,]/g, '');
    if (!/^[-+]?\d*(\.\d*)?$/.test(s) || s === '.' || s === '-' || s === '+') return null;
    var neg = s[0] === '-';
    s = s.replace(/^[-+]/, '');
    var parts = s.split('.');
    var ip = parts[0] || '0';
    var fp = parts[1] || '';
    var dec = decimalsOf(currency);
    // round half away from zero on the first dropped digit
    var keep = (fp + '0'.repeat(dec + 1)).slice(0, dec + 1);
    var mainStr = ip + keep.slice(0, dec);
    var roundDigit = +keep[dec];
    if (mainStr.length > 15) return null; // beyond safe integer precision
    var v = parseInt(mainStr, 10) || 0;
    if (roundDigit >= 5) v += 1;
    return neg ? -v : v;
  }

  function toMajorString(minor, currency) {
    if (minor === null || minor === undefined || !isFinite(minor)) return '';
    var dec = decimalsOf(currency);
    var neg = minor < 0;
    var a = Math.abs(Math.round(minor));
    var s = String(a);
    if (dec > 0) {
      while (s.length <= dec) s = '0' + s;
      s = s.slice(0, s.length - dec) + '.' + s.slice(s.length - dec);
    }
    return (neg ? '-' : '') + s;
  }

  /** Multiply minor units by a decimal factor (e.g. qty 2.5) with half-away-from-zero rounding. */
  // Use the decimal representation, including exponents, and round exactly once.
  function scaled(minor, factors, divisors) {
    if (!Number.isSafeInteger(minor)) throw new RangeError('Invalid minor units');
    var n = BigInt(minor), d = 1n;
    function apply(v, inverse) {
      if (!Number.isFinite(v)) throw new RangeError('Invalid factor');
      var pair = String(v).toLowerCase().split('e'), digits = pair[0].split('.');
      var exp = Number(pair[1] || 0) - (digits[1] || '').length;
      var num = BigInt(digits.join('')) * 10n ** BigInt(Math.max(0, exp));
      var den = 10n ** BigInt(Math.max(0, -exp));
      n *= inverse ? den : num;
      d *= inverse ? num : den;
    }
    factors.forEach(function (v) { apply(v, false); });
    divisors.forEach(function (v) { apply(v, true); });
    if (d < 0n) { n = -n; d = -d; }
    var result = Number((n < 0n ? -1n : 1n) * (((n < 0n ? -n : n) + d / 2n) / d));
    if (!Number.isSafeInteger(result)) throw new RangeError('Money overflow');
    return result;
  }
  function mulMoney(minor, factor) {
    return scaled(minor, [factor], []);
  }
  /** Divide with rounding; returns null when divisor is 0. */
  function divMoney(minor, divisor) {
    if (!divisor) return null;
    return scaled(minor, [], [divisor]);
  }
  /** Convert between currencies using user-declared rates {code: unitsOfBasePerOne}. */
  // rates are declared by the user as: 1 unit of CODE = rate units of BASE. Base itself is 1.
  // Returns null when a needed rate is missing (caller must warn, never guess).
  function convert(minor, from, to, rates, base) {
    from = String(from || '').toUpperCase(); to = String(to || '').toUpperCase();
    base = String(base || to).toUpperCase();
    if (minor === null || minor === undefined) return null;
    if (from === to) return minor;
    var rf = from === base ? 1 : (rates && +rates[from]);
    var rt = to === base ? 1 : (rates && +rates[to]);
    if (!rf || !rt || !isFinite(rf) || !isFinite(rt) || rf <= 0 || rt <= 0) return null;
    return scaled(minor, [rf, Math.pow(10, decimalsOf(to))], [rt, Math.pow(10, decimalsOf(from))]);
  }

  function formatMoney(minor, currency, locale) {
    if (minor === null || minor === undefined) return '—';
    var dec = decimalsOf(currency);
    var major = minor / Math.pow(10, dec);
    try {
      return new Intl.NumberFormat(locale || 'en', {
        style: 'currency', currency: currency,
        minimumFractionDigits: dec, maximumFractionDigits: dec
      }).format(major);
    } catch (e) {
      return toMajorString(minor, currency) + ' ' + currency;
    }
  }

  // ---------- digits ----------
  function normalizeDigits(s) {
    return String(s).replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); });
  }
  /** Parse a plain decimal number (distance, litres, hours). null if invalid. */
  function parseNum(input) {
    if (input === null || input === undefined) return null;
    if (typeof input === 'number') return isFinite(input) ? input : null;
    var s = normalizeDigits(String(input).trim()).replace(/[\s,\u066C]/g, '').replace('\u066B', '.');
    if (!s || !/^[-+]?\d*(\.\d+)?$/.test(s) || s === '-' || s === '+') return null;
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function round(n, dp) { var f = Math.pow(10, dp || 0); return Math.round(n * f) / f; }

  // ---------- dates (ISO yyyy-mm-dd, timezone-free) ----------
  function isISODate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }
  function dayNum(s) { // days since epoch, UTC, from ISO date
    var p = s.split('-').map(Number);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
  }
  function fromDayNum(n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function addDays(s, n) { return fromDayNum(dayNum(s) + n); }
  function diffDays(a, b) { return dayNum(b) - dayNum(a); }
  function addMonths(s, n) {
    var p = s.split('-').map(Number);
    var y = p[0], m = p[1] - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return y + '-' + pad(m + 1) + '-' + pad(Math.min(p[2], last));
  }
  function todayISO(now) {
    var d = now ? new Date(now) : new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function monthKey(s) { return s.slice(0, 7); }
  function monthsBetween(from, to) { // list of yyyy-mm keys inclusive
    var out = [], cur = from.slice(0, 7) + '-01', end = to.slice(0, 7);
    var guard = 0;
    while (cur.slice(0, 7) <= end && guard++ < 1200) { out.push(cur.slice(0, 7)); cur = addMonths(cur, 1); }
    return out;
  }
  function formatDate(s, locale, style) {
    if (!isISODate(s)) return s || '—';
    var p = s.split('-').map(Number);
    try {
      return new Intl.DateTimeFormat(locale || 'en', { year: 'numeric', month: style === 'long' ? 'long' : 'short', day: 'numeric', timeZone: 'UTC' })
        .format(new Date(Date.UTC(p[0], p[1] - 1, p[2])));
    } catch (e) { return s; }
  }

  // ---------- ids ----------
  var idCounter = 0;
  function uid(prefix) {
    var rnd = '';
    try {
      var a = new Uint8Array(6);
      (root.crypto || require('crypto').webcrypto).getRandomValues(a);
      for (var i = 0; i < a.length; i++) rnd += ('0' + a[i].toString(16)).slice(-2);
    } catch (e) { rnd = Math.random().toString(16).slice(2, 14); }
    idCounter = (idCounter + 1) % 1679616;
    return (prefix || 'id') + '_' + Date.now().toString(36) + idCounter.toString(36) + rnd;
  }

  // ---------- html escaping ----------
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  WFP.core = {
    CURRENCY_DECIMALS: CURRENCY_DECIMALS, decimalsOf: decimalsOf, parseMoney: parseMoney,
    toMajorString: toMajorString, proportion: function (minor, part, whole) { return scaled(minor,[part],[whole]); }, mulMoney: mulMoney, divMoney: divMoney, convert: convert,
    formatMoney: formatMoney, normalizeDigits: normalizeDigits, parseNum: parseNum, round: round,
    isISODate: isISODate, dayNum: dayNum, fromDayNum: fromDayNum, addDays: addDays, diffDays: diffDays,
    addMonths: addMonths, todayISO: todayISO, monthKey: monthKey, monthsBetween: monthsBetween,
    formatDate: formatDate, uid: uid, esc: esc
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = WFP;
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- engine/fleet.js ---- */
/* WOLF Fleet Pro — fleet rules: odometer, preventive maintenance, downtime, parts stock,
 * fuel consumption, renewals, work-order costing, record validation. Pure functions. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core;

  // ---------------- odometer ----------------
  /** Collect odometer readings for a vehicle from all record types, sorted by date then value. */
  function odometerReadings(db, vehicleId) {
    var out = [];
    (db.odometer || []).forEach(function (r) { if (r.vehicleId === vehicleId) out.push({ date: r.date, value: +r.value, src: 'odometer', id: r.id }); });
    (db.fuel || []).forEach(function (r) { if (r.vehicleId === vehicleId && r.odometer !== null && r.odometer !== undefined && r.odometer !== '') out.push({ date: r.date, value: +r.odometer, src: 'fuel', id: r.id }); });
    (db.workOrders || []).forEach(function (r) { if (r.vehicleId === vehicleId && r.status === 'completed' && r.odometer != null && r.odometer !== "") out.push({ date: r.completedDate || r.openedDate, value: +r.odometer, src: 'workOrders', id: r.id }); });
    (db.inspections || []).forEach(function (r) { if (r.vehicleId === vehicleId && r.odometer != null && r.odometer !== "") out.push({ date: r.date, value: +r.odometer, src: 'inspections', id: r.id }); });
    var v = (db.vehicles || []).filter(function (x) { return x.id === vehicleId; })[0];
    if (v && v.initialOdometer !== undefined && v.initialOdometer !== null && v.initialOdometer !== '' && v.inServiceDate) {
      out.push({ date: v.inServiceDate, value: +v.initialOdometer, src: 'vehicles', id: v.id });
    }
    out = out.filter(function (r) { return C.isISODate(r.date) && isFinite(r.value); });
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.value - b.value; });
    return out;
  }
  function currentOdometer(db, vehicleId) {
    var r = odometerReadings(db, vehicleId);
    return r.length ? r[r.length - 1].value : null;
  }
  /** Validate a new reading: it may not be lower than an earlier reading or higher than a later one. */
  function checkOdometer(db, vehicleId, date, value, ignoreId) {
    var rs = odometerReadings(db, vehicleId).filter(function (r) { return r.id !== ignoreId; });
    var before = null, after = null;
    rs.forEach(function (r) {
      if (r.date <= date && (before === null || r.value > before.value)) before = r;
      if (r.date > date && (after === null || r.value < after.value)) after = r;
    });
    if (before && value < before.value) return { ok: false, code: 'odo_lower', ref: before };
    if (after && value > after.value) return { ok: false, code: 'odo_higher', ref: after };
    return { ok: true };
  }
  /** Distance travelled in [from, to]: reading at/before `to` minus reading at/before `from`
   *  (falls back to first reading inside the period). Returns {distance, complete, readings}. */
  function distanceInPeriod(db, vehicleId, from, to) {
    var rs = odometerReadings(db, vehicleId);
    var start = null, end = null, used = [];
    rs.forEach(function (r) {
      if (r.date <= from) start = r;
      if (r.date <= to) end = r;
    });
    var complete = !!start;
    if (!start) { // first reading inside the period
      for (var i = 0; i < rs.length; i++) if (rs[i].date >= from && rs[i].date <= to) { start = rs[i]; break; }
    }
    if (!start || !end || end.date < from) return { distance: 0, complete: false, readings: [] };
    used = [start, end];
    var d = end.value - start.value;
    return { distance: d > 0 ? d : 0, complete: complete, readings: used };
  }

  // ---------------- preventive maintenance ----------------
  /** Compute due status of a schedule.
   *  schedule: {intervalDays, intervalDistance, lastDate, lastOdometer, soonDays, soonDistance}
   *  Rules (documented in docs/BUSINESS_RULES.md):
   *   - next due date = lastDate + intervalDays; next due odometer = lastOdometer + intervalDistance
   *   - 'overdue' when today > due date OR odometer > due odometer
   *   - 'due' when today == due date OR odometer == due odometer (boundary is due, not overdue)
   *   - 'soon' when within soonDays / soonDistance before the due point
   *   - whichever trigger comes first wins. */
  function scheduleStatus(schedule, today, odometer) {
    var res = { status: 'ok', dueDate: null, dueOdometer: null, daysLeft: null, distanceLeft: null, trigger: null, incomplete: false };
    var hasTime = +schedule.intervalDays > 0 && C.isISODate(schedule.lastDate);
    var hasDist = +schedule.intervalDistance > 0 && schedule.lastOdometer !== null && schedule.lastOdometer !== undefined && schedule.lastOdometer !== '' && isFinite(+schedule.lastOdometer);
    if (!hasTime && !hasDist) { res.status = 'unknown'; res.incomplete = true; return res; }
    var rank = { ok: 0, soon: 1, due: 2, overdue: 3 };
    var tStatus = 'ok', dStatus = 'ok';
    if (hasTime) {
      res.dueDate = C.addDays(schedule.lastDate, +schedule.intervalDays);
      res.daysLeft = C.diffDays(today, res.dueDate);
      if (res.daysLeft < 0) tStatus = 'overdue';
      else if (res.daysLeft === 0) tStatus = 'due';
      else if (res.daysLeft <= (+schedule.soonDays || 0)) tStatus = 'soon';
    }
    if (hasDist) {
      res.dueOdometer = +schedule.lastOdometer + +schedule.intervalDistance;
      if (odometer === null || odometer === undefined || !isFinite(odometer)) { res.incomplete = true; }
      else {
        res.distanceLeft = res.dueOdometer - odometer;
        if (res.distanceLeft < 0) dStatus = 'overdue';
        else if (res.distanceLeft === 0) dStatus = 'due';
        else if (res.distanceLeft <= (+schedule.soonDistance || 0)) dStatus = 'soon';
      }
    }
    if (rank[tStatus] >= rank[dStatus]) { res.status = tStatus; res.trigger = hasTime && tStatus !== 'ok' ? 'time' : (dStatus !== 'ok' ? 'distance' : null); }
    else { res.status = dStatus; res.trigger = 'distance'; }
    return res;
  }
  /** After service: recurring schedules restart from the completion date/odometer. */
  function completeSchedule(schedule, date, odometer) {
    var s = Object.assign({}, schedule);
    s.lastDate = date;
    if (odometer !== null && odometer !== undefined && odometer !== '' && isFinite(+odometer)) s.lastOdometer = +odometer;
    if (s.recurring === false) s.active = false;
    return s;
  }
  function maintenanceDue(db, today) {
    var out = [];
    (db.schedules || []).forEach(function (s) {
      if (s.active === false) return;
      var v = findById(db.vehicles, s.vehicleId);
      if (!v || v.status === 'disposed') return;
      var st = scheduleStatus(s, today, currentOdometer(db, s.vehicleId));
      out.push({ schedule: s, vehicle: v, status: st });
    });
    var rank = { overdue: 0, due: 1, soon: 2, unknown: 3, ok: 4 };
    out.sort(function (a, b) { return rank[a.status.status] - rank[b.status.status] || ((a.status.daysLeft === null ? 1e9 : a.status.daysLeft) - (b.status.daysLeft === null ? 1e9 : b.status.daysLeft)); });
    return out;
  }

  // ---------------- downtime ----------------
  /** Merge overlapping/adjacent intervals so the same day is never counted twice.
   *  Intervals are inclusive day ranges {start, end}; open intervals end at `today`. */
  function mergeIntervals(list, today) {
    var iv = list.filter(function (x) { return C.isISODate(x.start); }).map(function (x) {
      var end = C.isISODate(x.end) ? x.end : today;
      return { s: C.dayNum(x.start), e: Math.max(C.dayNum(x.start), C.dayNum(end)), refs: [x.ref] };
    }).sort(function (a, b) { return a.s - b.s; });
    var out = [];
    iv.forEach(function (x) {
      var last = out[out.length - 1];
      if (last && x.s <= last.e + 1) { last.e = Math.max(last.e, x.e); last.refs = last.refs.concat(x.refs); }
      else out.push({ s: x.s, e: x.e, refs: x.refs.slice() });
    });
    return out.map(function (x) { return { start: C.fromDayNum(x.s), end: C.fromDayNum(x.e), days: x.e - x.s + 1, refs: x.refs }; });
  }
  function downtimeDays(db, vehicleId, from, to, today) {
    var raw = (db.workOrders || []).filter(function (w) { return w.vehicleId === vehicleId && w.status !== 'cancelled' && C.isISODate(w.downStart); })
      .map(function (w) { return { start: w.downStart, end: w.downEnd, ref: w.id }; });
    var merged = mergeIntervals(raw, today || to);
    var f = C.dayNum(from), t = C.dayNum(to), days = 0, refs = [];
    merged.forEach(function (m) {
      var s = Math.max(f, C.dayNum(m.start)), e = Math.min(t, C.dayNum(m.end));
      if (e >= s) { days += e - s + 1; refs = refs.concat(m.refs); }
    });
    return { days: days, intervals: merged, refs: refs, rawCount: raw.length };
  }

  // ---------------- parts stock (moving weighted average cost) ----------------
  /** Replay movements for one part in date order. Returns {onHand, avgCost, value, ledger, errors}.
   *  movement: {type: receive|issue|adjust|return, qty (>0), unitCost (minor, receive only), date} */
  function stockLedger(movements) {
    var ms = movements.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0); });
    var onHand = 0, value = 0, ledger = [], errors = [], issues = new Map();
    ms.forEach(function (m) {
      var q = +m.qty;
      if (!(q > 0)) { errors.push({ id: m.id, code: 'qty_positive' }); return; }
      var avg = onHand > 0 ? value / onHand : 0;
      var cost = 0;
      if (m.type === 'receive') { cost = C.mulMoney(+m.unitCost || 0, q); onHand = round6(onHand + q); value += cost; }
      else if (m.type === 'return') {
        if (m.issueId) {
          var issue = issues.get(m.issueId);
          if (!issue || issue.ref !== m.ref || issue.qty !== q) {
            errors.push({ id: m.id, code: 'invalid_return' }); return;
          }
          cost = issue.cost;
          issues.delete(m.issueId);
        } else {
          // Historical records did not identify the original issue.
          cost = C.mulMoney(m.unitCost == null ? Math.round(avg) : +m.unitCost, q);
        }
        onHand = round6(onHand + q); value += cost;
      }
      else if (m.type === 'issue' || (m.type === 'adjust' && m.direction === 'out')) {
        if (q > onHand + 1e-9) { errors.push({ id: m.id, code: 'insufficient_stock', onHand: onHand }); return; }
        cost = onHand - q < 1e-9 ? value : (onHand ? C.proportion(value,q,onHand) : 0);
        if (m.type === 'issue') issues.set(m.id, {qty:q, cost:cost, ref:m.ref});
        onHand = round6(onHand - q); value -= cost;
        if (onHand === 0) value = 0;
      } else if (m.type === 'adjust') { cost = (onHand ? C.proportion(value,q,onHand) : 0); onHand = round6(onHand + q); value += cost; }
      ledger.push({ id: m.id, date: m.date, type: m.type, qty: q, cost: cost, onHand: onHand, value: value, ref: m.ref || null });
    });
    return { onHand: onHand, avgCost: onHand > 0 ? Math.round(value / onHand) : 0, value: value, ledger: ledger, errors: errors };
  }
  function round6(n) { return Math.round(n * 1e6) / 1e6; }
  /** Can `qty` be issued on `date` without making stock negative at any later point? */
  function canIssue(movements, qty, date) {
    var test = movements.concat([{ id: '__test', type: 'issue', qty: qty, date: date, seq: 1e12 }]);
    var r = stockLedger(test);
    return r.errors.length === 0 ? { ok: true } : { ok: false, onHand: stockLedger(movements).onHand, errors: r.errors };
  }
  function returned(db, issue) {
    var records = db.stockMoves.filter(function (m) { return m.ref === issue.ref && m.partId === issue.partId && +m.qty === +issue.qty; });
    if (records.some(function (m) { return m.type === 'return' && m.issueId === issue.id; })) return true;
    var old = records.filter(function (m) { return m.type === 'return' && !m.issueId; }).length;
    if (!old) return false;
    var unlinked = records.filter(function (m) {
      return m.type === 'issue' && !records.some(function (r) { return r.type === 'return' && r.issueId === m.id; });
    });
    return unlinked.findIndex(function (m) { return m.id === issue.id; }) < old;
  }
  function partStock(db, partId) {
    return stockLedger((db.stockMoves || []).filter(function (m) { return m.partId === partId; }));
  }

  // ---------------- work orders ----------------
  /** Cost of a work order in its own currency: labour + issued parts (at stock cost) + external. */
  /** Map of stock-move id -> cost at moving average, computed once per part. */
  function moveCosts(db) {
    var byPart = {}, out = {};
    (db.stockMoves || []).forEach(function (m) { (byPart[m.partId] = byPart[m.partId] || []).push(m); });
    Object.keys(byPart).forEach(function (pid) { stockLedger(byPart[pid]).ledger.forEach(function (l) { out[l.id] = l.cost; }); });
    return out;
  }
  function workOrderCost(db, wo, costCache) {
    var costs = costCache || moveCosts(db);
    var labour = 0, parts = 0, external = 0, lines = [];
    (wo.labour || []).forEach(function (l) { var c = C.mulMoney(+l.rate || 0, +l.hours || 0); labour += c; lines.push({ kind: 'labour', amount: c }); });
    (db.stockMoves || []).forEach(function (m) {
      if (m.ref !== wo.id) return;
      var c = costs[m.id] || 0;
      if (m.type === 'issue') { parts += c; lines.push({ kind: 'part', amount: c, moveId: m.id }); }
      if (m.type === 'return') { parts -= c; lines.push({ kind: 'part_return', amount: -c, moveId: m.id }); }
    });
    (wo.external || []).forEach(function (e) { var c = +e.amount || 0; external += c; lines.push({ kind: 'external', amount: c }); });
    return { labour: labour, parts: parts, external: external, total: labour + parts + external, lines: lines };
  }

  // ---------------- fuel ----------------
  /** Consumption between consecutive full-tank fills (litres or gallons per 100 distance units). */
  function fuelEconomy(db, vehicleId) {
    var fills = (db.fuel || []).filter(function (f) { return f.vehicleId === vehicleId && f.odometer != null && f.odometer !== "" && Number.isFinite(+f.odometer); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.odometer - b.odometer; });
    var segs = [], lastFull = null, qtySince = 0;
    fills.forEach(function (f) {
      if (lastFull) qtySince += +f.quantity || 0;
      if (f.fullTank) {
        if (lastFull) {
          var dist = +f.odometer - +lastFull.odometer;
          if (dist > 0) segs.push({ from: lastFull.id, to: f.id, distance: dist, quantity: qtySince, per100: C.round(qtySince / dist * 100, 2) });
        }
        lastFull = f; qtySince = 0;
      }
    });
    var tq = 0, td = 0; segs.forEach(function (s) { tq += s.quantity; td += s.distance; });
    return { segments: segs, average: td > 0 ? C.round(tq / td * 100, 2) : null };
  }

  // ---------------- renewals ----------------
  function renewalStatus(r, today) {
    if (!C.isISODate(r.expiryDate)) return { status: 'unknown', daysLeft: null };
    var d = C.diffDays(today, r.expiryDate);
    if (d < 0) return { status: 'expired', daysLeft: d };
    if (d <= (r.remindDays == null || r.remindDays === "" || !Number.isFinite(+r.remindDays) ? 30 : +r.remindDays)) return { status: 'soon', daysLeft: d };
    return { status: 'ok', daysLeft: d };
  }

  // ---------------- inspections ----------------
  function inspectionResult(insp) {
    var items = insp.items || [];
    var failed = items.filter(function (i) { return i.result === 'fail'; });
    var unanswered = items.filter(function (i) { return i.result !== 'pass' && i.result !== 'fail' && i.result !== 'na'; });
    return { failed: failed.length, unanswered: unanswered.length, passed: failed.length === 0 && unanswered.length === 0 };
  }

  // ---------------- validation ----------------
  var VIN_RE = /^[A-HJ-NPR-Z0-9]{11,17}$/; // ISO 3779 excludes I, O, Q; allow 11–17 for older/non-US vehicles
  function validateVehicle(v, db) {
    var e = [];
    if (!v.plate || !String(v.plate).trim()) e.push({ field: 'plate', code: 'required' });
    if (v.vin && !VIN_RE.test(String(v.vin).toUpperCase())) e.push({ field: 'vin', code: 'vin_format' });
    if (v.inServiceDate && !C.isISODate(v.inServiceDate)) e.push({ field: 'inServiceDate', code: 'date' });
    if (v.initialOdometer !== '' && v.initialOdometer !== null && v.initialOdometer !== undefined && !(+v.initialOdometer >= 0)) e.push({ field: 'initialOdometer', code: 'non_negative' });
    if (v.purchasePrice !== null && v.purchasePrice !== undefined && v.purchasePrice !== '' && !(+v.purchasePrice >= 0)) e.push({ field: 'purchasePrice', code: 'non_negative' });
    if (+v.usefulLifeMonths < 0) e.push({ field: 'usefulLifeMonths', code: 'non_negative' });
    if (db) {
      var plate = normKey(v.plate), vin = normKey(v.vin);
      (db.vehicles || []).forEach(function (o) {
        if (o.id === v.id) return;
        if (plate && normKey(o.plate) === plate) e.push({ field: 'plate', code: 'duplicate' });
        if (vin && normKey(o.vin) === vin) e.push({ field: 'vin', code: 'duplicate' });
      });
    }
    return e;
  }
  function normKey(s) { return String(s || '').toUpperCase().replace(/[\s-]/g, ''); }
  function findById(list, id) { list = list || []; for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }

  WFP.fleet = {
    odometerReadings: odometerReadings, currentOdometer: currentOdometer, checkOdometer: checkOdometer,
    distanceInPeriod: distanceInPeriod, scheduleStatus: scheduleStatus, completeSchedule: completeSchedule,
    maintenanceDue: maintenanceDue, mergeIntervals: mergeIntervals, downtimeDays: downtimeDays,
    returned: returned, stockLedger: stockLedger, moveCosts: moveCosts, canIssue: canIssue, partStock: partStock, workOrderCost: workOrderCost,
    fuelEconomy: fuelEconomy, renewalStatus: renewalStatus, inspectionResult: inspectionResult,
    validateVehicle: validateVehicle, normKey: normKey, findById: findById, VIN_RE: VIN_RE
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- engine/finance.js ---- */
/* WOLF Fleet Pro — Financial Intelligence engine.
 * Per-vehicle revenue and attributable costs, cost per distance, contribution and result after
 * DECLARED allocation assumptions, completeness warnings, traceability, trends, and
 * keep / repair / replace scenario comparison. Nothing here is "net profit": allocations are
 * user-declared assumptions and the UI labels results accordingly. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core, F = WFP.fleet;

  var DEFAULT_ASSUMPTIONS = {
    depreciationEnabled: true,
    overheadMonthly: 0,            // minor units of base currency
    overheadMethod: 'equal',       // equal | distance | revenue | none
    downtimeDailyCost: 0,          // minor units, opportunity cost, shown separately
    includeDowntimeCost: false,
    highCostFactor: 1.5            // flag vehicles above median cost/distance × factor
  };
  var CAPITAL_CATEGORIES = ['vehicle_purchase'];
  var INVENTORY_CATEGORIES = ['parts_purchase'];

  function periodDays(from, to) { return C.diffDays(from, to) + 1; }
  function overlapDays(aFrom, aTo, bFrom, bTo) {
    var s = Math.max(C.dayNum(aFrom), C.dayNum(bFrom)), e = Math.min(C.dayNum(aTo), C.dayNum(bTo));
    return e >= s ? e - s + 1 : 0;
  }
  function inPeriod(d, from, to) { return C.isISODate(d) && d >= from && d <= to; }

  /** Straight-line depreciation for the days in service inside the period. */
  function depreciation(v, from, to, base, rates) {
    var price = +v.purchasePrice, life = +v.usefulLifeMonths;
    if (!(price > 0) || !(life > 0) || !C.isISODate(v.inServiceDate)) return { amount: null, reason: 'missing_depreciation_inputs' };
    var residual = +v.residualValue || 0;
    if (residual > price) return { amount: null, reason: 'residual_above_price' };
    var cur = v.currency || base;
    var lifeEnd = C.addDays(C.addMonths(v.inServiceDate, life), -1);
    var endOfUse = v.status === 'disposed' && C.isISODate(v.disposedDate) ? (v.disposedDate < lifeEnd ? v.disposedDate : lifeEnd) : lifeEnd;
    var days = overlapDays(from, to, v.inServiceDate, endOfUse);
    var lifeDays = periodDays(v.inServiceDate, lifeEnd);
    var amt = Math.round((price - residual) * days / lifeDays);
    var conv = C.convert(amt, cur, base, rates, base);
    if (conv === null) return { amount: null, reason: 'missing_rate', currency: cur };
    return { amount: conv, days: days };
  }

  function activeInPeriod(v, from, to) {
    var start = C.isISODate(v.inServiceDate) ? v.inServiceDate : '0000-01-01';
    var end = v.status === 'disposed' && C.isISODate(v.disposedDate) ? v.disposedDate : '9999-12-31';
    return start <= to && end >= from;
  }

  /** Main computation. Returns {vehicles: [...], fleet: {...}, assumptions, period, warnings}. */
  function analyze(db, opts) {
    opts = opts || {};
    var settings = db.settings || {};
    var base = (settings.baseCurrency || 'USD').toUpperCase();
    var rates = settings.rates || {};
    var A = Object.assign({}, DEFAULT_ASSUMPTIONS, settings.assumptions || {}, opts.assumptions || {});
    var from = opts.from, to = opts.to, today = opts.today || to;
    var vehicles = (db.vehicles || []).filter(function (v) { return (!opts.vehicleIds || opts.vehicleIds.indexOf(v.id) >= 0) && activeInPeriod(v, from, to); });
    var fleetWarnings = [];
    var rows = Object.create(null);
    // Index once per run so all vehicle readings are scanned only once.
    var byVehicle = new Map(), byOrder = new Map();
    vehicles.forEach(function(v) {
      byVehicle.set(v.id, {vehicles:[v],odometer:[],fuel:[],workOrders:[],inspections:[]});
    });
    ['odometer','fuel','workOrders','inspections'].forEach(function (key) {
      (db[key] || []).forEach(function (r) {
        var group=byVehicle.get(r.vehicleId);
        if (group) group[key].push(r);
      });
    });
    (db.stockMoves || []).forEach(function (m) {
      if (!byOrder.has(m.ref)) byOrder.set(m.ref,[]);
      byOrder.get(m.ref).push(m);
    });
    vehicles.forEach(function (v) {
      rows[v.id] = {
        vehicleId: v.id, plate: v.plate, name: v.name || '', type: v.type || '',
        revenue: 0, fuel: 0, maintenance: 0, other: 0, directCost: 0,
        depreciation: 0, overhead: 0, downtimeCost: 0, distance: 0, downtimeDays: 0,
        pendingWorkOrders: 0,
        sources: { revenue: [], fuel: [], maintenance: [], other: [], excluded: [] },
        warnings: []
      };
    });
    function add(row, bucket, rec, amount, cur) {
      var conv = C.convert(amount, cur || base, base, rates, base);
      if (conv === null) { row.sources.excluded.push({ id: rec.id, reason: 'missing_rate', currency: cur }); pushWarn(row, 'missing_rate'); return; }
      row[bucket] += conv;
      row.sources[bucket].push({ id: rec.id, amount: conv, date: rec.date || rec.completedDate });
    }

    // fuel log
    var fuelKeys = {};
    (db.fuel || []).forEach(function (f) {
      var row = rows[f.vehicleId]; if (!row || !inPeriod(f.date, from, to)) return;
      add(row, 'fuel', f, +f.totalCost || 0, f.currency);
      fuelKeys[f.vehicleId + '|' + f.date + '|' + (+f.totalCost || 0) + '|' + (f.currency || base)] = f.id;
    });
    // work orders (completed inside period); open ones are reported as pending, not counted
    var moveCostCache = F.moveCosts(db);
    (db.workOrders || []).forEach(function (w) {
      var row = rows[w.vehicleId]; if (!row) return;
      if (w.status === 'completed' && inPeriod(w.completedDate, from, to)) {
        var c = F.workOrderCost({stockMoves:byOrder.get(w.id) || []}, w, moveCostCache);
        add(row, 'maintenance', { id: w.id, date: w.completedDate }, c.total, w.currency);
      } else if ((w.status === 'open' || w.status === 'in_progress') && w.openedDate <= to) {
        row.pendingWorkOrders++;
      }
    });
    // ledger transactions
    (db.transactions || []).forEach(function (t) {
      if (!inPeriod(t.date, from, to)) return;
      if (!t.vehicleId) return; // unattributed company costs are not spread silently; use overhead assumption
      var row = rows[t.vehicleId]; if (!row) return;
      var amt = +t.amount || 0;
      if (t.kind === 'revenue') { add(row, 'revenue', t, amt, t.currency); return; }
      if (CAPITAL_CATEGORIES.indexOf(t.category) >= 0) { row.sources.excluded.push({ id: t.id, reason: 'capital_use_depreciation' }); return; }
      if (INVENTORY_CATEGORIES.indexOf(t.category) >= 0) { row.sources.excluded.push({ id: t.id, reason: 'inventory_purchase' }); return; }
      if (t.ref && (t.refType === 'fuel' || t.refType === 'workOrder')) { row.sources.excluded.push({ id: t.id, reason: 'linked_record_counted' }); return; }
      if (t.category === 'fuel' && fuelKeys[t.vehicleId + '|' + t.date + '|' + amt + '|' + (t.currency || base)]) {
        row.sources.excluded.push({ id: t.id, reason: 'duplicate_of_fuel_log' }); pushWarn(row, 'possible_duplicate'); return;
      }
      if (amt < 0) pushWarn(row, 'negative_expense');
      add(row, 'other', t, amt, t.currency);
    });

    // distance, downtime, depreciation
    var totalDistance = 0, totalRevenue = 0, activeCount = 0;
    vehicles.forEach(function (v) {
      var row = rows[v.id];
      var d = F.distanceInPeriod(byVehicle.get(v.id), v.id, from, to);
      row.distance = d.distance;
      row.distanceReadings = d.readings.map(function (r) { return { src: r.src, id: r.id, date: r.date, value: r.value }; });
      if (!d.complete) pushWarn(row, 'no_opening_odometer');
      if (d.distance === 0) pushWarn(row, 'zero_distance');
      var dt = F.downtimeDays(byVehicle.get(v.id), v.id, from, to, today);
      row.downtimeDays = dt.days; row.downtimeRefs = dt.refs;
      if (A.depreciationEnabled) {
        var dep = depreciation(v, from, to, base, rates);
        if (dep.amount === null) pushWarn(row, dep.reason); else row.depreciation = dep.amount;
      }
      if (row.revenue === 0) pushWarn(row, 'no_revenue');
      if (row.fuel === 0 && row.distance > 0 && v.powertrain !== 'electric') pushWarn(row, 'no_fuel_records');
      if (row.pendingWorkOrders) pushWarn(row, 'pending_work_orders');
      totalDistance += row.distance; totalRevenue += Math.max(0, row.revenue); activeCount++;
    });

    // overhead allocation (declared assumption)
    var days = periodDays(from, to);
    var overheadTotal = A.overheadMethod === 'none' ? 0 : Math.round((+A.overheadMonthly || 0) * 12 * days / 365);
    var method = A.overheadMethod;
    if (overheadTotal > 0 && activeCount > 0) {
      if (method === 'distance' && totalDistance === 0) { method = 'equal'; fleetWarnings.push('overhead_fallback_equal_distance'); }
      if (method === 'revenue' && totalRevenue === 0) { method = 'equal'; fleetWarnings.push('overhead_fallback_equal_revenue'); }
      var allocated = 0, cumulative = 0, ids = vehicles.map(function (v) { return v.id; });
      ids.forEach(function (id, i) {
        var row = rows[id], share;
        if (method === 'distance') share = row.distance / totalDistance;
        else if (method === 'revenue') share = Math.max(0, row.revenue) / totalRevenue;
        else share = 1 / activeCount;
        // last vehicle takes the rounding remainder so the total allocated equals the declared total exactly
        cumulative += share;
        var target = i === ids.length - 1 ? overheadTotal : Math.min(overheadTotal, Math.round(overheadTotal * cumulative));
        row.overhead = target - allocated;
        allocated += row.overhead;
      });
    }

    var list = vehicles.map(function (v) {
      var r = rows[v.id];
      r.directCost = r.fuel + r.maintenance + r.other;
      r.contribution = r.revenue - r.directCost;
      r.downtimeCost = A.includeDowntimeCost ? Math.round((+A.downtimeDailyCost || 0) * r.downtimeDays) : 0;
      r.resultAfterAllocations = r.contribution - r.depreciation - r.overhead - r.downtimeCost;
      r.costPerDistance = r.distance > 0 ? Math.round(r.directCost / r.distance) : null;
      r.fullCostPerDistance = r.distance > 0 ? Math.round((r.directCost + r.depreciation + r.overhead + r.downtimeCost) / r.distance) : null;
      r.marginPct = r.revenue > 0 ? C.round(r.contribution / r.revenue * 100, 1) : null;
      r.complete = r.warnings.filter(function (w) { return w !== 'pending_work_orders'; }).length === 0;
      return r;
    });

    // flags vs fleet median
    var cpd = list.map(function (r) { return r.costPerDistance; }).filter(function (x) { return x !== null; }).sort(function (a, b) { return a - b; });
    var median = cpd.length ? (cpd.length % 2 ? cpd[(cpd.length - 1) / 2] : Math.round((cpd[cpd.length / 2 - 1] + cpd[cpd.length / 2]) / 2)) : null;
    list.forEach(function (r) {
      r.flags = [];
      if (median !== null && r.costPerDistance !== null && r.costPerDistance > median * (+A.highCostFactor || 1.5)) r.flags.push('high_cost');
      if (r.revenue > 0 && r.contribution < 0) r.flags.push('negative_contribution');
      if (r.revenue > 0 && r.resultAfterAllocations < 0 && r.contribution >= 0) r.flags.push('negative_after_allocations');
      if (!r.complete) r.flags.push('incomplete_data');
    });

    var fleet = { revenue: 0, fuel: 0, maintenance: 0, other: 0, directCost: 0, depreciation: 0, overhead: 0, downtimeCost: 0, distance: 0, downtimeDays: 0, vehicles: list.length };
    list.forEach(function (r) { ['revenue', 'fuel', 'maintenance', 'other', 'directCost', 'depreciation', 'overhead', 'downtimeCost', 'distance', 'downtimeDays'].forEach(function (k) { fleet[k] += r[k]; }); });
    fleet.contribution = fleet.revenue - fleet.directCost;
    fleet.resultAfterAllocations = fleet.contribution - fleet.depreciation - fleet.overhead - fleet.downtimeCost;
    fleet.costPerDistance = fleet.distance > 0 ? Math.round(fleet.directCost / fleet.distance) : null;
    fleet.medianCostPerDistance = median;
    fleet.overheadDeclared = overheadTotal;
    fleet.incompleteVehicles = list.filter(function (r) { return !r.complete; }).length;
    return { period: { from: from, to: to, days: days }, base: base, assumptions: A, overheadMethodUsed: method, vehicles: list, fleet: fleet, warnings: fleetWarnings };
  }

  function pushWarn(row, w) { if (row.warnings.indexOf(w) < 0) row.warnings.push(w); }

  /** Monthly trend of fuel, maintenance, other costs and revenue (base currency). */
  function monthlyTrend(db, from, to, vehicleIds) {
    var months = C.monthsBetween(from, to);
    return months.map(function (m) {
      var mFrom = m + '-01', mTo = C.addDays(C.addMonths(mFrom, 1), -1);
      if (mFrom < from) mFrom = from; if (mTo > to) mTo = to;
      var a = analyze(db, { from: mFrom, to: mTo, vehicleIds: vehicleIds, assumptions: { overheadMethod: 'none', depreciationEnabled: false } });
      return { month: m, fuel: a.fleet.fuel, maintenance: a.fleet.maintenance, other: a.fleet.other, revenue: a.fleet.revenue, distance: a.fleet.distance };
    });
  }

  /** Keep / repair / replace comparison over a horizon. All money in base minor units; inputs are
   *  user-editable assumptions. Returns totals per option; it never chooses for the user. */
  function scenarios(input) {
    var h = Math.max(1, Math.round(+input.horizonMonths || 24));
    var dist = Math.max(0, +input.monthlyDistance || 0);
    var revenue = +input.monthlyRevenue || 0;
    function grow(monthly, pctPerYear) {
      var total = 0, g = (+pctPerYear || 0) / 100;
      for (var m = 0; m < h; m++) total += monthly * Math.pow(1 + g, Math.floor(m / 12));
      return Math.round(total);
    }
    function option(key, o) {
      var running = grow(+o.monthlyRunningCost || 0, o.annualIncreasePct);
      var oneOff = +o.oneOffCost || 0;
      var downtimeLoss = Math.round((+o.downtimeDays || 0) * (+input.dailyRevenueAtRisk || 0));
      var cashOut = running + oneOff + downtimeLoss - (+o.cashInNow || 0);
      var residual = +o.residualAtHorizon || 0;
      var netCost = cashOut - residual;
      var rev = Math.round(revenue * h * (1 - Math.min(1, (+o.downtimeDays || 0) / (h * 30.4375))));
      return {
        key: key, running: running, oneOff: oneOff, downtimeLoss: downtimeLoss, cashInNow: +o.cashInNow || 0,
        residual: residual, netCost: netCost, revenue: rev, position: rev - netCost,
        costPerDistance: dist > 0 ? Math.round(netCost / (dist * h)) : null
      };
    }
    var opts = [option('keep', input.keep || {}), option('repair', input.repair || {}), option('replace', input.replace || {})];
    var min = Math.min.apply(null, opts.map(function (o) { return o.netCost; }));
    opts.forEach(function (o) { o.deltaVsLowest = o.netCost - min; });
    // inputs that make the comparison meaningless if left empty are reported, never assumed
    var warnings = [];
    if (!(+(input.repair || {}).oneOffCost > 0)) warnings.push('repair_cost_missing');
    if (!(+(input.replace || {}).oneOffCost > 0)) warnings.push('replace_price_missing');
    if (!(dist > 0)) warnings.push('distance_missing');
    return { horizonMonths: h, options: opts, warnings: warnings, comparable: warnings.filter(function (w) { return w !== 'distance_missing'; }).length === 0, note: 'comparison_only_no_decision' };
  }

  /** Default scenario inputs derived from history (user can edit every field). */
  function scenarioDefaults(db, vehicleId, today) {
    var from = C.addDays(C.addMonths(today, -12), 1);
    var a = analyze(db, { from: from, to: today, vehicleIds: [vehicleId], assumptions: { overheadMethod: 'none' } });
    var r = a.vehicles[0] || { directCost: 0, revenue: 0, distance: 0 };
    var v = F.findById(db.vehicles, vehicleId) || {};
    var monthsObserved = Math.max(1, Math.min(12, C.monthsBetween(C.isISODate(v.inServiceDate) && v.inServiceDate > from ? v.inServiceDate : from, today).length));
    var monthlyCost = Math.round(r.directCost / monthsObserved);
    // book value (straight line) now and at the horizon, from the vehicle record if complete
    var bookNow = 0, bookAtH = 0, price = +v.purchasePrice || 0;
    if (price > 0 && +v.usefulLifeMonths > 0 && C.isISODate(v.inServiceDate)) {
      var resid = +v.residualValue || 0, life = +v.usefulLifeMonths;
      var ageNow = Math.max(0, C.diffDays(v.inServiceDate, today) / 30.4375);
      var perMonth = (price - resid) / life;
      bookNow = Math.max(resid, Math.round(price - perMonth * ageNow));
      bookAtH = Math.max(resid, Math.round(price - perMonth * (ageNow + 24)));
    }
    var newResid = price > 0 && +v.usefulLifeMonths > 0 ? Math.round(price - (price - (+v.residualValue || 0)) / +v.usefulLifeMonths * 24) : 0;
    return {
      horizonMonths: 24,
      monthlyDistance: Math.round(r.distance / monthsObserved),
      monthlyRevenue: Math.round(r.revenue / monthsObserved),
      dailyRevenueAtRisk: Math.round(r.revenue / monthsObserved / 30.4375),
      // only "keep" is derived from history; repair and replace start equal to keep until the user enters quotes
      keep: { monthlyRunningCost: monthlyCost, annualIncreasePct: 5, oneOffCost: 0, downtimeDays: 0, cashInNow: 0, residualAtHorizon: bookAtH },
      repair: { monthlyRunningCost: monthlyCost, annualIncreasePct: 5, oneOffCost: 0, downtimeDays: 0, cashInNow: 0, residualAtHorizon: bookAtH },
      replace: { monthlyRunningCost: monthlyCost, annualIncreasePct: 5, oneOffCost: price, downtimeDays: 0, cashInNow: bookNow, residualAtHorizon: newResid },
      observedMonths: monthsObserved, basis: { from: from, to: today, warnings: r.warnings || [] }
    };
  }

  WFP.finance = { DEFAULT_ASSUMPTIONS: DEFAULT_ASSUMPTIONS, analyze: analyze, depreciation: depreciation, monthlyTrend: monthlyTrend, scenarios: scenarios, scenarioDefaults: scenarioDefaults };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- engine/io.js ---- */
/* WOLF Fleet Pro — import/export, backup integrity, local authentication, migrations.
 * Security notes: CSV/XLSX output neutralises spreadsheet formulas; XLSX input is size- and
 * entry-limited (zip-bomb guard) and never evaluates formulas; backups carry a SHA-256 checksum. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core;
  var subtle = (root.crypto && root.crypto.subtle) || (typeof require === 'function' ? require('crypto').webcrypto.subtle : null);
  var getRandom = function (a) { return (root.crypto && root.crypto.getRandomValues) ? root.crypto.getRandomValues(a) : require('crypto').webcrypto.getRandomValues(a); };

  var LIMITS = {
    importFileBytes: 5 * 1024 * 1024,
    importRows: 20000,
    xlsxUncompressedBytes: 40 * 1024 * 1024,
    xlsxEntries: 200,
    backupBytes: 60 * 1024 * 1024
  };

  // ---------------- CSV ----------------
  /** RFC 4180 parser; handles quotes, CRLF, BOM. Returns array of rows (arrays of strings). */
  function parseCSV(text, delimiter) {
    text = String(text || '');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    if (!delimiter) {
      var first = text.split(/\r?\n/)[0] || '';
      var counts = { ',': (first.match(/,/g) || []).length, ';': (first.match(/;/g) || []).length, '\t': (first.match(/\t/g) || []).length };
      delimiter = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
      if (!counts[delimiter]) delimiter = ',';
    }
    var rows = [], row = [], field = '', i = 0, q = false, n = text.length;
    while (i < n) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } q = false; i++; continue; }
        field += ch; i++; continue;
      }
      if (ch === '"' && field === '') { q = true; i++; continue; }
      if (ch === delimiter) { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += ch; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }
  /** Neutralise values that a spreadsheet would execute as a formula (CWE-1236). */
  function safeCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v);
    var s = String(v);
    if (/^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return s;
  }
  function toCSV(rows) {
    return '\uFEFF' + rows.map(function (r) {
      return r.map(function (v) {
        var s = safeCell(v);
        return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  }

  // ---------------- ZIP / XLSX ----------------
  var CRC_TABLE = (function () { var t = [], c; for (var n = 0; n < 256; n++) { c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { var c = 0xFFFFFFFF; for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function utf8(s) { return new TextEncoder().encode(s); }
  /** Build an uncompressed (stored) ZIP. files: [{name, data: Uint8Array|string}] */
  function zipStore(files) {
    var chunks = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = utf8(f.name), data = typeof f.data === 'string' ? utf8(f.data) : f.data, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      chunks.push(new Uint8Array(h.buffer), name, data);
      var cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true);
      cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true); cd.setUint16(28, name.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (s, c) { return s + c.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    var all = chunks.concat(central, [new Uint8Array(end.buffer)]);
    var total = all.reduce(function (s, c) { return s + c.length; }, 0), out = new Uint8Array(total), p = 0;
    all.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }
  function xmlEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  /** Minimal valid XLSX workbook (one sheet). Strings are inline; numbers stay numeric. */
  function toXLSX(rows, sheetName, rtl) {
    var sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (rtl ? '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>' : '') + '<sheetData>' +
      rows.map(function (r, ri) {
        return '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
          var ref = colName(ci) + (ri + 1);
          if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>';
          return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(safeCell(v)) + '</t></is></c>';
        }).join('') + '</row>';
      }).join('') + '</sheetData></worksheet>';
    var name = xmlEsc(String(sheetName || 'Report').replace(/[[\]*?/\\:]/g, ' ').slice(0, 31));
    return zipStore([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + name + '" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
      { name: 'xl/worksheets/sheet1.xml', data: sheet }
    ]);
  }

  /** Read entries of a ZIP (stored or deflated). Async because inflate uses DecompressionStream. */
  async function unzip(bytes, wanted) {
    if (bytes.length > LIMITS.importFileBytes) throw err('file_too_large');
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw err('not_zip');
    var count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
    if (count > LIMITS.xlsxEntries) throw err('too_many_entries');
    var out = {}, p = cdOff, totalOut = 0;
    for (var e = 0; e < count; e++) {
      if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw err('bad_zip');
      var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
      var nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      var name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (name.indexOf('..') >= 0 || name[0] === '/' || name.indexOf('\\') >= 0) throw err('unsafe_path');
      if (wanted && wanted.indexOf(name) < 0) continue;
      totalOut += usize;
      if (usize > LIMITS.xlsxUncompressedBytes || totalOut > LIMITS.xlsxUncompressedBytes) throw err('zip_bomb');
      if (lho + 30 > bytes.length) throw err('bad_zip');
      var dataStart = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      var comp = bytes.subarray(dataStart, dataStart + csize);
      var data;
      if (method === 0) data = comp;
      else if (method === 8) data = await inflateRaw(comp, LIMITS.xlsxUncompressedBytes);
      else throw err('unsupported_compression');
      if (data.length > LIMITS.xlsxUncompressedBytes) throw err('zip_bomb');
      out[name] = data;
    }
    return out;
  }
  async function inflateRaw(bytes, maxOut) {
    if (typeof DecompressionStream === 'undefined') throw err('inflate_unavailable');
    var ds = new DecompressionStream('deflate-raw');
    var writer = ds.writable.getWriter(); writer.write(bytes).catch(function () { }); writer.close().catch(function () { });
    var reader = ds.readable.getReader(), parts = [], total = 0;
    while (true) {
      var r = await reader.read(); if (r.done) break;
      total += r.value.length; if (total > maxOut) { try { reader.cancel(); } catch (e) { } throw err('zip_bomb'); }
      parts.push(r.value);
    }
    var out = new Uint8Array(total), q = 0; parts.forEach(function (c) { out.set(c, q); q += c.length; });
    return out;
  }
  function decodeXmlText(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); }).replace(/&amp;/g, '&'); }
  function colIndex(ref) { var m = /^([A-Z]+)/.exec(ref); if (!m) return 0; var n = 0; for (var i = 0; i < m[1].length; i++) n = n * 26 + m[1].charCodeAt(i) - 64; return n - 1; }
  /** Parse first worksheet of an XLSX into rows of strings. Formulas are NOT evaluated: cached value only. */
  async function parseXLSX(bytes) {
    var files = await unzip(bytes, ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml']);
    var dec = new TextDecoder();
    var sheetXml = files['xl/worksheets/sheet1.xml'];
    if (!sheetXml) throw err('no_sheet');
    var shared = [];
    if (files['xl/sharedStrings.xml']) {
      var ss = dec.decode(files['xl/sharedStrings.xml']);
      (ss.match(/<si>[\s\S]*?<\/si>/g) || []).forEach(function (si) {
        var t = (si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(function (x) { return decodeXmlText(x.replace(/<t[^>]*>|<\/t>/g, '')); }).join('');
        shared.push(t);
      });
    }
    var xml = dec.decode(sheetXml), rows = [];
    (xml.match(/<row[^>]*>[\s\S]*?<\/row>|<row[^>]*\/>/g) || []).forEach(function (rx) {
      var row = [];
      (rx.match(/<c [^>]*\/>|<c [^>]*>[\s\S]*?<\/c>/g) || []).forEach(function (cx) {
        var ref = (/ r="([A-Z]+\d+)"/.exec(cx) || [])[1] || '';
        var t = (/ t="(\w+)"/.exec(cx) || [])[1] || '';
        var v = (/<v>([\s\S]*?)<\/v>/.exec(cx) || [])[1];
        var val = '';
        if (t === 's' && v !== undefined) val = shared[+v] || '';
        else if (t === 'inlineStr') val = decodeXmlText(((/<t[^>]*>([\s\S]*?)<\/t>/.exec(cx) || [])[1]) || '');
        else if (v !== undefined) val = decodeXmlText(v);
        row[ref ? colIndex(ref) : row.length] = val;
      });
      for (var i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
      rows.push(row);
      if (rows.length > LIMITS.importRows + 1) throw err('too_many_rows');
    });
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }
  function err(code) { var e = new Error(code); e.code = code; return e; }

  // ---------------- guided import ----------------
  /** Import schemas: column key, type, required, aliases used for automatic mapping. */
  var IMPORT_SCHEMAS = {
    vehicles: [
      { key: 'plate', type: 'text', required: true, aliases: ['plate', 'registration', 'reg', 'license plate', 'رقم اللوحة', 'اللوحة'] },
      { key: 'vin', type: 'text', aliases: ['vin', 'chassis', 'رقم الهيكل'] },
      { key: 'name', type: 'text', aliases: ['name', 'unit', 'unit name', 'الاسم'] },
      { key: 'make', type: 'text', aliases: ['make', 'brand', 'الشركة المصنعة', 'الماركة'] },
      { key: 'model', type: 'text', aliases: ['model', 'الموديل'] },
      { key: 'year', type: 'int', aliases: ['year', 'model year', 'سنة الصنع'] },
      { key: 'type', type: 'enum', values: ['car', 'van', 'truck', 'bus', 'pickup', 'equipment', 'motorcycle', 'other'], aliases: ['type', 'vehicle type', 'النوع'] },
      { key: 'status', type: 'enum', values: ['active', 'in_shop', 'out_of_service', 'reserve', 'disposed'], aliases: ['status', 'الحالة'] },
      { key: 'initialOdometer', type: 'number', aliases: ['odometer', 'mileage', 'km', 'العداد'] },
      { key: 'inServiceDate', type: 'date', aliases: ['in service date', 'in service', 'start date', 'تاريخ التشغيل'] },
      { key: 'department', type: 'text', aliases: ['department', 'branch', 'القسم', 'الفرع'] },
      { key: 'assignedTo', type: 'text', aliases: ['driver', 'assigned to', 'operator', 'السائق'] },
      { key: 'purchasePrice', type: 'money', aliases: ['purchase price', 'cost', 'سعر الشراء'] },
      { key: 'residualValue', type: 'money', aliases: ['residual value', 'salvage', 'القيمة المتبقية'] },
      { key: 'usefulLifeMonths', type: 'int', aliases: ['useful life months', 'life months', 'العمر الافتراضي'] }
    ],
    fuel: [
      { key: 'plate', type: 'text', required: true, aliases: ['plate', 'vehicle', 'registration', 'رقم اللوحة'] },
      { key: 'date', type: 'date', required: true, aliases: ['date', 'التاريخ'] },
      { key: 'odometer', type: 'number', aliases: ['odometer', 'mileage', 'العداد'] },
      { key: 'quantity', type: 'number', required: true, aliases: ['quantity', 'litres', 'liters', 'gallons', 'الكمية', 'لتر'] },
      { key: 'totalCost', type: 'money', required: true, aliases: ['total cost', 'cost', 'amount', 'المبلغ', 'التكلفة'] },
      { key: 'fullTank', type: 'bool', aliases: ['full tank', 'full', 'تعبئة كاملة'] },
      { key: 'station', type: 'text', aliases: ['station', 'vendor', 'المحطة'] }
    ],
    transactions: [
      { key: 'date', type: 'date', required: true, aliases: ['date', 'التاريخ'] },
      { key: 'plate', type: 'text', aliases: ['plate', 'vehicle', 'رقم اللوحة'] },
      { key: 'kind', type: 'enum', values: ['revenue', 'expense'], required: true, aliases: ['kind', 'type', 'النوع'] },
      { key: 'category', type: 'text', aliases: ['category', 'التصنيف'] },
      { key: 'amount', type: 'money', required: true, aliases: ['amount', 'المبلغ'] },
      { key: 'currency', type: 'text', aliases: ['currency', 'العملة'] },
      { key: 'note', type: 'text', aliases: ['note', 'description', 'ملاحظة', 'الوصف'] }
    ],
    parts: [
      { key: 'sku', type: 'text', required: true, aliases: ['sku', 'part number', 'part no', 'رقم القطعة'] },
      { key: 'name', type: 'text', required: true, aliases: ['name', 'description', 'الاسم'] },
      { key: 'unit', type: 'text', aliases: ['unit', 'uom', 'الوحدة'] },
      { key: 'minStock', type: 'number', aliases: ['min stock', 'reorder level', 'الحد الأدنى'] },
      { key: 'openingQty', type: 'number', aliases: ['opening qty', 'quantity', 'qty', 'الكمية'] },
      { key: 'unitCost', type: 'money', aliases: ['unit cost', 'cost', 'التكلفة'] },
      { key: 'location', type: 'text', aliases: ['location', 'bin', 'الموقع'] }
    ]
  };
  function norm(s) { return String(s || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function autoMap(kind, header) {
    var schema = IMPORT_SCHEMAS[kind], map = {};
    schema.forEach(function (f) {
      for (var i = 0; i < header.length; i++) {
        var h = norm(header[i]);
        if (h === norm(f.key) || f.aliases.some(function (a) { return norm(a) === h; })) { if (!(f.key in map)) map[f.key] = i; break; }
      }
    });
    return map;
  }
  function parseDateFlexible(s, fmt) {
    s = C.normalizeDigits(String(s || '').trim());
    if (!s) return null;
    if (C.isISODate(s)) return s;
    var m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    if (m) {
      var d = fmt === 'MDY' ? [m[3], m[1], m[2]] : [m[3], m[2], m[1]];
      var iso = d[0] + '-' + ('0' + d[1]).slice(-2) + '-' + ('0' + d[2]).slice(-2);
      return C.isISODate(iso) ? iso : null;
    }
    if (/^\d{5}$/.test(s)) { // Excel serial date (1900 system)
      var serial = +s; if (serial > 59) serial -= 1;
      return C.addDays('1899-12-31', serial);
    }
    return null;
  }
  /** Validate mapped rows and return a preview: [{row, values, errors}] (no writes). */
  function validateImport(kind, rows, map, ctx) {
    ctx = ctx || {};
    var schema = IMPORT_SCHEMAS[kind], out = [];
    var missingRequired = schema.filter(function (f) { return f.required && !(f.key in map); }).map(function (f) { return f.key; });
    if (missingRequired.length) return { fatal: 'missing_required_columns', columns: missingRequired, rows: [] };
    if (rows.length > LIMITS.importRows) return { fatal: 'too_many_rows', rows: [] };
    var seen = {};
    rows.forEach(function (r, idx) {
      var vals = {}, errors = [];
      schema.forEach(function (f) {
        if (!(f.key in map)) return;
        var raw = r[map[f.key]]; raw = raw === undefined || raw === null ? '' : String(raw).trim();
        if (raw === '') { if (f.required) errors.push({ field: f.key, code: 'required' }); return; }
        var v = raw;
        if (f.type === 'number') { v = C.parseNum(raw); if (v === null) errors.push({ field: f.key, code: 'number' }); }
        else if (f.type === 'int') { v = C.parseNum(raw); if (v === null || Math.floor(v) !== v) errors.push({ field: f.key, code: 'integer' }); }
        else if (f.type === 'money') { v = C.parseMoney(raw, ctx.currency || 'USD'); if (v === null) errors.push({ field: f.key, code: 'money' }); }
        else if (f.type === 'date') { v = parseDateFlexible(raw, ctx.dateFormat); if (!v) errors.push({ field: f.key, code: 'date' }); }
        else if (f.type === 'bool') { v = /^(1|y|yes|true|x|نعم)$/i.test(raw); }
        else if (f.type === 'enum') { v = norm(raw).replace(/ /g, '_'); if (f.values.indexOf(v) < 0) errors.push({ field: f.key, code: 'enum', allowed: f.values }); }
        else if (raw.length > 500) errors.push({ field: f.key, code: 'too_long' });
        vals[f.key] = v;
      });
      if (kind === 'vehicles') {
        var key = WFP.fleet.normKey(vals.plate);
        if (key && seen[key]) errors.push({ field: 'plate', code: 'duplicate_in_file' });
        if (key) seen[key] = true;
        if (ctx.db) WFP.fleet.validateVehicle(Object.assign({ id: '__new' }, vals), ctx.db).forEach(function (e) { if (!errors.some(function (x) { return x.field === e.field && x.code === e.code; })) errors.push(e); });
      }
      if ((kind === 'fuel' || (kind === 'transactions' && vals.plate)) && ctx.db) {
        var veh = (ctx.db.vehicles || []).filter(function (v) { return WFP.fleet.normKey(v.plate) === WFP.fleet.normKey(vals.plate); })[0];
        if (!veh) errors.push({ field: 'plate', code: 'unknown_vehicle' }); else vals.vehicleId = veh.id;
      }
      if (kind === 'parts' && ctx.db) {
        var sk = WFP.fleet.normKey(vals.sku);
        if (seen[sk]) errors.push({ field: 'sku', code: 'duplicate_in_file' }); seen[sk] = true;
        if ((ctx.db.parts || []).some(function (p) { return WFP.fleet.normKey(p.sku) === sk; })) errors.push({ field: 'sku', code: 'duplicate' });
      }
      out.push({ row: idx + 2, values: vals, errors: errors });
    });
    return { rows: out, valid: out.filter(function (r) { return !r.errors.length; }).length, invalid: out.filter(function (r) { return r.errors.length; }).length };
  }

  // ---------------- hashing / backup ----------------
  function hex(buf) { var a = new Uint8Array(buf), s = ''; for (var i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2); return s; }
  async function sha256(text) { return hex(await subtle.digest('SHA-256', typeof text === 'string' ? utf8(text) : text)); }
  function stableStringify(o) {
    if (o === null || typeof o !== 'object') return JSON.stringify(o);
    if (Array.isArray(o)) return '[' + o.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(o).sort().filter(function (k) { return o[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + stableStringify(o[k]); }).join(',') + '}';
  }
  var SCHEMA_VERSION = 1;
  async function makeBackup(data, meta) {
    var payload = stableStringify(data);
    return JSON.stringify({ format: 'wolf-fleet-pro-backup', schemaVersion: SCHEMA_VERSION, app: (meta && meta.app) || 'WOLF Fleet Pro', createdAt: new Date().toISOString(), sha256: await sha256(payload), data: data });
  }
  /** Verify and parse a backup file. Throws coded errors; never partially applies. */
  async function readBackup(text) {
    if (typeof text !== 'string' || text.length > LIMITS.backupBytes) throw err('backup_too_large');
    var obj; try { obj = JSON.parse(text); } catch (e) { throw err('backup_not_json'); }
    if (!obj || obj.format !== 'wolf-fleet-pro-backup') throw err('backup_wrong_format');
    if (!(obj.schemaVersion >= 1) || obj.schemaVersion > SCHEMA_VERSION) throw err('backup_unsupported_version');
    if (!obj.data || typeof obj.data !== 'object') throw err('backup_no_data');
    var check = await sha256(stableStringify(obj.data));
    if (check !== obj.sha256) throw err('backup_checksum_mismatch');
    return migrate(obj.data, obj.schemaVersion);
  }
  /** Schema migrations: v1 is the first release; future versions add steps here. */
  var MIGRATIONS = {};
  function migrate(data, fromVersion) {
    var v = fromVersion;
    while (v < SCHEMA_VERSION) { if (!MIGRATIONS[v]) throw err('no_migration_' + v); data = MIGRATIONS[v](data); v++; }
    data.schemaVersion = SCHEMA_VERSION;
    return data;
  }

  // ---------------- local authentication ----------------
  var PBKDF2_ITER = 210000;
  async function hashPassword(password, saltHex, iterations) {
    var salt = saltHex ? new Uint8Array(saltHex.match(/../g).map(function (h) { return parseInt(h, 16); })) : getRandom(new Uint8Array(16));
    var it = iterations || PBKDF2_ITER;
    var key = await subtle.importKey('raw', utf8(String(password).normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    var bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: it }, key, 256);
    return { algo: 'PBKDF2-SHA256', iterations: it, salt: hex(salt), hash: hex(bits) };
  }
  async function verifyPassword(password, rec) {
    if (!rec || !rec.salt || !rec.hash) return false;
    var h = await hashPassword(password, rec.salt, rec.iterations);
    // constant-time compare
    var a = h.hash, b = rec.hash, diff = a.length ^ b.length;
    for (var i = 0; i < Math.min(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }
  function passwordProblems(pw) {
    var p = [];
    if (String(pw || '').length < 10) p.push('min_length_10');
    if (!/[A-Za-z\u0600-\u06FF]/.test(pw || '') || !/\d/.test(pw || '')) p.push('letters_and_digits');
    return p;
  }
  var ROLES = {
    admin: ['*'],
    manager: ['view', 'edit', 'delete', 'import', 'export', 'finance', 'reports', 'bulk'],
    mechanic: ['view', 'edit_maintenance', 'export'],
    viewer: ['view', 'reports', 'export']
  };
  function can(role, action) {
    var perms = ROLES[role] || [];
    if (perms.indexOf('*') >= 0) return true;
    if (perms.indexOf(action) >= 0) return true;
    if (action.indexOf('edit_') === 0 && perms.indexOf('edit') >= 0) return true;
    return false;
  }

  WFP.io = {
    LIMITS: LIMITS, parseCSV: parseCSV, toCSV: toCSV, safeCell: safeCell, crc32: crc32, zipStore: zipStore,
    toXLSX: toXLSX, unzip: unzip, parseXLSX: parseXLSX, IMPORT_SCHEMAS: IMPORT_SCHEMAS, autoMap: autoMap,
    parseDateFlexible: parseDateFlexible, validateImport: validateImport, sha256: sha256, stableStringify: stableStringify,
    SCHEMA_VERSION: SCHEMA_VERSION, makeBackup: makeBackup, readBackup: readBackup, migrate: migrate,
    hashPassword: hashPassword, verifyPassword: verifyPassword, passwordProblems: passwordProblems, ROLES: ROLES, can: can
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- engine/reports.js ---- */
/* WOLF Fleet Pro — configurable report datasets. Each dataset yields plain rows; the UI lets the
 * user pick columns, filters, sort and export (CSV / XLSX / print-to-PDF). 12 datasets in V1. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core, F = WFP.fleet, FIN = WFP.finance;

  function veh(db, id) { return F.findById(db.vehicles, id) || {}; }
  function inRange(d, f) { return (!f.from || d >= f.from) && (!f.to || d <= f.to); }
  function vehOk(db, vehicleId, f) {
    if (f.vehicleId && f.vehicleId !== vehicleId) return false;
    var v = veh(db, vehicleId);
    if (f.type && v.type !== f.type) return false;
    if (f.department && (v.department || '') !== f.department) return false;
    if (f.status && v.status !== f.status) return false;
    return true;
  }

  var DATASETS = {
    vehicles: {
      columns: [['plate', 'text'], ['name', 'text'], ['vin', 'text'], ['make', 'text'], ['model', 'text'], ['year', 'year'], ['type', 'enum'], ['status', 'enum'], ['department', 'text'], ['assignedTo', 'text'], ['odometer', 'number'], ['inServiceDate', 'date']],
      rows: function (db, f) {
        return (db.vehicles || []).filter(function (v) { return vehOk(db, v.id, f); }).map(function (v) {
          return { id: v.id, plate: v.plate, name: v.name, vin: v.vin, make: v.make, model: v.model, year: v.year, type: v.type, status: v.status, department: v.department, assignedTo: v.assignedTo, odometer: F.currentOdometer(db, v.id), inServiceDate: v.inServiceDate };
        });
      }
    },
    maintenance_due: {
      columns: [['plate', 'text'], ['task', 'text'], ['dueStatus', 'enum'], ['dueDate', 'date'], ['daysLeft', 'int'], ['dueOdometer', 'number'], ['distanceLeft', 'number'], ['lastDate', 'date'], ['lastOdometer', 'number']],
      rows: function (db, f, ctx) {
        return F.maintenanceDue(db, ctx.today).filter(function (x) { return vehOk(db, x.vehicle.id, f) && (!f.dueStatus || x.status.status === f.dueStatus); }).map(function (x) {
          return { id: x.schedule.id, plate: x.vehicle.plate, task: x.schedule.task, dueStatus: x.status.status, dueDate: x.status.dueDate, daysLeft: x.status.daysLeft, dueOdometer: x.status.dueOdometer, distanceLeft: x.status.distanceLeft, lastDate: x.schedule.lastDate, lastOdometer: x.schedule.lastOdometer };
        });
      }
    },
    work_orders: {
      columns: [['number', 'text'], ['plate', 'text'], ['title', 'text'], ['woStatus', 'enum'], ['priority', 'enum'], ['openedDate', 'date'], ['completedDate', 'date'], ['labour', 'money'], ['parts', 'money'], ['external', 'money'], ['total', 'money'], ['downtimeDays', 'int'], ['currency', 'text']],
      rows: function (db, f, ctx) {
        var cache = F.moveCosts(db);
        return (db.workOrders || []).filter(function (w) { return vehOk(db, w.vehicleId, f) && inRange(w.completedDate || w.openedDate, f) && (!f.woStatus || w.status === f.woStatus); }).map(function (w) {
          var c = F.workOrderCost(db, w, cache);
          var dt = C.isISODate(w.downStart) ? C.diffDays(w.downStart, C.isISODate(w.downEnd) ? w.downEnd : ctx.today) + 1 : 0;
          return { id: w.id, number: w.number, plate: veh(db, w.vehicleId).plate, title: w.title, woStatus: w.status, priority: w.priority, openedDate: w.openedDate, completedDate: w.completedDate, labour: c.labour, parts: c.parts, external: c.external, total: c.total, downtimeDays: dt, currency: w.currency || ctx.base };
        });
      }
    },
    service_history: {
      columns: [['plate', 'text'], ['completedDate', 'date'], ['number', 'text'], ['title', 'text'], ['odometer', 'number'], ['total', 'money'], ['currency', 'text']],
      rows: function (db, f, ctx) {
        var cache = F.moveCosts(db);
        return (db.workOrders || []).filter(function (w) { return w.status === 'completed' && vehOk(db, w.vehicleId, f) && inRange(w.completedDate, f); })
          .sort(function (a, b) { return a.completedDate < b.completedDate ? 1 : -1; })
          .map(function (w) { return { id: w.id, plate: veh(db, w.vehicleId).plate, completedDate: w.completedDate, number: w.number, title: w.title, odometer: w.odometer, total: F.workOrderCost(db, w, cache).total, currency: w.currency || ctx.base }; });
      }
    },
    fuel: {
      columns: [['date', 'date'], ['plate', 'text'], ['odometer', 'number'], ['quantity', 'number'], ['totalCost', 'money'], ['unitPrice', 'money'], ['fullTank', 'bool'], ['station', 'text'], ['currency', 'text']],
      rows: function (db, f, ctx) {
        return (db.fuel || []).filter(function (x) { return vehOk(db, x.vehicleId, f) && inRange(x.date, f); }).map(function (x) {
          return { id: x.id, date: x.date, plate: veh(db, x.vehicleId).plate, odometer: x.odometer, quantity: x.quantity, totalCost: x.totalCost, unitPrice: +x.quantity > 0 ? C.divMoney(x.totalCost, +x.quantity) : null, fullTank: !!x.fullTank, station: x.station, currency: x.currency || ctx.base };
        });
      }
    },
    fuel_economy: {
      columns: [['plate', 'text'], ['segments', 'int'], ['distance', 'number'], ['quantity', 'number'], ['per100', 'number']],
      rows: function (db, f) {
        return (db.vehicles || []).filter(function (v) { return vehOk(db, v.id, f); }).map(function (v) {
          var e = F.fuelEconomy(db, v.id), d = 0, q = 0; e.segments.forEach(function (s) { d += s.distance; q += s.quantity; });
          return { id: v.id, plate: v.plate, segments: e.segments.length, distance: d, quantity: C.round(q, 2), per100: e.average };
        });
      }
    },
    vehicle_financials: {
      columns: [['plate', 'text'], ['revenue', 'money'], ['fuel', 'money'], ['maintenance', 'money'], ['other', 'money'], ['directCost', 'money'], ['contribution', 'money'], ['depreciation', 'money'], ['overhead', 'money'], ['resultAfterAllocations', 'money'], ['distance', 'number'], ['costPerDistance', 'money'], ['marginPct', 'number'], ['downtimeDays', 'int'], ['dataWarnings', 'text']],
      rows: function (db, f, ctx) {
        var a = FIN.analyze(db, { from: f.from || C.addDays(C.addMonths(ctx.today, -12), 1), to: f.to || ctx.today, today: ctx.today });
        return a.vehicles.filter(function (r) { return vehOk(db, r.vehicleId, f); }).map(function (r) {
          return { id: r.vehicleId, plate: r.plate, revenue: r.revenue, fuel: r.fuel, maintenance: r.maintenance, other: r.other, directCost: r.directCost, contribution: r.contribution, depreciation: r.depreciation, overhead: r.overhead, resultAfterAllocations: r.resultAfterAllocations, distance: r.distance, costPerDistance: r.costPerDistance, marginPct: r.marginPct, downtimeDays: r.downtimeDays, dataWarnings: r.warnings.join(' | ') };
        });
      }
    },
    costs_ledger: {
      columns: [['date', 'date'], ['plate', 'text'], ['kind', 'enum'], ['category', 'text'], ['amount', 'money'], ['currency', 'text'], ['note', 'text']],
      rows: function (db, f, ctx) {
        return (db.transactions || []).filter(function (t) { return (!t.vehicleId ? !f.vehicleId && !f.type && !f.department && !f.status : vehOk(db, t.vehicleId, f)) && inRange(t.date, f) && (!f.kind || t.kind === f.kind); }).map(function (t) {
          return { id: t.id, date: t.date, plate: t.vehicleId ? veh(db, t.vehicleId).plate : '', kind: t.kind, category: t.category, amount: t.amount, currency: t.currency || ctx.base, note: t.note };
        });
      }
    },
    parts_stock: {
      columns: [['sku', 'text'], ['name', 'text'], ['location', 'text'], ['onHand', 'number'], ['minStock', 'number'], ['avgCost', 'money'], ['stockValue', 'money'], ['belowMin', 'bool']],
      rows: function (db) {
        return (db.parts || []).map(function (p) {
          var s = F.partStock(db, p.id);
          return { id: p.id, sku: p.sku, name: p.name, location: p.location, onHand: s.onHand, minStock: +p.minStock || 0, avgCost: s.avgCost, stockValue: s.value, belowMin: s.onHand < (+p.minStock || 0) };
        });
      }
    },
    stock_movements: {
      columns: [['date', 'date'], ['sku', 'text'], ['moveType', 'enum'], ['qty', 'number'], ['cost', 'money'], ['onHandAfter', 'number'], ['reference', 'text']],
      rows: function (db, f) {
        var out = [];
        (db.parts || []).forEach(function (p) {
          F.partStock(db, p.id).ledger.forEach(function (l) {
            if (!inRange(l.date, f)) return;
            var wo = l.ref ? F.findById(db.workOrders, l.ref) : null;
            out.push({ id: l.id, date: l.date, sku: p.sku, moveType: l.type, qty: l.qty, cost: l.cost, onHandAfter: l.onHand, reference: wo ? wo.number : (l.ref || '') });
          });
        });
        return out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      }
    },
    renewals: {
      columns: [['plate', 'text'], ['renewalType', 'enum'], ['provider', 'text'], ['reference', 'text'], ['expiryDate', 'date'], ['renewalStatus', 'enum'], ['daysLeft', 'int']],
      rows: function (db, f, ctx) {
        return (db.renewals || []).filter(function (r) { return vehOk(db, r.vehicleId, f); }).map(function (r) {
          var s = F.renewalStatus(r, ctx.today);
          return { id: r.id, plate: veh(db, r.vehicleId).plate, renewalType: r.type, provider: r.provider, reference: r.reference, expiryDate: r.expiryDate, renewalStatus: s.status, daysLeft: s.daysLeft };
        }).filter(function (r) { return !f.renewalStatus || r.renewalStatus === f.renewalStatus; });
      }
    },
    defects: {
      columns: [['plate', 'text'], ['reportedDate', 'date'], ['description', 'text'], ['severity', 'enum'], ['defectStatus', 'enum'], ['workOrder', 'text']],
      rows: function (db, f) {
        return (db.defects || []).filter(function (d) { return vehOk(db, d.vehicleId, f) && inRange(d.reportedDate, f); }).map(function (d) {
          var wo = d.workOrderId ? F.findById(db.workOrders, d.workOrderId) : null;
          return { id: d.id, plate: veh(db, d.vehicleId).plate, reportedDate: d.reportedDate, description: d.description, severity: d.severity, defectStatus: d.status, workOrder: wo ? wo.number : '' };
        });
      }
    },
    downtime: {
      columns: [['plate', 'text'], ['downtimeDays', 'int'], ['events', 'int'], ['mergedPeriods', 'int']],
      rows: function (db, f, ctx) {
        var from = f.from || C.addDays(C.addMonths(ctx.today, -12), 1), to = f.to || ctx.today;
        return (db.vehicles || []).filter(function (v) { return vehOk(db, v.id, f); }).map(function (v) {
          var d = F.downtimeDays(db, v.id, from, to, ctx.today);
          return { id: v.id, plate: v.plate, downtimeDays: d.days, events: d.rawCount, mergedPeriods: d.intervals.filter(function (i) { return i.end >= from && i.start <= to; }).length };
        });
      }
    }
  };

  /** Run a report definition {dataset, columns, filters, sort:{key,dir}}. */
  function run(db, def, ctx) {
    var ds = DATASETS[def.dataset]; if (!ds) throw new Error('unknown_dataset');
    var rows = ds.rows(db, def.filters || {}, ctx);
    var cols = (def.columns && def.columns.length ? def.columns : ds.columns.map(function (c) { return c[0]; }))
      .filter(function (k) { return ds.columns.some(function (c) { return c[0] === k; }); });
    if (def.sort && def.sort.key) {
      var k = def.sort.key, dir = def.sort.dir === 'desc' ? -1 : 1;
      rows.sort(function (a, b) {
        var x = a[k], y = b[k];
        if (x === y) return 0; if (x === null || x === undefined || x === '') return 1; if (y === null || y === undefined || y === '') return -1;
        return (x < y ? -1 : 1) * dir;
      });
    }
    var types = {}; ds.columns.forEach(function (c) { types[c[0]] = c[1]; });
    return { columns: cols, types: types, rows: rows };
  }

  WFP.reports = { DATASETS: DATASETS, run: run };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- engine/seed.js ---- */
/* WOLF Fleet Pro — deterministic SYNTHETIC sample data (no real company, people or vehicles).
 * Used for the guided "load sample data" option and the public demo. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core;

  function prng(seed) { var s = seed >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function emptyDB(settings) {
    return {
      schemaVersion: 1,
      settings: Object.assign({
        orgName: '', baseCurrency: 'USD', rates: {}, distanceUnit: 'km', volumeUnit: 'L', dateFormat: 'DMY',
        language: 'en', digits: 'latn', requireLogin: false, lanAccess: false,
        assumptions: Object.assign({}, WFP.finance.DEFAULT_ASSUMPTIONS),
        laborRate: 0, setupDone: false
      }, settings || {}),
      vehicles: [], odometer: [], schedules: [], workOrders: [], inspections: [], inspectionTemplates: [], defects: [],
      fuel: [], parts: [], stockMoves: [], transactions: [], renewals: [], users: [], audit: [], savedReports: [],
      counters: { workOrder: 0 }
    };
  }

  var MAKES = [['Toyota', 'Hilux', 'pickup'], ['Toyota', 'HiAce', 'van'], ['Isuzu', 'NPR', 'truck'], ['Hyundai', 'H-1', 'van'], ['Nissan', 'Patrol', 'car'], ['Mitsubishi', 'Canter', 'truck'], ['Ford', 'Transit', 'van'], ['Toyota', 'Corolla', 'car'], ['Hino', '300', 'truck'], ['Kia', 'K2700', 'pickup']];
  var DEPTS = ['Logistics', 'Rental', 'Projects', 'Field service'];
  var DRIVERS = ['Driver A-01', 'Driver A-02', 'Driver B-03', 'Driver B-04', 'Driver C-05', 'Driver C-06', 'Driver D-07', 'Pool'];
  var VIN_CH = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';

  function seed(opts) {
    opts = opts || {};
    var today = opts.today || C.todayISO();
    var n = opts.vehicles || 24;
    var R = prng(opts.seed || 20261220);
    var db = emptyDB({ orgName: opts.orgName || 'Sample Fleet Co. (synthetic)', baseCurrency: opts.currency || 'USD', setupDone: true, rates: { EUR: 1.08, SAR: 0.2667, AED: 0.2723 } });
    db.settings.assumptions.overheadMonthly = 450000; // 4,500.00 per month declared office/admin overhead
    db.settings.assumptions.overheadMethod = 'distance';
    db.settings.assumptions.downtimeDailyCost = 9000;
    db.settings.laborRate = 3500;
    var start = C.addMonths(today, -14);
    var id = function (p, i) { return p + '_s' + (i < 10 ? '00' : i < 100 ? '0' : '') + i; };

    // parts catalogue + opening stock
    var parts = [['OF-100', 'Oil filter', 'pcs', 12, 900], ['AF-210', 'Air filter', 'pcs', 8, 1400], ['EO-5W30', 'Engine oil 5W-30 (L)', 'L', 60, 650], ['BP-330', 'Brake pads (axle set)', 'set', 6, 5200], ['TY-265', 'Tyre 265/65R17', 'pcs', 8, 14500], ['WB-020', 'Wiper blade', 'pcs', 10, 750], ['BT-070', 'Battery 70Ah', 'pcs', 3, 11000], ['CL-010', 'Coolant (L)', 'L', 20, 400]];
    var seq = 0;
    parts.forEach(function (p, i) {
      db.parts.push({ id: id('part', i), sku: p[0], name: p[1], unit: p[2], minStock: p[3], location: 'Store A-' + (i + 1) });
      db.stockMoves.push({ id: id('mv', seq), partId: id('part', i), type: 'receive', qty: p[3] * 4, unitCost: p[4], date: start, seq: seq++, note: 'Opening stock' });
    });
    db.stockMoves.push({ id: id('mv', seq), partId: id('part', 0), type: 'receive', qty: 30, unitCost: 950, date: C.addMonths(today, -6), seq: seq++, note: 'PO-1042 (synthetic)' });
    db.transactions.push({ id: 'tx_parts1', date: C.addMonths(today, -6), vehicleId: null, kind: 'expense', category: 'parts_purchase', amount: 28500, currency: 'USD', note: 'PO-1042 oil filters (inventory)' });

    db.inspectionTemplates.push({ id: 'tpl_daily', name: 'Daily pre-trip check', items: ['Tyres & wheel nuts', 'Lights & indicators', 'Brakes', 'Fluid leaks', 'Mirrors & glass', 'Seat belts', 'Fire extinguisher', 'Body damage'] });

    for (var i = 0; i < n; i++) {
      var mk = MAKES[i % MAKES.length];
      var vid = id('veh', i);
      var inService = C.addDays(C.addMonths(today, -(18 + Math.floor(R() * 40))), Math.floor(R() * 25));
      var odo0 = 8000 + Math.floor(R() * 90000);
      var vin = ''; for (var k = 0; k < 17; k++) vin += VIN_CH[Math.floor(R() * VIN_CH.length)];
      var price = (mk[2] === 'truck' ? 4200000 : mk[2] === 'car' && mk[1] === 'Corolla' ? 1900000 : 3100000) + Math.floor(R() * 600000);
      var status = i === 5 ? 'in_shop' : i === n - 1 ? 'reserve' : 'active';
      var veh = {
        id: vid, plate: 'WF-' + (1001 + i), name: 'Unit ' + (101 + i), vin: vin, make: mk[0], model: mk[1], year: 2016 + Math.floor(R() * 9), type: mk[2],
        status: status, department: DEPTS[i % DEPTS.length], assignedTo: DRIVERS[i % DRIVERS.length], initialOdometer: odo0, inServiceDate: inService,
        purchasePrice: price, residualValue: Math.round(price * 0.25), usefulLifeMonths: 72, currency: 'USD', powertrain: 'diesel', tags: i % 3 === 0 ? ['long-haul'] : []
      };
      if (i === 7) { delete veh.purchasePrice; } // deliberately incomplete record (shows data warnings)
      db.vehicles.push(veh);

      // daily km profile: one vehicle runs hard and is old & costly
      var kmPerDay = 60 + Math.floor(R() * 160);
      var heavy = i === 2; var lossMaker = i === 11;
      var odo = odo0, d = C.isISODate(inService) && inService > start ? inService : start;
      var tank = mk[2] === 'truck' ? 140 : 75, per100 = (mk[2] === 'truck' ? 22 : mk[2] === 'car' ? 9.5 : 12.5) * (heavy ? 1.35 : 1);
      var fuelPrice = 92 + Math.floor(R() * 10); // per litre, minor units
      var lastFuelOdo = odo;
      while (d <= today) {
        var step = 5 + Math.floor(R() * 4);
        var nd = C.addDays(d, step); if (nd > today) break;
        odo += Math.round(kmPerDay * step * (0.8 + R() * 0.4)) * (i === 7 ? 0 : 1);
        if (i !== 7 || R() < 0.1) {
          var dist = odo - lastFuelOdo;
          var qty = Math.max(10, C.round(dist * per100 / 100 * (0.95 + R() * 0.1), 1));
          if (qty > tank) qty = tank;
          db.fuel.push({ id: id('fu', db.fuel.length), date: nd, vehicleId: vid, odometer: odo, quantity: qty, totalCost: C.mulMoney(fuelPrice, qty), currency: 'USD', fullTank: true, station: ['Station North', 'Station Port', 'Station Ring Rd'][Math.floor(R() * 3)] });
          lastFuelOdo = odo;
        }
        d = nd;
      }
      // monthly revenue (rental / transport income) — synthetic
      C.monthsBetween(C.addMonths(today, -12), today).forEach(function (m) {
        var dt = m + '-' + (m === today.slice(0, 7) ? today.slice(8) : '28');
        if (dt < inService || i === n - 1) return;
        var base = (mk[2] === 'truck' ? 460000 : mk[2] === 'car' ? 230000 : 340000) * (0.85 + R() * 0.3);
        if (lossMaker) base *= 0.5;
        if (i === 7) return; // no revenue recorded for the incomplete unit
        db.transactions.push({ id: id('tx', db.transactions.length), date: m + '-25' <= today ? m + '-25' : today, vehicleId: vid, kind: 'expense', category: 'driver_wages', amount: mk[2] === 'truck' ? 160000 : mk[2] === 'car' ? 110000 : 130000, currency: 'USD', note: 'Assigned driver wages (synthetic)' });
        db.transactions.push({ id: id('tx', db.transactions.length), date: dt, vehicleId: vid, kind: 'revenue', category: mk[2] === 'car' ? 'rental' : 'transport', amount: Math.round(base), currency: 'USD', note: 'Monthly contract (synthetic)' });
      });
      // insurance & registration expenses + renewals
      var insExp = C.addDays(today, -20 + Math.floor(R() * 200));
      db.renewals.push({ id: id('rn', db.renewals.length), vehicleId: vid, type: 'insurance', provider: 'Insurer ' + 'ABC'[i % 3], reference: 'POL-' + (5000 + i), expiryDate: insExp, remindDays: 30, cost: 95000 });
      db.renewals.push({ id: id('rn', db.renewals.length), vehicleId: vid, type: 'registration', provider: 'Traffic authority', reference: 'REG-' + (7000 + i), expiryDate: C.addDays(today, 5 + Math.floor(R() * 330)), remindDays: 21, cost: 18000 });
      db.transactions.push({ id: id('tx', db.transactions.length), date: C.addMonths(insExp, -12) > C.addMonths(today, -12) ? C.addMonths(insExp, -12) : C.addDays(C.addMonths(today, -11), i), vehicleId: vid, kind: 'expense', category: 'insurance', amount: 95000 + (heavy ? 30000 : 0), currency: 'USD', note: 'Annual policy (synthetic)', ref: id('rn', db.renewals.length - 2), refType: 'renewal' });
      // preventive schedules
      var lastSvcOdo = odo - Math.floor(R() * 11000);
      var lastSvcDate = C.addDays(today, -Math.floor(R() * 200));
      db.schedules.push({ id: id('sc', db.schedules.length), vehicleId: vid, task: 'Engine oil & filter', intervalDays: 180, intervalDistance: 10000, soonDays: 14, soonDistance: 1000, lastDate: lastSvcDate, lastOdometer: lastSvcOdo, recurring: true, active: true, partsTemplate: [{ partId: id('part', 0), qty: 1 }, { partId: id('part', 2), qty: mk[2] === 'truck' ? 12 : 6 }] });
      db.schedules.push({ id: id('sc', db.schedules.length), vehicleId: vid, task: 'Brake inspection', intervalDays: 365, intervalDistance: 40000, soonDays: 30, soonDistance: 2500, lastDate: C.addDays(today, -Math.floor(R() * 400)), lastOdometer: odo - Math.floor(R() * 42000), recurring: true, active: true });
      db.schedules.push({ id: id('sc', db.schedules.length), vehicleId: vid, task: 'Annual safety inspection', intervalDays: 365, intervalDistance: 0, soonDays: 30, soonDistance: 0, lastDate: C.addDays(today, -Math.floor(R() * 380)), lastOdometer: null, recurring: true, active: true });

      // completed work orders over the year
      var woCount = 2 + Math.floor(R() * 3) + (heavy ? 4 : 0) + (lossMaker ? 2 : 0);
      for (var w = 0; w < woCount; w++) {
        var opened = C.addDays(C.addMonths(today, -12), Math.floor(R() * 330));
        if (opened < inService) opened = C.addDays(inService, 10 + w * 20);
        if (opened > today) continue;
        var done = C.addDays(opened, Math.floor(R() * 4));
        if (done > today) done = today;
        db.counters.workOrder++;
        var woId = id('wo', db.workOrders.length);
        var odoAt = nearestOdo(db, vid, done);
        var titles = ['Oil & filter service', 'Brake pads replaced', 'Tyre replacement', 'Suspension repair', 'Electrical fault', 'Cooling system repair', 'Clutch repair'];
        var title = titles[Math.floor(R() * titles.length)];
        var hours = 1 + Math.floor(R() * 6) + (heavy ? 4 : 0);
        db.workOrders.push({
          id: woId, number: 'WO-' + (1000 + db.counters.workOrder), vehicleId: vid, title: title, status: 'completed', priority: ['low', 'normal', 'high'][Math.floor(R() * 3)],
          openedDate: opened, completedDate: done, odometer: odoAt, currency: 'USD',
          labour: [{ who: 'Workshop', hours: hours, rate: 3500 }], external: R() < 0.3 ? [{ vendor: 'External garage (synthetic)', amount: Math.round(15000 + R() * 120000 * (heavy ? 2 : 1)) }] : [],
          downStart: opened, downEnd: done, defectIds: [], scheduleIds: [], notes: ''
        });
        var partIdx = title.indexOf('Brake') >= 0 ? 3 : title.indexOf('Tyre') >= 0 ? 4 : title.indexOf('Oil') >= 0 ? 0 : -1;
        if (partIdx >= 0) {
          var q = partIdx === 4 ? 2 : 1;
          var mv = { id: id('mv', seq), partId: id('part', partIdx), type: 'issue', qty: q, date: done, seq: seq++, ref: woId };
          if (WFP.fleet.canIssue(db.stockMoves.filter(function (m) { return m.partId === mv.partId; }), q, done).ok) db.stockMoves.push(mv);
        }
      }
    }
    // one open work order with an ongoing downtime + a defect from an inspection
    var v5 = db.vehicles[Math.min(5, n - 1)];
    db.counters.workOrder++;
    db.workOrders.push({ id: 'wo_open1', number: 'WO-' + (1000 + db.counters.workOrder), vehicleId: v5.id, title: 'Gearbox noise — diagnosis', status: 'in_progress', priority: 'high', openedDate: C.addDays(today, -3), completedDate: null, odometer: null, currency: 'USD', labour: [{ who: 'Workshop', hours: 3, rate: 3500 }], external: [], downStart: C.addDays(today, -3), downEnd: null, defectIds: ['df_1'], scheduleIds: [], notes: '' });
    db.inspections.push({ id: 'in_1', vehicleId: v5.id, templateId: 'tpl_daily', date: C.addDays(today, -3), inspector: 'Driver B-04', odometer: null, items: db.inspectionTemplates[0].items.map(function (t, j) { return { label: t, result: j === 2 ? 'fail' : 'pass', note: j === 2 ? 'Grinding noise when braking / gear change' : '' }; }) });
    db.defects.push({ id: 'df_1', vehicleId: v5.id, reportedDate: C.addDays(today, -3), description: 'Grinding noise from gearbox area', severity: 'major', status: 'in_repair', source: 'in_1', workOrderId: 'wo_open1' });
    db.defects.push({ id: 'df_2', vehicleId: db.vehicles[Math.min(3, n - 1)].id, reportedDate: C.addDays(today, -1), description: 'Left mirror cracked', severity: 'minor', status: 'open', source: null, workOrderId: null });
    // a company-level overhead expense (not attributed to a vehicle; overhead assumption covers it)
    db.transactions.push({ id: 'tx_office', date: C.addDays(today, -15), vehicleId: null, kind: 'expense', category: 'overhead', amount: 450000, currency: 'USD', note: 'Office & admin (synthetic)' });
    return db;
  }
  function nearestOdo(db, vid, date) {
    var best = null;
    db.fuel.forEach(function (f) { if (f.vehicleId === vid && f.date <= date && (!best || f.date >= best.date)) best = f; });
    return best ? best.odometer : null;
  }

  WFP.seed = { emptyDB: emptyDB, seed: seed, prng: prng };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- app/i18n.js ---- */
/* WOLF Fleet Pro — UI strings. English is the default; Arabic is complete and RTL. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var en = {
    app_name: 'WOLF Fleet Pro', tagline: 'Fleet maintenance, costs and vehicle financials — offline',
    skip: 'Skip to content', menu: 'Menu', theme_dark: 'Dark mode', band_ops: 'Operational status', band_profit: 'Profitability', band_history: 'Vehicle history', band_history_sub: 'Latest work across the fleet. Open a vehicle for its full record.', lowest_contribution: 'Vehicles by contribution, lowest first', vehicle_history: 'Vehicle history', close: 'Close', save: 'Save', cancel: 'Cancel', delete: 'Delete', edit: 'Edit', add: 'Add', new: 'New',
    search: 'Search', filter: 'Filter', all: 'All', none: 'None', yes: 'Yes', no: 'No', actions: 'Actions', details: 'Details', back: 'Back',
    confirm: 'Confirm', loading: 'Loading…', saved: 'Saved', deleted: 'Deleted', error: 'Something went wrong', retry: 'Try again',
    required: 'Required', optional: 'optional', from: 'From', to: 'To', apply: 'Apply', reset: 'Reset', export: 'Export', print: 'Print / Save as PDF',
    select_all: 'Select all', selected_n: '{n} selected', no_records: 'No records yet.', no_match: 'Nothing matches these filters.', showing_n: 'Showing {n} of {total}',
    language: 'Language', english: 'English', arabic: 'العربية', notes: 'Notes', status: 'Status', date: 'Date', vehicle: 'Vehicle', amount: 'Amount', currency: 'Currency',
    total: 'Total', type: 'Type', name: 'Name', description: 'Description', reference: 'Reference', provider: 'Provider', category: 'Category', kind: 'Kind',
    demo_banner: 'Public demo — synthetic sample data stored only in this browser. Some product features are limited.', demo_reset: 'Reset demo data', demo_buy: 'Get the full version',
    demo_limited: 'Available in the full version', demo_import_cap: 'The demo imports the first 200 rows of a file; the full version imports up to 20,000.', choose_file: 'Choose file', no_file_chosen: 'No file chosen', demo_cap: 'The demo is limited to {n} vehicles.',
    // nav
    nav_dashboard: 'Dashboard', nav_vehicles: 'Vehicles', nav_maintenance: 'Maintenance', nav_workorders: 'Work orders', nav_inspections: 'Inspections', nav_defects: 'Defects',
    nav_fuel: 'Fuel', nav_parts: 'Parts & stock', nav_costs: 'Costs & revenue', nav_renewals: 'Renewals', nav_finance: 'Financial intelligence', nav_scenarios: 'Keep / repair / replace',
    nav_reports: 'Reports', nav_import: 'Import', nav_data: 'Backup & data', nav_settings: 'Settings', nav_users: 'Users & roles', nav_audit: 'Audit log', nav_help: 'Help & license',
    nav_group_ops: 'Operations', nav_group_money: 'Money', nav_group_admin: 'Administration',
    // setup / auth
    setup_title: 'Welcome to WOLF Fleet Pro', setup_intro: 'Set up your fleet workspace. Everything is stored on this computer; no account or internet connection is needed.',
    org_name: 'Organization name', base_currency: 'Base currency', distance_unit: 'Distance unit', volume_unit: 'Fuel volume unit', date_format: 'Date entry format',
    km: 'Kilometres (km)', mi: 'Miles (mi)', litres: 'Litres', gallons: 'Gallons', dmy: 'DD/MM/YYYY', mdy: 'MM/DD/YYYY',
    start_empty: 'Start with an empty fleet', start_sample: 'Explore with synthetic sample data first', setup_go: 'Create workspace',
    admin_account: 'Administrator sign-in (recommended)', admin_hint: 'Protects this workspace on a shared computer. You can add more users later.',
    username: 'Username', password: 'Password', password_again: 'Repeat password', sign_in: 'Sign in', sign_out: 'Sign out', signed_in_as: 'Signed in as {u} ({r})',
    bad_login: 'Username or password is incorrect.', pw_min_length_10: 'Use at least 10 characters.', pw_letters_and_digits: 'Use letters and digits.', pw_mismatch: 'Passwords do not match.',
    login_locked: 'Too many attempts. Wait {s} seconds.', require_login: 'Require sign-in on this computer',
    auth_note: 'Sign-in protects the app on a shared computer. Data is stored locally in the browser profile and is not encrypted at rest; protect the Windows account and use backups.',
    // dashboard
    kpi_active: 'Active vehicles', kpi_overdue: 'Maintenance overdue / due', kpi_open_wo: 'Open work orders', kpi_renewals: 'Renewals expired / due soon',
    kpi_cost30: 'Direct costs, last 30 days', kpi_cpd: 'Cost per {u}, last 90 days', kpi_downtime: 'Downtime days, last 30 days', kpi_low_stock: 'Parts below minimum',
    due_now: 'Needs attention', flagged_vehicles: 'Vehicles to review (last 12 months)', monthly_costs: 'Monthly direct costs (last 12 months)', view_all: 'View all',
    nothing_due: 'Nothing is overdue or due. Good.', getting_started: 'Getting started', gs_1: 'Add vehicles (or import a CSV/Excel list)', gs_2: 'Create maintenance schedules', gs_3: 'Log fuel and costs, then open Financial intelligence',
    // vehicles
    plate: 'Plate / registration', vin: 'VIN', make: 'Make', model: 'Model', year: 'Year', department: 'Department / branch', assigned_to: 'Assigned to',
    odometer: 'Odometer', initial_odometer: 'Odometer at start', in_service_date: 'In-service date', purchase_price: 'Purchase price', residual_value: 'Residual value',
    useful_life: 'Useful life (months)', powertrain: 'Powertrain', tags: 'Tags (comma separated)', disposed_date: 'Disposed date', unit_name: 'Unit name',
    add_vehicle: 'Add vehicle', edit_vehicle: 'Edit vehicle', vehicle_detail: 'Vehicle details', bulk_status: 'Set status', bulk_assign: 'Assign', bulk_department: 'Set department', bulk_tag: 'Add tag', bulk_delete: 'Delete selected', bulk_schedule: 'Add schedule to selected',
    confirm_delete_n: 'Delete {n} records? This cannot be undone (an audit entry is kept).', confirm_delete_n_one: 'Delete 1 record? This cannot be undone (an audit entry is kept).', odometer_reading: 'Add odometer reading', current_odometer: 'Current odometer',
    vt_car: 'Car', vt_van: 'Van', vt_truck: 'Truck', vt_bus: 'Bus', vt_pickup: 'Pickup', vt_equipment: 'Equipment', vt_motorcycle: 'Motorcycle', vt_other: 'Other',
    vs_active: 'Active', vs_in_shop: 'In shop', vs_out_of_service: 'Out of service', vs_reserve: 'Reserve', vs_disposed: 'Disposed',
    pt_diesel: 'Diesel', pt_petrol: 'Petrol', pt_hybrid: 'Hybrid', pt_electric: 'Electric', pt_lpg: 'LPG/CNG',
    tab_overview: 'Overview', tab_history: 'Service history', tab_money: 'Financials', tab_odometer: 'Odometer log',
    // maintenance
    task: 'Service task', interval_days: 'Every (days)', interval_distance: 'Every (distance)', soon_days: 'Warn days before', soon_distance: 'Warn distance before',
    last_date: 'Last done (date)', last_odometer: 'Last done (odometer)', recurring: 'Recurring', active: 'Active', due_date: 'Due date', due_odometer: 'Due at odometer',
    days_left: 'Days left', distance_left: 'Distance left', over_by: '{v} overdue', days_over: '{d} overdue', in_days: 'in {d}', due_today_txt: 'due today', add_schedule: 'Add schedule', due_list: 'Due list', schedules: 'Schedules',
    ds_overdue: 'Overdue', ds_due: 'Due', ds_soon: 'Due soon', ds_ok: 'OK', ds_unknown: 'Needs data', create_wo: 'Create work order', mark_done: 'Record as done',
    schedule_needs_interval: 'Set a time interval, a distance interval, or both.',
    // work orders
    wo_number: 'WO #', title: 'Title', priority: 'Priority', opened: 'Opened', completed: 'Completed', labour: 'Labour', parts: 'Parts', external: 'External services',
    hours: 'Hours', rate: 'Rate', vendor: 'Vendor', add_line: 'Add line', issue_part: 'Issue part from stock', qty: 'Qty', down_start: 'Downtime start', down_end: 'Downtime end',
    complete_wo: 'Complete work order', reopen: 'Reopen', linked_schedules: 'Schedules this work completes', linked_defects: 'Defects fixed by this work',
    wo_open: 'Open', wo_in_progress: 'In progress', wo_completed: 'Completed', wo_cancelled: 'Cancelled', pr_low: 'Low', pr_normal: 'Normal', pr_high: 'High', pr_critical: 'Critical',
    wo_cost: 'Work order cost', return_part: 'Return to stock', completion_odometer: 'Odometer at completion', add_wo: 'New work order',
    // inspections & defects
    inspection_template: 'Checklist', inspector: 'Inspector', new_inspection: 'New inspection', result: 'Result', pass: 'Pass', fail: 'Fail', na: 'N/A',
    insp_passed: 'Passed', insp_failed: '{n} items failed', insp_failed_one: '1 item failed', insp_unanswered: 'Answer every item before saving.', templates: 'Checklists', add_template: 'Add checklist', items_one_per_line: 'Items (one per line)',
    severity: 'Severity', sev_minor: 'Minor', sev_major: 'Major', sev_critical: 'Critical', reported: 'Reported', df_open: 'Open', df_in_repair: 'In repair', df_fixed: 'Fixed', df_deferred: 'Deferred',
    add_defect: 'Report defect', defects_created: '{n} defects created from failed items.', defects_created_one: '1 defect created from a failed item.',
    // fuel
    quantity: 'Quantity', total_cost: 'Total cost', unit_price: 'Unit price', full_tank: 'Full tank', station: 'Station / vendor', add_fuel: 'Log fuel', economy: 'Fuel economy',
    per100: '{v} per 100 {u}', economy_note: 'Calculated between consecutive full-tank fills only.', help_fuel_note: 'Fuel consumption is calculated only between two consecutive full-tank fills.',
    // parts
    sku: 'SKU / part no.', unit: 'Unit', min_stock: 'Minimum stock', location: 'Location', on_hand: 'On hand', avg_cost: 'Average cost', stock_value: 'Stock value',
    receive: 'Receive', adjust: 'Adjust', movements: 'Movements', unit_cost: 'Unit cost', add_part: 'Add part', below_min: 'Below minimum', direction: 'Direction', dir_in: 'Increase', dir_out: 'Decrease',
    mv_receive: 'Receive', mv_issue: 'Issue', mv_adjust: 'Adjust', mv_return: 'Return', insufficient_stock: 'Not enough stock (on hand: {n}).',
    // costs
    revenue: 'Revenue', expense: 'Expense', add_tx: 'Add entry', company_level: 'Company level (no vehicle)',
    cat_fuel: 'Fuel', cat_maintenance: 'Maintenance', cat_insurance: 'Insurance', cat_registration: 'Registration & permits', cat_tolls: 'Tolls & parking', cat_driver_wages: 'Driver wages',
    cat_lease: 'Lease / finance payment', cat_rental: 'Rental income', cat_transport: 'Transport income', cat_other: 'Other', cat_overhead: 'Overhead', cat_parts_purchase: 'Parts purchase (inventory)', cat_vehicle_purchase: 'Vehicle purchase (capital)', cat_fines: 'Fines',
    tx_note: 'Fuel and work-order costs are counted from their own logs. Parts purchases go to inventory and are charged to vehicles when issued. Vehicle purchases are capital (use depreciation).',
    // renewals
    renewal_type: 'Renewal type', expiry: 'Expiry date', remind_days: 'Remind days before', rt_insurance: 'Insurance', rt_registration: 'Registration', rt_permit: 'Permit', rt_inspection: 'Statutory inspection', rt_other: 'Other',
    rs_expired: 'Expired', rs_soon: 'Due soon', rs_ok: 'Valid', rs_unknown: 'No date', renew: 'Renew', new_expiry: 'New expiry date', record_cost: 'Record the cost as an expense entry', add_renewal: 'Add renewal',
    // finance
    fin_title: 'Financial intelligence', fin_intro: 'Revenue and attributable costs per vehicle, from your own records. Results after allocations depend on the assumptions below; they are not accounting net profit.',
    period: 'Period', last_30: 'Last 30 days', last_90: 'Last 90 days', last_12m: 'Last 12 months', ytd: 'Year to date', custom: 'Custom',
    assumptions: 'Assumptions (editable)', dep_enabled: 'Include straight-line depreciation', overhead_monthly: 'Declared overhead per month', overhead_method: 'Allocate overhead by',
    om_equal: 'Equal share per vehicle', om_distance: 'Distance driven', om_revenue: 'Revenue', om_none: 'Do not allocate', downtime_daily: 'Downtime cost per day (opportunity)', include_downtime: 'Include downtime cost in result', high_factor: 'Flag cost per distance above median ×',
    fuel_cost: 'Fuel', maint_cost: 'Maintenance', other_cost: 'Other direct', direct_cost: 'Direct costs', contribution: 'Contribution (revenue − direct costs)', depreciation: 'Depreciation', overhead: 'Allocated overhead',
    downtime_cost: 'Downtime cost', result_alloc: 'Result after declared allocations', distance: 'Distance', cost_per: 'Direct cost per {u}', full_cost_per: 'Full cost per {u}', margin: 'Contribution margin',
    downtime_days: 'Downtime days', data_warnings: 'Data warnings', flags: 'Flags', trace: 'Show source records', trace_title: 'Where these numbers come from', excluded: 'Excluded (not counted)',
    fleet_total: 'Fleet total', incomplete_n: '{n} vehicles have incomplete data — check warnings before deciding.', incomplete_n_one: '1 vehicle has incomplete data — check warnings before deciding.', not_net_profit: 'Not net profit: allocations are your declared assumptions.',
    sc_pick_hint: 'Choose a vehicle above to compare keeping, repairing or replacing it.', sc_suggest: 'Vehicles the financial analysis flags for review:',
    fl_high_cost: 'High cost per distance', fl_negative_contribution: 'Negative contribution', fl_negative_after_allocations: 'Negative after allocations', fl_incomplete_data: 'Incomplete data',
    w_no_opening_odometer: 'No odometer reading at period start (distance may be understated)', w_zero_distance: 'No distance recorded', w_missing_depreciation_inputs: 'Depreciation inputs missing (price, life or in-service date)',
    w_residual_above_price: 'Residual value is above purchase price', w_no_revenue: 'No revenue recorded', w_no_fuel_records: 'Distance recorded but no fuel entries', w_pending_work_orders: 'Open work orders not yet counted',
    w_missing_rate: 'Some entries are in a currency without an exchange rate (excluded)', w_possible_duplicate: 'A fuel expense entry duplicates the fuel log (excluded)', w_negative_expense: 'A negative expense entry is included',
    w_overhead_fallback_equal_distance: 'No distance recorded in the period; overhead allocated equally instead.', w_overhead_fallback_equal_revenue: 'No revenue in the period; overhead allocated equally instead.',
    x_capital_use_depreciation: 'Vehicle purchase — capital, covered by depreciation', x_inventory_purchase: 'Parts purchase — inventory, charged when issued', x_linked_record_counted: 'Linked to a fuel or work-order record already counted',
    x_duplicate_of_fuel_log: 'Duplicate of a fuel log entry', x_missing_rate: 'No exchange rate for this currency', trend: 'Monthly trend', source_odometer: 'Odometer readings used',
    // scenarios
    sc_title: 'Keep / repair / replace comparison', sc_intro: 'Compare options over a horizon using your own assumptions. “Keep” is filled from the last 12 months of this vehicle; enter your repair quote and replacement price. Every field can be changed. This tool compares; it does not decide.',
    horizon: 'Horizon (months)', monthly_distance: 'Expected distance per month', monthly_revenue: 'Expected revenue per month', daily_rev_risk: 'Revenue lost per downtime day',
    opt_keep: 'Keep as is', opt_repair: 'Major repair', opt_replace: 'Replace', monthly_running: 'Running cost per month', annual_increase: 'Yearly cost increase %', one_off: 'One-off cost (repair / new vehicle price)',
    downtime_days_opt: 'Downtime days', cash_in_now: 'Cash in now (sale / trade-in)', residual_horizon: 'Value at end of horizon', net_cost: 'Net cost over horizon', position: 'Revenue − net cost',
    delta_lowest: 'Difference vs lowest net cost', sc_basis: 'Defaults based on {m} months of history.', sc_basis_one: 'Defaults based on 1 month of history.', sc_disclaimer: 'Lowest net cost under these assumptions is shown for comparison only. Check the inputs, quotes and data warnings; the decision is yours.',
    lowest: 'Lowest under these assumptions', compare_options: 'Compare options', option: 'Option', running_total: 'Running costs over horizon', scw_repair_cost_missing: 'Enter the repair quote (one-off cost) for “Major repair” and the running cost you expect after it.', scw_replace_price_missing: 'Enter the price of the replacement vehicle (one-off cost) and its expected running cost.', scw_distance_missing: 'Enter the expected distance per month to compare cost per distance.',
    // reports
    rep_title: 'Reports', dataset: 'Report', columns: 'Columns', sort_by: 'Sort by', ascending: 'Ascending', descending: 'Descending', run: 'Run report', save_preset: 'Save as preset', presets: 'Saved presets',
    export_csv: 'CSV', export_xlsx: 'Excel (.xlsx)', rows_n: '{n} rows', rows_n_one: '1 row', preset_name: 'Preset name', print_note: 'PDF: use Print and choose “Save as PDF”.',
    ds_vehicles: 'Vehicle register', ds_maintenance_due: 'Maintenance due', ds_work_orders: 'Work orders', ds_service_history: 'Service history', ds_fuel: 'Fuel log', ds_fuel_economy: 'Fuel economy',
    ds_vehicle_financials: 'Vehicle financials', ds_costs_ledger: 'Costs & revenue ledger', ds_parts_stock: 'Parts stock', ds_stock_movements: 'Stock movements', ds_renewals: 'Renewals', ds_defects: 'Defects', ds_downtime: 'Downtime',
    col_number: 'WO #', col_task: 'Task', col_dueStatus: 'Due status', col_woStatus: 'Status', col_defectStatus: 'Status', col_renewalStatus: 'Status', col_renewalType: 'Type', col_moveType: 'Movement', col_onHandAfter: 'On hand after',
    col_segments: 'Segments', col_belowMin: 'Below min', col_events: 'Work orders', col_mergedPeriods: 'Merged periods', col_reportedDate: 'Reported', col_workOrder: 'Work order', col_dataWarnings: 'Data warnings', col_cost: 'Cost',
    // import
    imp_title: 'Guided import', imp_intro: 'Import CSV or Excel (.xlsx). You will map columns, preview every row and fix errors before anything is saved.',
    imp_kind: 'What are you importing?', imp_file: 'Choose file', imp_map: 'Map columns', imp_preview: 'Preview & validate', imp_valid_n: '{n} valid', imp_invalid_n: '{n} with errors',
    imp_do: 'Import {n} valid rows', imp_do_one: 'Import 1 valid row', imp_all_or_nothing: 'Import only if every row is valid', imp_done: 'Imported {n} rows.', imp_done_one: 'Imported 1 row.', imp_template: 'Download a template', imp_ignore: '— not imported —',
    imp_limits: 'Limits: up to 5 MB and 20,000 rows per file. Formulas are not evaluated.', row: 'Row', errors: 'Errors',
    e_required: 'required', e_number: 'must be a number', e_integer: 'must be a whole number', e_money: 'must be an amount', e_date: 'must be a date', e_enum: 'must be one of: {v}', e_duplicate: 'already exists',
    e_duplicate_in_file: 'repeated in this file', e_unknown_vehicle: 'no vehicle with this plate', e_vin_format: 'VIN must be 11–17 letters/digits (no I, O, Q)', e_too_long: 'too long', e_non_negative: 'cannot be negative',
    e_missing_required_columns: 'Map the required columns: {v}', e_too_many_rows: 'Too many rows for one file.', e_file_too_large: 'The file is larger than 5 MB.', e_not_zip: 'This is not a valid .xlsx file.',
    e_zip_bomb: 'The file expands to an unsafe size and was rejected.', e_unsafe_path: 'The file contains unsafe paths and was rejected.', e_bad_zip: 'The .xlsx file is damaged.', e_no_sheet: 'No worksheet found.',
    e_unsupported_compression: 'Unsupported .xlsx compression.', e_inflate_unavailable: 'This browser cannot read .xlsx files; save as CSV instead.', e_too_many_entries: 'The .xlsx file has too many parts.', e_odo_lower: 'lower than an earlier reading ({v})', e_odo_higher: 'higher than a later reading ({v})', e_date_order: 'end must be after start',
    // data
    data_title: 'Backup & data', backup_now: 'Download backup', backup_note: 'A backup is one .json file with a SHA-256 checksum. Keep copies outside this computer.',
    restore: 'Restore from backup', restore_warn: 'Restoring replaces ALL current data with the backup. Download a backup of the current data first.', restore_ok: 'Backup restored ({n} vehicles).', restore_ok_one: 'Backup restored (1 vehicle).',
    e_backup_checksum_mismatch: 'The backup checksum does not match: the file was changed or damaged. Nothing was restored.', e_backup_not_json: 'This is not a backup file.', e_backup_wrong_format: 'This is not a WOLF Fleet Pro backup.',
    e_backup_unsupported_version: 'This backup was made by a newer version.', e_backup_no_data: 'The backup has no data.', e_backup_too_large: 'The backup file is too large.',
    last_backup: 'Last backup: {d}', never: 'never', storage_used: 'Stored data: {s}', wipe: 'Erase all data on this computer', wipe_confirm: 'Type ERASE to confirm', load_sample: 'Load synthetic sample data (replaces current data)',
    other_window: 'Data was changed in another window. Reload to see the latest data before editing.', reload: 'Reload', storage_fallback: 'Browser database unavailable; using limited local storage.',
    // settings
    settings_title: 'Settings', rates: 'Exchange rates (1 unit = ? base)', add_rate: 'Add rate', labour_rate: 'Default labour rate per hour', digits: 'Digits', digits_latn: '0123', digits_arab: '٠١٢٣',
    lan_access: 'Network (LAN) access', lan_note: 'Off. V1 runs on one computer. LAN sharing is not included in this version.', settings_saved: 'Settings saved.',
    // users & audit
    users_title: 'Users & roles', role: 'Role', role_admin: 'Administrator', role_manager: 'Manager', role_mechanic: 'Mechanic', role_viewer: 'Viewer', add_user: 'Add user', reset_password: 'Set new password',
    roles_note: 'Administrator: everything. Manager: all records, finance, import and reports. Mechanic: maintenance, work orders, inspections, fuel and parts. Viewer: read and export only.',
    last_admin: 'At least one administrator must remain.', no_permission: 'Your role does not allow this action.', audit_title: 'Audit log', when: 'When', who: 'Who', what: 'What', record: 'Record', changes: 'Changes',
    a_create: 'Created', a_update: 'Updated', a_delete: 'Deleted', a_import: 'Imported', a_restore: 'Restored backup', a_login: 'Signed in', a_logout: 'Signed out', a_settings: 'Changed settings', a_bulk: 'Bulk change', a_complete: 'Completed', a_wipe: 'Erased data', a_seed: 'Loaded sample data',
    // help
    help_title: 'Help & license', offline_note: 'WOLF Fleet Pro runs fully offline after installation. It sends no data anywhere and has no telemetry.',
    license_summary: 'Commercial license: one licensed organization, unlimited vehicles and users inside that organization, for the purchased version. No resale or redistribution.',
    version: 'Version', data_location: 'Your data is stored in this browser profile on this computer. Use Backup & data to keep copies.',
    print_header: 'Printed {d}', page_size_note: '',
    entity_vehicles: 'Vehicle', entity_schedules: 'Schedule', entity_workOrders: 'Work order', entity_inspections: 'Inspection', entity_defects: 'Defect', entity_fuel: 'Fuel entry', entity_parts: 'Part', entity_stockMoves: 'Stock movement',
    entity_transactions: 'Cost/revenue entry', entity_renewals: 'Renewal', entity_users: 'User', entity_settings: 'Settings', entity_odometer: 'Odometer reading', entity_inspectionTemplates: 'Checklist', entity_savedReports: 'Report preset', entity_data: 'Data'
  };

  var ar = {
    app_name: 'WOLF Fleet Pro', tagline: 'صيانة الأسطول والتكاليف والأداء المالي لكل مركبة — بدون إنترنت',
    skip: 'انتقل إلى المحتوى', menu: 'القائمة', theme_dark: 'الوضع الداكن', band_ops: 'حالة التشغيل', band_profit: 'الربحية', band_history: 'سجل المركبات', band_history_sub: 'آخر الأعمال على الأسطول. افتح أي مركبة لسجلها الكامل.', lowest_contribution: 'المركبات حسب المساهمة، الأقل أولاً', vehicle_history: 'سجل المركبة', close: 'إغلاق', save: 'حفظ', cancel: 'إلغاء', delete: 'حذف', edit: 'تعديل', add: 'إضافة', new: 'جديد',
    search: 'بحث', filter: 'تصفية', all: 'الكل', none: 'لا شيء', yes: 'نعم', no: 'لا', actions: 'إجراءات', details: 'التفاصيل', back: 'رجوع',
    confirm: 'تأكيد', loading: 'جارٍ التحميل…', saved: 'تم الحفظ', deleted: 'تم الحذف', error: 'حدث خطأ', retry: 'حاول مرة أخرى',
    required: 'مطلوب', optional: 'اختياري', from: 'من', to: 'إلى', apply: 'تطبيق', reset: 'إعادة ضبط', export: 'تصدير', print: 'طباعة / حفظ PDF',
    select_all: 'تحديد الكل', selected_n: 'تم تحديد {n}', no_records: 'لا توجد سجلات بعد.', no_match: 'لا توجد نتائج مطابقة لهذه التصفية.', showing_n: 'عرض {n} من {total}',
    language: 'اللغة', english: 'English', arabic: 'العربية', notes: 'ملاحظات', status: 'الحالة', date: 'التاريخ', vehicle: 'المركبة', amount: 'المبلغ', currency: 'العملة',
    total: 'الإجمالي', type: 'النوع', name: 'الاسم', description: 'الوصف', reference: 'المرجع', provider: 'الجهة', category: 'التصنيف', kind: 'النوع',
    demo_banner: 'عرض تجريبي عام — بيانات تجريبية مصطنعة محفوظة في هذا المتصفح فقط. بعض مزايا المنتج محدودة.', demo_reset: 'إعادة البيانات التجريبية', demo_buy: 'احصل على النسخة الكاملة',
    demo_limited: 'متاح في النسخة الكاملة', demo_import_cap: 'العرض التجريبي يستورد أول 200 صف من الملف فقط؛ النسخة الكاملة تستورد حتى 20,000 صف.', choose_file: 'اختر ملفًا', no_file_chosen: 'لم يتم اختيار ملف', demo_cap: 'العرض التجريبي محدود بـ {n} مركبة.',
    nav_dashboard: 'لوحة التحكم', nav_vehicles: 'المركبات', nav_maintenance: 'الصيانة الدورية', nav_workorders: 'أوامر العمل', nav_inspections: 'الفحوصات', nav_defects: 'الأعطال',
    nav_fuel: 'الوقود', nav_parts: 'قطع الغيار والمخزون', nav_costs: 'التكاليف والإيرادات', nav_renewals: 'التجديدات', nav_finance: 'التحليل المالي', nav_scenarios: 'إبقاء / إصلاح / استبدال',
    nav_reports: 'التقارير', nav_import: 'الاستيراد', nav_data: 'النسخ الاحتياطي والبيانات', nav_settings: 'الإعدادات', nav_users: 'المستخدمون والصلاحيات', nav_audit: 'سجل التدقيق', nav_help: 'المساعدة والترخيص',
    nav_group_ops: 'التشغيل', nav_group_money: 'المال', nav_group_admin: 'الإدارة',
    setup_title: 'مرحبًا بك في WOLF Fleet Pro', setup_intro: 'جهّز مساحة عمل أسطولك. كل البيانات تُحفظ على هذا الجهاز، ولا تحتاج حسابًا أو اتصالًا بالإنترنت.',
    org_name: 'اسم المنشأة', base_currency: 'العملة الأساسية', distance_unit: 'وحدة المسافة', volume_unit: 'وحدة حجم الوقود', date_format: 'صيغة إدخال التاريخ',
    km: 'كيلومتر (كم)', mi: 'ميل', litres: 'لتر', gallons: 'جالون', dmy: 'يوم/شهر/سنة', mdy: 'شهر/يوم/سنة',
    start_empty: 'ابدأ بأسطول فارغ', start_sample: 'جرّب أولًا ببيانات تجريبية مصطنعة', setup_go: 'إنشاء مساحة العمل',
    admin_account: 'دخول المدير (موصى به)', admin_hint: 'يحمي مساحة العمل على جهاز مشترك. يمكنك إضافة مستخدمين لاحقًا.',
    username: 'اسم المستخدم', password: 'كلمة المرور', password_again: 'أعد كتابة كلمة المرور', sign_in: 'تسجيل الدخول', sign_out: 'تسجيل الخروج', signed_in_as: 'مسجّل باسم {u} ({r})',
    bad_login: 'اسم المستخدم أو كلمة المرور غير صحيحة.', pw_min_length_10: 'استخدم 10 أحرف على الأقل.', pw_letters_and_digits: 'استخدم حروفًا وأرقامًا.', pw_mismatch: 'كلمتا المرور غير متطابقتين.',
    login_locked: 'محاولات كثيرة. انتظر {s} ثانية.', require_login: 'طلب تسجيل الدخول على هذا الجهاز',
    auth_note: 'تسجيل الدخول يحمي البرنامج على جهاز مشترك. البيانات محفوظة محليًا في ملف المتصفح وغير مشفّرة؛ احمِ حساب ويندوز واحتفظ بنسخ احتياطية.',
    kpi_active: 'المركبات العاملة', kpi_overdue: 'صيانة متأخرة / مستحقة', kpi_open_wo: 'أوامر عمل مفتوحة', kpi_renewals: 'تجديدات منتهية / قريبة',
    kpi_cost30: 'التكاليف المباشرة آخر 30 يومًا', kpi_cpd: 'التكلفة لكل {u} آخر 90 يومًا', kpi_downtime: 'أيام التوقف آخر 30 يومًا', kpi_low_stock: 'قطع تحت الحد الأدنى',
    due_now: 'تحتاج متابعة', flagged_vehicles: 'مركبات تحتاج مراجعة (آخر 12 شهرًا)', monthly_costs: 'التكاليف المباشرة الشهرية (آخر 12 شهرًا)', view_all: 'عرض الكل',
    nothing_due: 'لا يوجد شيء متأخر أو مستحق. ممتاز.', getting_started: 'البداية', gs_1: 'أضف المركبات (أو استورد قائمة CSV/Excel)', gs_2: 'أنشئ جداول الصيانة الدورية', gs_3: 'سجّل الوقود والتكاليف، ثم افتح التحليل المالي',
    plate: 'رقم اللوحة', vin: 'رقم الهيكل (VIN)', make: 'الشركة المصنعة', model: 'الموديل', year: 'سنة الصنع', department: 'القسم / الفرع', assigned_to: 'مسندة إلى',
    odometer: 'العداد', initial_odometer: 'العداد عند البداية', in_service_date: 'تاريخ بدء التشغيل', purchase_price: 'سعر الشراء', residual_value: 'القيمة المتبقية',
    useful_life: 'العمر الافتراضي (بالأشهر)', powertrain: 'نوع المحرك', tags: 'وسوم (افصل بفاصلة)', disposed_date: 'تاريخ الاستبعاد', unit_name: 'اسم الوحدة',
    add_vehicle: 'إضافة مركبة', edit_vehicle: 'تعديل المركبة', vehicle_detail: 'تفاصيل المركبة', bulk_status: 'تغيير الحالة', bulk_assign: 'إسناد', bulk_department: 'تحديد القسم', bulk_tag: 'إضافة وسم', bulk_delete: 'حذف المحدد', bulk_schedule: 'إضافة جدول صيانة للمحدد',
    confirm_delete_n: 'حذف {n} سجل؟ لا يمكن التراجع (يبقى قيد في سجل التدقيق).', confirm_delete_n_one: 'حذف سجل واحد؟ لا يمكن التراجع (يبقى قيد في سجل التدقيق).', odometer_reading: 'إضافة قراءة عداد', current_odometer: 'العداد الحالي',
    vt_car: 'سيارة', vt_van: 'فان', vt_truck: 'شاحنة', vt_bus: 'حافلة', vt_pickup: 'بيك أب', vt_equipment: 'معدّة', vt_motorcycle: 'دراجة نارية', vt_other: 'أخرى',
    vs_active: 'عاملة', vs_in_shop: 'في الورشة', vs_out_of_service: 'خارج الخدمة', vs_reserve: 'احتياط', vs_disposed: 'مستبعدة',
    pt_diesel: 'ديزل', pt_petrol: 'بنزين', pt_hybrid: 'هجين', pt_electric: 'كهربائي', pt_lpg: 'غاز',
    tab_overview: 'نظرة عامة', tab_history: 'سجل الصيانة', tab_money: 'المالية', tab_odometer: 'سجل العداد',
    task: 'مهمة الصيانة', interval_days: 'كل (يوم)', interval_distance: 'كل (مسافة)', soon_days: 'التنبيه قبل (يوم)', soon_distance: 'التنبيه قبل (مسافة)',
    last_date: 'آخر تنفيذ (تاريخ)', last_odometer: 'آخر تنفيذ (عداد)', recurring: 'متكرر', active: 'فعّال', due_date: 'تاريخ الاستحقاق', due_odometer: 'مستحق عند العداد',
    days_left: 'الأيام المتبقية', distance_left: 'المسافة المتبقية', over_by: 'متأخرة {v}', days_over: 'متأخرة {d}', in_days: 'بعد {d}', due_today_txt: 'مستحقة اليوم', add_schedule: 'إضافة جدول صيانة', due_list: 'قائمة الاستحقاق', schedules: 'الجداول',
    ds_overdue: 'متأخرة', ds_due: 'مستحقة', ds_soon: 'قريبة', ds_ok: 'سليمة', ds_unknown: 'تحتاج بيانات', create_wo: 'إنشاء أمر عمل', mark_done: 'تسجيل كمنفّذة',
    schedule_needs_interval: 'حدّد فترة زمنية أو فترة مسافة أو كليهما.',
    wo_number: 'رقم الأمر', title: 'العنوان', priority: 'الأولوية', opened: 'تاريخ الفتح', completed: 'تاريخ الإنجاز', labour: 'العمالة', parts: 'قطع الغيار', external: 'خدمات خارجية',
    hours: 'الساعات', rate: 'السعر', vendor: 'المورّد', add_line: 'إضافة بند', issue_part: 'صرف قطعة من المخزون', qty: 'الكمية', down_start: 'بداية التوقف', down_end: 'نهاية التوقف',
    complete_wo: 'إنجاز أمر العمل', reopen: 'إعادة فتح', linked_schedules: 'جداول الصيانة التي ينجزها هذا العمل', linked_defects: 'الأعطال التي يصلحها هذا العمل',
    wo_open: 'مفتوح', wo_in_progress: 'قيد التنفيذ', wo_completed: 'منجز', wo_cancelled: 'ملغى', pr_low: 'منخفضة', pr_normal: 'عادية', pr_high: 'عالية', pr_critical: 'حرجة',
    wo_cost: 'تكلفة أمر العمل', return_part: 'إرجاع للمخزون', completion_odometer: 'العداد عند الإنجاز', add_wo: 'أمر عمل جديد',
    inspection_template: 'قائمة الفحص', inspector: 'الفاحص', new_inspection: 'فحص جديد', result: 'النتيجة', pass: 'سليم', fail: 'غير سليم', na: 'لا ينطبق',
    insp_passed: 'ناجح', insp_failed: '{n} بند غير سليم', insp_failed_one: 'بند واحد غير سليم', insp_unanswered: 'أجب على كل البنود قبل الحفظ.', templates: 'قوائم الفحص', add_template: 'إضافة قائمة فحص', items_one_per_line: 'البنود (بند في كل سطر)',
    severity: 'الخطورة', sev_minor: 'بسيط', sev_major: 'كبير', sev_critical: 'حرج', reported: 'تاريخ البلاغ', df_open: 'مفتوح', df_in_repair: 'قيد الإصلاح', df_fixed: 'تم الإصلاح', df_deferred: 'مؤجل',
    add_defect: 'الإبلاغ عن عطل', defects_created: 'تم إنشاء {n} عطل من البنود غير السليمة.', defects_created_one: 'تم إنشاء عطل واحد من البند غير السليم.',
    quantity: 'الكمية', total_cost: 'التكلفة الإجمالية', unit_price: 'سعر الوحدة', full_tank: 'تعبئة كاملة', station: 'المحطة / المورّد', add_fuel: 'تسجيل وقود', economy: 'استهلاك الوقود',
    per100: '{v} لكل 100 {u}', economy_note: 'يُحسب بين تعبئتين كاملتين متتاليتين فقط.', help_fuel_note: 'استهلاك الوقود يُحسب بين تعبئتين كاملتين متتاليتين فقط.',
    sku: 'رقم القطعة', unit: 'الوحدة', min_stock: 'الحد الأدنى للمخزون', location: 'الموقع', on_hand: 'الرصيد', avg_cost: 'متوسط التكلفة', stock_value: 'قيمة المخزون',
    receive: 'استلام', adjust: 'تسوية', movements: 'الحركات', unit_cost: 'تكلفة الوحدة', add_part: 'إضافة قطعة', below_min: 'تحت الحد الأدنى', direction: 'الاتجاه', dir_in: 'زيادة', dir_out: 'نقص',
    mv_receive: 'استلام', mv_issue: 'صرف', mv_adjust: 'تسوية', mv_return: 'إرجاع', insufficient_stock: 'المخزون غير كافٍ (الرصيد: {n}).',
    revenue: 'إيراد', expense: 'مصروف', add_tx: 'إضافة قيد', company_level: 'على مستوى المنشأة (بدون مركبة)',
    cat_fuel: 'وقود', cat_maintenance: 'صيانة', cat_insurance: 'تأمين', cat_registration: 'ترخيص وتصاريح', cat_tolls: 'رسوم طرق ومواقف', cat_driver_wages: 'رواتب السائقين',
    cat_lease: 'قسط تأجير / تمويل', cat_rental: 'إيراد تأجير', cat_transport: 'إيراد نقل', cat_other: 'أخرى', cat_overhead: 'مصاريف عامة', cat_parts_purchase: 'شراء قطع (مخزون)', cat_vehicle_purchase: 'شراء مركبة (رأسمالي)', cat_fines: 'مخالفات',
    tx_note: 'تكاليف الوقود وأوامر العمل تُحسب من سجلاتها الخاصة. مشتريات القطع تذهب للمخزون وتُحمّل على المركبة عند الصرف. شراء المركبة رأسمالي (يُغطّى بالإهلاك).',
    renewal_type: 'نوع التجديد', expiry: 'تاريخ الانتهاء', remind_days: 'التنبيه قبل (يوم)', rt_insurance: 'تأمين', rt_registration: 'استمارة / ترخيص', rt_permit: 'تصريح', rt_inspection: 'فحص دوري نظامي', rt_other: 'أخرى',
    rs_expired: 'منتهي', rs_soon: 'قريب', rs_ok: 'ساري', rs_unknown: 'بدون تاريخ', renew: 'تجديد', new_expiry: 'تاريخ الانتهاء الجديد', record_cost: 'تسجيل التكلفة كمصروف', add_renewal: 'إضافة تجديد',
    fin_title: 'التحليل المالي', fin_intro: 'الإيرادات والتكاليف المنسوبة لكل مركبة من سجلاتك أنت. النتيجة بعد التوزيع تعتمد على الافتراضات أدناه، وهي ليست صافي ربح محاسبي.',
    period: 'الفترة', last_30: 'آخر 30 يومًا', last_90: 'آخر 90 يومًا', last_12m: 'آخر 12 شهرًا', ytd: 'منذ بداية السنة', custom: 'مخصص',
    assumptions: 'الافتراضات (قابلة للتعديل)', dep_enabled: 'احتساب الإهلاك بالقسط الثابت', overhead_monthly: 'المصاريف العامة المعلنة شهريًا', overhead_method: 'توزيع المصاريف العامة حسب',
    om_equal: 'حصة متساوية لكل مركبة', om_distance: 'المسافة المقطوعة', om_revenue: 'الإيراد', om_none: 'بدون توزيع', downtime_daily: 'تكلفة يوم التوقف (فرصة ضائعة)', include_downtime: 'احتساب تكلفة التوقف في النتيجة', high_factor: 'تنبيه إذا تجاوزت التكلفة لكل مسافة الوسيط ×',
    fuel_cost: 'الوقود', maint_cost: 'الصيانة', other_cost: 'مباشرة أخرى', direct_cost: 'التكاليف المباشرة', contribution: 'المساهمة (الإيراد − التكاليف المباشرة)', depreciation: 'الإهلاك', overhead: 'المصاريف العامة الموزعة',
    downtime_cost: 'تكلفة التوقف', result_alloc: 'النتيجة بعد التوزيعات المعلنة', distance: 'المسافة', cost_per: 'التكلفة المباشرة لكل {u}', full_cost_per: 'التكلفة الكاملة لكل {u}', margin: 'هامش المساهمة',
    downtime_days: 'أيام التوقف', data_warnings: 'تنبيهات البيانات', flags: 'مؤشرات', trace: 'عرض السجلات المصدر', trace_title: 'من أين جاءت هذه الأرقام', excluded: 'مستبعد (غير محسوب)',
    fleet_total: 'إجمالي الأسطول', incomplete_n: 'عدد المركبات ذات البيانات الناقصة: {n} — راجع التنبيهات قبل اتخاذ القرار.', incomplete_n_one: 'مركبة واحدة بياناتها ناقصة — راجع التنبيهات قبل اتخاذ القرار.', not_net_profit: 'ليست صافي ربح: التوزيعات هي افتراضاتك المعلنة.',
    sc_pick_hint: 'اختر مركبة من الأعلى لمقارنة إبقائها أو إصلاحها أو استبدالها.', sc_suggest: 'مركبات يقترح التحليل المالي مراجعتها:',
    fl_high_cost: 'تكلفة عالية لكل مسافة', fl_negative_contribution: 'مساهمة سالبة', fl_negative_after_allocations: 'سالبة بعد التوزيع', fl_incomplete_data: 'بيانات ناقصة',
    w_no_opening_odometer: 'لا توجد قراءة عداد عند بداية الفترة (قد تكون المسافة أقل من الحقيقة)', w_zero_distance: 'لا توجد مسافة مسجلة', w_missing_depreciation_inputs: 'بيانات الإهلاك ناقصة (السعر أو العمر أو تاريخ التشغيل)',
    w_residual_above_price: 'القيمة المتبقية أعلى من سعر الشراء', w_no_revenue: 'لا يوجد إيراد مسجل', w_no_fuel_records: 'توجد مسافة بدون سجلات وقود', w_pending_work_orders: 'أوامر عمل مفتوحة لم تُحتسب بعد',
    w_missing_rate: 'بعض القيود بعملة بدون سعر صرف (مستبعدة)', w_possible_duplicate: 'قيد مصروف وقود مكرر مع سجل الوقود (مستبعد)', w_negative_expense: 'يوجد قيد مصروف بقيمة سالبة',
    w_overhead_fallback_equal_distance: 'لا توجد مسافة في الفترة؛ وُزّعت المصاريف العامة بالتساوي.', w_overhead_fallback_equal_revenue: 'لا يوجد إيراد في الفترة؛ وُزّعت المصاريف العامة بالتساوي.',
    x_capital_use_depreciation: 'شراء مركبة — رأسمالي، يغطيه الإهلاك', x_inventory_purchase: 'شراء قطع — مخزون، يُحمّل عند الصرف', x_linked_record_counted: 'مرتبط بسجل وقود أو أمر عمل محسوب مسبقًا',
    x_duplicate_of_fuel_log: 'مكرر مع سجل وقود', x_missing_rate: 'لا يوجد سعر صرف لهذه العملة', trend: 'الاتجاه الشهري', source_odometer: 'قراءات العداد المستخدمة',
    sc_title: 'مقارنة الإبقاء / الإصلاح / الاستبدال', sc_intro: 'قارن الخيارات على مدى زمني بافتراضاتك أنت. خيار «الإبقاء» مأخوذ من آخر 12 شهرًا لهذه المركبة؛ أدخل عرض سعر الإصلاح وسعر البديل. كل الحقول قابلة للتغيير. الأداة تقارن ولا تقرر.',
    horizon: 'المدة (بالأشهر)', monthly_distance: 'المسافة المتوقعة شهريًا', monthly_revenue: 'الإيراد المتوقع شهريًا', daily_rev_risk: 'الإيراد الضائع لكل يوم توقف',
    opt_keep: 'الإبقاء كما هي', opt_repair: 'إصلاح كبير', opt_replace: 'استبدال', monthly_running: 'تكلفة التشغيل الشهرية', annual_increase: 'الزيادة السنوية في التكلفة %', one_off: 'تكلفة لمرة واحدة (إصلاح / سعر مركبة جديدة)',
    downtime_days_opt: 'أيام التوقف', cash_in_now: 'نقد مستلم الآن (بيع / استبدال)', residual_horizon: 'القيمة في نهاية المدة', net_cost: 'صافي التكلفة خلال المدة', position: 'الإيراد − صافي التكلفة',
    delta_lowest: 'الفرق عن أقل صافي تكلفة', sc_basis: 'القيم الافتراضية مبنية على {m} شهر من السجلات.', sc_basis_one: 'القيم الافتراضية مبنية على شهر واحد من السجلات.', sc_disclaimer: 'أقل صافي تكلفة بهذه الافتراضات يُعرض للمقارنة فقط. راجع المدخلات وعروض الأسعار وتنبيهات البيانات؛ القرار لك.',
    lowest: 'الأقل بهذه الافتراضات', compare_options: 'مقارنة الخيارات', option: 'الخيار', running_total: 'تكاليف التشغيل خلال المدة', scw_repair_cost_missing: 'أدخل عرض سعر الإصلاح (التكلفة لمرة واحدة) لخيار «إصلاح كبير» وتكلفة التشغيل المتوقعة بعده.', scw_replace_price_missing: 'أدخل سعر المركبة البديلة (التكلفة لمرة واحدة) وتكلفة تشغيلها المتوقعة.', scw_distance_missing: 'أدخل المسافة المتوقعة شهريًا لمقارنة التكلفة لكل مسافة.',
    rep_title: 'التقارير', dataset: 'التقرير', columns: 'الأعمدة', sort_by: 'ترتيب حسب', ascending: 'تصاعدي', descending: 'تنازلي', run: 'تشغيل التقرير', save_preset: 'حفظ كقالب', presets: 'القوالب المحفوظة',
    export_csv: 'CSV', export_xlsx: 'Excel (.xlsx)', rows_n: '{n} صف', rows_n_one: 'صف واحد', preset_name: 'اسم القالب', print_note: 'PDF: اضغط طباعة واختر «حفظ بتنسيق PDF».',
    ds_vehicles: 'سجل المركبات', ds_maintenance_due: 'الصيانة المستحقة', ds_work_orders: 'أوامر العمل', ds_service_history: 'سجل الصيانة', ds_fuel: 'سجل الوقود', ds_fuel_economy: 'استهلاك الوقود',
    ds_vehicle_financials: 'مالية المركبات', ds_costs_ledger: 'دفتر التكاليف والإيرادات', ds_parts_stock: 'مخزون القطع', ds_stock_movements: 'حركات المخزون', ds_renewals: 'التجديدات', ds_defects: 'الأعطال', ds_downtime: 'التوقف',
    col_number: 'رقم الأمر', col_task: 'المهمة', col_dueStatus: 'حالة الاستحقاق', col_woStatus: 'الحالة', col_defectStatus: 'الحالة', col_renewalStatus: 'الحالة', col_renewalType: 'النوع', col_moveType: 'الحركة', col_onHandAfter: 'الرصيد بعد الحركة',
    col_segments: 'المقاطع', col_belowMin: 'تحت الحد', col_events: 'أوامر العمل', col_mergedPeriods: 'فترات مدمجة', col_reportedDate: 'تاريخ البلاغ', col_workOrder: 'أمر العمل', col_dataWarnings: 'تنبيهات البيانات', col_cost: 'التكلفة',
    imp_title: 'استيراد موجّه', imp_intro: 'استورد ملف CSV أو Excel (.xlsx). تطابق الأعمدة وتعاين كل صف وتصحح الأخطاء قبل حفظ أي شيء.',
    imp_kind: 'ماذا تستورد؟', imp_file: 'اختر الملف', imp_map: 'مطابقة الأعمدة', imp_preview: 'المعاينة والتحقق', imp_valid_n: '{n} سليم', imp_invalid_n: '{n} بها أخطاء',
    imp_do: 'استيراد {n} صف سليم', imp_do_one: 'استيراد صف سليم واحد', imp_all_or_nothing: 'الاستيراد فقط إذا كانت كل الصفوف سليمة', imp_done: 'تم استيراد {n} صف.', imp_done_one: 'تم استيراد صف واحد.', imp_template: 'تنزيل قالب', imp_ignore: '— لا يُستورد —',
    imp_limits: 'الحدود: حتى 5 ميغابايت و20,000 صف لكل ملف. لا تُنفّذ المعادلات.', row: 'الصف', errors: 'الأخطاء',
    e_required: 'مطلوب', e_number: 'يجب أن يكون رقمًا', e_integer: 'يجب أن يكون عددًا صحيحًا', e_money: 'يجب أن يكون مبلغًا', e_date: 'يجب أن يكون تاريخًا', e_enum: 'يجب أن يكون أحد: {v}', e_duplicate: 'موجود مسبقًا',
    e_duplicate_in_file: 'مكرر في هذا الملف', e_unknown_vehicle: 'لا توجد مركبة بهذه اللوحة', e_vin_format: 'رقم الهيكل من 11 إلى 17 حرفًا ورقمًا (بدون I وO وQ)', e_too_long: 'طويل جدًا', e_non_negative: 'لا يمكن أن يكون سالبًا',
    e_missing_required_columns: 'طابق الأعمدة المطلوبة: {v}', e_too_many_rows: 'عدد الصفوف أكبر من المسموح لملف واحد.', e_file_too_large: 'الملف أكبر من 5 ميغابايت.', e_not_zip: 'هذا ليس ملف .xlsx صالحًا.',
    e_zip_bomb: 'الملف يتمدد لحجم غير آمن وتم رفضه.', e_unsafe_path: 'الملف يحتوي مسارات غير آمنة وتم رفضه.', e_bad_zip: 'ملف .xlsx تالف.', e_no_sheet: 'لا توجد ورقة عمل.',
    e_unsupported_compression: 'ضغط .xlsx غير مدعوم.', e_inflate_unavailable: 'هذا المتصفح لا يقرأ ملفات .xlsx؛ احفظ الملف بصيغة CSV.', e_too_many_entries: 'ملف .xlsx يحتوي أجزاء كثيرة جدًا.', e_odo_lower: 'أقل من قراءة سابقة ({v})', e_odo_higher: 'أعلى من قراءة لاحقة ({v})', e_date_order: 'النهاية يجب أن تكون بعد البداية',
    data_title: 'النسخ الاحتياطي والبيانات', backup_now: 'تنزيل نسخة احتياطية', backup_note: 'النسخة الاحتياطية ملف .json واحد مع بصمة SHA-256. احتفظ بنسخ خارج هذا الجهاز.',
    restore: 'الاستعادة من نسخة احتياطية', restore_warn: 'الاستعادة تستبدل كل البيانات الحالية بالنسخة. نزّل نسخة من البيانات الحالية أولًا.', restore_ok: 'تمت الاستعادة ({n} مركبة).', restore_ok_one: 'تمت الاستعادة (مركبة واحدة).',
    e_backup_checksum_mismatch: 'بصمة النسخة غير مطابقة: الملف تغيّر أو تلف. لم تتم أي استعادة.', e_backup_not_json: 'هذا ليس ملف نسخة احتياطية.', e_backup_wrong_format: 'هذه ليست نسخة احتياطية من WOLF Fleet Pro.',
    e_backup_unsupported_version: 'هذه النسخة من إصدار أحدث.', e_backup_no_data: 'النسخة لا تحتوي بيانات.', e_backup_too_large: 'ملف النسخة كبير جدًا.',
    last_backup: 'آخر نسخة احتياطية: {d}', never: 'لم تُؤخذ', storage_used: 'حجم البيانات: {s}', wipe: 'مسح كل البيانات من هذا الجهاز', wipe_confirm: 'اكتب ERASE للتأكيد', load_sample: 'تحميل بيانات تجريبية مصطنعة (تستبدل البيانات الحالية)',
    other_window: 'تغيّرت البيانات في نافذة أخرى. أعد التحميل لرؤية آخر البيانات قبل التعديل.', reload: 'إعادة التحميل', storage_fallback: 'قاعدة بيانات المتصفح غير متاحة؛ يُستخدم تخزين محلي محدود.',
    settings_title: 'الإعدادات', rates: 'أسعار الصرف (الوحدة = ؟ من الأساسية)', add_rate: 'إضافة سعر', labour_rate: 'سعر العمالة الافتراضي للساعة', digits: 'الأرقام', digits_latn: '0123', digits_arab: '٠١٢٣',
    lan_access: 'الوصول عبر الشبكة المحلية', lan_note: 'مغلق. الإصدار الأول يعمل على جهاز واحد. المشاركة عبر الشبكة غير مشمولة في هذا الإصدار.', settings_saved: 'تم حفظ الإعدادات.',
    users_title: 'المستخدمون والصلاحيات', role: 'الدور', role_admin: 'مدير', role_manager: 'مشرف', role_mechanic: 'فني صيانة', role_viewer: 'مشاهد', add_user: 'إضافة مستخدم', reset_password: 'تعيين كلمة مرور جديدة',
    roles_note: 'المدير: كل شيء. المشرف: كل السجلات والمالية والاستيراد والتقارير. فني الصيانة: الصيانة وأوامر العمل والفحوصات والوقود والقطع. المشاهد: عرض وتصدير فقط.',
    last_admin: 'يجب أن يبقى مدير واحد على الأقل.', no_permission: 'دورك لا يسمح بهذا الإجراء.', audit_title: 'سجل التدقيق', when: 'الوقت', who: 'المستخدم', what: 'الإجراء', record: 'السجل', changes: 'التغييرات',
    a_create: 'إنشاء', a_update: 'تعديل', a_delete: 'حذف', a_import: 'استيراد', a_restore: 'استعادة نسخة', a_login: 'تسجيل دخول', a_logout: 'تسجيل خروج', a_settings: 'تغيير الإعدادات', a_bulk: 'تعديل جماعي', a_complete: 'إنجاز', a_wipe: 'مسح البيانات', a_seed: 'تحميل بيانات تجريبية',
    help_title: 'المساعدة والترخيص', offline_note: 'يعمل WOLF Fleet Pro بالكامل بدون إنترنت بعد التثبيت. لا يرسل أي بيانات لأي جهة ولا يحتوي تتبعًا.',
    license_summary: 'ترخيص تجاري: منشأة واحدة مرخّصة، بعدد غير محدود من المركبات والمستخدمين داخلها، للإصدار المشترى. لا يُسمح بإعادة البيع أو التوزيع.',
    version: 'الإصدار', data_location: 'بياناتك محفوظة في ملف هذا المتصفح على هذا الجهاز. استخدم «النسخ الاحتياطي والبيانات» للاحتفاظ بنسخ.',
    print_header: 'طُبع في {d}', page_size_note: '',
    entity_vehicles: 'مركبة', entity_schedules: 'جدول صيانة', entity_workOrders: 'أمر عمل', entity_inspections: 'فحص', entity_defects: 'عطل', entity_fuel: 'قيد وقود', entity_parts: 'قطعة', entity_stockMoves: 'حركة مخزون',
    entity_transactions: 'قيد تكلفة/إيراد', entity_renewals: 'تجديد', entity_users: 'مستخدم', entity_settings: 'الإعدادات', entity_odometer: 'قراءة عداد', entity_inspectionTemplates: 'قائمة فحص', entity_savedReports: 'قالب تقرير', entity_data: 'البيانات'
  };

  // Column labels for reports reuse field labels where they exist.
  var COL_ALIAS = { plate: 'plate', name: 'name', vin: 'vin', make: 'make', model: 'model', year: 'year', type: 'type', status: 'status', department: 'department', assignedTo: 'assigned_to',
    odometer: 'odometer', inServiceDate: 'in_service_date', dueDate: 'due_date', daysLeft: 'days_left', dueOdometer: 'due_odometer', distanceLeft: 'distance_left', lastDate: 'last_date', lastOdometer: 'last_odometer',
    title: 'title', priority: 'priority', openedDate: 'opened', completedDate: 'completed', labour: 'labour', parts: 'parts', external: 'external', total: 'total', downtimeDays: 'downtime_days', currency: 'currency',
    date: 'date', quantity: 'quantity', totalCost: 'total_cost', unitPrice: 'unit_price', fullTank: 'full_tank', station: 'station', distance: 'distance', per100: 'economy',
    revenue: 'revenue', fuel: 'fuel_cost', maintenance: 'maint_cost', other: 'other_cost', directCost: 'direct_cost', contribution: 'contribution', depreciation: 'depreciation', overhead: 'overhead',
    resultAfterAllocations: 'result_alloc', costPerDistance: 'cost_per', marginPct: 'margin', kind: 'kind', category: 'category', amount: 'amount', note: 'notes', sku: 'sku', location: 'location', onHand: 'on_hand',
    minStock: 'min_stock', avgCost: 'avg_cost', stockValue: 'stock_value', qty: 'qty', cost: 'col_cost', reference: 'reference', provider: 'provider', expiryDate: 'expiry', description: 'description', severity: 'severity' };

  var DICTS = { en: en, ar: ar };
  var lang = 'en';
  function setLang(l) { lang = DICTS[l] ? l : 'en'; }
  function getLang() { return lang; }
  function t(key, params) {
    // singular wording when the count is exactly one (key_one), e.g. "1 item failed"
    if (params && (String(params.n) === '1' || String(params.m) === '1') && ((DICTS[lang] && DICTS[lang][key + '_one']) || en[key + '_one'])) key = key + '_one';
    var s = (DICTS[lang] && DICTS[lang][key]);
    if (s === undefined) s = en[key];
    if (s === undefined) return key;
    if (params) s = s.replace(/\{(\w+)\}/g, function (m, k) { return params[k] !== undefined ? params[k] : m; });
    return s;
  }
  function colLabel(k, params) { var a = COL_ALIAS[k]; return a ? t(a, params) : t('col_' + k, params); }
  WFP.i18n = { DICTS: DICTS, t: t, setLang: setLang, getLang: getLang, colLabel: colLabel, COL_ALIAS: COL_ALIAS };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- app/store.js ---- */
/* WOLF Fleet Pro — local persistence (IndexedDB, localStorage fallback, memory for tests),
 * mutations with audit trail, and optimistic concurrency between browser windows. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core;
  var DB_NAME = 'wolf-fleet-pro', STORE = 'state';

  function Store(opts) {
    opts = opts || {};
    this.ns = opts.namespace || 'product';
    this.backend = null; this.db = null; this.rev = 0; this.user = null; this.listeners = [];
    this.saveTimer = null; this.conflict = false; this.memory = opts.memory || false; this.fallback = false;
    this.channel = null;
  }
  Store.prototype.key = function () { return DB_NAME + ':' + this.ns; };

  // ---------- backends ----------
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) return reject(new Error('no_idb'));
      var req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('idb_open')); };
      req.onblocked = function () { reject(new Error('idb_blocked')); };
    });
  }
  Store.prototype.readRaw = async function () {
    if (this.memory) return this._mem || null;
    if (this.backend === 'idb') {
      var self = this;
      return new Promise(function (resolve, reject) {
        var tx = self.idb.transaction(STORE, 'readonly');
        var r = tx.objectStore(STORE).get(self.key());
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { reject(r.error); };
      });
    }
    var s = root.localStorage.getItem(this.key());
    return s ? JSON.parse(s) : null;
  };
  /** Atomic compare-and-set: refuses to write if another window saved a newer revision.
   *  A missing record counts as revision 0. */
  Store.prototype.writeRaw = async function (record, expectRev) {
    if (this.memory) {
      if ((this._mem ? this._mem.rev : 0) !== expectRev) throw conflictErr();
      this._mem = JSON.parse(JSON.stringify(record)); return;
    }
    if (this.backend === 'idb') {
      var self = this;
      return new Promise(function (resolve, reject) {
        var tx = self.idb.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE), failed = null;
        var g = st.get(self.key());
        g.onsuccess = function () {
          var curRev = g.result ? g.result.rev : 0;
          if (curRev !== expectRev) { failed = conflictErr(); tx.abort(); return; }
          st.put(record, self.key());
        };
        tx.oncomplete = function () { resolve(); };
        tx.onabort = function () { reject(failed || tx.error || new Error('idb_abort')); };
        tx.onerror = function () { reject(failed || tx.error); };
      });
    }
    var cur = root.localStorage.getItem(this.key());
    if ((cur ? JSON.parse(cur).rev : 0) !== expectRev) throw conflictErr();
    try { root.localStorage.setItem(this.key(), JSON.stringify(record)); }
    catch (e) { var q = new Error('quota'); q.code = 'quota'; throw q; }
  };
  function conflictErr() { var e = new Error('conflict'); e.code = 'conflict'; return e; }

  Store.prototype.init = async function () {
    if (!this.memory) {
      try { this.idb = await idbOpen(); this.backend = 'idb'; }
      catch (e) { this.backend = 'ls'; this.fallback = true; }
      try {
        if (root.BroadcastChannel) {
          var self = this;
          this.channel = new root.BroadcastChannel(this.key());
          this.channel.onmessage = function (ev) { if (ev.data && ev.data.rev > self.rev) { self.conflict = true; self.emit('conflict'); } };
        }
      } catch (e2) { /* optional */ }
    }
    var rec = await this.readRaw();
    if (rec && rec.data) { this.db = rec.data; this.rev = rec.rev || 0; }
    else { this.db = null; this.rev = 0; }
    return this.db;
  };
  Store.prototype.persist = async function () {
    if (this.conflict) throw conflictErr();
    var next = this.rev + 1;
    await this.writeRaw({ rev: next, savedAt: new Date().toISOString(), data: this.db }, this.rev);
    this.rev = next;
    if (this.channel) try { this.channel.postMessage({ rev: next }); } catch (e) { }
  };
  Store.prototype.replaceAll = async function (data, action) {
    var previous = this.db;
    try {
      this.db = data;
      this.audit(action || 'restore', 'data', null, null, null);
      await this.persist();
    } catch (e) { this.db = previous; throw e; }
    this.emit('change');
  };
  Store.prototype.on = function (fn) { this.listeners.push(fn); };
  Store.prototype.emit = function (ev) { this.listeners.forEach(function (fn) { try { fn(ev); } catch (e) { } }); };

  // ---------- audit ----------
  Store.prototype.audit = function (action, entity, id, before, after, extra) {
    if (!this.db) return;
    var changes = null;
    if (before && after) {
      changes = {};
      Object.keys(Object.assign({}, before, after)).forEach(function (k) {
        if (k === 'passwordHash' || k === 'password') return;
        if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) changes[k] = [before[k] === undefined ? null : before[k], after[k] === undefined ? null : after[k]];
      });
    }
    var label = after ? (after.plate || after.number || after.name || after.task || after.sku || after.title || after.username || '') : before ? (before.plate || before.number || before.name || before.task || before.sku || before.title || before.username || '') : '';
    this.db.audit = this.db.audit || [];
    this.db.audit.push({ id: C.uid('au'), at: new Date().toISOString(), user: this.user ? this.user.username : 'local', action: action, entity: entity, recordId: id, label: String(label).slice(0, 80), changes: changes, extra: extra || null });
    if (this.db.audit.length > 50000) this.db.audit.splice(0, this.db.audit.length - 50000);
  };

  // ---------- mutations ----------
  Store.prototype.list = function (entity) { return (this.db && this.db[entity]) || []; };
  Store.prototype.get = function (entity, id) { return WFP.fleet.findById(this.list(entity), id); };
  Store.prototype.upsert = async function (entity, rec, opts) {
    opts = opts || {};
    var list = this.db[entity] = this.db[entity] || [];
    var undo = JSON.stringify({ list: list, audit: (this.db.audit || []).length });
    var idx = -1;
    if (rec.id) for (var i = 0; i < list.length; i++) if (list[i].id === rec.id) { idx = i; break; }
    if (idx >= 0) {
      var before = list[idx];
      var after = Object.assign({}, before, rec, { updatedAt: new Date().toISOString() });
      list[idx] = after;
      if (!opts.silent) this.audit(opts.action || 'update', entity, after.id, before, after);
      rec = after;
    } else {
      rec = Object.assign({ id: C.uid(entity.slice(0, 3)) }, rec, { createdAt: new Date().toISOString() });
      list.push(rec);
      if (!opts.silent) this.audit(opts.action || 'create', entity, rec.id, null, rec);
    }
    if (!opts.defer) {
      try { await this.persist(); }
      catch (e) { var u = JSON.parse(undo); this.db[entity] = u.list; this.db.audit.length = u.audit; throw e; }
    }
    this.emit('change');
    return rec;
  };
  Store.prototype.remove = async function (entity, ids, opts) {
    opts = opts || {};
    ids = [].concat(ids);
    var self = this, removed = [], undo = JSON.stringify({ list: this.list(entity), audit: (this.db.audit || []).length });
    this.db[entity] = this.list(entity).filter(function (r) { if (ids.indexOf(r.id) >= 0) { removed.push(r); return false; } return true; });
    removed.forEach(function (r) { self.audit('delete', entity, r.id, r, null); });
    if (!opts.defer) {
      try { await this.persist(); }
      catch (e) { var u = JSON.parse(undo); this.db[entity] = u.list; this.db.audit.length = u.audit; throw e; }
    }
    this.emit('change');
    return removed.length;
  };
  /** Several changes as one save (all-or-nothing in memory; persisted once). */
  Store.prototype.batch = async function (fn) {
    var snapshot = JSON.stringify(this.db);
    try { await fn(); await this.persist(); this.emit('change'); }
    catch (e) { this.db = JSON.parse(snapshot); throw e; }
  };
  Store.prototype.sizeBytes = function () { try { return new Blob([JSON.stringify(this.db)]).size; } catch (e) { return JSON.stringify(this.db).length; } };

  WFP.Store = Store;
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- app/ui.js ---- */
/* WOLF Fleet Pro — UI helpers: formatting, forms, tables, modal, toasts, charts (SVG), downloads. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core, T = function (k, p) { return WFP.i18n.t(k, p); };
  var esc = C.esc;
  var UI = {};

  UI.ctx = { db: null, settings: {}, store: null };
  UI.locale = function () {
    var s = UI.ctx.settings || {};
    var l = WFP.i18n.getLang();
    return l === 'ar' ? (s.digits === 'arab' ? 'ar' : 'ar-u-nu-latn') : 'en';
  };
  UI.base = function () { return (UI.ctx.settings.baseCurrency || 'USD'); };
  // In the Arabic (right-to-left) interface an amount such as "-2,785.58 US$" must keep its own
  // left-to-right order, otherwise the minus sign and currency code are shuffled. Unicode isolates
  // (LRI ... PDI) keep each amount and measurement in one piece without changing its text.
  function iso(s) { return WFP.i18n.getLang() === 'ar' ? '\u2066' + String(s).replace(/[\u200E\u200F]/g, '') + '\u2069' : s; }
  UI.iso = iso;
  UI.money = function (minor, cur) { return minor === null || minor === undefined ? '—' : iso(C.formatMoney(minor, cur || UI.base(), UI.locale())); };
  UI.num = function (n, dp) {
    if (n === null || n === undefined || n === '' || !isFinite(n)) return '—';
    try { return new Intl.NumberFormat(UI.locale(), { maximumFractionDigits: dp === undefined ? 2 : dp }).format(n); } catch (e) { return String(n); }
  };
  UI.date = function (s) { return s ? C.formatDate(s, UI.locale()) : '—'; };
  UI.du = function () { return UI.ctx.settings.distanceUnit === 'mi' ? 'mi' : 'km'; };
  UI.vu = function () { return UI.ctx.settings.volumeUnit === 'gal' ? 'gal' : 'L'; };
  UI.vol = function (n, d) { return n === null || n === undefined ? '—' : iso(UI.num(n, d === undefined ? 1 : d) + '\u00a0' + UI.vu()); };
  UI.dist = function (n) { return n === null || n === undefined ? '—' : iso(UI.num(n, 0) + '\u00a0' + UI.du()); };

  /** Human text for remaining distance / days (negative = overdue). */
  UI.distLeft = function (n) { if (n === null || n === undefined) return '—'; return n < 0 ? T('over_by', { v: UI.dist(-n) }) : UI.dist(n); };
  // "3 days" / "1 day" in English; Arabic uses its own number agreement (يوم واحد، يومين، 3 أيام، 11 يومًا).
  UI.dayCount = function (n) {
    n = Math.abs(n);
    if (WFP.i18n.getLang() === 'ar') {
      if (n === 1) return 'يوم واحد';
      if (n === 2) return 'يومين';
      var r = n % 100;
      return UI.num(n, 0) + (r >= 3 && r <= 10 ? ' أيام' : ' يومًا');
    }
    return UI.num(n, 0) + (n === 1 ? ' day' : ' days');
  };
  UI.daysLeft = function (n) { if (n === null || n === undefined) return '—'; if (n === 0) return T('due_today_txt'); return n < 0 ? T('days_over', { d: UI.dayCount(n) }) : T('in_days', { d: UI.dayCount(n) }); };
  /** Short description of why a schedule is due: the trigger that fired first. */
  UI.dueText = function (st) {
    var parts = [];
    if (st.dueDate && (st.trigger !== 'distance' || st.daysLeft <= 30)) parts.push(UI.date(st.dueDate) + ' (' + UI.daysLeft(st.daysLeft) + ')');
    if (st.distanceLeft !== null && (st.trigger === 'distance' || st.distanceLeft <= 2000)) parts.push(UI.distLeft(st.distanceLeft));
    return parts.join(' · ');
  };
  UI.badge = function (kind, text) { return '<span class="badge b-' + esc(kind) + '">' + esc(text) + '</span>'; };
  var TONE = { overdue: 'bad', expired: 'bad', due: 'warn', soon: 'warn', ok: 'good', unknown: 'muted', critical: 'bad', major: 'warn', minor: 'muted',
    open: 'warn', in_progress: 'info', completed: 'good', cancelled: 'muted', in_repair: 'info', fixed: 'good', deferred: 'muted',
    active: 'good', in_shop: 'warn', out_of_service: 'bad', reserve: 'muted', disposed: 'muted' };
  UI.statusBadge = function (prefix, v) { return UI.badge(TONE[v] || 'muted', T(prefix + v)); };

  // ---------- toasts ----------
  UI.toast = function (msg, tone) {
    var box = document.getElementById('toasts'); if (!box) return;
    var d = document.createElement('div'); d.className = 'toast t-' + (tone || 'ok'); d.textContent = msg; d.setAttribute('role', tone === 'bad' ? 'alert' : 'status');
    box.appendChild(d); setTimeout(function () { d.classList.add('out'); setTimeout(function () { d.remove(); }, 400); }, tone === 'bad' ? 6000 : 3000);
  };

  // ---------- modal ----------
  var lastFocus = null;
  UI.modal = function (title, bodyHtml, opts) {
    opts = opts || {};
    UI.closeModal();
    lastFocus = document.activeElement;
    var wrap = document.createElement('div');
    wrap.className = 'modal-wrap'; wrap.id = 'modal';
    wrap.innerHTML = '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="modal-head"><h2 id="modal-title">' + esc(title) + '</h2><button type="button" class="icon-btn" data-close aria-label="' + esc(T('close')) + '">✕</button></div>' +
      '<div class="modal-body">' + bodyHtml + '</div></div>';
    document.body.appendChild(wrap);
    wrap.addEventListener('click', function (e) { if (e.target === wrap || e.target.closest('[data-close]')) UI.closeModal(); });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') UI.closeModal();
      if (e.key === 'Tab') {
        var f = wrap.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
      }
    });
    var firstInput = wrap.querySelector('input:not([type=hidden]), select, textarea, button:not([data-close])');
    (firstInput || wrap.querySelector('button')).focus();
    if (opts.mount) opts.mount(wrap.querySelector('.modal-body'));
    return wrap;
  };
  UI.closeModal = function () { var m = document.getElementById('modal'); if (m) { m.remove(); if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) { } } };
  UI.confirm = function (msg, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      UI.modal(opts.title || T('confirm'), '<p>' + esc(msg) + '</p>' + (opts.typeWord ? '<label class="fld"><span>' + esc(T('wipe_confirm')) + '</span><input id="cf-word" autocomplete="off"></label>' : '') +
        '<div class="form-actions"><button type="button" class="btn" data-close>' + esc(T('cancel')) + '</button><button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + '" id="cf-ok">' + esc(opts.ok || T('confirm')) + '</button></div>', {
        mount: function (b) {
          b.querySelector('#cf-ok').addEventListener('click', function () {
            if (opts.typeWord && b.querySelector('#cf-word').value.trim() !== opts.typeWord) { b.querySelector('#cf-word').focus(); return; }
            UI.closeModal(); resolve(true);
          });
          b.querySelectorAll('[data-close]').forEach(function (x) { x.addEventListener('click', function () { resolve(false); }); });
        }
      });
    });
  };

  // ---------- forms ----------
  /** fields: [{key, label, type, options, required, help, min, step, full, placeholder, currencyKey}] */
  UI.form = function (id, fields, values, opts) {
    opts = opts || {};
    values = values || {};
    var html = '<form id="' + esc(id) + '" class="form" novalidate><div class="grid">';
    fields.forEach(function (f) {
      if (f.type === 'section') { html += '<h3 class="full sect">' + esc(T(f.label)) + '</h3>'; return; }
      if (f.type === 'html') { html += '<div class="full">' + f.html + '</div>'; return; }
      var v = values[f.key];
      var fid = id + '-' + f.key;
      var lab = esc(f.labelText || T(f.label || f.key, f.labelParams)) + (f.required ? ' <b class="req" aria-hidden="true">*</b>' : '');
      var attrs = ' id="' + fid + '" name="' + esc(f.key) + '"' + (f.required ? ' required aria-required="true"' : '') + (f.disabled ? ' disabled' : '');
      var input;
      if (f.type === 'select' || f.type === 'vehicle' || f.type === 'part') {
        var optsList = f.type === 'vehicle' ? UI.vehicleOptions(f.allowEmpty) : f.type === 'part' ? UI.partOptions() : f.options;
        input = '<select' + attrs + '>' + (f.allowEmpty && f.type !== 'vehicle' ? '<option value="">' + esc(f.emptyLabel ? T(f.emptyLabel) : '—') + '</option>' : '') + optsList.map(function (o) {
          var val = Array.isArray(o) ? o[0] : o, lb = Array.isArray(o) ? (o[2] ? o[1] : T(o[1])) : o;
          return '<option value="' + esc(val) + '"' + (String(v === undefined || v === null ? (f.default !== undefined ? f.default : '') : v) === String(val) ? ' selected' : '') + '>' + esc(lb) + '</option>';
        }).join('') + '</select>';
      } else if (f.type === 'bool') {
        html += '<label class="chk' + (f.full ? ' full' : '') + '"><input type="checkbox"' + attrs + (v || (v === undefined && f.default) ? ' checked' : '') + '> <span>' + lab + '</span></label>';
        return;
      } else if (f.type === 'textarea') {
        input = '<textarea' + attrs + ' rows="' + (f.rows || 3) + '">' + esc(v === undefined || v === null ? '' : v) + '</textarea>';
      } else {
        var type = f.type === 'date' ? 'date' : (f.type === 'number' ? 'text' : f.type === 'password' ? 'password' : 'text');
        var shown = v;
        if (f.type === 'money') shown = v === null || v === undefined || v === '' ? '' : C.toMajorString(v, values[f.currencyKey] || f.currency || UI.base());
        input = '<input type="' + type + '"' + attrs + ' value="' + esc(shown === undefined || shown === null ? '' : shown) + '"' +
          (f.type === 'number' || f.type === 'money' ? ' inputmode="decimal"' : '') + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') +
          (f.type === 'password' ? ' autocomplete="new-password"' : f.autocomplete ? ' autocomplete="' + esc(f.autocomplete) + '"' : '') + (f.maxlength ? ' maxlength="' + f.maxlength + '"' : ' maxlength="500"') + '>';
      }
      html += '<label class="fld' + (f.full ? ' full' : '') + '" for="' + fid + '"><span>' + lab + '</span>' + input +
        (f.help ? '<small class="help">' + esc(T(f.help)) + '</small>' : '') + '<small class="err" id="' + fid + '-err" aria-live="polite"></small></label>';
    });
    html += '</div>' + (opts.extra || '') + '<div class="form-actions">' + (opts.noCancel ? '' : '<button type="button" class="btn" data-close>' + esc(T('cancel')) + '</button>') +
      '<button type="submit" class="btn primary">' + esc(T(opts.submit || 'save')) + '</button></div></form>';
    return html;
  };
  /** Read and validate form values. Returns {values, ok}. Shows inline errors. */
  UI.readForm = function (formEl, fields, ctx) {
    ctx = ctx || {};
    var vals = {}, ok = true;
    fields.forEach(function (f) {
      if (!f.key || f.type === 'section' || f.type === 'html') return;
      var el = formEl.querySelector('[name="' + f.key + '"]'); if (!el) return;
      var errEl = formEl.querySelector('#' + formEl.id + '-' + f.key + '-err');
      var err = '';
      var raw = f.type === 'bool' ? el.checked : el.value;
      var v = raw;
      if (f.type === 'bool') v = !!raw;
      else {
        raw = String(raw).trim();
        if (raw === '') { v = f.type === 'money' || f.type === 'number' ? null : ''; if (f.required) err = T('e_required'); }
        else if (f.type === 'number') { v = C.parseNum(raw); if (v === null) err = T('e_number'); else if (f.min !== undefined && v < f.min) err = T('e_non_negative'); else if (f.integer && Math.floor(v) !== v) err = T('e_integer'); }
        else if (f.type === 'money') { v = C.parseMoney(raw, (ctx.currency || formEl.querySelector('[name="currency"]') && formEl.querySelector('[name="currency"]').value) || UI.base()); if (v === null) err = T('e_money'); else if (f.min !== undefined && v < f.min) err = T('e_non_negative'); }
        else if (f.type === 'date') { if (!C.isISODate(raw)) err = T('e_date'); }
        else if (raw.length > (f.maxlength || 500)) err = T('e_too_long');
      }
      if (!err && f.validate) err = f.validate(v, vals) || '';
      if (errEl) errEl.textContent = err;
      el.setAttribute('aria-invalid', err ? 'true' : 'false');
      if (err) { ok = false; }
      vals[f.key] = v;
    });
    if (!ok) { var first = formEl.querySelector('[aria-invalid="true"]'); if (first) first.focus(); }
    return { values: vals, ok: ok };
  };
  UI.setFieldError = function (formEl, key, msg) {
    var e = formEl.querySelector('#' + formEl.id + '-' + key + '-err'); if (e) e.textContent = msg;
    var el = formEl.querySelector('[name="' + key + '"]'); if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
  };
  UI.vehicleOptions = function (allowEmpty) {
    var list = (UI.ctx.db.vehicles || []).slice().sort(function (a, b) { return String(a.plate).localeCompare(String(b.plate)); })
      .map(function (v) { return [v.id, v.plate + (v.name ? ' · ' + v.name : '') + (v.status === 'disposed' ? ' (' + T('vs_disposed') + ')' : ''), true]; });
    return allowEmpty ? [['', T(allowEmpty === true ? 'company_level' : allowEmpty), true]].concat(list) : list;
  };
  UI.partOptions = function () { return (UI.ctx.db.parts || []).map(function (p) { return [p.id, p.sku + ' · ' + p.name, true]; }); };
  UI.currencyOptions = function () { return Object.keys(C.CURRENCY_DECIMALS).map(function (c) { return [c, c, true]; }); };

  // ---------- tables ----------
  /** cols: [{key, label, render(row) -> html, num, sort}] ; opts: {selectable, rowAction, empty, pageSize, id} */
  UI.table = function (cols, rows, opts) {
    opts = opts || {};
    if (!rows.length) return '<div class="empty">' + esc(T(opts.empty || 'no_records')) + '</div>';
    var limit = opts.pageSize || 200, shown = rows.slice(0, limit);
    var html = '<div class="tbl-wrap" role="region" aria-label="' + esc(opts.label || '') + '" tabindex="0"><table class="tbl"><thead><tr>' +
      (opts.selectable ? '<th class="sel"><input type="checkbox" data-selall aria-label="' + esc(T('select_all')) + '"></th>' : '') +
      cols.map(function (c) { return '<th scope="col"' + (c.num ? ' class="num"' : '') + '>' + esc(c.labelText || T(c.label || c.key)) + '</th>'; }).join('') + '</tr></thead><tbody>';
    shown.forEach(function (r) {
      html += '<tr' + (opts.rowAction ? ' class="click" data-act="' + esc(opts.rowAction) + '" data-id="' + esc(r.id) + '" tabindex="0"' : '') + '>' +
        (opts.selectable ? '<td class="sel"><input type="checkbox" data-sel value="' + esc(r.id) + '" aria-label="' + esc(r.plate || r.id) + '"></td>' : '') +
        cols.map(function (c) { return '<td' + (c.num ? ' class="num"' : '') + ' data-label="' + esc(c.labelText || T(c.label || c.key)) + '">' + (c.render ? c.render(r) : esc(r[c.key] === undefined || r[c.key] === null ? '' : r[c.key])) + '</td>'; }).join('') + '</tr>';
    });
    html += '</tbody></table></div>';
    if (rows.length > limit) html += '<p class="muted small">' + esc(T('showing_n', { n: limit, total: rows.length })) + ' — ' + esc(T('export')) + ' / ' + esc(T('nav_reports')) + '</p>';
    return html;
  };
  UI.selectedIds = function (scope) { return Array.prototype.map.call(scope.querySelectorAll('input[data-sel]:checked'), function (x) { return x.value; }); };

  // ---------- charts (dependency-free SVG) ----------
  /** Grouped/stacked bar chart. series: [{key, label, cls}], data: [{label, values:{key:n}}] */
  UI.barChart = function (data, series, opts) {
    opts = opts || {};
    if (!data.length) return '<div class="empty">' + esc(T('no_records')) + '</div>';
    var W = 640, H = opts.height || 220, pad = 34, bw = (W - pad * 2) / data.length;
    var max = 0;
    data.forEach(function (d) { var s = 0; series.forEach(function (se) { s += Math.max(0, d.values[se.key] || 0); }); if (s > max) max = s; });
    if (max <= 0) max = 1;
    var rtl = WFP.i18n.getLang() === 'ar';
    var svg = '<svg viewBox="0 0 ' + W + ' ' + (H + 30) + '" class="chart" role="img" aria-label="' + esc(opts.label || '') + '"><title>' + esc(opts.label || '') + '</title>';
    for (var g = 0; g <= 4; g++) { var y = H - (H - 10) * g / 4; svg += '<line x1="' + pad + '" x2="' + (W - 6) + '" y1="' + y + '" y2="' + y + '" class="grid"/>'; }
    data.forEach(function (d, i) {
      var idx = rtl ? data.length - 1 - i : i;
      var x = pad + idx * bw + bw * 0.15, w = bw * 0.7, y = H;
      var tip = d.label + ': ' + series.map(function (se) { return se.label + ' ' + (opts.fmt ? opts.fmt(d.values[se.key] || 0) : d.values[se.key]); }).join(' · ');
      svg += '<g><title>' + esc(tip) + '</title>';
      series.forEach(function (se) {
        var v = Math.max(0, d.values[se.key] || 0), h = (H - 10) * v / max;
        y -= h; svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" class="' + se.cls + '" rx="2"/>';
      });
      svg += '</g><text x="' + (x + w / 2).toFixed(1) + '" y="' + (H + 16) + '" class="axis" text-anchor="middle">' + esc(d.short || d.label) + '</text>';
    });
    svg += '</svg><div class="legend">' + series.map(function (se) { return '<span><i class="' + se.cls + '"></i>' + esc(se.label) + '</span>'; }).join('') + '</div>';
    return svg;
  };

  // ---------- downloads ----------
  UI.download = function (filename, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
  UI.readFile = function (file, asText) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(asText ? r.result : new Uint8Array(r.result)); };
      r.onerror = function () { reject(r.error); };
      if (asText) r.readAsText(file); else r.readAsArrayBuffer(file);
    });
  };
  UI.bytes = function (n) { return n > 1048576 ? UI.num(n / 1048576, 1) + ' MB' : UI.num(n / 1024, 0) + ' KB'; };

  // File picker with translated text (the browser's own file input text is not translatable).
  UI.filePicker = function (id, accept) {
    return '<span class="file-pick"><input type="file" class="file-input" id="' + esc(id) + '" accept="' + esc(accept) + '">' +
      '<span class="btn" aria-hidden="true">' + esc(T('choose_file')) + '</span> <span class="file-name muted">' + esc(T('no_file_chosen')) + '</span></span>';
  };
  if (root.document) root.document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.classList || !t.classList.contains('file-input')) return;
    var n = t.parentNode.querySelector('.file-name'); if (n) n.textContent = t.files && t.files[0] ? t.files[0].name : T('no_file_chosen');
  });
  WFP.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- app/views-ops.js ---- */
/* WOLF Fleet Pro — operations views: dashboard, vehicles, maintenance, work orders, inspections,
 * defects, fuel, parts & stock, costs & revenue, renewals. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core, F = WFP.fleet, FIN = WFP.finance, UI = WFP.UI;
  var T = function (k, p) { return WFP.i18n.t(k, p); };
  var esc = C.esc;
  var V = WFP.VIEWS = WFP.VIEWS || {};
  var A = WFP.ACTIONS = WFP.ACTIONS || {};
  function S() { return WFP.app.store; }
  function D() { return WFP.app.store.db; }
  function today() { return WFP.app.today(); }
  function can(p) { return WFP.app.can(p); }
  function veh(id) { return F.findById(D().vehicles, id) || { plate: '—' }; }
  function plateLink(id) { var v = veh(id); return v.id ? '<a href="#/vehicle/' + esc(v.id) + '">' + esc(v.plate) + '</a>' : '—'; }
  function opt(prefix, list) { return list.map(function (v) { return [v, prefix + v]; }); }
  var VTYPES = ['car', 'van', 'truck', 'bus', 'pickup', 'equipment', 'motorcycle', 'other'];
  var VSTATUS = ['active', 'in_shop', 'out_of_service', 'reserve', 'disposed'];
  var CATS_EXP = ['fuel', 'maintenance', 'insurance', 'registration', 'tolls', 'driver_wages', 'lease', 'fines', 'overhead', 'parts_purchase', 'vehicle_purchase', 'other'];
  var CATS_REV = ['rental', 'transport', 'other'];
  WFP.CONST = { VTYPES: VTYPES, VSTATUS: VSTATUS, CATS_EXP: CATS_EXP, CATS_REV: CATS_REV };

  /** Generic create/edit modal. */
  function crud(entity, titleKey, fields, rec, opts) {
    opts = opts || {};
    if (!can(opts.perm || 'edit')) { UI.toast(T('no_permission'), 'bad'); return; }
    UI.modal(T(titleKey), UI.form('f-' + entity, fields, rec || opts.defaults || {}, { submit: opts.submit }), {
      wide: opts.wide,
      mount: function (b) {
        var form = b.querySelector('form');
        if (opts.onMount) opts.onMount(form);
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          var r = UI.readForm(form, fields);
          if (!r.ok) return;
          var vals = r.values;
          if (opts.transform) vals = opts.transform(vals, rec) || vals;
          if (opts.validate) { var errs = opts.validate(vals, rec); if (errs && errs.length) { errs.forEach(function (x) { UI.setFieldError(form, x.field, x.msg); }); return; } }
          try {
            var saved = opts.save ? await opts.save(vals, rec) : await S().upsert(entity, Object.assign({}, rec && rec.id ? { id: rec.id } : {}, vals));
            UI.closeModal(); UI.toast(T('saved'));
            if (opts.after) opts.after(saved); else WFP.app.refresh();
          } catch (err) { WFP.app.handleError(err); }
        });
      }
    });
  }
  WFP.crud = crud;
  function odoValidator(vehicleKey, dateKey, ignoreId) {
    return function (v, vals) {
      if (v === null || v === '' || v === undefined) return '';
      var form = document.querySelector('.modal form');
      var vid = vals[vehicleKey] || (form && form.querySelector('[name="' + vehicleKey + '"]') && form.querySelector('[name="' + vehicleKey + '"]').value);
      var dt = vals[dateKey] || (form && form.querySelector('[name="' + dateKey + '"]') && form.querySelector('[name="' + dateKey + '"]').value) || today();
      var r = F.checkOdometer(D(), vid, dt, +v, ignoreId);
      return r.ok ? '' : T('e_' + r.code, { v: UI.num(r.ref.value, 0) + ' · ' + UI.date(r.ref.date) });
    };
  }

  // ================= DASHBOARD =================
  V.dashboard = {
    title: 'nav_dashboard',
    render: function () {
      var db = D(), td = today();
      var active = db.vehicles.filter(function (v) { return v.status !== 'disposed'; });
      if (!db.vehicles.length) {
        return '<section class="card"><h2>' + esc(T('getting_started')) + '</h2><ol class="steps"><li><a href="#/vehicles">' + esc(T('gs_1')) + '</a></li><li><a href="#/maintenance">' + esc(T('gs_2')) + '</a></li><li><a href="#/fuel">' + esc(T('gs_3')) + '</a></li></ol>' +
          '<p><a class="btn primary" href="#/import">' + esc(T('nav_import')) + '</a> <button class="btn" data-act="sample">' + esc(T('load_sample')) + '</button></p></section>';
      }
      var due = F.maintenanceDue(db, td);
      var overdue = due.filter(function (x) { return x.status.status === 'overdue' || x.status.status === 'due'; });
      var openWO = db.workOrders.filter(function (w) { return w.status === 'open' || w.status === 'in_progress'; });
      var ren = db.renewals.map(function (r) { return { r: r, s: F.renewalStatus(r, td) }; }).filter(function (x) { return x.s.status === 'expired' || x.s.status === 'soon'; })
        .sort(function (a, b) { return a.s.daysLeft - b.s.daysLeft; });
      var a30 = FIN.analyze(db, { from: C.addDays(td, -29), to: td, today: td, assumptions: { overheadMethod: 'none', depreciationEnabled: false } });
      var a90 = FIN.analyze(db, { from: C.addDays(td, -89), to: td, today: td, assumptions: { overheadMethod: 'none', depreciationEnabled: false } });
      var a12 = FIN.analyze(db, { from: C.addDays(C.addMonths(td, -12), 1), to: td, today: td });
      var low = db.parts.filter(function (p) { return F.partStock(db, p.id).onHand < (+p.minStock || 0); });
      function kpi(label, value, href, tone) { return '<a class="kpi ' + (tone || '') + '" href="' + href + '"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></a>'; }
      function band(title, sub, body) { return '<section class="band"><div class="band-head"><h2>' + esc(title) + '</h2>' + (sub ? '<span class="muted">' + esc(sub) + '</span>' : '') + '</div>' + body + '</section>'; }
      // 1. Operational status: what is running, what is stopped, what needs action now.
      var counts = {}; active.forEach(function (v) { counts[v.status] = (counts[v.status] || 0) + 1; });
      var html = band(T('band_ops'), UI.date(td),
        '<div class="statbar">' + ['active', 'in_shop', 'out_of_service', 'reserve'].map(function (st) {
          return '<a href="#/vehicles?status=' + st + '"><span><i class="dot d-' + st + '" aria-hidden="true"></i>' + esc(T('vs_' + st)) + '</span><b>' + esc(UI.num(counts[st] || 0, 0)) + '</b></a>';
        }).join('') + '</div>' +
        '<div class="kpis">' +
        kpi(T('kpi_overdue'), UI.num(overdue.length, 0), '#/maintenance', overdue.length ? 'bad' : 'good') +
        kpi(T('kpi_open_wo'), UI.num(openWO.length, 0), '#/workorders', openWO.length ? 'warn' : '') +
        kpi(T('kpi_renewals'), UI.num(ren.filter(function (x) { return x.s.status === 'expired'; }).length, 0) + ' / ' + UI.num(ren.length, 0), '#/renewals', ren.length ? 'warn' : 'good') +
        kpi(T('kpi_downtime'), UI.num(a30.fleet.downtimeDays, 0), '#/reports/downtime') +
        kpi(T('kpi_low_stock'), UI.num(low.length, 0), '#/parts', low.length ? 'warn' : '') + '</div>');
      // needs attention list
      var items = [];
      overdue.slice(0, 8).forEach(function (x) { items.push('<li>' + UI.statusBadge('ds_', x.status.status) + ' ' + plateLink(x.vehicle.id) + ' — <bdi>' + esc(x.schedule.task) + '</bdi> <span class="muted"><bdi>' + esc(UI.dueText(x.status)) + '</bdi></span></li>'); });
      ren.slice(0, 6).forEach(function (x) { items.push('<li>' + UI.statusBadge('rs_', x.s.status) + ' ' + plateLink(x.r.vehicleId) + ' — ' + esc(T('rt_' + x.r.type)) + ' <span class="muted"><bdi>' + esc(UI.date(x.r.expiryDate) + ' (' + UI.daysLeft(x.s.daysLeft) + ')') + '</bdi></span></li>'); });
      db.defects.filter(function (d) { return d.status === 'open' && d.severity !== 'minor'; }).slice(0, 4).forEach(function (d) { items.push('<li>' + UI.statusBadge('sev_', d.severity) + ' ' + plateLink(d.vehicleId) + ' — <bdi>' + esc(d.description) + '</bdi></li>'); });
      var woCache = F.moveCosts(db);
      var openRows = openWO.slice().sort(function (x, y) { return (x.openedDate || '').localeCompare(y.openedDate || ''); }).slice(0, 8);
      html += '<div class="cols-3"><section class="card"><h2>' + esc(T('due_now')) + '</h2>' + (items.length ? '<ul class="list">' + items.join('') + '</ul>' : '<p class="empty">' + esc(T('nothing_due')) + '</p>') + '<p><a href="#/maintenance">' + esc(T('view_all')) + ' →</a></p></section>' +
        '<section class="card"><h2>' + esc(T('kpi_open_wo')) + '</h2>' + UI.table([
          { key: 'number', label: 'wo_number', render: function (w) { return '<a href="#/workorder/' + esc(w.id) + '">' + esc(w.number) + '</a>'; } },
          { key: 'v', label: 'vehicle', render: function (w) { return plateLink(w.vehicleId); } },
          { key: 'title', label: 'title', render: function (w) { return '<bdi>' + esc(w.title || '') + '</bdi>'; } },
          { key: 'status', label: 'status', render: function (w) { return UI.statusBadge('wo_', w.status); } },
          { key: 'openedDate', label: 'opened', render: function (w) { return '<span class="nw">' + esc(UI.date(w.openedDate)) + '</span>'; } }
        ], openRows) + '<p><a href="#/workorders">' + esc(T('view_all')) + ' →</a></p></section></div>';
      // 2. Profitability: revenue against direct costs, per vehicle, lowest contribution first.
      var f12 = a12.fleet, margin12 = f12.revenue > 0 ? C.round(f12.contribution / f12.revenue * 100, 1) : null;
      var byVeh = a12.vehicles.slice().sort(function (x, y) { return x.contribution - y.contribution; }).slice(0, 10);
      var trend = FIN.monthlyTrend(db, C.addDays(C.addMonths(td, -11), 0).slice(0, 8) + '01', td);
      html += band(T('band_profit'), T('last_12m'),
        '<div class="kpis">' +
        kpi(T('revenue'), UI.money(f12.revenue), '#/finance') +
        kpi(T('direct_cost'), UI.money(f12.directCost), '#/finance') +
        kpi(T('contribution'), UI.money(f12.contribution), '#/finance', f12.contribution < 0 ? 'bad' : 'good') +
        kpi(T('margin'), margin12 === null ? '—' : UI.num(margin12, 1) + '%', '#/finance') +
        kpi(T('kpi_cpd', { u: UI.du() }), a90.fleet.costPerDistance === null ? '—' : UI.money(a90.fleet.costPerDistance), '#/finance') +
        kpi(T('kpi_cost30'), UI.money(a30.fleet.directCost), '#/costs') + '</div>' +
        '<div class="cols-3"><section class="card"><h2>' + esc(T('lowest_contribution')) + '</h2>' + UI.table([
          { key: 'v', label: 'vehicle', render: function (r) { return plateLink(r.vehicleId); } },
          { key: 'revenue', label: 'revenue', num: true, render: function (r) { return esc(UI.money(r.revenue)); } },
          { key: 'directCost', label: 'direct_cost', num: true, render: function (r) { return esc(UI.money(r.directCost)); } },
          { key: 'contribution', label: 'contribution', num: true, render: function (r) { return '<span class="' + (r.contribution < 0 ? 'neg' : '') + '">' + esc(UI.money(r.contribution)) + '</span>'; } },
          { key: 'marginPct', label: 'margin', num: true, render: function (r) { return esc(r.marginPct === null ? '—' : UI.num(r.marginPct, 1) + '%'); } },
          { key: 'flags', label: 'flags', render: function (r) { return r.flags.map(function (f) { return UI.badge(f === 'incomplete_data' ? 'muted' : 'bad', T('fl_' + f)); }).join(' '); } }
        ], byVeh.map(function (r) { r.id = r.vehicleId; return r; })) + '<p><a href="#/finance">' + esc(T('nav_finance')) + ' →</a></p></section>' +
        '<section class="card"><h2>' + esc(T('monthly_costs')) + '</h2>' + UI.barChart(trend.map(function (m) { return { label: m.month, short: m.month.slice(5), values: m }; }),
          [{ key: 'fuel', label: T('fuel_cost'), cls: 's1' }, { key: 'maintenance', label: T('maint_cost'), cls: 's2' }, { key: 'other', label: T('other_cost'), cls: 's3' }], { label: T('monthly_costs'), fmt: function (v) { return UI.money(v); } }) + '</section></div>');
      // 3. Vehicle history: the latest work across the fleet; each plate opens the full vehicle record.
      var recent = db.workOrders.filter(function (w) { return w.status !== 'cancelled'; }).map(function (w) { return { w: w, d: w.completedDate || w.openedDate || '' }; })
        .sort(function (x, y) { return y.d.localeCompare(x.d); }).slice(0, 10).map(function (x) { return Object.assign({ id: x.w.id, when: x.d }, { w: x.w }); });
      html += band(T('band_history'), T('band_history_sub'), UI.table([
        { key: 'when', label: 'date', render: function (r) { return '<span class="nw">' + esc(UI.date(r.when)) + '</span>'; } },
        { key: 'v', label: 'vehicle', render: function (r) { return plateLink(r.w.vehicleId); } },
        { key: 'number', label: 'wo_number', render: function (r) { return '<a href="#/workorder/' + esc(r.w.id) + '">' + esc(r.w.number) + '</a>'; } },
        { key: 'title', label: 'title', render: function (r) { return '<bdi>' + esc(r.w.title || '') + '</bdi>'; } },
        { key: 'status', label: 'status', render: function (r) { return UI.statusBadge('wo_', r.w.status); } },
        { key: 'odometer', label: 'odometer', num: true, render: function (r) { return esc(r.w.odometer ? UI.dist(r.w.odometer) : '—'); } },
        { key: 'cost', label: 'total', num: true, render: function (r) { return esc(UI.money(F.workOrderCost(db, r.w, woCache).total, r.w.currency)); } }
      ], recent));
      return html;
    }
  };

  // ================= VEHICLES =================
  function vehicleFields() {
    return [
      { key: 'plate', label: 'plate', required: true, maxlength: 40 }, { key: 'name', label: 'unit_name' }, { key: 'vin', label: 'vin', maxlength: 17 },
      { key: 'make', label: 'make' }, { key: 'model', label: 'model' }, { key: 'year', label: 'year', type: 'number', integer: true, min: 1900 },
      { key: 'type', label: 'type', type: 'select', options: opt('vt_', VTYPES), default: 'car' }, { key: 'status', label: 'status', type: 'select', options: opt('vs_', VSTATUS), default: 'active' },
      { key: 'powertrain', label: 'powertrain', type: 'select', options: opt('pt_', ['diesel', 'petrol', 'hybrid', 'electric', 'lpg']), default: 'diesel' },
      { key: 'department', label: 'department' }, { key: 'assignedTo', label: 'assigned_to' }, { key: 'tags', label: 'tags' },
      { type: 'section', label: 'odometer' },
      { key: 'initialOdometer', label: 'initial_odometer', type: 'number', min: 0 }, { key: 'inServiceDate', label: 'in_service_date', type: 'date' },
      { type: 'section', label: 'depreciation' },
      { key: 'currency', label: 'currency', type: 'select', options: UI.currencyOptions(), default: UI.base() },
      { key: 'purchasePrice', label: 'purchase_price', type: 'money', min: 0 }, { key: 'residualValue', label: 'residual_value', type: 'money', min: 0 },
      { key: 'usefulLifeMonths', label: 'useful_life', type: 'number', integer: true, min: 0 }, { key: 'disposedDate', label: 'disposed_date', type: 'date' },
      { key: 'notes', label: 'notes', type: 'textarea', full: true }
    ];
  }
  A.addVehicle = function () { editVehicle(null); };
  function editVehicle(rec) {
    if (!rec && WFP.BUILD.demo && D().vehicles.length >= WFP.BUILD.demoVehicleCap) { UI.toast(T('demo_cap', { n: WFP.BUILD.demoVehicleCap }), 'warn'); return; }
    var r = rec ? Object.assign({}, rec, { tags: (rec.tags || []).join(', ') }) : null;
    crud('vehicles', rec ? 'edit_vehicle' : 'add_vehicle', vehicleFields(), r, {
      wide: true,
      transform: function (v) { v.vin = String(v.vin || '').toUpperCase().replace(/\s/g, ''); v.tags = String(v.tags || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); return v; },
      validate: function (v) { return F.validateVehicle(Object.assign({ id: rec && rec.id }, v), D()).map(function (e) { return { field: e.field, msg: T('e_' + e.code) }; }); }
    });
  }
  A.editVehicle = function (el) { editVehicle(S().get('vehicles', el.dataset.id)); };
  V.vehicles = {
    title: 'nav_vehicles',
    render: function (p, q) {
      var db = D(); q = q || {};
      var rows = db.vehicles.filter(function (v) {
        if (q.type && v.type !== q.type) return false; if (q.status && v.status !== q.status) return false; if (q.dept && (v.department || '') !== q.dept) return false;
        if (q.q) { var s = (v.plate + ' ' + (v.name || '') + ' ' + (v.vin || '') + ' ' + (v.make || '') + ' ' + (v.model || '') + ' ' + (v.assignedTo || '') + ' ' + (v.tags || []).join(' ')).toLowerCase(); if (s.indexOf(q.q.toLowerCase()) < 0) return false; }
        return true;
      });
      var depts = Array.from(new Set(db.vehicles.map(function (v) { return v.department || ''; }).filter(Boolean))).sort();
      var dueByV = {}; F.maintenanceDue(db, today()).forEach(function (x) { if (x.status.status === 'overdue' || x.status.status === 'due') dueByV[x.vehicle.id] = (dueByV[x.vehicle.id] || 0) + 1; });
      var html = '<div class="toolbar"><form class="filters" data-filter="vehicles"><input type="search" name="q" value="' + esc(q.q || '') + '" placeholder="' + esc(T('search')) + '" aria-label="' + esc(T('search')) + '">' +
        sel('type', [['', T('all') + ' · ' + T('type')]].concat(VTYPES.map(function (x) { return [x, T('vt_' + x)]; })), q.type) +
        sel('status', [['', T('all') + ' · ' + T('status')]].concat(VSTATUS.map(function (x) { return [x, T('vs_' + x)]; })), q.status) +
        sel('dept', [['', T('all') + ' · ' + T('department')]].concat(depts.map(function (x) { return [x, x]; })), q.dept) +
        '<button class="btn">' + esc(T('filter')) + '</button></form>' + (can('edit') ? '<button class="btn primary" data-act="addVehicle">+ ' + esc(T('add_vehicle')) + '</button>' : '') + '</div>';
      if (can('bulk')) html += '<div class="bulkbar" id="bulkbar" hidden><span id="bulkcount"></span>' +
        '<button class="btn sm" data-act="bulk" data-op="status">' + esc(T('bulk_status')) + '</button><button class="btn sm" data-act="bulk" data-op="department">' + esc(T('bulk_department')) + '</button>' +
        '<button class="btn sm" data-act="bulk" data-op="assignedTo">' + esc(T('bulk_assign')) + '</button><button class="btn sm" data-act="bulk" data-op="tag">' + esc(T('bulk_tag')) + '</button>' +
        '<button class="btn sm" data-act="bulk" data-op="schedule">' + esc(T('bulk_schedule')) + '</button>' + (can('delete') ? '<button class="btn sm danger" data-act="bulk" data-op="delete">' + esc(T('bulk_delete')) + '</button>' : '') + '</div>';
      html += UI.table([
        { key: 'plate', label: 'plate', render: function (r) { return '<a href="#/vehicle/' + esc(r.id) + '"><b>' + esc(r.plate) + '</b></a>' + (r.name ? '<br><small class="muted">' + esc(r.name) + '</small>' : ''); } },
        { key: 'model', label: 'model', render: function (r) { return esc([r.make, r.model, r.year].filter(Boolean).join(' ')); } },
        { key: 'type', label: 'type', render: function (r) { return esc(T('vt_' + r.type)); } },
        { key: 'status', label: 'status', render: function (r) { return UI.statusBadge('vs_', r.status); } },
        { key: 'department', label: 'department' }, { key: 'assignedTo', label: 'assigned_to' },
        { key: 'odo', label: 'current_odometer', num: true, render: function (r) { return esc(UI.dist(F.currentOdometer(db, r.id))); } },
        { key: 'due', label: 'kpi_overdue', num: true, render: function (r) { return dueByV[r.id] ? UI.badge('bad', UI.num(dueByV[r.id], 0)) : ''; } }
      ], rows, { selectable: can('bulk'), empty: db.vehicles.length ? 'no_match' : 'no_records', label: T('nav_vehicles') });
      return html;
    },
    mount: function (el) {
      var bar = el.querySelector('#bulkbar'); if (!bar) return;
      function upd() { var n = UI.selectedIds(el).length; bar.hidden = n === 0; el.querySelector('#bulkcount').textContent = T('selected_n', { n: n }); }
      el.addEventListener('change', function (e) {
        if (e.target.matches('[data-selall]')) el.querySelectorAll('input[data-sel]').forEach(function (c) { c.checked = e.target.checked; });
        if (e.target.matches('[data-sel],[data-selall]')) upd();
      });
    }
  };
  var SEL_LABEL = { dept: 'department', p: 'period', st: 'status', v: 'vehicle', kind: 'kind', ent: 'record', act: 'what', dir: 'sort_by', sort: 'sort_by', type: 'type', status: 'status', vehicle: 'vehicle' };
  function sel(name, options, val) { return '<select name="' + name + '" aria-label="' + esc(T(SEL_LABEL[name] || name)) + '">' + options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(val || '') === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }
  WFP.sel = sel;
  A.bulk = async function (el) {
    var scope = document.getElementById('main'), ids = UI.selectedIds(scope), op = el.dataset.op;
    if (!ids.length) return;
    if (op === 'delete') {
      if (!(await UI.confirm(T('confirm_delete_n', { n: ids.length }), { danger: true, ok: T('delete') }))) return;
      try {
        await S().batch(async function () {
          var db = D();
          // remove dependent records so nothing is left orphaned (each removal is audited)
          ['schedules', 'fuel', 'odometer', 'renewals', 'defects', 'inspections', 'workOrders'].forEach(function (ent) {
            var dep = db[ent].filter(function (r) { return ids.indexOf(r.vehicleId) >= 0; }).map(function (r) { return r.id; });
            if (dep.length) S().remove(ent, dep, { defer: true });
          });
          var woIds = []; // stock issued to deleted work orders stays as consumed history
          db.transactions.forEach(function (t) { if (ids.indexOf(t.vehicleId) >= 0) t.vehicleId = null; });
          S().remove('vehicles', ids, { defer: true });
          S().audit('bulk', 'vehicles', null, null, null, { op: 'delete', count: ids.length });
          return woIds;
        });
        UI.toast(T('deleted')); WFP.app.refresh();
      } catch (e) { WFP.app.handleError(e); }
      return;
    }
    if (op === 'schedule') { return editSchedule(null, ids); }
    var fields;
    if (op === 'status') fields = [{ key: 'value', label: 'status', type: 'select', options: opt('vs_', VSTATUS) }];
    else if (op === 'tag') fields = [{ key: 'value', label: 'bulk_tag', required: true }];
    else fields = [{ key: 'value', label: op === 'department' ? 'department' : 'assigned_to' }];
    UI.modal(T(op === 'status' ? 'bulk_status' : op === 'tag' ? 'bulk_tag' : op === 'department' ? 'bulk_department' : 'bulk_assign') + ' — ' + T('selected_n', { n: ids.length }), UI.form('f-bulk', fields, {}), {
      mount: function (b) {
        var form = b.querySelector('form');
        form.addEventListener('submit', async function (e) {
          e.preventDefault(); var r = UI.readForm(form, fields); if (!r.ok) return;
          try {
            await S().batch(async function () {
              ids.forEach(function (id) {
                var v = S().get('vehicles', id); if (!v) return;
                var patch = { id: id };
                if (op === 'tag') patch.tags = Array.from(new Set((v.tags || []).concat([r.values.value])));
                else patch[op] = r.values.value;
                S().upsert('vehicles', patch, { defer: true });
              });
              S().audit('bulk', 'vehicles', null, null, null, { op: op, value: r.values.value, count: ids.length });
            });
            UI.closeModal(); UI.toast(T('saved')); WFP.app.refresh();
          } catch (err) { WFP.app.handleError(err); }
        });
      }
    });
  };

  V.vehicle = {
    title: 'vehicle_detail',
    render: function (p) {
      var db = D(), v = S().get('vehicles', p[0]);
      if (!v) return '<div class="empty">' + esc(T('no_records')) + '</div>';
      var td = today(), odo = F.currentOdometer(db, v.id);
      var html = '<div class="veh-head st-' + esc(v.status) + '"><div><h2 class="h-veh">' + esc(v.plate) + ' ' + UI.statusBadge('vs_', v.status) + '</h2><p class="muted">' + [v.name, v.make, v.model, v.year, T('vt_' + v.type), v.department, v.assignedTo].filter(Boolean).concat(v.vin ? ['VIN ' + v.vin] : []).map(function (x) { return '<bdi>' + esc(x) + '</bdi>'; }).join(' · ') + '</p></div><div class="btns">' +
        (can('edit') ? '<button class="btn" data-act="editVehicle" data-id="' + esc(v.id) + '">' + esc(T('edit')) + '</button><button class="btn" data-act="addOdo" data-id="' + esc(v.id) + '">' + esc(T('odometer_reading')) + '</button>' : '') +
        (can('edit_maintenance') ? '<button class="btn" data-act="newWO" data-vehicle="' + esc(v.id) + '">' + esc(T('add_wo')) + '</button><button class="btn" data-act="addFuel" data-vehicle="' + esc(v.id) + '">' + esc(T('add_fuel')) + '</button>' : '') +
        '<a class="btn" href="#/scenarios/' + esc(v.id) + '">' + esc(T('nav_scenarios')) + '</a></div></div>';
      var a = FIN.analyze(db, { from: C.addDays(C.addMonths(td, -12), 1), to: td, today: td, vehicleIds: [v.id] }).vehicles[0];
      var econ = F.fuelEconomy(db, v.id);
      var due = F.maintenanceDue(db, td).filter(function (x) { return x.vehicle.id === v.id; });
      var dueNow = due.filter(function (x) { return x.status.status === 'overdue' || x.status.status === 'due'; }).length;
      var openW = db.workOrders.filter(function (w) { return w.vehicleId === v.id && (w.status === 'open' || w.status === 'in_progress'); }).length;
      var rens = db.renewals.filter(function (r) { return r.vehicleId === v.id; });
      var renSoon = rens.filter(function (r) { var st = F.renewalStatus(r, td).status; return st === 'expired' || st === 'soon'; }).length;
      // Operational status first, then the money, then the record.
      html += '<div class="kpis">' +
        '<div class="kpi"><span>' + esc(T('current_odometer')) + '</span><b>' + esc(UI.dist(odo)) + '</b></div>' +
        '<div class="kpi ' + (dueNow ? 'bad' : 'good') + '"><span>' + esc(T('kpi_overdue')) + '</span><b>' + esc(UI.num(dueNow, 0)) + '</b></div>' +
        '<div class="kpi ' + (openW ? 'warn' : '') + '"><span>' + esc(T('kpi_open_wo')) + '</span><b>' + esc(UI.num(openW, 0)) + '</b></div>' +
        '<div class="kpi ' + (renSoon ? 'warn' : 'good') + '"><span>' + esc(T('kpi_renewals')) + '</span><b>' + esc(UI.num(renSoon, 0)) + '</b></div>' +
        '<div class="kpi"><span>' + esc(T('economy')) + '</span><b>' + esc(econ.average === null ? '—' : T('per100', { v: UI.vol(econ.average), u: UI.du() })) + '</b></div></div>';
      if (a) {
        html += '<div class="kpis">' +
          '<div class="kpi"><span>' + esc(T('revenue')) + ' · ' + esc(T('last_12m')) + '</span><b>' + esc(UI.money(a.revenue)) + '</b></div>' +
          '<div class="kpi"><span>' + esc(T('direct_cost')) + '</span><b>' + esc(UI.money(a.directCost)) + '</b></div>' +
          '<div class="kpi ' + (a.contribution < 0 ? 'bad' : 'good') + '"><span>' + esc(T('contribution')) + ' · ' + esc(T('last_12m')) + '</span><b>' + esc(UI.money(a.contribution)) + '</b></div>' +
          '<div class="kpi"><span>' + esc(T('margin')) + '</span><b>' + esc(a.marginPct === null ? '—' : UI.num(a.marginPct, 1) + '%') + '</b></div>' +
          '<div class="kpi"><span>' + esc(T('cost_per', { u: UI.du() })) + '</span><b>' + esc(a.costPerDistance === null ? '—' : UI.money(a.costPerDistance)) + '</b></div></div>';
        if (a.warnings.length) html += '<div class="note warn">' + a.warnings.map(function (w) { return esc(T('w_' + w)); }).join('<br>') + '</div>';
      }
      var cache = F.moveCosts(db);
      // Vehicle history: every dated record of this vehicle in one list, newest first.
      var ev = [];
      db.workOrders.filter(function (w) { return w.vehicleId === v.id; }).forEach(function (w) { ev.push({ d: w.completedDate || w.openedDate || '', k: 'workOrders', html: '<a href="#/workorder/' + esc(w.id) + '">' + esc(w.number) + '</a> <bdi>' + esc(w.title || '') + '</bdi> ' + UI.statusBadge('wo_', w.status), odo: w.odometer, amt: w.status === 'cancelled' ? null : -F.workOrderCost(db, w, cache).total, cur: w.currency }); });
      db.fuel.filter(function (f) { return f.vehicleId === v.id; }).forEach(function (f) { ev.push({ d: f.date, k: 'fuel', html: esc(UI.vol(f.quantity)) + (f.station ? ' · <bdi>' + esc(f.station) + '</bdi>' : ''), odo: f.odometer, amt: -(+f.totalCost || 0), cur: f.currency }); });
      db.transactions.filter(function (t) { return t.vehicleId === v.id; }).forEach(function (t) { ev.push({ d: t.date, k: 'transactions', html: UI.badge(t.kind === 'revenue' ? 'good' : 'muted', T(t.kind)) + ' ' + esc(T('cat_' + t.category) !== 'cat_' + t.category ? T('cat_' + t.category) : t.category), odo: null, amt: t.kind === 'revenue' ? +t.amount : -(+t.amount || 0), cur: t.currency }); });
      db.inspections.filter(function (i) { return i.vehicleId === v.id; }).forEach(function (i) { var fails = (i.items || []).filter(function (it) { return it.result === 'fail'; }).length; ev.push({ d: i.date, k: 'inspections', html: (fails ? UI.badge('bad', T('fail') + ' · ' + UI.num(fails, 0)) : UI.badge('good', T('pass'))) + (i.inspector ? ' <bdi>' + esc(i.inspector) + '</bdi>' : ''), odo: i.odometer, amt: null }); });
      db.defects.filter(function (d) { return d.vehicleId === v.id; }).forEach(function (d) { ev.push({ d: d.reportedDate || '', k: 'defects', html: UI.statusBadge('sev_', d.severity) + ' <bdi>' + esc(d.description || '') + '</bdi>', odo: null, amt: null }); });
      ev.sort(function (x, y) { return y.d.localeCompare(x.d); });
      html += '<section class="card"><h3>' + esc(T('vehicle_history')) + '</h3>' + UI.table([
        { key: 'd', label: 'date', render: function (e) { return '<span class="nw">' + esc(UI.date(e.d)) + '</span>'; } },
        { key: 'k', label: 'type', render: function (e) { return esc(T('entity_' + e.k)); } },
        { key: 'h', label: 'description', render: function (e) { return e.html; } },
        { key: 'odo', label: 'odometer', num: true, render: function (e) { return esc(e.odo ? UI.dist(e.odo) : '—'); } },
        { key: 'amt', label: 'amount', num: true, render: function (e) { return e.amt === null ? '—' : esc(UI.money(e.amt, e.cur)); } }
      ], ev.map(function (e, i) { e.id = 'ev' + i; return e; }), { pageSize: 40 }) + '</section>';
      html += '<div class="cols"><section class="card"><h3>' + esc(T('nav_maintenance')) + '</h3>' + UI.table([
        { key: 'task', label: 'task', render: function (x) { return esc(x.schedule.task); } },
        { key: 'st', label: 'status', render: function (x) { return UI.statusBadge('ds_', x.status.status); } },
        { key: 'dd', label: 'due_date', render: function (x) { return esc(UI.date(x.status.dueDate)); } },
        { key: 'dl', label: 'distance_left', num: true, render: function (x) { return esc(UI.distLeft(x.status.distanceLeft)); } }
      ], due.map(function (x) { x.id = x.schedule.id; return x; })) + '</section>';
      html += '<section class="card"><h3>' + esc(T('nav_renewals')) + '</h3>' + UI.table([
        { key: 'type', label: 'renewal_type', render: function (r) { return esc(T('rt_' + r.type)); } },
        { key: 'expiryDate', label: 'expiry', render: function (r) { return esc(UI.date(r.expiryDate)); } },
        { key: 's', label: 'status', render: function (r) { return UI.statusBadge('rs_', F.renewalStatus(r, td).status); } }
      ], rens) + '</section></div>';
      var wos = db.workOrders.filter(function (w) { return w.vehicleId === v.id; }).sort(function (x, y) { return (y.openedDate || '').localeCompare(x.openedDate || ''); });
      html += '<section class="card"><h3>' + esc(T('tab_history')) + '</h3>' + UI.table([
        { key: 'number', label: 'wo_number', render: function (w) { return '<a href="#/workorder/' + esc(w.id) + '">' + esc(w.number) + '</a>'; } }, { key: 'title', label: 'title' },
        { key: 'status', label: 'status', render: function (w) { return UI.statusBadge('wo_', w.status); } },
        { key: 'completedDate', label: 'completed', render: function (w) { return esc(UI.date(w.completedDate)); } },
        { key: 'odometer', label: 'odometer', num: true, render: function (w) { return esc(w.odometer ? UI.dist(w.odometer) : '—'); } },
        { key: 'cost', label: 'total', num: true, render: function (w) { return esc(UI.money(F.workOrderCost(db, w, cache).total, w.currency)); } }
      ], wos) + '</section>';
      var reads = F.odometerReadings(db, v.id).slice(-12).reverse();
      html += '<section class="card"><h3>' + esc(T('tab_odometer')) + '</h3>' + UI.table([{ key: 'date', label: 'date', render: function (r) { return esc(UI.date(r.date)); } }, { key: 'value', label: 'odometer', num: true, render: function (r) { return esc(UI.dist(r.value)); } }, { key: 'src', label: 'reference', render: function (r) { return esc(T('entity_' + r.src)); } }], reads.map(function (r, i) { r.id = r.id + i; return r; })) + '</section>';
      return html;
    }
  };
  A.addOdo = function (el) {
    var vid = el.dataset.id;
    var fields = [{ key: 'date', label: 'date', type: 'date', required: true }, { key: 'value', label: 'odometer', type: 'number', required: true, min: 0, validate: odoValidator('vehicleId', 'date') }, { type: 'html', html: '<input type="hidden" name="vehicleId" value="' + esc(vid) + '">' }];
    crud('odometer', 'odometer_reading', fields, null, { defaults: { date: today() }, transform: function (v) { v.vehicleId = vid; return v; } });
  };

  // ================= MAINTENANCE =================
  function scheduleFields(multi) {
    return (multi ? [] : [{ key: 'vehicleId', label: 'vehicle', type: 'vehicle', required: true }]).concat([
      { key: 'task', label: 'task', required: true, full: true },
      { key: 'intervalDays', label: 'interval_days', type: 'number', integer: true, min: 0 }, { key: 'intervalDistance', label: 'interval_distance', type: 'number', min: 0, labelParams: {} },
      { key: 'soonDays', label: 'soon_days', type: 'number', integer: true, min: 0 }, { key: 'soonDistance', label: 'soon_distance', type: 'number', min: 0 },
      { key: 'lastDate', label: 'last_date', type: 'date' }, { key: 'lastOdometer', label: 'last_odometer', type: 'number', min: 0 },
      { key: 'recurring', label: 'recurring', type: 'bool', default: true }, { key: 'active', label: 'active', type: 'bool', default: true },
      { key: 'notes', label: 'notes', type: 'textarea', full: true }
    ]);
  }
  function editSchedule(rec, multiIds) {
    var fields = scheduleFields(!!multiIds);
    crud('schedules', 'add_schedule', fields, rec, {
      perm: 'edit_maintenance', defaults: { soonDays: 14, soonDistance: 1000, lastDate: today(), recurring: true, active: true },
      validate: function (v) {
        var e = [];
        if (!(+v.intervalDays > 0) && !(+v.intervalDistance > 0)) e.push({ field: 'intervalDays', msg: T('schedule_needs_interval') });
        if (+v.intervalDays > 0 && !v.lastDate) e.push({ field: 'lastDate', msg: T('e_required') });
        if (+v.intervalDistance > 0 && (v.lastOdometer === null || v.lastOdometer === '')) e.push({ field: 'lastOdometer', msg: T('e_required') });
        return e;
      },
      save: multiIds ? async function (v) {
        await S().batch(async function () { multiIds.forEach(function (id) { S().upsert('schedules', Object.assign({}, v, { vehicleId: id }), { defer: true }); }); S().audit('bulk', 'schedules', null, null, null, { op: 'add_schedule', count: multiIds.length }); });
      } : null
    });
  }
  A.addSchedule = function () { editSchedule(null); };
  A.editSchedule = function (el) { editSchedule(S().get('schedules', el.dataset.id)); };
  A.delSchedule = async function (el) { if (await UI.confirm(T('confirm_delete_n', { n: 1 }), { danger: true, ok: T('delete') })) { try { await S().remove('schedules', el.dataset.id); WFP.app.refresh(); } catch (e) { WFP.app.handleError(e); } } };
  A.markDone = function (el) {
    var s = S().get('schedules', el.dataset.id); if (!s) return;
    var fields = [{ key: 'date', label: 'date', type: 'date', required: true }, { key: 'odometer', label: 'odometer', type: 'number', min: 0, validate: function (val, vals) { if (val === null) return ''; var r = F.checkOdometer(D(), s.vehicleId, vals.date || today(), +val); return r.ok ? '' : T('e_' + r.code, { v: UI.num(r.ref.value, 0) }); } }];
    crud('schedules', 'mark_done', fields, null, {
      perm: 'edit_maintenance', defaults: { date: today(), odometer: F.currentOdometer(D(), s.vehicleId) },
      save: async function (v) {
        await S().batch(async function () {
          S().upsert('schedules', F.completeSchedule(s, v.date, v.odometer), { defer: true, action: 'complete' });
          if (v.odometer !== null) S().upsert('odometer', { vehicleId: s.vehicleId, date: v.date, value: v.odometer }, { defer: true });
        });
      }
    });
  };
  V.maintenance = {
    title: 'nav_maintenance',
    render: function (p, q) {
      var db = D(), td = today(), tab = (p && p[0]) || 'due';
      var html = '<div class="tabs" role="tablist"><a role="tab" aria-selected="' + (tab === 'due') + '" href="#/maintenance/due">' + esc(T('due_list')) + '</a><a role="tab" aria-selected="' + (tab === 'schedules') + '" href="#/maintenance/schedules">' + esc(T('schedules')) + '</a></div>';
      var list = F.maintenanceDue(db, td);
      if (tab === 'due') {
        var st = (q && q.st) || 'attention';
        var rows = list.filter(function (x) { return st === 'all' ? true : st === 'attention' ? ['overdue', 'due', 'soon', 'unknown'].indexOf(x.status.status) >= 0 : x.status.status === st; });
        html += '<div class="toolbar"><form class="filters" data-filter="maintenance/due">' + sel('st', [['attention', T('due_now')], ['all', T('all')], ['overdue', T('ds_overdue')], ['due', T('ds_due')], ['soon', T('ds_soon')], ['unknown', T('ds_unknown')]], st) + '<button class="btn">' + esc(T('filter')) + '</button></form></div>';
        html += UI.table([
          { key: 'v', label: 'vehicle', render: function (x) { return plateLink(x.vehicle.id); } }, { key: 't', label: 'task', render: function (x) { return esc(x.schedule.task); } },
          { key: 's', label: 'status', render: function (x) { return UI.statusBadge('ds_', x.status.status); } },
          { key: 'dd', label: 'due_date', render: function (x) { return esc(UI.date(x.status.dueDate)) + (x.status.daysLeft !== null ? '<br><small class="muted">' + esc(UI.daysLeft(x.status.daysLeft)) + '</small>' : ''); } },
          { key: 'do', label: 'due_odometer', num: true, render: function (x) { return esc(x.status.dueOdometer === null ? '—' : UI.dist(x.status.dueOdometer)) + (x.status.distanceLeft !== null ? '<br><small class="muted">' + esc(UI.distLeft(x.status.distanceLeft)) + '</small>' : ''); } },
          { key: 'a', label: 'actions', render: function (x) { return can('edit_maintenance') ? '<button class="btn sm" data-act="newWO" data-vehicle="' + esc(x.vehicle.id) + '" data-schedule="' + esc(x.schedule.id) + '">' + esc(T('create_wo')) + '</button> <button class="btn sm" data-act="markDone" data-id="' + esc(x.schedule.id) + '">' + esc(T('mark_done')) + '</button>' : ''; } }
        ], rows.map(function (x) { x.id = x.schedule.id; return x; }), { empty: 'nothing_due' });
      } else {
        html += '<div class="toolbar"><span></span>' + (can('edit_maintenance') ? '<button class="btn primary" data-act="addSchedule">+ ' + esc(T('add_schedule')) + '</button>' : '') + '</div>';
        html += UI.table([
          { key: 'v', label: 'vehicle', render: function (s) { return plateLink(s.vehicleId); } }, { key: 'task', label: 'task' },
          { key: 'i', label: 'interval_days', num: true, render: function (s) { return esc(+s.intervalDays ? UI.num(s.intervalDays, 0) : '—'); } },
          { key: 'd', label: 'interval_distance', num: true, render: function (s) { return esc(+s.intervalDistance ? UI.dist(s.intervalDistance) : '—'); } },
          { key: 'l', label: 'last_date', render: function (s) { return esc(UI.date(s.lastDate)) + (s.lastOdometer !== null && s.lastOdometer !== undefined && s.lastOdometer !== '' ? ' · ' + esc(UI.dist(s.lastOdometer)) : ''); } },
          { key: 'r', label: 'recurring', render: function (s) { return esc(T(s.recurring === false ? 'no' : 'yes')) + (s.active === false ? ' ' + UI.badge('muted', T('no') + ' ' + T('active')) : ''); } },
          { key: 'a', label: 'actions', render: function (s) { return can('edit_maintenance') ? '<button class="btn sm" data-act="editSchedule" data-id="' + esc(s.id) + '">' + esc(T('edit')) + '</button> <button class="btn sm danger" data-act="delSchedule" data-id="' + esc(s.id) + '">' + esc(T('delete')) + '</button>' : ''; } }
        ], db.schedules);
      }
      return html;
    }
  };

  // ================= WORK ORDERS =================
  V.workorders = {
    title: 'nav_workorders',
    render: function (p, q) {
      var db = D(); q = q || {}; var st = q.st || 'active';
      var cache = F.moveCosts(db);
      var rows = db.workOrders.filter(function (w) { return st === 'all' || (st === 'active' ? (w.status === 'open' || w.status === 'in_progress') : w.status === st); })
        .filter(function (w) { return !q.v || w.vehicleId === q.v; })
        .sort(function (a, b) { return (b.openedDate || '').localeCompare(a.openedDate || ''); });
      var html = '<div class="toolbar"><form class="filters" data-filter="workorders">' + sel('st', [['active', T('wo_open') + ' + ' + T('wo_in_progress')], ['all', T('all')], ['open', T('wo_open')], ['in_progress', T('wo_in_progress')], ['completed', T('wo_completed')], ['cancelled', T('wo_cancelled')]], st) +
        '<button class="btn">' + esc(T('filter')) + '</button></form>' + (can('edit_maintenance') ? '<button class="btn primary" data-act="newWO">+ ' + esc(T('add_wo')) + '</button>' : '') + '</div>';
      html += UI.table([
        { key: 'number', label: 'wo_number', render: function (w) { return '<a href="#/workorder/' + esc(w.id) + '"><b>' + esc(w.number) + '</b></a>'; } },
        { key: 'v', label: 'vehicle', render: function (w) { return plateLink(w.vehicleId); } }, { key: 'title', label: 'title' },
        { key: 'status', label: 'status', render: function (w) { return UI.statusBadge('wo_', w.status); } },
        { key: 'priority', label: 'priority', render: function (w) { return esc(T('pr_' + (w.priority || 'normal'))); } },
        { key: 'openedDate', label: 'opened', render: function (w) { return esc(UI.date(w.openedDate)); } },
        { key: 'completedDate', label: 'completed', render: function (w) { return esc(UI.date(w.completedDate)); } },
        { key: 'cost', label: 'total', num: true, render: function (w) { return esc(UI.money(F.workOrderCost(db, w, cache).total, w.currency)); } }
      ], rows, { empty: db.workOrders.length ? 'no_match' : 'no_records' });
      return html;
    }
  };
  function nextWONumber() { var db = D(); db.counters = db.counters || { workOrder: 0 }; var max = db.counters.workOrder || 0; db.workOrders.forEach(function (w) { var n = parseInt(String(w.number).replace(/\D/g, ''), 10) - 1000; if (n > max) max = n; }); return 'WO-' + (1001 + max); }
  A.newWO = function (el) {
    if (!can('edit_maintenance')) { UI.toast(T('no_permission'), 'bad'); return; }
    var s = el.dataset.schedule ? S().get('schedules', el.dataset.schedule) : null;
    var d = el.dataset.defect ? S().get('defects', el.dataset.defect) : null;
    editWO({ vehicleId: el.dataset.vehicle || (d && d.vehicleId) || '', title: s ? s.task : d ? d.description : '', status: 'open', priority: d && d.severity === 'critical' ? 'critical' : 'normal', openedDate: today(), currency: UI.base(), labour: [], external: [], scheduleIds: s ? [s.id] : [], defectIds: d ? [d.id] : [] });
  };
  A.editWO = function (el) { editWO(S().get('workOrders', el.dataset.id)); };
  function lineRows(kind, lines, cur) {
    return (lines || []).map(function (l, i) {
      return kind === 'labour' ? '<div class="line" data-line="labour"><input name="who" aria-label="' + esc(T('name')) + '" value="' + esc(l.who || '') + '" placeholder="' + esc(T('name')) + '"><input name="hours" inputmode="decimal" aria-label="' + esc(T('hours')) + '" value="' + esc(l.hours === undefined ? '' : l.hours) + '" placeholder="' + esc(T('hours')) + '"><input name="rate" inputmode="decimal" aria-label="' + esc(T('rate')) + '" value="' + esc(l.rate === undefined || l.rate === null ? '' : C.toMajorString(l.rate, cur)) + '" placeholder="' + esc(T('rate')) + '"><button type="button" class="icon-btn" data-rmline aria-label="' + esc(T('delete')) + '">✕</button></div>'
        : '<div class="line" data-line="external"><input name="vendor" aria-label="' + esc(T('vendor')) + '" value="' + esc(l.vendor || '') + '" placeholder="' + esc(T('vendor')) + '"><input name="amount" inputmode="decimal" aria-label="' + esc(T('amount')) + '" value="' + esc(l.amount === undefined || l.amount === null ? '' : C.toMajorString(l.amount, cur)) + '" placeholder="' + esc(T('amount')) + '"><button type="button" class="icon-btn" data-rmline aria-label="' + esc(T('delete')) + '">✕</button></div>';
    }).join('');
  }
  function editWO(rec) {
    var db = D(), isNew = !rec.id;
    var fields = [
      { key: 'vehicleId', label: 'vehicle', type: 'vehicle', required: true }, { key: 'title', label: 'title', required: true },
      { key: 'priority', label: 'priority', type: 'select', options: opt('pr_', ['low', 'normal', 'high', 'critical']) },
      { key: 'status', label: 'status', type: 'select', options: opt('wo_', ['open', 'in_progress', 'cancelled']).concat(rec.status === 'completed' ? [['completed', 'wo_completed']] : []) },
      { key: 'openedDate', label: 'opened', type: 'date', required: true }, { key: 'currency', label: 'currency', type: 'select', options: UI.currencyOptions() },
      { key: 'downStart', label: 'down_start', type: 'date' }, { key: 'downEnd', label: 'down_end', type: 'date', validate: function (v, vals) { return v && vals.downStart && v < vals.downStart ? T('e_date_order') : ''; } },
      { key: 'notes', label: 'notes', type: 'textarea', full: true }
    ];
    var cur = rec.currency || UI.base();
    var vSched = db.schedules.filter(function (s) { return s.vehicleId === rec.vehicleId; });
    var vDef = db.defects.filter(function (d) { return d.vehicleId === rec.vehicleId && (d.status !== 'fixed' || (rec.defectIds || []).indexOf(d.id) >= 0); });
    var extra = '<h3 class="sect">' + esc(T('labour')) + '</h3><div id="labour-lines">' + lineRows('labour', rec.labour, cur) + '</div><button type="button" class="btn sm" data-addline="labour">+ ' + esc(T('add_line')) + '</button>' +
      '<h3 class="sect">' + esc(T('external')) + '</h3><div id="external-lines">' + lineRows('external', rec.external, cur) + '</div><button type="button" class="btn sm" data-addline="external">+ ' + esc(T('add_line')) + '</button>' +
      '<h3 class="sect">' + esc(T('linked_schedules')) + '</h3><div id="sched-links" class="checks">' + vSched.map(function (s) { return '<label class="chk"><input type="checkbox" name="sched" value="' + esc(s.id) + '"' + ((rec.scheduleIds || []).indexOf(s.id) >= 0 ? ' checked' : '') + '> ' + esc(s.task) + '</label>'; }).join('') + '</div>' +
      '<h3 class="sect">' + esc(T('linked_defects')) + '</h3><div id="def-links" class="checks">' + vDef.map(function (d) { return '<label class="chk"><input type="checkbox" name="def" value="' + esc(d.id) + '"' + ((rec.defectIds || []).indexOf(d.id) >= 0 ? ' checked' : '') + '> ' + esc(d.description) + '</label>'; }).join('') + '</div>';
    UI.modal(T(isNew ? 'add_wo' : 'edit') + (rec.number ? ' · ' + rec.number : ''), UI.form('f-wo', fields, Object.assign({}, rec, { downStart: rec.downStart || (isNew ? today() : '') }), { extra: extra }), {
      wide: true,
      mount: function (b) {
        var form = b.querySelector('form');
        if (isNew && !rec.labour.length && (UI.ctx.settings.laborRate || 0) > 0) { b.querySelector('#labour-lines').innerHTML = lineRows('labour', [{ who: '', hours: '', rate: UI.ctx.settings.laborRate }], cur); }
        b.addEventListener('click', function (e) {
          var add = e.target.closest('[data-addline]'); if (add) { var k = add.dataset.addline; var box = b.querySelector('#' + k + '-lines'); box.insertAdjacentHTML('beforeend', lineRows(k, [k === 'labour' ? { rate: UI.ctx.settings.laborRate || null } : {}], form.querySelector('[name=currency]').value)); box.lastElementChild.querySelector('input').focus(); }
          var rm = e.target.closest('[data-rmline]'); if (rm) rm.parentElement.remove();
        });
        form.querySelector('[name=vehicleId]').addEventListener('change', function () {
          var vid = this.value;
          b.querySelector('#sched-links').innerHTML = D().schedules.filter(function (s) { return s.vehicleId === vid; }).map(function (s) { return '<label class="chk"><input type="checkbox" name="sched" value="' + esc(s.id) + '"> ' + esc(s.task) + '</label>'; }).join('');
          b.querySelector('#def-links').innerHTML = D().defects.filter(function (d) { return d.vehicleId === vid && d.status !== 'fixed'; }).map(function (d) { return '<label class="chk"><input type="checkbox" name="def" value="' + esc(d.id) + '"> ' + esc(d.description) + '</label>'; }).join('');
        });
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          var r = UI.readForm(form, fields); if (!r.ok) return;
          var c = r.values.currency, bad = false;
          var labour = Array.prototype.map.call(b.querySelectorAll('[data-line=labour]'), function (ln) {
            var h = C.parseNum(ln.querySelector('[name=hours]').value), rt = C.parseMoney(ln.querySelector('[name=rate]').value, c);
            if ((ln.querySelector('[name=hours]').value && (h === null || h < 0)) || (ln.querySelector('[name=rate]').value && (rt === null || rt < 0))) { bad = true; ln.querySelector('input[name=hours]').setAttribute('aria-invalid', 'true'); }
            return { who: ln.querySelector('[name=who]').value.trim(), hours: h || 0, rate: rt || 0 };
          }).filter(function (l) { return l.hours || l.rate || l.who; });
          var external = Array.prototype.map.call(b.querySelectorAll('[data-line=external]'), function (ln) {
            var am = C.parseMoney(ln.querySelector('[name=amount]').value, c);
            if (ln.querySelector('[name=amount]').value && am === null) { bad = true; ln.querySelector('[name=amount]').setAttribute('aria-invalid', 'true'); }
            return { vendor: ln.querySelector('[name=vendor]').value.trim(), amount: am || 0 };
          }).filter(function (l) { return l.amount || l.vendor; });
          if (bad) { UI.toast(T('e_number'), 'bad'); return; }
          var v = Object.assign({}, r.values, {
            labour: labour, external: external,
            scheduleIds: Array.prototype.map.call(b.querySelectorAll('[name=sched]:checked'), function (x) { return x.value; }),
            defectIds: Array.prototype.map.call(b.querySelectorAll('[name=def]:checked'), function (x) { return x.value; })
          });
          try {
            var saved;
            await S().batch(async function () {
              if (isNew) { v.number = nextWONumber(); D().counters.workOrder = parseInt(v.number.slice(3), 10) - 1000; }
              saved = await S().upsert('workOrders', Object.assign({}, rec.id ? { id: rec.id } : {}, v), { defer: true });
              v.defectIds.forEach(function (id) { var d = S().get('defects', id); if (d && d.status === 'open') S().upsert('defects', { id: id, status: 'in_repair', workOrderId: saved.id }, { defer: true }); });
              if (v.status === 'in_progress' || v.status === 'open') { var veh0 = S().get('vehicles', v.vehicleId); if (veh0 && veh0.status === 'active' && v.downStart && !v.downEnd) S().upsert('vehicles', { id: veh0.id, status: 'in_shop' }, { defer: true }); }
            });
            UI.closeModal(); UI.toast(T('saved')); WFP.app.go('#/workorder/' + saved.id);
          } catch (err) { WFP.app.handleError(err); }
        });
      }
    });
  }
  V.workorder = {
    title: 'nav_workorders',
    render: function (p) {
      var db = D(), w = S().get('workOrders', p[0]);
      if (!w) return '<div class="empty">' + esc(T('no_records')) + '</div>';
      var c = F.workOrderCost(db, w), cur = w.currency || UI.base();
      var html = '<div class="toolbar"><div><h2>' + esc(w.number) + ' · ' + esc(w.title) + ' ' + UI.statusBadge('wo_', w.status) + '</h2><p class="muted">' + plateLink(w.vehicleId) + ' · ' + esc(T('opened')) + ' ' + esc(UI.date(w.openedDate)) + (w.completedDate ? ' · ' + esc(T('completed')) + ' ' + esc(UI.date(w.completedDate)) : '') + (w.odometer ? ' · ' + esc(UI.dist(w.odometer)) : '') + '</p></div><div class="btns">';
      if (can('edit_maintenance')) {
        if (w.status !== 'completed' && w.status !== 'cancelled') html += '<button class="btn" data-act="editWO" data-id="' + esc(w.id) + '">' + esc(T('edit')) + '</button><button class="btn" data-act="issuePart" data-id="' + esc(w.id) + '">' + esc(T('issue_part')) + '</button><button class="btn primary" data-act="completeWO" data-id="' + esc(w.id) + '">' + esc(T('complete_wo')) + '</button>';
        else if (w.status === 'completed' && can('edit')) html += '<button class="btn" data-act="reopenWO" data-id="' + esc(w.id) + '">' + esc(T('reopen')) + '</button>';
      }
      html += '<button class="btn" data-act="print">' + esc(T('print')) + '</button></div></div>';
      html += '<div class="kpis"><div class="kpi"><span>' + esc(T('labour')) + '</span><b>' + esc(UI.money(c.labour, cur)) + '</b></div><div class="kpi"><span>' + esc(T('parts')) + '</span><b>' + esc(UI.money(c.parts, cur)) + '</b></div><div class="kpi"><span>' + esc(T('external')) + '</span><b>' + esc(UI.money(c.external, cur)) + '</b></div><div class="kpi"><span>' + esc(T('wo_cost')) + '</span><b>' + esc(UI.money(c.total, cur)) + '</b></div></div>';
      html += '<section class="card"><h3>' + esc(T('labour')) + '</h3>' + UI.table([{ key: 'who', label: 'name' }, { key: 'hours', label: 'hours', num: true }, { key: 'rate', label: 'rate', num: true, render: function (l) { return esc(UI.money(l.rate, cur)); } }, { key: 't', label: 'total', num: true, render: function (l) { return esc(UI.money(C.mulMoney(l.rate, l.hours), cur)); } }], (w.labour || []).map(function (l, i) { return Object.assign({ id: 'l' + i }, l); })) + '</section>';
      var moves = db.stockMoves.filter(function (m) { return m.ref === w.id; }), costs = F.moveCosts(db);
      html += '<section class="card"><h3>' + esc(T('parts')) + '</h3>' + UI.table([
        { key: 'p', label: 'sku', render: function (m) { var pt = S().get('parts', m.partId) || {}; return esc((pt.sku || '') + ' · ' + (pt.name || '')); } },
        { key: 'type', label: 'type', render: function (m) { return esc(T('mv_' + m.type)); } }, { key: 'qty', label: 'qty', num: true },
        { key: 'cost', label: 'total', num: true, render: function (m) { return esc(UI.money(costs[m.id] || 0)); } },
        { key: 'a', label: 'actions', render: function (m) { return m.type === 'issue' && !F.returned(D(),m) && w.status !== 'completed' && m.date <= today() && can('edit_maintenance') ? '<button class="btn sm" data-act="returnPart" data-id="' + esc(m.id) + '">' + esc(T('return_part')) + '</button>' : ''; } }
      ], moves) + '</section>';
      html += '<section class="card"><h3>' + esc(T('external')) + '</h3>' + UI.table([{ key: 'vendor', label: 'vendor' }, { key: 'amount', label: 'amount', num: true, render: function (l) { return esc(UI.money(l.amount, cur)); } }], (w.external || []).map(function (l, i) { return Object.assign({ id: 'e' + i }, l); })) + '</section>';
      var dt = C.isISODate(w.downStart) ? C.diffDays(w.downStart, C.isISODate(w.downEnd) ? w.downEnd : today()) + 1 : 0;
      html += '<section class="card"><p>' + esc(T('down_start')) + ': ' + esc(UI.date(w.downStart)) + ' · ' + esc(T('down_end')) + ': ' + esc(UI.date(w.downEnd)) + ' · ' + esc(T('downtime_days')) + ': <b>' + esc(UI.num(dt, 0)) + '</b></p>' +
        '<p>' + esc(T('linked_schedules')) + ': ' + esc((w.scheduleIds || []).map(function (id) { var s = S().get('schedules', id); return s ? s.task : ''; }).filter(Boolean).join(', ') || '—') + '</p>' +
        '<p>' + esc(T('linked_defects')) + ': ' + esc((w.defectIds || []).map(function (id) { var d = S().get('defects', id); return d ? d.description : ''; }).filter(Boolean).join(', ') || '—') + '</p>' + (w.notes ? '<p>' + esc(w.notes) + '</p>' : '') + '</section>';
      return html;
    }
  };
  A.issuePart = function (el) {
    var w = S().get('workOrders', el.dataset.id);
    if (!D().parts.length) { UI.toast(T('no_records') + ' — ' + T('nav_parts'), 'warn'); return; }
    var fields = [{ key: 'partId', label: 'parts', type: 'part', required: true }, { key: 'qty', label: 'qty', type: 'number', required: true, min: 0 }, { key: 'date', label: 'date', type: 'date', required: true }];
    crud('stockMoves', 'issue_part', fields, null, {
      perm: 'edit_maintenance', defaults: { date: today(), qty: 1 },
      validate: function (v) {
        if (!(v.qty > 0)) return [{ field: 'qty', msg: T('e_non_negative') }];
        var chk = F.canIssue(D().stockMoves.filter(function (m) { return m.partId === v.partId; }), v.qty, v.date);
        return chk.ok ? [] : [{ field: 'qty', msg: T('insufficient_stock', { n: UI.num(chk.onHand) }) }];
      },
      transform: function (v) { return { partId: v.partId, type: 'issue', qty: v.qty, date: v.date, ref: w.id, seq: Date.now() }; }
    });
  };
  A.returnPart = async function (el) {
    var m = S().get('stockMoves', el.dataset.id); if (!m) return;
    var order = S().get('workOrders',m.ref);
    if (!can('edit_maintenance') || !order || order.status === 'completed' || m.type !== 'issue' || m.date > today() || F.returned(D(),m)) return;
    var cost = F.moveCosts(D())[m.id];
    if (cost == null) return;
    try { await S().upsert('stockMoves', { partId: m.partId, type: 'return', issueId: m.id, qty: m.qty, unitCost: Math.round(cost / m.qty), date: today(), ref: m.ref, seq: Date.now() }); WFP.app.refresh(); } catch (e) { WFP.app.handleError(e); }
  };
  A.completeWO = function (el) {
    var w = S().get('workOrders', el.dataset.id);
    var fields = [{ key: 'completedDate', label: 'completed', type: 'date', required: true, validate: function (v) { return v < w.openedDate ? T('e_date_order') : ''; } },
      { key: 'odometer', label: 'completion_odometer', type: 'number', min: 0, validate: function (val, vals) { if (val === null) return ''; var r = F.checkOdometer(D(), w.vehicleId, vals.completedDate || today(), +val, w.id); return r.ok ? '' : T('e_' + r.code, { v: UI.num(r.ref.value, 0) + ' · ' + UI.date(r.ref.date) }); } },
      { key: 'downEnd', label: 'down_end', type: 'date' }];
    crud('workOrders', 'complete_wo', fields, null, {
      perm: 'edit_maintenance', defaults: { completedDate: today(), odometer: F.currentOdometer(D(), w.vehicleId), downEnd: w.downStart ? (w.downEnd || today()) : '' }, submit: 'complete_wo',
      validate: function (v) { return v.downEnd && w.downStart && v.downEnd < w.downStart ? [{ field: 'downEnd', msg: T('e_date_order') }] : []; },
      save: async function (v) {
        await S().batch(async function () {
          S().upsert('workOrders', { id: w.id, status: 'completed', completedDate: v.completedDate, odometer: v.odometer, downEnd: w.downStart ? (v.downEnd || v.completedDate) : w.downEnd }, { defer: true, action: 'complete' });
          (w.scheduleIds || []).forEach(function (sid) { var s = S().get('schedules', sid); if (s) S().upsert('schedules', F.completeSchedule(s, v.completedDate, v.odometer), { defer: true, action: 'complete' }); });
          (w.defectIds || []).forEach(function (did) { if (S().get('defects', did)) S().upsert('defects', { id: did, status: 'fixed', workOrderId: w.id }, { defer: true }); });
          var vh = S().get('vehicles', w.vehicleId);
          var stillOpen = D().workOrders.some(function (x) { return x.id !== w.id && x.vehicleId === w.vehicleId && (x.status === 'open' || x.status === 'in_progress') && x.downStart && !x.downEnd; });
          if (vh && vh.status === 'in_shop' && !stillOpen) S().upsert('vehicles', { id: vh.id, status: 'active' }, { defer: true });
        });
      },
      after: function () { WFP.app.refresh(); }
    });
  };
  A.reopenWO = async function (el) { try { await S().upsert('workOrders', { id: el.dataset.id, status: 'in_progress', completedDate: null }); WFP.app.refresh(); } catch (e) { WFP.app.handleError(e); } };

  // ================= INSPECTIONS & DEFECTS =================
  V.inspections = {
    title: 'nav_inspections',
    render: function () {
      var db = D();
      var html = '<div class="toolbar"><button class="btn" data-act="templates">' + esc(T('templates')) + '</button>' + (can('edit_maintenance') ? '<button class="btn primary" data-act="newInspection">+ ' + esc(T('new_inspection')) + '</button>' : '') + '</div>';
      html += UI.table([
        { key: 'date', label: 'date', render: function (i) { return esc(UI.date(i.date)); } }, { key: 'v', label: 'vehicle', render: function (i) { return plateLink(i.vehicleId); } },
        { key: 't', label: 'inspection_template', render: function (i) { var t = S().get('inspectionTemplates', i.templateId); return esc(t ? t.name : '—'); } }, { key: 'inspector', label: 'inspector' },
        { key: 'r', label: 'result', render: function (i) { var r = F.inspectionResult(i); return r.failed ? UI.badge('bad', T('insp_failed', { n: r.failed })) : UI.badge('good', T('insp_passed')); } }
      ], db.inspections.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }));
      return html;
    }
  };
  A.templates = function () {
    var db = D();
    var body = UI.table([{ key: 'name', label: 'name' }, { key: 'n', label: 'items_one_per_line', render: function (t) { return esc((t.items || []).length); } }, { key: 'a', label: 'actions', render: function (t) { return can('edit') ? '<button class="btn sm" data-act="editTemplate" data-id="' + esc(t.id) + '">' + esc(T('edit')) + '</button>' : ''; } }], db.inspectionTemplates) +
      (can('edit') ? '<p><button class="btn primary" data-act="editTemplate">+ ' + esc(T('add_template')) + '</button></p>' : '');
    UI.modal(T('templates'), body);
  };
  A.editTemplate = function (el) {
    var t = el.dataset.id ? S().get('inspectionTemplates', el.dataset.id) : null;
    var fields = [{ key: 'name', label: 'name', required: true, full: true }, { key: 'itemsText', label: 'items_one_per_line', type: 'textarea', rows: 8, full: true, required: true }];
    crud('inspectionTemplates', 'add_template', fields, t ? Object.assign({}, t, { itemsText: (t.items || []).join('\n') }) : null, {
      transform: function (v) { return { name: v.name, items: v.itemsText.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 100) }; }
    });
  };
  A.newInspection = function () {
    var db = D();
    if (!db.inspectionTemplates.length) { A.editTemplate({ dataset: {} }); return; }
    var fields = [{ key: 'vehicleId', label: 'vehicle', type: 'vehicle', required: true }, { key: 'templateId', label: 'inspection_template', type: 'select', options: db.inspectionTemplates.map(function (t) { return [t.id, t.name, true]; }) },
      { key: 'date', label: 'date', type: 'date', required: true }, { key: 'inspector', label: 'inspector' }, { key: 'odometer', label: 'odometer', type: 'number', min: 0, validate: odoValidator('vehicleId', 'date') }];
    var tpl = db.inspectionTemplates[0];
    function items(t) { return '<div id="insp-items">' + t.items.map(function (it, i) { return '<fieldset class="insp"><legend>' + esc(it) + '</legend>' + ['pass', 'fail', 'na'].map(function (r) { return '<label><input type="radio" name="it' + i + '" value="' + r + '"> ' + esc(T(r)) + '</label>'; }).join(' ') + '<input name="note' + i + '" aria-label="' + esc(T('notes')) + '" placeholder="' + esc(T('notes')) + '"></fieldset>'; }).join('') + '</div>'; }
    UI.modal(T('new_inspection'), UI.form('f-insp', fields, { date: today(), templateId: tpl.id }, { extra: items(tpl) }), {
      wide: true,
      mount: function (b) {
        var form = b.querySelector('form');
        form.querySelector('[name=templateId]').addEventListener('change', function () { tpl = S().get('inspectionTemplates', this.value); b.querySelector('#insp-items').outerHTML = items(tpl); });
        form.addEventListener('submit', async function (e) {
          e.preventDefault(); var r = UI.readForm(form, fields); if (!r.ok) return;
          var its = tpl.items.map(function (label, i) { var c = form.querySelector('[name=it' + i + ']:checked'); return { label: label, result: c ? c.value : '', note: form.querySelector('[name=note' + i + ']').value.trim() }; });
          var res = F.inspectionResult({ items: its });
          if (res.unanswered) { UI.toast(T('insp_unanswered'), 'bad'); return; }
          try {
            var saved, nDef = 0;
            await S().batch(async function () {
              saved = await S().upsert('inspections', Object.assign({}, r.values, { items: its }), { defer: true });
              its.forEach(function (it) { if (it.result === 'fail') { nDef++; S().upsert('defects', { vehicleId: r.values.vehicleId, reportedDate: r.values.date, description: it.label + (it.note ? ' — ' + it.note : ''), severity: 'major', status: 'open', source: saved.id, workOrderId: null }, { defer: true }); } });
              if (r.values.odometer !== null) S().upsert('odometer', { vehicleId: r.values.vehicleId, date: r.values.date, value: r.values.odometer, ref: saved.id }, { defer: true });
            });
            UI.closeModal(); UI.toast(nDef ? T('defects_created', { n: nDef }) : T('saved'), nDef ? 'warn' : 'ok'); WFP.app.refresh();
          } catch (err) { WFP.app.handleError(err); }
        });
      }
    });
  };
  V.defects = {
    title: 'nav_defects',
    render: function (p, q) {
      var db = D(); q = q || {}; var st = q.st || 'open_all';
      var rows = db.defects.filter(function (d) { return st === 'all' || (st === 'open_all' ? d.status !== 'fixed' : d.status === st); }).sort(function (a, b) { return b.reportedDate.localeCompare(a.reportedDate); });
      var html = '<div class="toolbar"><form class="filters" data-filter="defects">' + sel('st', [['open_all', T('df_open') + ' / ' + T('df_in_repair') + ' / ' + T('df_deferred')], ['all', T('all')], ['open', T('df_open')], ['in_repair', T('df_in_repair')], ['deferred', T('df_deferred')], ['fixed', T('df_fixed')]], st) + '<button class="btn">' + esc(T('filter')) + '</button></form>' + (can('edit_maintenance') ? '<button class="btn primary" data-act="addDefect">+ ' + esc(T('add_defect')) + '</button>' : '') + '</div>';
      html += UI.table([
        { key: 'reportedDate', label: 'reported', render: function (d) { return esc(UI.date(d.reportedDate)); } }, { key: 'v', label: 'vehicle', render: function (d) { return plateLink(d.vehicleId); } },
        { key: 'description', label: 'description' }, { key: 'severity', label: 'severity', render: function (d) { return UI.statusBadge('sev_', d.severity); } },
        { key: 'status', label: 'status', render: function (d) { return UI.statusBadge('df_', d.status); } },
        { key: 'wo', label: 'col_workOrder', render: function (d) { var w = d.workOrderId && S().get('workOrders', d.workOrderId); return w ? '<a href="#/workorder/' + esc(w.id) + '">' + esc(w.number) + '</a>' : ''; } },
        { key: 'a', label: 'actions', render: function (d) { return can('edit_maintenance') ? (d.status === 'open' || d.status === 'deferred' ? '<button class="btn sm" data-act="newWO" data-defect="' + esc(d.id) + '">' + esc(T('create_wo')) + '</button> ' : '') + '<button class="btn sm" data-act="editDefect" data-id="' + esc(d.id) + '">' + esc(T('edit')) + '</button>' : ''; } }
      ], rows);
      return html;
    }
  };
  function defectFields() { return [{ key: 'vehicleId', label: 'vehicle', type: 'vehicle', required: true }, { key: 'reportedDate', label: 'reported', type: 'date', required: true }, { key: 'severity', label: 'severity', type: 'select', options: opt('sev_', ['minor', 'major', 'critical']) }, { key: 'status', label: 'status', type: 'select', options: opt('df_', ['open', 'in_repair', 'deferred', 'fixed']) }, { key: 'description', label: 'description', required: true, full: true, type: 'textarea' }]; }
  A.addDefect = function () { crud('defects', 'add_defect', defectFields(), null, { perm: 'edit_maintenance', defaults: { reportedDate: today(), severity: 'minor', status: 'open' } }); };
  A.editDefect = function (el) { crud('defects', 'edit', defectFields(), S().get('defects', el.dataset.id), { perm: 'edit_maintenance' }); };

  // ================= FUEL =================
  V.fuel = {
    title: 'nav_fuel',
    render: function (p, q) {
      var db = D(); q = q || {};
      var from = q.from || C.addDays(today(), -90), to = q.to || today();
      var rows = db.fuel.filter(function (f) { return (!q.v || f.vehicleId === q.v) && f.date >= from && f.date <= to; }).sort(function (a, b) { return b.date.localeCompare(a.date) || (b.odometer || 0) - (a.odometer || 0); });
      var html = '<div class="toolbar"><form class="filters" data-filter="fuel">' + sel('v', [['', T('all') + ' · ' + T('vehicle')]].concat(UI.vehicleOptions().map(function (o) { return [o[0], o[1]]; })), q.v) +
        '<label class="inl">' + esc(T('from')) + ' <input type="date" name="from" value="' + esc(from) + '"></label><label class="inl">' + esc(T('to')) + ' <input type="date" name="to" value="' + esc(to) + '"></label><button class="btn">' + esc(T('filter')) + '</button></form>' +
        (can('edit_maintenance') ? '<button class="btn primary" data-act="addFuel" data-vehicle="' + esc(q.v || '') + '">+ ' + esc(T('add_fuel')) + '</button>' : '') + '</div>';
      var totQ = 0, totC = 0; rows.forEach(function (f) { totQ += +f.quantity || 0; var cv = C.convert(+f.totalCost || 0, f.currency || UI.base(), UI.base(), UI.ctx.settings.rates, UI.base()); totC += cv || 0; });
      html += '<p class="muted">' + esc(T('rows_n', { n: rows.length })) + ' · ' + esc(UI.vol(totQ)) + ' · ' + esc(UI.money(totC)) + '</p>';
      if (q.v) { var e = F.fuelEconomy(db, q.v); html += '<p>' + esc(T('economy')) + ': <b>' + esc(e.average === null ? '—' : T('per100', { v: UI.vol(e.average), u: UI.du() })) + '</b> <small class="muted">' + esc(T('economy_note')) + '</small></p>'; }
      html += UI.table([
        { key: 'date', label: 'date', render: function (f) { return esc(UI.date(f.date)); } }, { key: 'v', label: 'vehicle', render: function (f) { return plateLink(f.vehicleId); } },
        { key: 'odometer', label: 'odometer', num: true, render: function (f) { return esc(f.odometer ? UI.dist(f.odometer) : '—'); } },
        { key: 'quantity', label: 'quantity', num: true, render: function (f) { return esc(UI.vol(f.quantity)); } },
        { key: 'totalCost', label: 'total_cost', num: true, render: function (f) { return esc(UI.money(f.totalCost, f.currency)); } },
        { key: 'fullTank', label: 'full_tank', render: function (f) { return esc(T(f.fullTank ? 'yes' : 'no')); } }, { key: 'station', label: 'station' },
        { key: 'a', label: 'actions', render: function (f) { return can('edit_maintenance') ? '<button class="btn sm" data-act="editFuel" data-id="' + esc(f.id) + '">' + esc(T('edit')) + '</button>' : ''; } }
      ], rows);
      return html;
    }
  };
  function fuelFields(ignoreId) { return [{ key: 'vehicleId', label: 'vehicle', type: 'vehicle', required: true }, { key: 'date', label: 'date', type: 'date', required: true }, { key: 'odometer', label: 'odometer', type: 'number', min: 0, validate: odoValidator('vehicleId', 'date', ignoreId) }, { key: 'quantity', label: 'quantity', type: 'number', required: true, min: 0 }, { key: 'currency', label: 'currency', type: 'select', options: UI.currencyOptions() }, { key: 'totalCost', label: 'total_cost', type: 'money', required: true, min: 0 }, { key: 'fullTank', label: 'full_tank', type: 'bool', default: true }, { key: 'station', label: 'station' }, { key: 'notes', label: 'notes', full: true }]; }
  A.addFuel = function (el) { crud('fuel', 'add_fuel', fuelFields(), null, { perm: 'edit_maintenance', defaults: { vehicleId: el.dataset.vehicle || '', date: today(), currency: UI.base(), fullTank: true } }); };
  A.editFuel = function (el) {
    var f = S().get('fuel', el.dataset.id);
    crud('fuel', 'edit', fuelFields(f.id), f, { perm: 'edit_maintenance', onMount: function (form) {
      if (can('delete')) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn danger'; b.textContent = T('delete'); b.addEventListener('click', async function () { if (await UI.confirm(T('confirm_delete_n', { n: 1 }), { danger: true, ok: T('delete') })) { try { await S().remove('fuel', f.id); WFP.app.refresh(); } catch (e) { WFP.app.handleError(e); } } }); form.querySelector('.form-actions').prepend(b); }
    } });
  };

  // ================= PARTS =================
  V.parts = {
    title: 'nav_parts',
    render: function () {
      var db = D();
      var rows = db.parts.map(function (p) { var s = F.partStock(db, p.id); return Object.assign({}, p, { onHand: s.onHand, avgCost: s.avgCost, value: s.value }); });
      var total = rows.reduce(function (s, r) { return s + r.value; }, 0);
      var html = '<div class="toolbar"><p class="muted">' + esc(T('stock_value')) + ': <b>' + esc(UI.money(total)) + '</b></p>' + (can('edit') ? '<button class="btn primary" data-act="addPart">+ ' + esc(T('add_part')) + '</button>' : '') + '</div>';
      html += UI.table([
        { key: 'sku', label: 'sku', render: function (p) { return '<b>' + esc(p.sku) + '</b>'; } }, { key: 'name', label: 'name' }, { key: 'location', label: 'location' },
        { key: 'onHand', label: 'on_hand', num: true, render: function (p) { return esc(UI.num(p.onHand)) + ' ' + esc(p.unit || '') + (p.onHand < (+p.minStock || 0) ? ' ' + UI.badge('warn', T('below_min')) : ''); } },
        { key: 'minStock', label: 'min_stock', num: true }, { key: 'avgCost', label: 'avg_cost', num: true, render: function (p) { return esc(UI.money(p.avgCost)); } },
        { key: 'value', label: 'stock_value', num: true, render: function (p) { return esc(UI.money(p.value)); } },
        { key: 'a', label: 'actions', render: function (p) { return (can('edit_maintenance') ? '<button class="btn sm" data-act="receivePart" data-id="' + esc(p.id) + '">' + esc(T('receive')) + '</button> <button class="btn sm" data-act="adjustPart" data-id="' + esc(p.id) + '">' + esc(T('adjust')) + '</button> ' : '') + '<button class="btn sm" data-act="partMoves" data-id="' + esc(p.id) + '">' + esc(T('movements')) + '</button>' + (can('edit') ? ' <button class="btn sm" data-act="editPart" data-id="' + esc(p.id) + '">' + esc(T('edit')) + '</button>' : ''); } }
      ], rows);
      html += '<p class="muted small">' + esc(T('tx_note')) + '</p>';
      return html;
    }
  };
  function partFields() { return [{ key: 'sku', label: 'sku', required: true }, { key: 'name', label: 'name', required: true }, { key: 'unit', label: 'unit' }, { key: 'minStock', label: 'min_stock', type: 'number', min: 0 }, { key: 'location', label: 'location' }]; }
  function partValidate(rec) { return function (v) { var k = F.normKey(v.sku); return D().parts.some(function (p) { return p.id !== (rec && rec.id) && F.normKey(p.sku) === k; }) ? [{ field: 'sku', msg: T('e_duplicate') }] : []; }; }
  A.addPart = function () { crud('parts', 'add_part', partFields(), null, { validate: partValidate(null) }); };
  A.editPart = function (el) { var p = S().get('parts', el.dataset.id); crud('parts', 'edit', partFields(), p, { validate: partValidate(p) }); };
  A.receivePart = function (el) {
    var pid = el.dataset.id;
    var fields = [{ key: 'qty', label: 'qty', type: 'number', required: true, min: 0 }, { key: 'unitCost', label: 'unit_cost', type: 'money', required: true, min: 0 }, { key: 'date', label: 'date', type: 'date', required: true }, { key: 'note', label: 'reference' }];
    crud('stockMoves', 'receive', fields, null, { perm: 'edit_maintenance', defaults: { date: today() }, validate: function (v) { return v.qty > 0 ? [] : [{ field: 'qty', msg: T('e_non_negative') }]; }, transform: function (v) { return Object.assign(v, { partId: pid, type: 'receive', seq: Date.now() }); } });
  };
  A.adjustPart = function (el) {
    var pid = el.dataset.id;
    var fields = [{ key: 'direction', label: 'direction', type: 'select', options: [['in', 'dir_in'], ['out', 'dir_out']] }, { key: 'qty', label: 'qty', type: 'number', required: true, min: 0 }, { key: 'date', label: 'date', type: 'date', required: true }, { key: 'note', label: 'notes', required: true }];
    crud('stockMoves', 'adjust', fields, null, {
      perm: 'edit_maintenance', defaults: { date: today() },
      validate: function (v) {
        if (!(v.qty > 0)) return [{ field: 'qty', msg: T('e_non_negative') }];
        if (v.direction === 'out') { var c = F.canIssue(D().stockMoves.filter(function (m) { return m.partId === pid; }), v.qty, v.date); if (!c.ok) return [{ field: 'qty', msg: T('insufficient_stock', { n: UI.num(c.onHand) }) }]; }
        return [];
      },
      transform: function (v) { return Object.assign(v, { partId: pid, type: 'adjust', seq: Date.now() }); }
    });
  };
  A.partMoves = function (el) {
    var p = S().get('parts', el.dataset.id), s = F.partStock(D(), p.id);
    UI.modal(T('movements') + ' · ' + p.sku, UI.table([{ key: 'date', label: 'date', render: function (l) { return esc(UI.date(l.date)); } }, { key: 'type', label: 'type', render: function (l) { return esc(T('mv_' + l.type)); } }, { key: 'qty', label: 'qty', num: true }, { key: 'cost', label: 'col_cost', num: true, render: function (l) { return esc(UI.money(l.cost)); } }, { key: 'onHand', label: 'col_onHandAfter', num: true }, { key: 'ref', label: 'reference', render: function (l) { var w = l.ref && S().get('workOrders', l.ref); return w ? '<a href="#/workorder/' + esc(w.id) + '" data-close>' + esc(w.number) + '</a>' : ''; } }], s.ledger.slice().reverse()), { wide: true });
  };

  // ================= COSTS & REVENUE =================
  V.costs = {
    title: 'nav_costs',
    render: function (p, q) {
      var db = D(); q = q || {};
      var from = q.from || C.addDays(C.addMonths(today(), -3), 1), to = q.to || today();
      var rows = db.transactions.filter(function (t) { return t.date >= from && t.date <= to && (!q.kind || t.kind === q.kind) && (!q.v || t.vehicleId === q.v || (q.v === 'none' && !t.vehicleId)); }).sort(function (a, b) { return b.date.localeCompare(a.date); });
      var html = '<div class="toolbar"><form class="filters" data-filter="costs">' + sel('kind', [['', T('all')], ['revenue', T('revenue')], ['expense', T('expense')]], q.kind) + sel('v', [['', T('all') + ' · ' + T('vehicle')], ['none', T('company_level')]].concat(UI.vehicleOptions().map(function (o) { return [o[0], o[1]]; })), q.v) +
        '<label class="inl">' + esc(T('from')) + ' <input type="date" name="from" value="' + esc(from) + '"></label><label class="inl">' + esc(T('to')) + ' <input type="date" name="to" value="' + esc(to) + '"></label><button class="btn">' + esc(T('filter')) + '</button></form>' + (can('edit') ? '<button class="btn primary" data-act="addTx">+ ' + esc(T('add_tx')) + '</button>' : '') + '</div><p class="note">' + esc(T('tx_note')) + '</p>';
      html += UI.table([
        { key: 'date', label: 'date', render: function (t) { return esc(UI.date(t.date)); } }, { key: 'v', label: 'vehicle', render: function (t) { return t.vehicleId ? plateLink(t.vehicleId) : '<span class="muted">' + esc(T('company_level')) + '</span>'; } },
        { key: 'kind', label: 'kind', render: function (t) { return UI.badge(t.kind === 'revenue' ? 'good' : 'muted', T(t.kind)); } }, { key: 'category', label: 'category', render: function (t) { return esc(T('cat_' + t.category) !== 'cat_' + t.category ? T('cat_' + t.category) : t.category); } },
        { key: 'amount', label: 'amount', num: true, render: function (t) { return esc(UI.money(t.amount, t.currency)); } }, { key: 'note', label: 'notes' },
        { key: 'a', label: 'actions', render: function (t) { return can('edit') ? '<button class="btn sm" data-act="editTx" data-id="' + esc(t.id) + '">' + esc(T('edit')) + '</button>' : ''; } }
      ], rows);
      return html;
    }
  };
  function txFields() {
    return [{ key: 'date', label: 'date', type: 'date', required: true }, { key: 'kind', label: 'kind', type: 'select', options: [['expense', 'expense'], ['revenue', 'revenue']] },
      { key: 'category', label: 'category', type: 'select', options: CATS_EXP.concat(CATS_REV.filter(function (c) { return CATS_EXP.indexOf(c) < 0; })).map(function (c) { return [c, 'cat_' + c]; }) },
      { key: 'vehicleId', label: 'vehicle', type: 'vehicle', allowEmpty: true }, { key: 'currency', label: 'currency', type: 'select', options: UI.currencyOptions() },
      { key: 'amount', label: 'amount', type: 'money', required: true }, { key: 'note', label: 'notes', full: true }];
  }
  A.addTx = function () { crud('transactions', 'add_tx', txFields(), null, { defaults: { date: today(), kind: 'expense', category: 'other', currency: UI.base() }, transform: function (v) { v.vehicleId = v.vehicleId || null; return v; } }); };
  A.editTx = function (el) {
    var t = S().get('transactions', el.dataset.id);
    crud('transactions', 'edit', txFields(), t, { transform: function (v) { v.vehicleId = v.vehicleId || null; return v; }, onMount: function (form) {
      if (can('delete')) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn danger'; b.textContent = T('delete'); b.addEventListener('click', async function () { if (await UI.confirm(T('confirm_delete_n', { n: 1 }), { danger: true, ok: T('delete') })) { try { await S().remove('transactions', t.id); WFP.app.refresh(); } catch (e) { WFP.app.handleError(e); } } }); form.querySelector('.form-actions').prepend(b); }
    } });
  };

  // ================= RENEWALS =================
  V.renewals = {
    title: 'nav_renewals',
    render: function (p, q) {
      var db = D(), td = today(); q = q || {};
      var rows = db.renewals.map(function (r) { return Object.assign({}, r, { st: F.renewalStatus(r, td) }); }).filter(function (r) { return !q.st || r.st.status === q.st; })
        .sort(function (a, b) { return (a.st.daysLeft === null ? 1e9 : a.st.daysLeft) - (b.st.daysLeft === null ? 1e9 : b.st.daysLeft); });
      var html = '<div class="toolbar"><form class="filters" data-filter="renewals">' + sel('st', [['', T('all')], ['expired', T('rs_expired')], ['soon', T('rs_soon')], ['ok', T('rs_ok')]], q.st) + '<button class="btn">' + esc(T('filter')) + '</button></form>' + (can('edit') ? '<button class="btn primary" data-act="addRenewal">+ ' + esc(T('add_renewal')) + '</button>' : '') + '</div>';
      html += UI.table([
        { key: 'v', label: 'vehicle', render: function (r) { return plateLink(r.vehicleId); } }, { key: 'type', label: 'renewal_type', render: function (r) { return esc(T('rt_' + r.type)); } },
        { key: 'provider', label: 'provider' }, { key: 'reference', label: 'reference' }, { key: 'expiryDate', label: 'expiry', render: function (r) { return esc(UI.date(r.expiryDate)); } },
        { key: 'st', label: 'status', render: function (r) { return UI.statusBadge('rs_', r.st.status) + (r.st.daysLeft !== null ? ' <small class="muted">' + esc(UI.daysLeft(r.st.daysLeft)) + '</small>' : ''); } },
        { key: 'a', label: 'actions', render: function (r) { return can('edit') ? '<button class="btn sm" data-act="renew" data-id="' + esc(r.id) + '">' + esc(T('renew')) + '</button> <button class="btn sm" data-act="editRenewal" data-id="' + esc(r.id) + '">' + esc(T('edit')) + '</button>' : ''; } }
      ], rows);
      return html;
    }
  };
  function renewalFields() { return [{ key: 'vehicleId', label: 'vehicle', type: 'vehicle', required: true }, { key: 'type', label: 'renewal_type', type: 'select', options: opt('rt_', ['insurance', 'registration', 'permit', 'inspection', 'other']) }, { key: 'provider', label: 'provider' }, { key: 'reference', label: 'reference' }, { key: 'expiryDate', label: 'expiry', type: 'date', required: true }, { key: 'remindDays', label: 'remind_days', type: 'number', integer: true, min: 0 }, { key: 'notes', label: 'notes', full: true }]; }
  A.addRenewal = function () { crud('renewals', 'add_renewal', renewalFields(), null, { defaults: { remindDays: 30, type: 'insurance' } }); };
  A.editRenewal = function (el) { crud('renewals', 'edit', renewalFields(), S().get('renewals', el.dataset.id)); };
  A.renew = function (el) {
    var r = S().get('renewals', el.dataset.id);
    var fields = [{ key: 'expiryDate', label: 'new_expiry', type: 'date', required: true, validate: function (v) { return v <= r.expiryDate ? T('e_date_order') : ''; } }, { key: 'recordCost', label: 'record_cost', type: 'bool', default: true, full: true }, { key: 'currency', label: 'currency', type: 'select', options: UI.currencyOptions() }, { key: 'cost', label: 'amount', type: 'money', min: 0 }, { key: 'date', label: 'date', type: 'date', required: true }];
    crud('renewals', 'renew', fields, null, {
      defaults: { expiryDate: C.addMonths(r.expiryDate, 12), currency: UI.base(), date: today(), recordCost: true },
      save: async function (v) {
        await S().batch(async function () {
          S().upsert('renewals', { id: r.id, expiryDate: v.expiryDate, lastRenewedDate: v.date }, { defer: true });
          if (v.recordCost && v.cost) S().upsert('transactions', { date: v.date, vehicleId: r.vehicleId, kind: 'expense', category: r.type === 'insurance' ? 'insurance' : 'registration', amount: v.cost, currency: v.currency, note: T('rt_' + r.type) + ' ' + (r.reference || ''), ref: r.id, refType: 'renewal' }, { defer: true });
        });
      }
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- app/views-admin.js ---- */
/* WOLF Fleet Pro — money & administration views: financial intelligence, scenarios, reports,
 * guided import, backup & data, settings, users & roles, audit log, help. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core, F = WFP.fleet, FIN = WFP.finance, UI = WFP.UI, IO = WFP.io, R = WFP.reports;
  var T = function (k, p) { return WFP.i18n.t(k, p); };
  var esc = C.esc;
  var V = WFP.VIEWS, A = WFP.ACTIONS;
  function S() { return WFP.app.store; }
  function D() { return WFP.app.store.db; }
  function today() { return WFP.app.today(); }
  function can(p) { return WFP.app.can(p); }
  var sel = function () { return WFP.sel.apply(null, arguments); };

  function periodFromQuery(q) {
    var td = today(), p = (q && q.p) || '12m';
    if (p === '30') return { p: p, from: C.addDays(td, -29), to: td };
    if (p === '90') return { p: p, from: C.addDays(td, -89), to: td };
    if (p === 'ytd') return { p: p, from: td.slice(0, 4) + '-01-01', to: td };
    if (p === 'custom' && C.isISODate(q.from) && C.isISODate(q.to) && q.from <= q.to) return { p: p, from: q.from, to: q.to };
    return { p: '12m', from: C.addDays(C.addMonths(td, -12), 1), to: td };
  }
  function periodForm(route, per) {
    return '<form class="filters" data-filter="' + route + '">' + sel('p', [['30', T('last_30')], ['90', T('last_90')], ['12m', T('last_12m')], ['ytd', T('ytd')], ['custom', T('custom')]], per.p) +
      '<label class="inl">' + esc(T('from')) + ' <input type="date" name="from" value="' + esc(per.from) + '"></label><label class="inl">' + esc(T('to')) + ' <input type="date" name="to" value="' + esc(per.to) + '"></label><button class="btn">' + esc(T('apply')) + '</button></form>';
  }

  // ================= FINANCIAL INTELLIGENCE =================
  var lastAnalysis = null;
  V.finance = {
    title: 'fin_title', perm: 'finance',
    render: function (p, q) {
      var db = D(), per = periodFromQuery(q);
      var a = lastAnalysis = FIN.analyze(db, { from: per.from, to: per.to, today: today() });
      var A0 = a.assumptions, du = UI.du();
      var html = '<p class="lead">' + esc(T('fin_intro')) + '</p><div class="toolbar">' + periodForm('finance', per) + '<button class="btn" data-act="print">' + esc(T('print')) + '</button></div>';
      html += '<details class="card" id="assump"><summary><b>' + esc(T('assumptions')) + '</b> <span class="muted small">' + esc(T('overhead_monthly')) + ': ' + esc(UI.money(A0.overheadMonthly)) + ' · ' + esc(T('overhead_method')) + ': ' + esc(T('om_' + A0.overheadMethod)) + ' · ' + esc(T('depreciation')) + ': ' + esc(T(A0.depreciationEnabled ? 'yes' : 'no')) + '</span></summary>' +
        (can('finance') ? UI.form('f-assump', assumptionFields(), A0, { noCancel: true, submit: 'apply' }) : '') + '</details>';
      var f = a.fleet;
      html += '<div class="kpis">' +
        '<div class="kpi"><span>' + esc(T('revenue')) + '</span><b>' + esc(UI.money(f.revenue)) + '</b></div>' +
        '<div class="kpi"><span>' + esc(T('direct_cost')) + '</span><b>' + esc(UI.money(f.directCost)) + '</b></div>' +
        '<div class="kpi ' + (f.contribution < 0 ? 'bad' : '') + '"><span>' + esc(T('contribution')) + '</span><b>' + esc(UI.money(f.contribution)) + '</b></div>' +
        '<div class="kpi ' + (f.resultAfterAllocations < 0 ? 'bad' : '') + '"><span>' + esc(T('result_alloc')) + '</span><b>' + esc(UI.money(f.resultAfterAllocations)) + '</b></div>' +
        '<div class="kpi"><span>' + esc(T('cost_per', { u: du })) + '</span><b>' + esc(f.costPerDistance === null ? '—' : UI.money(f.costPerDistance)) + '</b></div>' +
        '<div class="kpi"><span>' + esc(T('distance')) + '</span><b>' + esc(UI.dist(f.distance)) + '</b></div></div>';
      html += '<p class="note">' + esc(T('not_net_profit')) + (f.incompleteVehicles ? ' ' + esc(T('incomplete_n', { n: f.incompleteVehicles })) : '') + a.warnings.map(function (w) { return '<br>' + esc(T('w_' + w)); }).join('') + '</p>';
      var rows = a.vehicles.slice().sort(function (x, y) { return x.contribution - y.contribution; });
      html += UI.table([
        { key: 'plate', label: 'plate', render: function (r) { return '<a href="#/vehicle/' + esc(r.vehicleId) + '"><b>' + esc(r.plate) + '</b></a>'; } },
        { key: 'revenue', label: 'revenue', num: true, render: function (r) { return esc(UI.money(r.revenue)); } },
        { key: 'directCost', label: 'direct_cost', num: true, render: function (r) { return esc(UI.money(r.directCost)) + '<br><small class="muted">' + esc(T('fuel_cost')) + ' ' + esc(UI.money(r.fuel)) + ' · ' + esc(T('maint_cost')) + ' ' + esc(UI.money(r.maintenance)) + ' · ' + esc(T('other_cost')) + ' ' + esc(UI.money(r.other)) + '</small>'; } },
        { key: 'contribution', label: 'contribution', num: true, render: function (r) { return '<span class="' + (r.contribution < 0 ? 'neg' : '') + '">' + esc(UI.money(r.contribution)) + '</span>' + (r.marginPct !== null ? '<br><small class="muted">' + esc(UI.num(r.marginPct, 1)) + '%</small>' : ''); } },
        { key: 'alloc', label: 'result_alloc', num: true, render: function (r) { return '<span class="' + (r.resultAfterAllocations < 0 ? 'neg' : '') + '">' + esc(UI.money(r.resultAfterAllocations)) + '</span><br><small class="muted">' + esc(T('depreciation')) + ' ' + esc(UI.money(r.depreciation)) + ' · ' + esc(T('overhead')) + ' ' + esc(UI.money(r.overhead)) + (r.downtimeCost ? ' · ' + esc(T('downtime_cost')) + ' ' + esc(UI.money(r.downtimeCost)) : '') + '</small>'; } },
        { key: 'distance', label: 'distance', num: true, render: function (r) { return esc(UI.dist(r.distance)); } },
        { key: 'cpd', label: 'cost_per', labelText: T('cost_per', { u: du }), num: true, render: function (r) { return esc(r.costPerDistance === null ? '—' : UI.money(r.costPerDistance)); } },
        { key: 'downtimeDays', label: 'downtime_days', num: true },
        { key: 'flags', label: 'flags', render: function (r) { return r.flags.map(function (fl) { return UI.badge(fl === 'incomplete_data' ? 'muted' : 'bad', T('fl_' + fl)); }).join(' ') + (r.warnings.length ? '<br><small class="muted">' + r.warnings.map(function (w) { return esc(T('w_' + w)); }).join(' · ') + '</small>' : ''); } },
        { key: 'tr', label: 'details', render: function (r) { return '<button class="btn sm" data-act="trace" data-id="' + esc(r.vehicleId) + '">' + esc(T('trace')) + '</button> <a class="btn sm" href="#/scenarios/' + esc(r.vehicleId) + '">' + esc(T('compare_options')) + '</a>'; } }
      ], rows.map(function (r) { r.id = r.vehicleId; return r; }), { label: T('fin_title') });
      var trend = FIN.monthlyTrend(db, per.from, per.to);
      html += '<section class="card"><h3>' + esc(T('trend')) + '</h3>' + UI.barChart(trend.map(function (m) { return { label: m.month, short: m.month.slice(2), values: m }; }), [{ key: 'fuel', label: T('fuel_cost'), cls: 's1' }, { key: 'maintenance', label: T('maint_cost'), cls: 's2' }, { key: 'other', label: T('other_cost'), cls: 's3' }], { label: T('trend'), fmt: function (v) { return UI.money(v); } }) + '</section>';
      return html;
    },
    mount: function (el) {
      var form = el.querySelector('#f-assump'); if (!form) return;
      form.addEventListener('submit', async function (e) {
        e.preventDefault(); var r = UI.readForm(form, assumptionFields()); if (!r.ok) return;
        try {
          var s = D().settings, before = JSON.parse(JSON.stringify(s.assumptions || {}));
          s.assumptions = Object.assign({}, s.assumptions, r.values);
          S().audit('settings', 'settings', 'assumptions', before, s.assumptions);
          await S().persist(); UI.toast(T('settings_saved')); WFP.app.refresh();
        } catch (err) { WFP.app.handleError(err); }
      });
    }
  };
  function assumptionFields() {
    return [{ key: 'depreciationEnabled', label: 'dep_enabled', type: 'bool' }, { key: 'overheadMonthly', label: 'overhead_monthly', type: 'money', min: 0 },
      { key: 'overheadMethod', label: 'overhead_method', type: 'select', options: [['equal', 'om_equal'], ['distance', 'om_distance'], ['revenue', 'om_revenue'], ['none', 'om_none']] },
      { key: 'downtimeDailyCost', label: 'downtime_daily', type: 'money', min: 0 }, { key: 'includeDowntimeCost', label: 'include_downtime', type: 'bool' },
      { key: 'highCostFactor', label: 'high_factor', type: 'number', min: 1 }];
  }
  A.trace = function (el) {
    var r = lastAnalysis && lastAnalysis.vehicles.filter(function (x) { return x.vehicleId === el.dataset.id; })[0]; if (!r) return;
    function srcTable(bucket, entity) {
      var list = r.sources[bucket];
      return '<h3 class="sect">' + esc(T(bucket === 'revenue' ? 'revenue' : bucket === 'fuel' ? 'fuel_cost' : bucket === 'maintenance' ? 'maint_cost' : 'other_cost')) + ' — ' + esc(UI.money(r[bucket])) + ' (' + list.length + ')</h3>' +
        UI.table([{ key: 'date', label: 'date', render: function (s) { return esc(UI.date(s.date)); } }, { key: 'ref', label: 'reference', render: function (s) { var rec = S().get(entity, s.id) || {}; return entity === 'workOrders' ? '<a href="#/workorder/' + esc(s.id) + '" data-close>' + esc(rec.number || s.id) + '</a>' : esc(rec.note || rec.station || T('cat_' + rec.category) || s.id); } }, { key: 'amount', label: 'amount', num: true, render: function (s) { return esc(UI.money(s.amount)); } }], list.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }).map(function (s) { return Object.assign({}, s); }), { pageSize: 60 });
    }
    var body = '<p class="muted">' + esc(lastAnalysis.period.from) + ' → ' + esc(lastAnalysis.period.to) + ' · ' + esc(T('not_net_profit')) + '</p>' +
      srcTable('revenue', 'transactions') + srcTable('fuel', 'fuel') + srcTable('maintenance', 'workOrders') + srcTable('other', 'transactions') +
      '<h3 class="sect">' + esc(T('excluded')) + ' (' + r.sources.excluded.length + ')</h3>' + UI.table([{ key: 'id', label: 'reference', render: function (x) { var t = S().get('transactions', x.id) || {}; return esc(t.note || x.id); } }, { key: 'reason', label: 'description', render: function (x) { return esc(T('x_' + x.reason)); } }], r.sources.excluded.map(function (x, i) { return Object.assign({ key: i }, x); })) +
      '<h3 class="sect">' + esc(T('source_odometer')) + '</h3>' + UI.table([{ key: 'date', label: 'date', render: function (x) { return esc(UI.date(x.date)); } }, { key: 'value', label: 'odometer', num: true, render: function (x) { return esc(UI.dist(x.value)); } }, { key: 'src', label: 'reference', render: function (x) { return esc(T('entity_' + x.src)); } }], (r.distanceReadings || []).map(function (x, i) { return Object.assign({}, x, { id: x.id + i }); })) +
      '<h3 class="sect">' + esc(T('depreciation')) + ' / ' + esc(T('overhead')) + '</h3><p>' + esc(T('depreciation')) + ': ' + esc(UI.money(r.depreciation)) + ' · ' + esc(T('overhead')) + ': ' + esc(UI.money(r.overhead)) + ' (' + esc(T('om_' + lastAnalysis.overheadMethodUsed)) + ') · ' + esc(T('downtime_days')) + ': ' + esc(r.downtimeDays) + '</p>';
    UI.modal(T('trace_title') + ' · ' + r.plate, body, { wide: true });
  };

  // ================= SCENARIOS =================
  V.scenarios = {
    title: 'sc_title', perm: 'finance',
    render: function (p) {
      var db = D(), vid = p && p[0];
      var html = '<p class="lead">' + esc(T('sc_intro')) + '</p><div class="toolbar"><form class="filters" id="sc-pick"><label class="inl">' + esc(T('vehicle')) + ' ' + sel('vehicle', [['', '—']].concat(UI.vehicleOptions().map(function (o) { return [o[0], o[1]]; })), vid) + '</label></form></div>';
      if (!vid || !S().get('vehicles', vid)) {
        // first visit: say what to do, and offer the vehicles the analysis flags for review
        var flagged = [];
        try {
          var a12 = FIN.analyze(db, { from: C.addDays(C.addMonths(today(), -12), 1), to: today(), today: today() });
          flagged = a12.vehicles.filter(function (r) { return r.flags.some(function (f) { return f !== 'incomplete_data'; }); }).slice(0, 4);
        } catch (e) { flagged = []; }
        html += '<div class="card"><p>' + esc(T(db.vehicles.length ? 'sc_pick_hint' : 'no_records')) + '</p>' +
          (flagged.length ? '<p class="muted small">' + esc(T('sc_suggest')) + '</p><p class="btns">' + flagged.map(function (r) { return '<a class="btn sm" href="#/scenarios/' + esc(r.vehicleId) + '"><bdi>' + esc(r.plate) + '</bdi> · ' + esc(T('fl_' + r.flags.filter(function (f) { return f !== 'incomplete_data'; })[0])) + '</a>'; }).join(' ') + '</p>' : '') + '</div>';
        return html;
      }
      var d = FIN.scenarioDefaults(db, vid, today());
      var fieldsTop = [{ key: 'horizonMonths', label: 'horizon', type: 'number', integer: true, min: 1 }, { key: 'monthlyDistance', label: 'monthly_distance', type: 'number', min: 0 }, { key: 'monthlyRevenue', label: 'monthly_revenue', type: 'money', min: 0 }, { key: 'dailyRevenueAtRisk', label: 'daily_rev_risk', type: 'money', min: 0 }];
      html += '<form id="sc-form" class="form"><div class="grid">' + fieldsTop.map(function (f) { return inputHtml(f, d[f.key]); }).join('') + '</div><div class="sc-cols">' +
        ['keep', 'repair', 'replace'].map(function (k) {
          return '<fieldset class="card"><legend>' + esc(T('opt_' + k)) + '</legend>' + optFields().map(function (f) { return inputHtml(Object.assign({}, f, { key: k + '.' + f.key }), d[k][f.key]); }).join('') + '</fieldset>';
        }).join('') + '</div></form><p class="muted small">' + esc(T('sc_basis', { m: d.observedMonths })) + (d.basis.warnings.length ? ' ' + d.basis.warnings.map(function (w) { return esc(T('w_' + w)); }).join(' · ') : '') + '</p><div id="sc-out" aria-live="polite"></div>';
      return html;
    },
    mount: function (el, p) {
      var pick = el.querySelector('#sc-pick select'); if (pick) pick.addEventListener('change', function () { WFP.app.go('#/scenarios/' + this.value); });
      var form = el.querySelector('#sc-form'); if (!form) return;
      function compute() {
        var get = function (k, type) { var v = form.querySelector('[name="' + k + '"]').value; return type === 'money' ? (C.parseMoney(v, UI.base()) || 0) : (C.parseNum(v) || 0); };
        var input = { horizonMonths: get('horizonMonths'), monthlyDistance: get('monthlyDistance'), monthlyRevenue: get('monthlyRevenue', 'money'), dailyRevenueAtRisk: get('dailyRevenueAtRisk', 'money') };
        ['keep', 'repair', 'replace'].forEach(function (k) { input[k] = {}; optFields().forEach(function (f) { input[k][f.key] = get(k + '.' + f.key, f.type); }); });
        var res = FIN.scenarios(input);
        var out = el.querySelector('#sc-out');
        out.innerHTML = (res.warnings.length ? '<p class="note warn">' + res.warnings.map(function (w) { return esc(T('scw_' + w)); }).join('<br>') + '</p>' : '') + UI.table([
          { key: 'k', label: 'option', render: function (o) { return '<b>' + esc(T('opt_' + o.key)) + '</b>' + (o.deltaVsLowest === 0 && res.comparable ? ' ' + UI.badge('info', T('lowest')) : ''); } },
          { key: 'running', label: 'running_total', num: true, render: function (o) { return esc(UI.money(o.running)); } },
          { key: 'oneOff', label: 'one_off', num: true, render: function (o) { return esc(UI.money(o.oneOff)); } },
          { key: 'dl', label: 'downtime_cost', num: true, render: function (o) { return esc(UI.money(o.downtimeLoss)); } },
          { key: 'cash', label: 'cash_in_now', num: true, render: function (o) { return esc(UI.money(o.cashInNow ? -o.cashInNow : 0)); } },
          { key: 'res', label: 'residual_horizon', num: true, render: function (o) { return esc(UI.money(o.residual ? -o.residual : 0)); } },
          { key: 'net', label: 'net_cost', num: true, render: function (o) { return '<b>' + esc(UI.money(o.netCost)) + '</b>'; } },
          { key: 'cpd', label: 'full_cost_per', labelText: T('full_cost_per', { u: UI.du() }), num: true, render: function (o) { return esc(o.costPerDistance === null ? '—' : UI.money(o.costPerDistance)); } },
          { key: 'pos', label: 'position', num: true, render: function (o) { return '<span class="' + (o.position < 0 ? 'neg' : '') + '">' + esc(UI.money(o.position)) + '</span>'; } },
          { key: 'delta', label: 'delta_lowest', num: true, render: function (o) { return esc(UI.money(o.deltaVsLowest)); } }
        ], res.options.map(function (o) { o.id = o.key; return o; })) +
          UI.barChart(res.options.map(function (o) { return { label: T('opt_' + o.key), values: { net: Math.max(0, o.netCost) } }; }), [{ key: 'net', label: T('net_cost'), cls: 's2' }], { height: 160, label: T('net_cost'), fmt: function (v) { return UI.money(v); } }) +
          '<p class="note">' + esc(T('sc_disclaimer')) + '</p>';
      }
      form.addEventListener('input', compute); compute();
    }
  };
  function optFields() { return [{ key: 'monthlyRunningCost', label: 'monthly_running', type: 'money' }, { key: 'annualIncreasePct', label: 'annual_increase', type: 'number' }, { key: 'oneOffCost', label: 'one_off', type: 'money' }, { key: 'downtimeDays', label: 'downtime_days_opt', type: 'number' }, { key: 'cashInNow', label: 'cash_in_now', type: 'money' }, { key: 'residualAtHorizon', label: 'residual_horizon', type: 'money' }]; }
  function inputHtml(f, v) {
    var id = 'sc-' + f.key.replace('.', '-');
    var shown = f.type === 'money' ? C.toMajorString(v || 0, UI.base()) : (v === null || v === undefined ? '' : v);
    return '<label class="fld" for="' + id + '"><span>' + esc(T(f.label)) + '</span><input id="' + id + '" name="' + esc(f.key) + '" inputmode="decimal" value="' + esc(shown) + '"></label>';
  }

  // ================= REPORTS =================
  var ENUM_PREFIX = { type: 'vt_', status: 'vs_', dueStatus: 'ds_', woStatus: 'wo_', priority: 'pr_', renewalType: 'rt_', renewalStatus: 'rs_', severity: 'sev_', defectStatus: 'df_', moveType: 'mv_', category: 'cat_', kind: '' };
  function cellText(k, type, row) {
    var v = row[k];
    if (v === null || v === undefined || v === '') return '';
    if (type === 'money') return UI.money(v, row.currency);
    if (type === 'date') return UI.date(v);
    if (type === 'bool') return T(v ? 'yes' : 'no');
    if (type === 'enum' || k === 'category') { var key = (ENUM_PREFIX[k] || '') + v; var tr = T(key); return tr === key ? String(v) : tr; }
    if (type === 'year') return String(v); // a model year is a label, never shown with a thousands separator
    if (type === 'number' || type === 'int') return UI.num(v, type === 'int' ? 0 : 2);
    if (k === 'dataWarnings') return String(v).split(' | ').filter(Boolean).map(function (w) { return T('w_' + w); }).join('; ');
    return String(v);
  }
  function exportValue(k, type, row) {
    var v = row[k];
    if (v === null || v === undefined) return '';
    if (type === 'money') return +C.toMajorString(v, row.currency || UI.base());
    if (type === 'enum' || type === 'bool' || k === 'dataWarnings' || k === 'category') return cellText(k, type, row);
    if (type === 'number' || type === 'int' || type === 'year') return typeof v === 'number' ? v : (C.parseNum(v) === null ? String(v) : C.parseNum(v));
    return String(v);
  }
  var reportState = null;
  V.reports = {
    title: 'rep_title', perm: 'reports',
    render: function (p, q) {
      var ds = (p && p[0]) || (q && q.ds) || 'vehicles';
      if (!R.DATASETS[ds]) ds = 'vehicles';
      q = q || {};
      var def = { dataset: ds, columns: q.cols ? q.cols.split(',') : null, filters: { from: q.from || '', to: q.to || '', vehicleId: q.v || '', type: q.type || '', department: q.dept || '', status: q.status || '' }, sort: { key: q.sort || '', dir: q.dir || 'asc' } };
      var res = R.run(D(), def, { today: today(), base: UI.base() });
      reportState = { def: def, res: res };
      var all = R.DATASETS[ds].columns;
      var html = '<form class="card report-form" id="rep-form"><div class="grid">' +
        '<label class="fld"><span>' + esc(T('dataset')) + '</span><select name="ds">' + Object.keys(R.DATASETS).map(function (k) { return '<option value="' + k + '"' + (k === ds ? ' selected' : '') + '>' + esc(T('ds_' + k)) + '</option>'; }).join('') + '</select></label>' +
        '<label class="fld"><span>' + esc(T('from')) + '</span><input type="date" name="from" value="' + esc(def.filters.from) + '"></label><label class="fld"><span>' + esc(T('to')) + '</span><input type="date" name="to" value="' + esc(def.filters.to) + '"></label>' +
        '<label class="fld"><span>' + esc(T('vehicle')) + '</span>' + sel('v', [['', T('all')]].concat(UI.vehicleOptions().map(function (o) { return [o[0], o[1]]; })), def.filters.vehicleId) + '</label>' +
        '<label class="fld"><span>' + esc(T('type')) + '</span>' + sel('type', [['', T('all')]].concat(WFP.CONST.VTYPES.map(function (x) { return [x, T('vt_' + x)]; })), def.filters.type) + '</label>' +
        '<label class="fld"><span>' + esc(T('status')) + '</span>' + sel('status', [['', T('all')]].concat(WFP.CONST.VSTATUS.map(function (x) { return [x, T('vs_' + x)]; })), def.filters.status) + '</label>' +
        '<label class="fld"><span>' + esc(T('department')) + '</span><input name="dept" value="' + esc(def.filters.department) + '"></label>' +
        '<label class="fld"><span>' + esc(T('sort_by')) + '</span>' + sel('sort', [['', '—']].concat(all.map(function (c) { return [c[0], WFP.i18n.colLabel(c[0], { u: UI.du() })]; })), def.sort.key) + '</label>' +
        '<label class="fld"><span>&nbsp;</span>' + sel('dir', [['asc', T('ascending')], ['desc', T('descending')]], def.sort.dir) + '</label></div>' +
        '<fieldset class="cols-pick"><legend>' + esc(T('columns')) + '</legend>' + all.map(function (c) { return '<label class="chk"><input type="checkbox" name="col" value="' + c[0] + '"' + (res.columns.indexOf(c[0]) >= 0 ? ' checked' : '') + '> ' + esc(WFP.i18n.colLabel(c[0], { u: UI.du() })) + '</label>'; }).join('') + '</fieldset>' +
        '<div class="form-actions"><button class="btn primary">' + esc(T('run')) + '</button><button type="button" class="btn" data-act="repExport" data-fmt="csv">' + esc(T('export_csv')) + '</button><button type="button" class="btn" data-act="repExport" data-fmt="xlsx">' + esc(T('export_xlsx')) + '</button><button type="button" class="btn" data-act="print">' + esc(T('print')) + '</button><button type="button" class="btn" data-act="repPreset">' + esc(T('save_preset')) + '</button></div><p class="muted small">' + esc(T('print_note')) + '</p></form>';
      var presets = D().savedReports || [];
      if (presets.length) html += '<p class="presets">' + esc(T('presets')) + ': ' + presets.map(function (pr) { return '<a href="#/reports/' + esc(pr.query) + '">' + esc(pr.name) + '</a>'; }).join(' · ') + '</p>';
      html += '<div class="print-head"><h2>' + esc(T('ds_' + ds)) + '</h2><p>' + esc(D().settings.orgName || '') + ' · ' + esc(T('print_header', { d: UI.date(today()) })) + (def.filters.from || def.filters.to ? ' · ' + esc(def.filters.from || '…') + ' → ' + esc(def.filters.to || '…') : '') + '</p></div>';
      html += '<p class="muted">' + esc(T('rows_n', { n: res.rows.length })) + '</p>' + UI.table(res.columns.map(function (k) { return { key: k, labelText: WFP.i18n.colLabel(k, { u: UI.du() }), num: ['money', 'number', 'int'].indexOf(res.types[k]) >= 0, render: function (r) { return esc(cellText(k, res.types[k], r)); } }; }), res.rows, { pageSize: 1000, label: T('ds_' + ds) });
      return html;
    },
    mount: function (el) {
      var form = el.querySelector('#rep-form');
      form.querySelector('[name=ds]').addEventListener('change', function () { WFP.app.go('#/reports/' + this.value); });
      form.addEventListener('submit', function (e) { e.preventDefault(); WFP.app.go('#/reports/' + reportQuery(form)); });
    }
  };
  function reportQuery(form) {
    var fd = new FormData(form), ds = fd.get('ds'), parts = [];
    ['from', 'to', 'v', 'type', 'status', 'dept', 'sort', 'dir'].forEach(function (k) { var v = fd.get(k); if (v) parts.push(k + '=' + encodeURIComponent(v)); });
    var cols = fd.getAll('col'); if (cols.length) parts.push('cols=' + cols.join(','));
    return ds + (parts.length ? '?' + parts.join('&') : '');
  }
  function reportMatrix() {
    var res = reportState.res;
    var head = res.columns.map(function (k) { return WFP.i18n.colLabel(k, { u: UI.du() }); });
    return [head].concat(res.rows.map(function (r) { return res.columns.map(function (k) { return exportValue(k, res.types[k], r); }); }));
  }
  A.repExport = function (el) {
    if (!can('export')) { UI.toast(T('no_permission'), 'bad'); return; }
    if (!reportState) return;
    var name = 'wolf-fleet-' + reportState.def.dataset + '-' + today();
    var m = reportMatrix();
    if (WFP.BUILD.demo) m.push(['DEMO — synthetic data']);
    if (el.dataset.fmt === 'xlsx') UI.download(name + '.xlsx', IO.toXLSX(m, T('ds_' + reportState.def.dataset), WFP.i18n.getLang() === 'ar'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    else UI.download(name + '.csv', IO.toCSV(m), 'text/csv;charset=utf-8');
  };
  A.repPreset = function () {
    var form = document.getElementById('rep-form'); var q = reportQuery(form);
    WFP.crud('savedReports', 'save_preset', [{ key: 'name', label: 'preset_name', required: true }], null, { perm: 'reports', transform: function (v) { return { name: v.name, query: q }; } });
  };
  A.print = function () { window.print(); };

  // ================= IMPORT =================
  var imp = { kind: 'vehicles', rows: null, header: null, map: null, preview: null };
  V['import'] = {
    title: 'imp_title', perm: 'import',
    render: function () {
      var html = '<p class="lead">' + esc(T('imp_intro')) + '</p><section class="card"><div class="grid">' +
        '<label class="fld"><span>' + esc(T('imp_kind')) + '</span><select id="imp-kind">' + ['vehicles', 'fuel', 'transactions', 'parts'].map(function (k) { return '<option value="' + k + '"' + (imp.kind === k ? ' selected' : '') + '>' + esc(T('nav_' + (k === 'transactions' ? 'costs' : k))) + '</option>'; }).join('') + '</select></label>' +
        '<label class="fld"><span>' + esc(T('imp_file')) + '</span>' + UI.filePicker('imp-file', '.csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') + '</label></div>' +
        '<p><button class="btn sm" data-act="impTemplate">' + esc(T('imp_template')) + '</button> <small class="muted">' + esc(T('imp_limits')) + (WFP.BUILD.demo ? ' ' + esc(T('demo_import_cap')) : '') + '</small></p></section><div id="imp-step" aria-live="polite"></div>';
      return html;
    },
    mount: function (el) {
      el.querySelector('#imp-kind').addEventListener('change', function () { imp.kind = this.value; imp.rows = null; el.querySelector('#imp-step').innerHTML = ''; });
      el.querySelector('#imp-file').addEventListener('change', async function () {
        var f = this.files[0]; if (!f) return;
        var step = el.querySelector('#imp-step');
        step.innerHTML = '<p>' + esc(T('loading')) + '</p>';
        try {
          if (f.size > IO.LIMITS.importFileBytes) throw Object.assign(new Error('file_too_large'), { code: 'file_too_large' });
          var rows;
          if (/\.xlsx$/i.test(f.name)) rows = await IO.parseXLSX(await UI.readFile(f));
          else rows = IO.parseCSV(await UI.readFile(f, true));
          if (WFP.BUILD.demo && rows.length > 201) rows = rows.slice(0, 201);
          if (rows.length > IO.LIMITS.importRows + 1) throw Object.assign(new Error('too_many_rows'), { code: 'too_many_rows' });
          imp.header = rows[0] || []; imp.rows = rows.slice(1); imp.map = IO.autoMap(imp.kind, imp.header);
          renderMap(step);
        } catch (e) { step.innerHTML = '<p class="note bad">' + esc(T('e_' + (e.code || 'bad_zip'))) + '</p>'; }
      });
    }
  };
  function renderMap(step) {
    var schema = IO.IMPORT_SCHEMAS[imp.kind];
    step.innerHTML = '<section class="card"><h3>' + esc(T('imp_map')) + '</h3><div class="grid">' + schema.map(function (f) {
      return '<label class="fld"><span>' + esc(WFP.i18n.colLabel(f.key)) + (f.required ? ' *' : '') + '</span><select data-map="' + f.key + '"><option value="">' + esc(T('imp_ignore')) + '</option>' + imp.header.map(function (h, i) { return '<option value="' + i + '"' + (imp.map[f.key] === i ? ' selected' : '') + '>' + esc(h || ('#' + (i + 1))) + '</option>'; }).join('') + '</select></label>';
    }).join('') + '</div><div class="form-actions"><button class="btn primary" id="imp-validate">' + esc(T('imp_preview')) + '</button></div></section><div id="imp-preview"></div>';
    step.querySelector('#imp-validate').addEventListener('click', function () {
      imp.map = {}; step.querySelectorAll('[data-map]').forEach(function (s) { if (s.value !== '') imp.map[s.dataset.map] = +s.value; });
      renderPreview(step.querySelector('#imp-preview'));
    });
  }
  function renderPreview(box) {
    var db = D();
    var res = IO.validateImport(imp.kind, imp.rows, imp.map, { db: db, currency: UI.base(), dateFormat: db.settings.dateFormat === 'MDY' ? 'MDY' : 'DMY' });
    if (res.fatal) { box.innerHTML = '<p class="note bad">' + esc(T('e_' + res.fatal, { v: (res.columns || []).map(function (c) { return WFP.i18n.colLabel(c); }).join(', ') })) + '</p>'; return; }
    if (imp.kind === 'fuel') { // odometer consistency, in date order, against stored data and earlier rows of the file
      var sim = { vehicles: db.vehicles, fuel: db.fuel.slice(), odometer: db.odometer, workOrders: db.workOrders, inspections: db.inspections };
      res.rows.slice().sort(function (a, b) { return (a.values.date || '') < (b.values.date || '') ? -1 : 1; }).forEach(function (r) {
        if (r.errors.length || r.values.odometer === null || r.values.odometer === undefined) return;
        var c = F.checkOdometer(sim, r.values.vehicleId, r.values.date, r.values.odometer);
        if (!c.ok) r.errors.push({ field: 'odometer', code: c.code, v: c.ref.value });
        else sim.fuel.push({ id: 'imp' + r.row, vehicleId: r.values.vehicleId, date: r.values.date, odometer: r.values.odometer });
      });
      res.valid = res.rows.filter(function (r) { return !r.errors.length; }).length; res.invalid = res.rows.length - res.valid;
    }
    imp.preview = res;
    var shown = res.rows.slice(0, 300);
    box.innerHTML = '<section class="card"><h3>' + esc(T('imp_preview')) + '</h3><p>' + UI.badge('good', T('imp_valid_n', { n: res.valid })) + ' ' + UI.badge(res.invalid ? 'bad' : 'muted', T('imp_invalid_n', { n: res.invalid })) + '</p>' +
      UI.table([{ key: 'row', label: 'row', num: true }].concat(Object.keys(imp.map).map(function (k) { return { key: k, labelText: WFP.i18n.colLabel(k), render: function (r) { var v = r.values[k]; var f = IO.IMPORT_SCHEMAS[imp.kind].filter(function (x) { return x.key === k; })[0]; return esc(v === undefined ? '' : f.type === 'money' ? C.toMajorString(v, UI.base()) : typeof v === 'boolean' ? T(v ? 'yes' : 'no') : v); } }; }))
        .concat([{ key: 'errors', label: 'errors', render: function (r) { return r.errors.map(function (e) { return UI.badge('bad', WFP.i18n.colLabel(e.field) + ': ' + T('e_' + e.code, { v: e.allowed ? e.allowed.join(', ') : (e.v !== undefined ? UI.num(e.v, 0) : '') })); }).join(' '); } }]),
        shown.map(function (r) { r.id = 'r' + r.row; return r; }), { pageSize: 300 }) +
      '<label class="chk"><input type="checkbox" id="imp-aon"> ' + esc(T('imp_all_or_nothing')) + '</label><div class="form-actions"><button class="btn primary" id="imp-go"' + (res.valid ? '' : ' disabled') + '>' + esc(T('imp_do', { n: res.valid })) + '</button></div></section>';
    box.querySelector('#imp-go').addEventListener('click', async function () {
      if (box.querySelector('#imp-aon').checked && res.invalid) { UI.toast(T('imp_invalid_n', { n: res.invalid }), 'bad'); return; }
      if (WFP.BUILD.demo && imp.kind === 'vehicles' && db.vehicles.length + res.valid > WFP.BUILD.demoVehicleCap) { UI.toast(T('demo_cap', { n: WFP.BUILD.demoVehicleCap }), 'warn'); return; }
      try {
        var n = 0;
        await S().batch(async function () {
          res.rows.forEach(function (r) {
            if (r.errors.length) return;
            var v = r.values; n++;
            if (imp.kind === 'vehicles') S().upsert('vehicles', Object.assign({ status: 'active', type: 'other', currency: UI.base() }, v, { vin: v.vin ? String(v.vin).toUpperCase() : '' }), { defer: true, silent: true });
            else if (imp.kind === 'fuel') S().upsert('fuel', { vehicleId: v.vehicleId, date: v.date, odometer: v.odometer, quantity: v.quantity, totalCost: v.totalCost, currency: UI.base(), fullTank: v.fullTank !== false, station: v.station || '' }, { defer: true, silent: true });
            else if (imp.kind === 'transactions') S().upsert('transactions', { date: v.date, vehicleId: v.vehicleId || null, kind: v.kind, category: v.category || 'other', amount: v.amount, currency: (v.currency || UI.base()).toUpperCase(), note: v.note || '' }, { defer: true, silent: true });
            else if (imp.kind === 'parts') {
              var pid = C.uid('par');
              S().upsert('parts', { id: pid, sku: v.sku, name: v.name, unit: v.unit || '', minStock: v.minStock || 0, location: v.location || '' }, { defer: true, silent: true });
              if (v.openingQty > 0) S().upsert('stockMoves', { partId: pid, type: 'receive', qty: v.openingQty, unitCost: v.unitCost || 0, date: today(), note: 'Opening (import)', seq: Date.now() }, { defer: true, silent: true });
            }
          });
          S().audit('import', imp.kind, null, null, null, { rows: n, skipped: res.invalid });
        });
        UI.toast(T('imp_done', { n: n })); imp.rows = null; WFP.app.go('#/' + (imp.kind === 'transactions' ? 'costs' : imp.kind));
      } catch (e) { WFP.app.handleError(e); }
    });
  }
  A.impTemplate = function () {
    var schema = IO.IMPORT_SCHEMAS[imp.kind];
    var sample = { vehicles: ['WF-2001', '', 'Unit 201', 'Toyota', 'HiAce', '2022', 'van', 'active', '45200', '2024-03-01', 'Logistics', 'Driver 1', '31000.00', '7750.00', '72'], fuel: ['WF-2001', '2026-12-01', '45900', '62.5', '58.75', 'yes', 'Station North'], transactions: ['2026-12-01', 'WF-2001', 'revenue', 'transport', '3400.00', UI.base(), 'Contract December'], parts: ['OF-100', 'Oil filter', 'pcs', '12', '40', '9.00', 'Store A-1'] }[imp.kind];
    UI.download('wolf-fleet-import-' + imp.kind + '.csv', IO.toCSV([schema.map(function (f) { return f.key; }), sample]), 'text/csv;charset=utf-8');
  };

  // ================= BACKUP & DATA =================
  V.data = {
    title: 'data_title', perm: 'export',
    render: function () {
      var s = D().settings;
      var html = '<section class="card"><h3>' + esc(T('backup_now')) + '</h3><p>' + esc(T('backup_note')) + '</p><p class="muted">' + (WFP.BUILD.demo ? '' : esc(T('last_backup', { d: s.lastBackupAt ? UI.date(s.lastBackupAt.slice(0, 10)) : T('never') })) + ' · ') + esc(T('storage_used', { s: UI.bytes(S().sizeBytes()) })) + '</p>' +
        
        '<p class="note">' + esc(T('demo_limited')) + '</p>' +
        '</section>';
      
      if (can('*')) html += '<section class="card"><h3>' + esc(T('load_sample')) + '</h3><button class="btn" data-act="sample">' + esc(T('load_sample')) + '</button></section>' +
        '<section class="card danger-zone"><h3>' + esc(T('wipe')) + '</h3><button class="btn danger" data-act="wipe">' + esc(T('wipe')) + '</button></section>';
      return html;
    },
    mount: function (el) {
      
    }
  };
  
  A.sample = async function () {
    if (!can('*')) { UI.toast(T('no_permission'), 'bad'); return; }
    if (D().vehicles.length && !(await UI.confirm(T('load_sample'), { danger: true }))) return;
    var data = WFP.seed.seed({ today: today(), vehicles: 24, currency: D().settings.baseCurrency || 'USD' });
    data.settings = Object.assign({}, data.settings, { language: D().settings.language, requireLogin: D().settings.requireLogin, digits: D().settings.digits });
    data.users = D().users; data.audit = D().audit;
    try { await S().replaceAll(data, 'seed'); UI.toast(T('saved')); WFP.app.boot(true); } catch (e) { WFP.app.handleError(e); }
  };
  A.wipe = async function () {
    if (!can('*')) return;
    if (!(await UI.confirm(T('wipe'), { danger: true, typeWord: 'ERASE', ok: T('delete') }))) return;
    var fresh = WFP.seed.emptyDB({ language: D().settings.language });
    try { await S().replaceAll(fresh, 'wipe'); WFP.app.logout(true); WFP.app.boot(true); } catch (e) { WFP.app.handleError(e); }
  };

  // ================= SETTINGS =================
  function settingsFields() {
    return [{ key: 'orgName', label: 'org_name', full: true }, { key: 'baseCurrency', label: 'base_currency', type: 'select', options: UI.currencyOptions() },
      { key: 'distanceUnit', label: 'distance_unit', type: 'select', options: [['km', 'km'], ['mi', 'mi']] }, { key: 'volumeUnit', label: 'volume_unit', type: 'select', options: [['L', 'litres'], ['gal', 'gallons']] },
      { key: 'dateFormat', label: 'date_format', type: 'select', options: [['DMY', 'dmy'], ['MDY', 'mdy']] }, { key: 'language', label: 'language', type: 'select', options: [['en', 'English', true], ['ar', 'العربية', true]] },
      { key: 'digits', label: 'digits', type: 'select', options: [['latn', 'digits_latn'], ['arab', 'digits_arab']] }, { key: 'laborRate', label: 'labour_rate', type: 'money', min: 0 },
      { key: 'ratesText', label: 'rates', type: 'textarea', rows: 4, full: true, help: 'add_rate' }
      ];
  }
  V.settings = {
    title: 'settings_title', perm: '*',
    render: function () {
      var s = D().settings;
      var vals = Object.assign({}, s, { ratesText: Object.keys(s.rates || {}).map(function (k) { return k + '=' + s.rates[k]; }).join('\n') });
      return '<section class="card">' + UI.form('f-settings', settingsFields(), vals, { noCancel: true }) + '</section><section class="card"><h3>' + esc(T('lan_access')) + '</h3><p>' + esc(T('lan_note')) + '</p><p class="muted small">' + esc(T('auth_note')) + '</p></section>';
    },
    mount: function (el) {
      var form = el.querySelector('#f-settings');
      form.addEventListener('submit', async function (e) {
        e.preventDefault(); var r = UI.readForm(form, settingsFields()); if (!r.ok) return;
        var rates = {}, bad = false;
        String(r.values.ratesText || '').split('\n').forEach(function (ln) { ln = ln.trim(); if (!ln) return; var m = /^([A-Za-z]{3})\s*=\s*([0-9.]+)$/.exec(ln); if (!m || !(+m[2] > 0)) bad = true; else rates[m[1].toUpperCase()] = +m[2]; });
        if (bad) { UI.setFieldError(form, 'ratesText', 'EUR=1.08'); return; }
        delete r.values.ratesText; r.values.rates = rates;
        
        try {
          var s = D().settings, before = JSON.parse(JSON.stringify(s));
          Object.assign(s, r.values);
          S().audit('settings', 'settings', 'settings', before, s);
          await S().persist(); UI.toast(T('settings_saved')); WFP.app.boot(true);
        } catch (err) { WFP.app.handleError(err); }
      });
    }
  };

  

  // ================= AUDIT =================
  V.audit = {
    title: 'audit_title', perm: '*',
    render: function (p, q) {
      q = q || {};
      var rows = (D().audit || []).slice().reverse().filter(function (a) { return (!q.ent || a.entity === q.ent) && (!q.act || a.action === q.act); });
      var ents = Array.from(new Set((D().audit || []).map(function (a) { return a.entity; })));
      var html = '<div class="toolbar"><form class="filters" data-filter="audit">' + sel('ent', [['', T('all')]].concat(ents.map(function (e) { return [e, T('entity_' + e)]; })), q.ent) + sel('act', [['', T('all')]].concat(['create', 'update', 'delete', 'complete', 'bulk', 'import', 'restore', 'settings', 'login', 'logout', 'seed', 'wipe'].map(function (a) { return [a, T('a_' + a)]; })), q.act) + '<button class="btn">' + esc(T('filter')) + '</button></form></div>';
      html += UI.table([
        { key: 'at', label: 'when', render: function (a) { return esc(a.at.replace('T', ' ').slice(0, 19)); } }, { key: 'user', label: 'who' },
        { key: 'action', label: 'what', render: function (a) { return esc(T('a_' + a.action)); } }, { key: 'entity', label: 'record', render: function (a) { return esc(T('entity_' + a.entity)) + (a.label ? ' · ' + esc(a.label) : ''); } },
        { key: 'changes', label: 'changes', render: function (a) { if (a.extra) return '<small>' + esc(JSON.stringify(a.extra)) + '</small>'; if (!a.changes) return ''; return '<small>' + Object.keys(a.changes).filter(function (k) { return k !== 'updatedAt'; }).slice(0, 6).map(function (k) { return esc(k) + ': ' + esc(String(JSON.stringify(a.changes[k][0])).slice(0, 40)) + ' → ' + esc(String(JSON.stringify(a.changes[k][1])).slice(0, 40)); }).join('<br>') + '</small>'; } }
      ], rows, { pageSize: 500 });
      return html;
    }
  };

  // ================= HELP =================
  V.help = {
    title: 'help_title',
    render: function () {
      return '<section class="card"><h3>WOLF Fleet Pro</h3><p>' + esc(T('version')) + ': <b>' + esc(WFP.BUILD.version) + '</b>' + (WFP.BUILD.demo ? ' (demo)' : '') + '</p><p>' + esc(T('offline_note')) + '</p><p>' + esc(T('data_location')) + '</p><p>' + esc(T('license_summary')) + '</p><p class="muted small">' + esc(T('auth_note')) + '</p></section>' +
        '<section class="card"><h3>' + esc(T('getting_started')) + '</h3><ol class="steps"><li>' + esc(T('gs_1')) + '</li><li>' + esc(T('gs_2')) + '</li><li>' + esc(T('gs_3')) + '</li></ol><p class="muted small">' + esc(T('help_fuel_note')) + ' ' + esc(T('tx_note')) + '</p></section>';
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- app/app.js ---- */
/* WOLF Fleet Pro — application shell: boot, first-run setup, sign-in, navigation, routing. */
(function (root) {
  'use strict';
  var WFP = root.WFP;
  var C = WFP.core, UI = WFP.UI, IO = WFP.io;
  var T = function (k, p) { return WFP.i18n.t(k, p); };
  var esc = C.esc;
  var V = WFP.VIEWS, A = WFP.ACTIONS;
  WFP.BUILD = WFP.BUILD || { version: '1.1.0', demo: false, demoVehicleCap: 30, buyUrl: '' };

  var NAV = [
    ['nav_group_ops', [['dashboard', 'nav_dashboard', 'view'], ['vehicles', 'nav_vehicles', 'view'], ['maintenance', 'nav_maintenance', 'view'], ['workorders', 'nav_workorders', 'view'], ['inspections', 'nav_inspections', 'view'], ['defects', 'nav_defects', 'view'], ['fuel', 'nav_fuel', 'view'], ['parts', 'nav_parts', 'view'], ['renewals', 'nav_renewals', 'view']]],
    ['nav_group_money', [['costs', 'nav_costs', 'view'], ['finance', 'nav_finance', 'finance'], ['scenarios', 'nav_scenarios', 'finance'], ['reports', 'nav_reports', 'reports']]],
    ['nav_group_admin', [['import', 'nav_import', 'import'], ['data', 'nav_data', 'export'], ['settings', 'nav_settings', '*'], ['audit', 'nav_audit', '*'], ['help', 'nav_help', 'view']]]
  ];

  var app = WFP.app = {
    store: null, user: null, todayOverride: null, failedLogins: 0, lockUntil: 0,
    today: function () { return app.todayOverride || C.todayISO(); },
    can: function (perm) {
      if (!app.store || !app.store.db) return false;
      if (!app.user) return true; // single-user mode without sign-in: local owner has full rights
      return IO.can(app.user.role, perm);
    },
    go: function (hash) { if (location.hash === hash) app.render(); else location.hash = hash; },
    refresh: function () { app.render(); },
    handleError: function (err) {
      if (err && err.code === 'conflict') { showConflict(); return; }
      if (err && err.code === 'quota') { UI.toast(T('storage_fallback'), 'bad'); return; }
      UI.toast(T('error') + (err && err.message ? ' (' + err.message + ')' : ''), 'bad');
      if (root.console) console.error(err);
    },
    logout: function (silent) {
      if (app.user && !silent) { app.store.audit('logout', 'users', app.user.id); app.store.persist().catch(function () { }); }
      app.user = null; try { sessionStorage.removeItem('wfp-session:' + app.store.ns); } catch (e) { }
    }
  };

  function applyLang() {
    var s = (app.store.db && app.store.db.settings) || {};
    var l = s.language || (navigator.language && navigator.language.slice(0, 2) === 'ar' ? 'ar' : 'en');
    WFP.i18n.setLang(l);
    document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
    document.title = T('app_name') + (WFP.BUILD.demo ? ' — Demo' : '');
    applyTheme();
  }
  // Light/dark: follows the system until the user picks one. The choice is a display preference
  // kept on this device only (not in the workspace or its backups).
  var THEME_KEY = 'wolf-fleet-pro:theme';
  function storedTheme() { try { var t = root.localStorage && root.localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : null; } catch (e) { return null; } }
  function applyTheme(t) {
    t = t || app.themeChoice || storedTheme();
    if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
  }
  app.theme = function () {
    var t = document.documentElement.getAttribute('data-theme');
    if (t) return t;
    return root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  function themeButton() {
    var dark = app.theme() === 'dark';
    return '<button class="btn sm" data-act="theme" aria-pressed="' + (dark ? 'true' : 'false') + '">' + esc(T('theme_dark')) + '</button>';
  }

  app.boot = async function (reuse) {
    var rootEl = document.getElementById('app');
    if (!reuse) {
      app.store = new WFP.Store({ namespace: WFP.BUILD.demo ? 'demo' : 'product' });
      app.store.on(function (ev) { if (ev === 'conflict') showConflict(); });
      try { await app.store.init(); }
      catch (e) { rootEl.innerHTML = '<div class="boot-err"><h1>WOLF Fleet Pro</h1><p>' + esc(T('error')) + ': ' + esc(e.message) + '</p></div>'; return; }
      if (WFP.BUILD.demo && !app.store.db) {
        app.store.db = WFP.seed.seed({ today: app.today() });
        app.store.db.settings.language = (navigator.language || '').slice(0, 2) === 'ar' ? 'ar' : 'en';
        await app.store.persist();
      }
    }
    UI.ctx.db = app.store.db; UI.ctx.settings = (app.store.db && app.store.db.settings) || {}; UI.ctx.store = app.store;
    applyLang();
    if (!app.store.db || !app.store.db.settings || !app.store.db.settings.setupDone) return renderSetup(rootEl);
    
    renderShell(rootEl);
    app.render();
  };

  function renderShell(rootEl) {
    var s = app.store.db.settings;
    var nav = NAV.map(function (g) {
      var items = g[1].filter(function (it) { return app.can(it[2]); });
      if (!items.length) return '';
      return '<div class="nav-group"><h4>' + esc(T(g[0])) + '</h4>' + items.map(function (it) { return '<a href="#/' + it[0] + '" data-nav="' + it[0] + '">' + esc(T(it[1])) + '</a>'; }).join('') + '</div>';
    }).join('');
    rootEl.innerHTML = '<a class="skip" href="#main">' + esc(T('skip')) + '</a>' +
      (WFP.BUILD.demo ? '<div class="demo-banner" role="note">' + esc(T('demo_banner')) + ' <button class="btn sm" data-act="demoReset">' + esc(T('demo_reset')) + '</button>' + (WFP.BUILD.buyUrl ? ' <a class="btn sm primary" href="' + esc(WFP.BUILD.buyUrl) + '">' + esc(T('demo_buy')) + '</a>' : '') + '</div>' : '') +
      '<div id="conflict" class="conflict" role="alert" hidden>' + esc(T('other_window')) + ' <button class="btn sm" data-act="reload">' + esc(T('reload')) + '</button></div>' +
      (app.store.fallback ? '<div class="conflict" role="note">' + esc(T('storage_fallback')) + '</div>' : '') +
      '<header class="top"><button class="icon-btn menu-btn" id="menu-btn" aria-expanded="false" aria-controls="side" aria-label="' + esc(T('menu')) + '">☰</button>' +
      '<a class="brand" href="#/dashboard"><span class="logo" aria-hidden="true">◆</span> WOLF <b>Fleet Pro</b></a><span class="org">' + esc(s.orgName || '') + '</span>' +
      '<div class="top-right">' + themeButton() + '<button class="btn sm" data-act="lang">' + esc(WFP.i18n.getLang() === 'ar' ? 'English' : 'العربية') + '</button>' +
      (app.user ? '<span class="who">' + esc(T('signed_in_as', { u: app.user.username, r: T('role_' + app.user.role) })) + '</span><button class="btn sm" data-act="logout">' + esc(T('sign_out')) + '</button>' : '') + '</div></header>' +
      '<div class="layout"><nav id="side" class="side" aria-label="' + esc(T('menu')) + '">' + nav + '</nav><main id="main" tabindex="-1"><h1 id="page-title"></h1><div id="view"></div></main></div><div id="toasts" class="toasts" aria-live="polite"></div>';
    var mb = document.getElementById('menu-btn');
    var oldBd = document.getElementById('nav-backdrop'); if (oldBd) oldBd.remove();
    var bd = document.createElement('div'); bd.className = 'nav-backdrop'; bd.id = 'nav-backdrop'; bd.hidden = true;
    document.body.appendChild(bd);
    mb.addEventListener('click', function () { setNav(!document.getElementById('side').classList.contains('open')); });
    bd.addEventListener('click', function () { setNav(false); });
    document.getElementById('side').addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) setNav(false); });
  }
  // Mobile menu: the panel opens below the header (so the menu button stays reachable),
  // and closes with the button, a tap outside, Escape, or choosing a link.
  function setNav(open) {
    var side = document.getElementById('side'), mb = document.getElementById('menu-btn'), bd = document.getElementById('nav-backdrop');
    if (!side || !mb) return;
    if (open) {
      var top = Math.max(0, Math.round(document.querySelector('.top').getBoundingClientRect().bottom));
      side.style.top = top + 'px'; side.style.height = 'calc(100vh - ' + top + 'px)';
      if (bd) bd.style.top = top + 'px';
    }
    side.classList.toggle('open', !!open);
    mb.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (bd) bd.hidden = !open;
    if (!open) { side.style.top = ''; side.style.height = ''; }
  }
  app.closeNav = function () { setNav(false); };
  root.document && root.document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var side = document.getElementById('side'); if (side && side.classList.contains('open')) setNav(false); } });
  function showConflict() { var c = document.getElementById('conflict'); if (c) c.hidden = false; }

  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var qi = h.indexOf('?'), qs = qi >= 0 ? h.slice(qi + 1) : '', path = qi >= 0 ? h.slice(0, qi) : h;
    var parts = path.split('/').filter(Boolean).map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    var q = {};
    qs.split('&').forEach(function (kv) { if (!kv) return; var i = kv.indexOf('='); var k = i >= 0 ? kv.slice(0, i) : kv; var v = i >= 0 ? kv.slice(i + 1) : ''; try { q[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { } });
    return { name: parts[0] || 'dashboard', params: parts.slice(1), q: q };
  }
  app.render = function () {
    var viewEl = document.getElementById('view'); if (!viewEl) return;
    UI.ctx.db = app.store.db; UI.ctx.settings = app.store.db.settings;
    var r = parseHash();
    var view = V[r.name];
    if (!view) { r.name = 'dashboard'; view = V.dashboard; }
    if (view.perm && !app.can(view.perm)) { viewEl.innerHTML = '<div class="empty">' + esc(T('no_permission')) + '</div>'; return; }
    document.querySelectorAll('[data-nav]').forEach(function (a) { if (a.dataset.nav === r.name || (r.name === 'vehicle' && a.dataset.nav === 'vehicles') || (r.name === 'workorder' && a.dataset.nav === 'workorders')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.getElementById('page-title').textContent = T(view.title);
    try {
      viewEl.innerHTML = view.render(r.params, r.q);
      if (view.mount) view.mount(viewEl, r.params, r.q);
    } catch (e) {
      viewEl.innerHTML = '<div class="note bad">' + esc(T('error')) + ': ' + esc(e.message) + ' <button class="btn sm" data-act="reload">' + esc(T('retry')) + '</button></div>';
      if (root.console) console.error(e);
    }
    var side = document.getElementById('side'); if (side && side.classList.contains('open')) setNav(false);
  };

  // ---------- first-run setup ----------
  function setupFields() {
    return [{ key: 'orgName', label: 'org_name', required: true, full: true }, { key: 'baseCurrency', label: 'base_currency', type: 'select', options: UI.currencyOptions(), default: 'USD' },
      { key: 'distanceUnit', label: 'distance_unit', type: 'select', options: [['km', 'km'], ['mi', 'mi']] }, { key: 'volumeUnit', label: 'volume_unit', type: 'select', options: [['L', 'litres'], ['gal', 'gallons']] },
      { key: 'dateFormat', label: 'date_format', type: 'select', options: [['DMY', 'dmy'], ['MDY', 'mdy']] },
      { key: 'start', label: 'getting_started', type: 'select', options: [['empty', 'start_empty'], ['sample', 'start_sample']], full: true }
      ];
  }
  function renderSetup(rootEl) {
    rootEl.innerHTML = '<div class="setup"><div class="setup-card"><div class="setup-lang">' + themeButton() + '<button class="btn sm" data-act="lang">' + esc(WFP.i18n.getLang() === 'ar' ? 'English' : 'العربية') + '</button></div><h1><span class="logo">◆</span> ' + esc(T('setup_title')) + '</h1><p>' + esc(T('setup_intro')) + '</p>' +
      UI.form('f-setup', setupFields(), { baseCurrency: 'USD', distanceUnit: 'km', volumeUnit: 'L', dateFormat: 'DMY', start: 'empty' }, { noCancel: true, submit: 'setup_go' }) + '</div><div id="toasts" class="toasts" aria-live="polite"></div></div>';
    var form = rootEl.querySelector('#f-setup');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var r = UI.readForm(form, setupFields()); if (!r.ok) return;
      var v = r.values;
      if (v.password && !v.username) { UI.setFieldError(form, 'username', T('e_required')); return; }
      var lang = WFP.i18n.getLang();
      var db = v.start === 'sample' ? WFP.seed.seed({ today: app.today(), currency: v.baseCurrency }) : WFP.seed.emptyDB();
      Object.assign(db.settings, { orgName: v.orgName, baseCurrency: v.baseCurrency, distanceUnit: v.distanceUnit, volumeUnit: v.volumeUnit, dateFormat: v.dateFormat, language: lang, setupDone: true });
      
      try {
        app.store.db = db; app.store.user = app.user;
        app.store.audit(v.start === 'sample' ? 'seed' : 'create', 'settings', 'setup', null, null);
        await app.store.persist();
        location.hash = '#/dashboard'; app.boot(true);
      } catch (err) { app.handleError(err); }
    });
  }

  

  // ---------- global actions ----------
  A.lang = async function () {
    var l = WFP.i18n.getLang() === 'ar' ? 'en' : 'ar';
    if (app.store.db && app.store.db.settings) { app.store.db.settings.language = l; if (app.store.db.settings.setupDone) { try { await app.store.persist(); } catch (e) { app.handleError(e); } } }
    WFP.i18n.setLang(l); app.boot(true);
  };
  A.theme = function () {
    var next = app.theme() === 'dark' ? 'light' : 'dark';
    app.themeChoice = next;
    try { root.localStorage.setItem(THEME_KEY, next); } catch (e) { }
    applyTheme(next);
    Array.prototype.forEach.call(document.querySelectorAll('[data-act=theme]'), function (b) {
      b.setAttribute('aria-pressed', next === 'dark' ? 'true' : 'false');
    });
  };
  A.reload = function () { location.reload(); };
  A.logout = function () { app.logout(); app.boot(true); };
  A.demoReset = async function () {
    if (!(await UI.confirm(T('demo_reset')))) return;
    var lang = WFP.i18n.getLang();
    var db = WFP.seed.seed({ today: app.today() }); db.settings.language = lang;
    try { await app.store.replaceAll(db, 'seed'); app.boot(true); } catch (e) { app.handleError(e); }
  };

  function onClick(e) {
    var el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    var fn = A[el.dataset.act]; if (!fn) return;
    if (el.tagName === 'A') e.preventDefault();
    if (el.tagName === 'TR' && e.target.closest('a,button,input')) return;
    try { var r = fn(el, e); if (r && r.catch) r.catch(app.handleError); } catch (err) { app.handleError(err); }
  }
  function onSubmitFilter(e) {
    var f = e.target.closest('form[data-filter]'); if (!f) return;
    e.preventDefault();
    var fd = new FormData(f), parts = [];
    fd.forEach(function (v, k) { if (v !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v)); });
    if (fd.get('from') && fd.get('to') && !fd.get('p')) { /* custom range */ }
    if (fd.get('p') && fd.get('p') !== 'custom') parts = parts.filter(function (x) { return x.indexOf('from=') !== 0 && x.indexOf('to=') !== 0; });
    app.go('#/' + f.dataset.filter + (parts.length ? '?' + parts.join('&') : ''));
  }
  function onChangeFilter(e) {
    var f = e.target.closest('form[data-filter]'); if (!f) return;
    if (e.target.name === 'from' || e.target.name === 'to') { var p = f.querySelector('[name=p]'); if (p) p.value = 'custom'; }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr[data-act]')) { e.preventDefault(); onClick(e); } });
    document.addEventListener('submit', onSubmitFilter, true);
    document.addEventListener('change', onChangeFilter, true);
    root.addEventListener('hashchange', function () { if (document.getElementById('modal')) UI.closeModal(); if (app.store && app.store.db && document.getElementById('view')) { app.render(); var m = document.getElementById('main'); if (m) m.focus({ preventScroll: true }); if (root.scrollTo) root.scrollTo(0, 0); } });
    var start = function () {
      app.boot();
      
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
