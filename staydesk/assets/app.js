/* StayDesk — small helpers, no libraries */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // Confirm before dangerous actions
  $$('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (!window.confirm(f.getAttribute('data-confirm'))) e.preventDefault();
    });
  });

  // Copy buttons
  $$('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var txt = b.getAttribute('data-copy'), old = b.textContent;
      var done = function () { b.textContent = '✓'; setTimeout(function () { b.textContent = old; }, 1400); };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(txt).then(done);
      } else {
        var t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); done(); } catch (e) {} document.body.removeChild(t);
      }
    });
  });

  // Calendar: click an empty day to add a booking
  $$('.cal td[data-new]').forEach(function (td) {
    td.addEventListener('click', function (e) {
      if (e.target.closest('.bar')) return;
      window.location = td.getAttribute('data-new');
    });
  });
  var cal = $('#cal');
  if (cal) {
    var t = $('.cal th.today');
    if (t) {
      var isRtl = document.documentElement.dir === 'rtl';
      var off = t.offsetLeft - 170 - 54 * 2;
      cal.scrollLeft = isRtl ? off - (cal.scrollWidth - cal.clientWidth) : off;
    }
  }

  // Price calculation (same rules as the server)
  function addDays(d, n) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); }
  function quote(inD, outD, base, wk, clean, weekend) {
    var n = Math.round((new Date(outD + 'T12:00:00') - new Date(inD + 'T12:00:00')) / 864e5);
    if (!(n > 0)) return null;
    var stay = 0, d = inD;
    for (var i = 0; i < n; i++) {
      var w = new Date(d + 'T12:00:00').getDay();
      stay += (weekend.indexOf(w) > -1 && wk > 0) ? wk : base;
      d = addDays(d, 1);
    }
    return { nights: n, stay: stay, clean: clean, total: stay + clean };
  }
  function weekendOf(el) { return (el.getAttribute('data-weekend') || '').split(',').filter(String).map(Number); }

  // Admin booking form
  var bf = $('#bform');
  if (bf) {
    var units = JSON.parse(bf.getAttribute('data-units') || '[]');
    var calc = function (fill) {
      var u = units.filter(function (x) { return String(x.id) === $('#fUnit').value; })[0];
      var q = u && quote($('#fIn').value, $('#fOut').value, u.base, u.wk, u.clean, weekendOf(bf));
      $('#calcOut').textContent = q ? (q.nights + ' × … = ' + q.stay + (q.clean ? ' + ' + q.clean : '') + ' = ' + q.total) : '';
      if (q && fill) $('#fTotal').value = q.total;
    };
    $('#calcBtn').addEventListener('click', function () { calc(true); });
    ['#fIn', '#fOut', '#fUnit'].forEach(function (s) { $(s).addEventListener('change', function () {
      if (s === '#fIn' && $('#fOut').value <= $('#fIn').value) $('#fOut').value = addDays($('#fIn').value, 1);
      calc(!$('#fTotal').value);
    }); });
  }

  // Public booking box
  var bb = $('#bookBox');
  if (bb) {
    var D = function (k) { return bb.getAttribute('data-' + k); };
    var taken = JSON.parse(D('taken') || '[]');
    var fmt = function (n) { var s = (Math.round(n * 100) / 100).toLocaleString(); return D('curpos') === 'before' ? D('cur') + ' ' + s : s + ' ' + D('cur'); };
    var inp = $('#bIn'), out = $('#bOut'), box = $('#bQuote');
    var paint = function () {
      $$('.mg span[data-d]').forEach(function (s) {
        var d = s.getAttribute('data-d');
        s.classList.toggle('sel', d === inp.value || d === out.value);
        s.classList.toggle('range', inp.value && out.value && d > inp.value && d < out.value);
      });
    };
    var show = function () {
      paint();
      if (!inp.value || !out.value) { box.classList.remove('on'); return; }
      var q = quote(inp.value, out.value, +D('base'), +D('wk'), +D('clean'), weekendOf(bb));
      box.classList.add('on');
      if (!q) { box.innerHTML = ''; box.classList.remove('on'); return; }
      var clash = false;
      for (var d = inp.value; d < out.value; d = addDays(d, 1)) { if (taken.indexOf(d) > -1) { clash = true; break; } }
      if (clash) { box.innerHTML = '<div class="err">' + D('t-na') + '</div>'; return; }
      if (q.nights < +D('min')) { box.innerHTML = '<div class="err">' + D('t-min') + '</div>'; return; }
      box.innerHTML = '<div><span>' + q.nights + ' ' + D('t-nights') + '</span><span>' + fmt(q.stay) + '</span></div>' +
        (q.clean ? '<div><span>' + D('t-clean') + '</span><span>' + fmt(q.clean) + '</span></div>' : '') +
        '<div class="tot"><span>' + D('t-total') + '</span><span>' + fmt(q.total) + '</span></div>';
    };
    inp.addEventListener('change', function () { if (!out.value || out.value <= inp.value) out.value = addDays(inp.value, Math.max(1, +D('min'))); show(); });
    out.addEventListener('change', show);
    $$('.mg span.free, .mg span.taken').forEach(function (s) {
      s.addEventListener('click', function () {
        var d = s.getAttribute('data-d');
        var isTaken = s.classList.contains('taken');
        if (!inp.value || (inp.value && out.value) || d <= inp.value) { if (isTaken) return; inp.value = d; out.value = ''; }
        else { out.value = d; }
        show();
      });
    });
    show();
  }
})();
