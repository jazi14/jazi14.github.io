
/* Learning Hub answer checker. Pure functions, no DOM.
   Browser: global NLHCheck. Node: module.exports.
   check(ans, input) -> {status, msg?}
     status: 'ok' right | 'no' wrong (uses a try) | 'nudge' right value, wrong form (no try used)
             'bad' cannot read the input (no try used) | 'empty' | 'self' (not auto-checked)
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NLHCheck = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- exact rationals on BigInt ----------
  function gcd(a, b) { if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) { var t = a % b; a = b; b = t; } return a; }
  function R(n, d) {
    if (d === 0n) return null;
    if (d < 0n) { n = -n; d = -d; }
    var g = gcd(n, d); if (g === 0n) g = 1n;
    return { n: n / g, d: d / g };
  }
  var ONE = R(1n, 1n), HUNDRED = R(100n, 1n);
  function req(a, b) { return a.n === b.n && a.d === b.d; }
  function radd(a, b) { return R(a.n * b.d + b.n * a.d, a.d * b.d); }
  function rsub(a, b) { return R(a.n * b.d - b.n * a.d, a.d * b.d); }
  function rmul(a, b) { return R(a.n * b.n, a.d * b.d); }
  function rdiv(a, b) { return b.n === 0n ? null : R(a.n * b.d, a.d * b.n); }
  function rneg(a) { return R(-a.n, a.d); }
  function rabs(a) { return a.n < 0n ? rneg(a) : a; }
  function rcmp(a, b) { var l = a.n * b.d, r = b.n * a.d; return l < r ? -1 : l > r ? 1 : 0; }
  function rpow(a, e) {
    if (e < 0) { if (a.n === 0n) return null; a = R(a.d, a.n); e = -e; }
    var out = ONE; for (var i = 0; i < e; i++) out = rmul(out, a); return out;
  }
  function decToR(s) {
    var m = /^(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m) return null;
    var ip = m[1] || '', fp = m[2] || '';
    if (ip === '' && fp === '') return null;
    return R(BigInt((ip || '0') + fp), 10n ** BigInt(fp.length));
  }
  function rstr(a) { return a.d === 1n ? String(a.n) : a.n + '/' + a.d; }

  // ---------- text cleanup ----------
  var SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-' };
  var SUPCH = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/[−‒–—﹣－]/g, '-')
      .replace(/[×⋅·∗•]/g, '*')
      .replace(/÷/g, '/')
      .replace(/≤/g, '<=').replace(/≥/g, '>=')
      .replace(/[   ]/g, ' ')
      .replace(/，/g, ',')
      .trim();
  }
  function unsup(s) {
    return s.replace(/[⁰¹²³⁴-⁹⁻]+/g, function (m) {
      return '^' + m.split('').map(function (c) { return SUP[c]; }).join('');
    });
  }

  // ---------- numbers ----------
  // returns {empty} | {bad} | {val, form, reduced, improper, percent, unit}
  function parseNum(raw) {
    var s = clean(raw).toLowerCase();
    if (!s) return { empty: true };
    s = s.replace(/^[a-z]\s*=\s*/, '');                 // "x = 5"
    var m = /^\(\s*(.*?)\s*\)$/.exec(s); if (m) s = m[1]; // "(-5)"
    s = s.replace(/^([+-]?)\s*\$\s*/, '$1');             // "$12", "-$12"
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?(\s*[a-z%°].*)?$/.test(s)) s = s.replace(/(\d),(?=\d{3})/g, '$1');
    var re = /^([+-]?)\s*(?:(\d+)\s+(\d+)\s*\/\s*(\d+)|(\d+)\s*\/\s*(\d+)|(\d+\.\d*|\.\d+|\d+))\s*(%|°\s*[a-z]?|[a-z][a-z .\/]*(?:\^?[23]|[²³])?)?$/;
    m = re.exec(s);
    if (!m) return { bad: true };
    var neg = m[1] === '-', val, form, reduced = true, improper = false;
    if (m[2] !== undefined) {
      var w = BigInt(m[2]), n = BigInt(m[3]), d = BigInt(m[4]);
      if (d === 0n) return { bad: true };
      val = R(w * d + n, d); form = 'mixed';
      reduced = n !== 0n && n < d && gcd(n, d) === 1n;
    } else if (m[5] !== undefined) {
      var n2 = BigInt(m[5]), d2 = BigInt(m[6]);
      if (d2 === 0n) return { bad: true };
      val = R(n2, d2); form = 'fraction';
      reduced = d2 !== 1n && gcd(n2, d2) === 1n;
      improper = n2 >= d2;
    } else {
      val = decToR(m[7]); form = m[7].indexOf('.') >= 0 ? 'decimal' : 'integer';
    }
    if (!val) return { bad: true };
    if (neg) val = rneg(val);
    var unit = (m[8] || '').trim();
    return { val: val, form: form, reduced: reduced, improper: improper, percent: unit === '%', unit: unit };
  }

  var MSG = {
    num: 'I cannot read that. Type a number such as 12, 3/4, 2 1/2 or 0.75.',
    simplest: 'Right value. Now write it in simplest form.',
    asFraction: 'Right value. Write it as a fraction.',
    asDecimal: 'Right value. Write it as a decimal.',
    asMixed: 'Right value. Write it as a mixed number.',
    asImproper: 'Right value. Write it as an improper fraction.',
    asWhole: 'Right value. Write it as a whole number.',
    asPercent: 'Right value. Write it as a percent.',
    power: 'Type a power with ^, like 5^2 for 5².',
    asPower: 'Right value. Write it using an exponent, like 5^2.',
    expr: 'I cannot read that. Use numbers, letters, + − × / ^ and parentheses.',
    ineq: 'Type an inequality such as x > 3.',
    pair: 'Type a point such as (2, 3).',
    ratio: 'Type a ratio such as 3:4.',
    ratioSimplest: 'Right ratio. Now write it in simplest form.',
    list: 'Type the numbers with commas between them.',
    expand: 'Right so far. Now multiply out the parentheses.',
    combine: 'Right so far. Now combine like terms.',
    factor: 'Right value. Write it in factored form, with parentheses.'
  };

  function checkNum(ans, raw) {
    var p = parseNum(raw);
    if (p.empty) return { status: 'empty' };
    if (p.bad) return { status: 'bad', msg: MSG.num };
    var key = parseNum(ans.value);
    if (!key.val) return { status: 'bad', msg: 'This question has a faulty answer key. Tell a parent.' };
    var form = ans.form || 'any';
    var kv = key.val, sv = p.val;
    var pct = form === 'percent' || key.percent;
    if (pct) {
      if (!p.percent && !req(sv, kv) && req(rmul(sv, HUNDRED), kv)) return { status: 'nudge', msg: MSG.asPercent };
    } else if (p.percent) {
      sv = rdiv(sv, HUNDRED);
    }
    var typedPct = !pct && p.percent;
    var match;
    if (ans.tol != null && ans.tol !== '') {
      var tol = parseNum(String(ans.tol));
      match = !!tol.val && rcmp(rabs(rsub(sv, kv)), tol.val) <= 0;
    } else match = req(sv, kv);
    if (!match) return { status: 'no' };
    var isFrac = p.form === 'fraction' || p.form === 'mixed';
    if (form === 'integer' && (p.form !== 'integer' || typedPct)) return { status: 'nudge', msg: MSG.asWhole };
    if (form === 'decimal' && (isFrac || typedPct)) return { status: 'nudge', msg: MSG.asDecimal };
    if (form === 'fraction' || form === 'mixed') {
      if (p.form === 'decimal' || typedPct) return { status: 'nudge', msg: MSG.asFraction };
      if (ans.simplest !== false && isFrac && !p.reduced) return { status: 'nudge', msg: MSG.simplest };
      if (form === 'mixed' && p.form === 'fraction' && p.improper) return { status: 'nudge', msg: MSG.asMixed };
      if (ans.improper && p.form === 'mixed') return { status: 'nudge', msg: MSG.asImproper };
    } else if (ans.simplest === true && isFrac && !p.reduced) {
      return { status: 'nudge', msg: MSG.simplest };
    }
    return { status: 'ok' };
  }

  // ---------- powers ----------
  function parsePower(raw) {
    var s = unsup(clean(raw)).toLowerCase().replace(/\s+/g, '').replace(/\*\*/g, '^');
    if (!s) return { empty: true };
    var m = /^\(?(-?\d+(?:\.\d+)?(?:\/\d+)?|[a-z])\)?\^\(?(-?\d+|[a-z])\)?$/.exec(s);
    if (!m) return { bad: true };
    return { base: m[1], exp: m[2] };
  }
  function sameAtom(a, b) {
    a = String(a).toLowerCase(); b = String(b).toLowerCase();
    if (/^[a-z]$/.test(a) || /^[a-z]$/.test(b)) return a === b;
    var pa = parseNum(a), pb = parseNum(b);
    return !!pa.val && !!pb.val && req(pa.val, pb.val);
  }
  function powerValue(base, exp) {
    var b = parseNum(String(base)), e = parseNum(String(exp));
    if (!b.val || !e.val || e.val.d !== 1n) return null;
    var en = Number(e.val.n); if (Math.abs(en) > 64) return null;
    return rpow(b.val, en);
  }
  function checkPower(ans, raw) {
    var p = parsePower(raw);
    if (p.empty) return { status: 'empty' };
    if (p.bad) {
      var n = parseNum(raw);
      if (n.val) {
        var v = powerValue(ans.base, ans.exp);
        if (v && req(v, n.val)) return { status: 'nudge', msg: MSG.asPower };
      }
      return { status: 'bad', msg: MSG.power };
    }
    var forms = [{ base: ans.base, exp: ans.exp }].concat(ans.alts || []);
    for (var i = 0; i < forms.length; i++) {
      if (sameAtom(p.base, forms[i].base) && sameAtom(p.exp, forms[i].exp)) return { status: 'ok' };
    }
    return { status: 'no' };
  }

  // ---------- words ----------
  function normText(s) {
    return unsup(clean(s)).toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, '');
  }
  function checkText(ans, raw) {
    var s = normText(raw);
    if (!s) return { status: 'empty' };
    var acc = ans.accept || (ans.value != null ? [ans.value] : []);
    for (var i = 0; i < acc.length; i++) if (normText(acc[i]) === s) return { status: 'ok' };
    return { status: 'no' };
  }

  // ---------- expressions ----------
  function tokenize(raw) {
    var s = unsup(clean(raw)).toLowerCase();
    s = s.replace(/(\d+)\s+(\d+)\s*\/\s*(\d+)/g, '($1+$2/$3)');   // mixed numbers
    s = s.replace(/\s+/g, '').replace(/\*\*/g, '^');
    if (!s) return { empty: true };
    var out = [], i = 0;
    while (i < s.length) {
      var c = s[i];
      if (/[0-9.]/.test(c)) {
        var j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++;
        var v = decToR(s.slice(i, j)); if (!v) return { bad: true };
        out.push({ t: 'num', v: v }); i = j;
      } else if (/[a-z]/.test(c)) { out.push({ t: 'var', name: c }); i++; }
      else if ('+-*/^()'.indexOf(c) >= 0) { out.push({ t: c }); i++; }
      else return { bad: true };
    }
    return { toks: out, src: s };
  }
  function parseExpr(raw) {
    var tk = tokenize(raw);
    if (tk.empty || tk.bad) return tk;
    var toks = tk.toks, pos = 0;
    function peek() { return toks[pos]; }
    function startsFactor(t) { return t && (t.t === 'num' || t.t === 'var' || t.t === '('); }
    function expr() {
      var a = term(); if (!a) return null;
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        var op = toks[pos++].t, b = term(); if (!b) return null;
        a = { t: op === '+' ? 'add' : 'sub', a: a, b: b };
      }
      return a;
    }
    function term() {
      var a = unary(); if (!a) return null;
      for (;;) {
        var t = peek();
        if (t && (t.t === '*' || t.t === '/')) { pos++; var b = unary(); if (!b) return null; a = { t: t.t === '*' ? 'mul' : 'div', a: a, b: b }; }
        else if (startsFactor(t)) { var b2 = power(); if (!b2) return null; a = { t: 'mul', a: a, b: b2 }; }
        else break;
      }
      return a;
    }
    function unary() {
      var t = peek();
      if (t && t.t === '-') { pos++; var a = unary(); return a ? { t: 'neg', a: a } : null; }
      if (t && t.t === '+') { pos++; return unary(); }
      return power();
    }
    function power() {
      var a = atom(); if (!a) return null;
      if (peek() && peek().t === '^') { pos++; var b = unary(); if (!b) return null; return { t: 'pow', a: a, b: b }; }
      return a;
    }
    function atom() {
      var t = toks[pos++];
      if (!t) return null;
      if (t.t === 'num' || t.t === 'var') return t;
      if (t.t === '(') { var e = expr(); if (!e || !toks[pos] || toks[pos].t !== ')') return null; pos++; return e; }
      return null;
    }
    var ast = expr();
    if (!ast || pos !== toks.length) return { bad: true };
    return { ast: ast, src: tk.src };
  }
  function evalAst(n, env) {
    switch (n.t) {
      case 'num': return n.v;
      case 'var': return env[n.name] || null;
      case 'neg': { var a = evalAst(n.a, env); return a && rneg(a); }
      case 'pow': {
        var b = evalAst(n.a, env), e = evalAst(n.b, env);
        if (!b || !e || e.d !== 1n) return null;
        var en = Number(e.n); if (Math.abs(en) > 24) return null;
        return rpow(b, en);
      }
      default: {
        var x = evalAst(n.a, env), y = evalAst(n.b, env);
        if (!x || !y) return null;
        return n.t === 'add' ? radd(x, y) : n.t === 'sub' ? rsub(x, y) : n.t === 'mul' ? rmul(x, y) : rdiv(x, y);
      }
    }
  }
  function varsOf(n, set) {
    if (n.t === 'var') set[n.name] = 1;
    else if (n.a) { varsOf(n.a, set); if (n.b) varsOf(n.b, set); }
    return set;
  }
  function countTerms(n) { return (n.t === 'add' || n.t === 'sub') ? countTerms(n.a) + countTerms(n.b) : 1; }
  var PTS = [[3, 2], [-5, 3], [7, 4], [11, 5], [-2, 7], [13, 6], [5, 9], [-9, 4]];
  function equivalent(a, b, names) {
    var good = 0;
    for (var k = 0; k < 8; k++) {
      var env = {};
      for (var i = 0; i < names.length; i++) { var p = PTS[(i * 3 + k) % 8]; env[names[i]] = R(BigInt(p[0]), BigInt(p[1])); }
      var x = evalAst(a, env), y = evalAst(b, env);
      if (!y) continue;            // key undefined at this point: skip it
      if (!x || !req(x, y)) return false;
      good++;
    }
    return good >= 4;
  }
  function checkExpr(ans, raw) {
    var st = parseExpr(raw);
    if (st.empty) return { status: 'empty' };
    if (st.bad) return { status: 'bad', msg: MSG.expr };
    var key = parseExpr(ans.value);
    if (!key.ast) return { status: 'bad', msg: 'This question has a faulty answer key. Tell a parent.' };
    var kv = varsOf(key.ast, {}), sv = varsOf(st.ast, {});
    var extra = Object.keys(sv).filter(function (v) { return !kv[v]; });
    var kn = Object.keys(kv).sort();
    if (extra.length && kn.length) return { status: 'bad', msg: 'Use the same letter as the question (' + kn.join(', ') + ').' };
    var names = Object.keys(Object.assign({}, kv, sv)).sort();
    if (!equivalent(st.ast, key.ast, names)) return { status: 'no' };
    if (ans.noParens && /[()]/.test(st.src)) return { status: 'nudge', msg: MSG.expand };
    if (ans.maxTerms && countTerms(st.ast) > ans.maxTerms) return { status: 'nudge', msg: MSG.combine };
    if (ans.factored && !/[()]/.test(st.src)) return { status: 'nudge', msg: MSG.factor };
    return { status: 'ok' };
  }

  // ---------- inequalities ----------
  var FLIP = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' };
  function checkIneq(ans, raw) {
    var s = clean(raw).toLowerCase().replace(/\s+/g, '');
    if (!s) return { status: 'empty' };
    s = s.replace(/=>/g, '>=').replace(/=</g, '<=');
    var m = /^([^<>=]+)(<=|>=|<|>)([^<>=]+)$/.exec(s);
    if (!m) return { status: 'bad', msg: MSG.ineq };
    var v = (ans['var'] || 'x').toLowerCase(), op, numStr;
    if (m[1] === v) { op = m[2]; numStr = m[3]; }
    else if (m[3] === v) { op = FLIP[m[2]]; numStr = m[1]; }
    else return { status: 'bad', msg: 'Use the letter ' + v + ', as in ' + v + ' > 3.' };
    var p = parseNum(numStr), key = parseNum(String(ans.value));
    if (!p.val) return { status: 'bad', msg: MSG.ineq };
    var kop = String(ans.op).replace('≤', '<=').replace('≥', '>=');
    return { status: (op === kop && key.val && req(p.val, key.val)) ? 'ok' : 'no' };
  }

  // ---------- points, ratios, lists ----------
  function checkPair(ans, raw) {
    var s = clean(raw); if (!s) return { status: 'empty' };
    s = s.replace(/^\(\s*/, '').replace(/\s*\)$/, '');
    var parts = s.indexOf(',') >= 0 ? s.split(',') : s.indexOf(';') >= 0 ? s.split(';') : s.split(/\s+/);
    if (parts.length !== 2) return { status: 'bad', msg: MSG.pair };
    var x = parseNum(parts[0]), y = parseNum(parts[1]);
    if (!x.val || !y.val) return { status: 'bad', msg: MSG.pair };
    var kx = parseNum(String(ans.x)), ky = parseNum(String(ans.y));
    return { status: (kx.val && ky.val && req(x.val, kx.val) && req(y.val, ky.val)) ? 'ok' : 'no' };
  }
  function checkRatio(ans, raw) {
    var s = clean(raw).toLowerCase(); if (!s) return { status: 'empty' };
    var m = /^(.+?)\s*(?::|\bto\b|\/)\s*(.+)$/.exec(s);
    if (!m) return { status: 'bad', msg: MSG.ratio };
    var a = parseNum(m[1]), b = parseNum(m[2]);
    if (!a.val || !b.val || b.val.n === 0n) return { status: 'bad', msg: MSG.ratio };
    var ka = parseNum(String(ans.a)), kb = parseNum(String(ans.b));
    if (!ka.val || !kb.val) return { status: 'bad', msg: 'This question has a faulty answer key. Tell a parent.' };
    if (!req(rmul(a.val, kb.val), rmul(b.val, ka.val))) return { status: 'no' };
    if (ans.simplest !== false) {
      var whole = a.val.d === 1n && b.val.d === 1n;
      if (!whole || gcd(a.val.n, b.val.n) !== 1n) return { status: 'nudge', msg: MSG.ratioSimplest };
    }
    return { status: 'ok' };
  }
  function checkList(ans, raw) {
    var s = clean(raw).toLowerCase(); if (!s) return { status: 'empty' };
    s = s.replace(/\band\b/g, ',');
    var toks = (/[,;]/.test(s) ? s.split(/[,;]/) : s.split(/\s+/)).map(function (t) { return t.trim(); }).filter(Boolean);
    var vals = [];
    for (var i = 0; i < toks.length; i++) { var p = parseNum(toks[i]); if (!p.val) return { status: 'bad', msg: MSG.list }; vals.push(p.val); }
    var keys = (ans.values || []).map(function (v) { return parseNum(String(v)).val; });
    if (vals.length !== keys.length) return { status: 'no' };
    if (!ans.ordered) { vals.sort(rcmp); keys = keys.slice().sort(rcmp); }
    for (var k = 0; k < keys.length; k++) if (!keys[k] || !req(vals[k], keys[k])) return { status: 'no' };
    return { status: 'ok' };
  }

  // ---------- choices ----------
  function checkChoice(ans, input) {
    if (input == null || input === '') return { status: 'empty' };
    return { status: Number(input) === Number(ans.correct) ? 'ok' : 'no' };
  }
  function checkMulti(ans, input) {
    if (!Array.isArray(input) || !input.length) return { status: 'empty' };
    var a = input.map(Number).sort(function (x, y) { return x - y; }), b = (ans.correct || []).map(Number).sort(function (x, y) { return x - y; });
    return { status: (a.length === b.length && a.every(function (v, i) { return v === b[i]; })) ? 'ok' : 'no' };
  }

  var TYPES = { num: checkNum, power: checkPower, text: checkText, expr: checkExpr, ineq: checkIneq, pair: checkPair, ratio: checkRatio, list: checkList, choice: checkChoice, multi: checkMulti };

  function check(ans, input) {
    if (!ans || !ans.type) return { status: 'bad', msg: 'This question has no answer key. Tell a parent.' };
    if (ans.type === 'self') return { status: 'self' };
    var fn = TYPES[ans.type];
    if (!fn) return { status: 'bad', msg: 'This question has an answer type the hub does not know. Tell a parent.' };
    try { return fn(ans, input); }
    catch (e) { return { status: 'bad', msg: 'I cannot read that. Check what you typed.' }; }
  }

  // ---------- display helpers ----------
  function pretty(s) {
    return String(s)
      .replace(/\^\(?(-?\d+)\)?/g, function (_, d) { return d.split('').map(function (c) { return SUPCH[c] || c; }).join(''); })
      .replace(/<=/g, '≤').replace(/>=/g, '≥')
      .replace(/\*/g, '×')
      .replace(/-/g, '−');
  }
  function canonical(ans) {            // a correct input, as a student could type it
    switch (ans.type) {
      case 'num': return String(ans.value);
      case 'power': return ans.base + '^' + ans.exp;
      case 'text': return (ans.accept && ans.accept[0]) || String(ans.value || '');
      case 'expr': return String(ans.value);
      case 'ineq': return (ans['var'] || 'x') + ' ' + ans.op + ' ' + ans.value;
      case 'pair': return '(' + ans.x + ', ' + ans.y + ')';
      case 'ratio': return ans.a + ':' + ans.b;
      case 'list': return (ans.values || []).join(', ');
      case 'choice': return ans.correct;
      case 'multi': return (ans.correct || []).slice();
      default: return '';
    }
  }
  function show(ans) {                 // the correct answer, for display
    if (ans.type === 'choice') return String((ans.options || [])[ans.correct]);
    if (ans.type === 'multi') return (ans.correct || []).map(function (i) { return ans.options[i]; }).join('; ');
    if (ans.type === 'self') return String(ans.model || '');
    if (ans.type === 'text') return canonical(ans);
    return pretty(canonical(ans));
  }
  function describe(ans) {             // short input hint
    switch (ans.type) {
      case 'num':
        if (ans.form === 'fraction') return 'fraction, like 3/4';
        if (ans.form === 'mixed') return 'mixed number, like 2 1/2';
        if (ans.form === 'decimal') return 'decimal';
        if (ans.form === 'percent') return 'percent';
        return 'number';
      case 'power': return 'power, like 5^2';
      case 'text': return 'word';
      case 'expr': return 'expression';
      case 'ineq': return 'like ' + (ans['var'] || 'x') + ' > 3';
      case 'pair': return '(x, y)';
      case 'ratio': return 'ratio, like 3:4';
      case 'list': return 'numbers, with commas';
      default: return '';
    }
  }
  function symbols(ans) {              // extra keys worth offering on a phone
    switch (ans.type) {
      case 'num': return ['−', '/', '.'];
      case 'power': return ['^', '−'];
      case 'expr': return ['−', '+', '×', '/', '^', '(', ')'];
      case 'ineq': return ['<', '>', '≤', '≥', '−'];
      case 'pair': return ['(', ',', ')', '−'];
      case 'ratio': return [':'];
      case 'list': return [',', '−'];
      default: return [];
    }
  }

  // ---------- key self-test (used by the lesson verifier) ----------
  function selfTest(ans, tests) {
    var fails = [];
    if (!ans || !ans.type) return ['no answer type'];
    if (ans.type === 'self') { if (!ans.model) fails.push('self part has no model answer'); return fails; }
    if (!TYPES[ans.type]) return ['unknown type ' + ans.type];
    if (ans.type === 'choice' || ans.type === 'multi') {
      if (!Array.isArray(ans.options) || ans.options.length < 2) fails.push('needs 2+ options');
      var idx = ans.type === 'choice' ? [ans.correct] : (ans.correct || []);
      if (!idx.length) fails.push('no correct option');
      idx.forEach(function (i) { if (!(Number.isInteger(i) && i >= 0 && i < (ans.options || []).length)) fails.push('correct index out of range'); });
      if (ans.options && new Set(ans.options.map(String)).size !== ans.options.length) fails.push('duplicate options');
    }
    var c = check(ans, canonical(ans));
    if (c.status !== 'ok') fails.push('canonical answer ' + JSON.stringify(canonical(ans)) + ' is not accepted: ' + c.status + (c.msg ? ' (' + c.msg + ')' : ''));
    tests = tests || {};
    (tests.ok || []).forEach(function (t) { var r = check(ans, t); if (r.status !== 'ok') fails.push('should accept ' + JSON.stringify(t) + ' but got ' + r.status); });
    (tests.no || []).forEach(function (t) { var r = check(ans, t); if (r.status !== 'no') fails.push('should reject ' + JSON.stringify(t) + ' but got ' + r.status); });
    (tests.nudge || []).forEach(function (t) { var r = check(ans, t); if (r.status !== 'nudge') fails.push('should nudge ' + JSON.stringify(t) + ' but got ' + r.status); });
    (tests.bad || []).forEach(function (t) { var r = check(ans, t); if (r.status !== 'bad') fails.push('should not read ' + JSON.stringify(t) + ' but got ' + r.status); });
    return fails;
  }

  return { check: check, canonical: canonical, show: show, describe: describe, symbols: symbols, selfTest: selfTest, pretty: pretty, parseNum: parseNum, _r: { R: R, rstr: rstr, req: req }, _expr: { parse: parseExpr, evalAst: evalAst, clean: clean, unsup: unsup } };
});

