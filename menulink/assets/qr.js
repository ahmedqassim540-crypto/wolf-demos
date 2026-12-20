/* Tiny offline QR code generator (byte mode, ECC level M, versions 1-40). No dependencies. */
(function (root) {
  'use strict';
  var ECC = [-1,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28];
  var BLK = [-1,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49];
  function rawModules(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) { var n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
    return r;
  }
  function dataCodewords(v) { return Math.floor(rawModules(v) / 8) - ECC[v] * BLK[v]; }
  function utf8(s) { return Array.prototype.slice.call(unescape(encodeURIComponent(s))).map(function (c) { return c.charCodeAt(0); }); }
  function gmul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z & 255; }
  function rsDivisor(d) {
    var r = []; for (var i = 0; i < d; i++) r.push(0); r[d - 1] = 1; var root = 1;
    for (i = 0; i < d; i++) { for (var j = 0; j < d; j++) { r[j] = gmul(r[j], root); if (j + 1 < d) r[j] ^= r[j + 1]; } root = gmul(root, 2); }
    return r;
  }
  function rsRemainder(data, div) {
    var r = div.map(function () { return 0; });
    data.forEach(function (b) { var f = b ^ r.shift(); r.push(0); div.forEach(function (c, i) { r[i] ^= gmul(c, f); }); });
    return r;
  }
  function encode(text) {
    var bytes = utf8(text), ver, bits;
    for (ver = 1; ver <= 40; ver++) {
      var cc = ver <= 9 ? 8 : 16;
      if (bytes.length < (1 << cc) && 4 + cc + bytes.length * 8 <= dataCodewords(ver) * 8) break;
    }
    if (ver > 40) throw new Error('Text too long for QR');
    bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4); put(bytes.length, ver <= 9 ? 8 : 16); bytes.forEach(function (b) { put(b, 8); });
    var cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length)); put(0, (8 - bits.length % 8) % 8);
    for (var pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
    var data = []; for (var i = 0; i < bits.length; i += 8) { var v = 0; for (var k = 0; k < 8; k++) v = (v << 1) | bits[i + k]; data.push(v); }
    return { ver: ver, data: interleave(data, ver) };
  }
  function interleave(data, ver) {
    var nb = BLK[ver], el = ECC[ver], raw = Math.floor(rawModules(ver) / 8), ns = nb - raw % nb, sl = Math.floor(raw / nb), blocks = [], div = rsDivisor(el), k = 0;
    for (var i = 0; i < nb; i++) {
      var dat = data.slice(k, k + sl - el + (i < ns ? 0 : 1)); k += dat.length;
      var ecc = rsRemainder(dat, div); if (i < ns) dat.push(0); blocks.push(dat.concat(ecc));
    }
    var out = [];
    for (i = 0; i < blocks[0].length; i++) blocks.forEach(function (b, j) { if (i !== sl - el || j >= ns) out.push(b[i]); });
    return out;
  }
  function build(text) {
    var enc = encode(text), ver = enc.ver, size = ver * 4 + 17, m = [], f = [], y, x;
    for (y = 0; y < size; y++) { m.push(new Array(size).fill(false)); f.push(new Array(size).fill(false)); }
    function set(x, y, d) { m[y][x] = d; f[y][x] = true; }
    for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = cx + dx, yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
      }
    }
    var i; finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    var n = ver === 1 ? 0 : Math.floor(ver / 7) + 2, pos = [];
    if (n) { var step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2; pos = [6]; for (var p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p); }
    for (i = 0; i < n; i++) for (var j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    function drawFormat(mask) {
      var d = (0 << 3) | mask, r = d; for (var q = 0; q < 10; q++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var b = ((d << 10) | r) ^ 0x5412; function g(k) { return ((b >>> k) & 1) !== 0; }
      for (var q2 = 0; q2 <= 5; q2++) set(8, q2, g(q2)); set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
      for (q2 = 9; q2 < 15; q2++) set(14 - q2, 8, g(q2));
      for (q2 = 0; q2 < 8; q2++) set(size - 1 - q2, 8, g(q2));
      for (q2 = 8; q2 < 15; q2++) set(8, size - 15 + q2, g(q2));
      set(8, size - 8, true);
    }
    drawFormat(0);
    if (ver >= 7) {
      var r = ver; for (i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      var vb = (ver << 12) | r;
      for (i = 0; i < 18; i++) { var bit = ((vb >>> i) & 1) !== 0, a = size - 11 + i % 3, b2 = Math.floor(i / 3); set(a, b2, bit); set(b2, a, bit); }
    }
    var k = 0, data = enc.data;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
        x = right - j; var up = ((right + 1) & 2) === 0; y = up ? size - 1 - vert : vert;
        if (!f[y][x] && k < data.length * 8) { m[y][x] = ((data[k >>> 3] >>> (7 - (k & 7))) & 1) !== 0; k++; }
      }
    }
    var masks = [
      function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x, y) { return x % 3 === 0; },
      function (x, y) { return (x + y) % 3 === 0; }, function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
      function (x, y) { return x * y % 2 + x * y % 3 === 0; }, function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; },
      function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }];
    function apply(mk) { for (var yy = 0; yy < size; yy++) for (var xx = 0; xx < size; xx++) if (!f[yy][xx] && masks[mk](xx, yy)) m[yy][xx] = !m[yy][xx]; }
    function penalty() {
      var pen = 0, dark = 0, yy, xx, run, c, line;
      for (yy = 0; yy < size; yy++) {
        for (var dir = 0; dir < 2; dir++) {
          run = 1; line = '';
          for (xx = 0; xx < size; xx++) {
            c = dir ? m[xx][yy] : m[yy][xx]; line += c ? '1' : '0';
            if (xx > 0) { var pc = dir ? m[xx - 1][yy] : m[yy][xx - 1]; if (pc === c) { run++; if (run === 5) pen += 3; else if (run > 5) pen++; } else run = 1; }
          }
          var re = /10111010000|00001011101/g; while (re.exec(line)) { pen += 40; re.lastIndex -= 10; }
        }
        for (xx = 0; xx < size; xx++) { if (m[yy][xx]) dark++; if (xx < size - 1 && yy < size - 1 && m[yy][xx] === m[yy][xx + 1] && m[yy][xx] === m[yy + 1][xx] && m[yy][xx] === m[yy + 1][xx + 1]) pen += 3; }
      }
      var tot = size * size; pen += (Math.ceil(Math.abs(dark * 20 - tot * 10) / tot) - 1) * 10; return pen;
    }
    var best = 0, bestPen = Infinity;
    for (i = 0; i < 8; i++) { apply(i); drawFormat(i); var pn = penalty(); if (pn < bestPen) { bestPen = pn; best = i; } apply(i); }
    apply(best); drawFormat(best);
    return m;
  }
  function svg(text, opt) {
    opt = opt || {}; var m = build(text), s = m.length, q = 4, d = [];
    for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) if (m[y][x]) d.push('M' + (x + q) + ',' + (y + q) + 'h1v1h-1z');
    var t = s + q * 2;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t + ' ' + t + '" shape-rendering="crispEdges"><rect width="' + t + '" height="' + t + '" fill="#fff"/><path d="' + d.join('') + '" fill="' + (opt.color || '#000') + '"/></svg>';
  }
  root.QR = { matrix: build, svg: svg };
  if (typeof module !== 'undefined') module.exports = root.QR;
})(typeof window !== 'undefined' ? window : globalThis);
