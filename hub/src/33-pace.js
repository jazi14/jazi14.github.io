/* Math pace (28 Dec 2026, Taimoor: questions an hour is not fair, because one day's questions are harder than another's).
   Every question gets a fair time: what a question of that kind and size usually takes him, from the standard in
   config/pace (fitted once on his saved times and then left alone, so getting faster shows). A day's pace is the fair
   time of the questions he finished that day over the time he took. The adults see a dial, his last math days and the
   day's questions as bricks (Today and the Tutor tab). He sees a race against his usual self on Today, only when the
   sets he worked in that day are finished: no clock while he works, and a slower day is never shown in red.
   This part only reads. It never writes his record: fair times are worked out from the set's questions and kept on this
   device. No config/pace row, or a row that is not whole, means no pace card anywhere (the off switch). */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, NS = 'http://www.w3.org/2000/svg';
  var ZONE = 'America/New_York';                 // his day: the tutor's and parent's devices may be in another time zone
  var SHOW = 8;                                  // math days on the chart
  var LOOK = 60;                                 // days back that are worked out

  function role() { return (window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as) || ''; }
  function isAdult() { var r = role(); return r === 'parent' || r === 'tutor'; }

  // ---------- the standard ----------
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function std() {
    var c = H.store.col('config').get('pace');
    if (!c || c.off || !Array.isArray(c.b) || c.b.length !== 14 || !c.b.every(num) || !(c.scale > 0) || !(c.cap > 1)) return null;
    return { b: c.b, skills: c.skills || {}, scale: c.scale, cap: c.cap, band: c.band > 0 ? c.band : 20, minQ: c.minQ > 0 ? c.minQ : 5, minFair: c.minFair > 0 ? c.minFair : 15, careful: c.careful > 0 ? c.careful : 75, past: c.past || {}, key: String(c.v || 1) + '.' + String(c.made || '') };
  }
  // Fair seconds for one question. The same sums as model.py in the kit (source/pace), checked equal on every question.
  function fairSec(P, setId, it) {
    var parts = (it && it.parts) || [], typed = 0, pick = 0, write = 0;
    parts.forEach(function (p) { var t = p && p.ans && p.ans.type; if (t === 'self') write++; else if (t === 'choice' || t === 'multi') pick++; else if (t) typed++; });
    if (!parts.length || typed + pick + write === 0) return null;
    var words = (String(it.q || '') + ' ' + parts.map(function (p) { return p.prompt || ''; }).join(' ')).split(/\s+/).filter(Boolean).length || 1;
    var k = String(it.skill || ''), facts = /^FX/.test(setId) || k === 'mult-facts', think = !facts && /^TH/.test(setId), contest = !facts && !think && /^CT/.test(setId);
    var app = /apply$/.test(k) || words > 45;
    var x = [1, facts, think, contest, Math.log1p(typed), pick, write, Math.log(words), /frac|mixed/.test(k), /^par/.test(k), /^(exp|ooo)/.test(k), /^int/.test(k), app, write > 0 && app];
    var s = 0; x.forEach(function (v, i) { s += Number(v) * P.b[i]; });
    var e = Object.prototype.hasOwnProperty.call(P.skills, k) ? Number(P.skills[k]) : 0;   // a kind of question he had not met on 28 Dec has no adjustment of its own
    var f = Math.exp(s + (isFinite(e) ? e : 0)) * P.scale;
    return f > 0 && isFinite(f) ? f : null;
  }

  // Fair times of sets newer than the row are worked out from the set's questions once and kept on this device.
  // rd[id]: how reading that set's file stands. Three quick tries, then its questions are left out of the day and the file
  // is tried again after a minute, then every ten minutes; what is on the screen does not change until a read succeeds.
  var kept = null, keptFor = '', rd = {}, used = {}, snap = {}, busy = 0, waiting = [];
  function keptFair(P) {
    if (kept && keptFor === P.key) return kept;
    var s = H.ls.get('pace.fair'); keptFor = P.key; rd = {}; snap = {};
    return (kept = s && s.key === P.key && s.sets && typeof s.sets === 'object' ? s.sets : {});
  }
  function fairOf(P, setId, qid) {
    var a = P.past[setId], b = keptFair(P)[setId];
    if (a && a[qid] > 0) return a[qid];
    return b && b[qid] > 0 ? b[qid] : null;
  }
  function shown() { return H.views.current === 'today' || H.views.current === 'tutor'; }
  function next() {
    var now = std();
    if (!now) { waiting.forEach(function (id) { rd[id] = { n: 0 }; }); waiting = []; return; }   // switched off meanwhile: asked for again when it is back
    while (busy < 3 && waiting.length) { (function (id, P) {
      var over = false, limit = setTimeout(function () { end(false); }, 20000);   // a read that never answers counts as failed
      busy++;
      function end(ok) {
        if (over) return; over = true; clearTimeout(limit);
        var x = rd[id] || (rd[id] = { n: 0 }), was = !!x.lost; busy--; x.on = false;
        if (ok) { x.lost = false; x.read = true; } else { x.n++; if (x.n >= 3) { x.lost = true; x.next = Date.now() + (x.n === 3 ? 60000 : 600000); } }
        next(); if (ok || !was) changed = true;
        if (!busy && !waiting.length && changed) { changed = false; repaint(); }
      }
      H.math.content(id).then(function (L) {
        if (!L || !L.sections) { end(false); return; }
        var m = {}; L.sections.forEach(function (sec) { (sec.items || []).forEach(function (it) { var f = it && it.id ? fairSec(P, id, it) : null; if (f) m[it.id] = Math.round(f * 10) / 10; }); });
        if (keptFor === P.key) {
          kept[id] = m; var keys = Object.keys(kept);
          if (keys.length > 150) keys.forEach(function (k) { if (k !== id && !used[k]) delete kept[k]; });   // only sets with no question in the days that are worked out
          H.ls.set('pace.fair', { key: P.key, sets: kept });
        }
        end(true);
      }).then(null, function () { end(false); });
    })(waiting.shift(), now); }
  }
  var changed = false;
  function want(ids) { ids.forEach(function (id) { var x = rd[id] || (rd[id] = { n: 0 }); if (x.on || (x.lost && Date.now() < x.next)) return; x.on = true; waiting.push(id); }); if (waiting.length) next(); }
  function repaint() {                           // the pace card alone when it is there, so a box someone is typing in is left alone; the whole view when it has yet to appear
    if (!shown()) return;
    if (isAdult() && document.getElementById('pace-' + H.views.current)) redraw(H.views.current); else H.refresh();
  }

  // ---------- his days ----------
  var fmt = null, memo = {};
  function dayOf(iso) {                          // the New York calendar day of a moment
    if (!iso) return null;
    if (memo[iso]) return memo[iso];
    var d = new Date(iso); if (isNaN(d)) return null;
    var out;
    try {
      fmt = fmt || new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
      var o = {}; fmt.formatToParts(d).forEach(function (p) { o[p.type] = p.value; }); out = o.year + '-' + o.month + '-' + o.day;
    } catch (e) { out = H.iso(d); }
    return (memo[iso] = out);
  }
  function today() { return dayOf(H.now().toISOString()); }
  function kindOf(id, A) { var m = H.store.col('lessons').get(id); return /^T-/.test(id) ? 'test' : (A && A.kind) || (m && m.kind) || 'lesson'; }

  function add(D, P) {                           // the day's sums, from its questions
    D.fair = 0; D.took = 0; D.raw = 0; D.first = 0; D.n = D.qs.length;
    D.qs.sort(function (a, b) { return a.at.localeCompare(b.at); });
    D.qs.forEach(function (x) { D.fair += x.f; D.took += x.t; D.raw += x.raw; if (x.ok) D.first++; });
    D.judged = D.n >= P.minQ && D.fair >= P.minFair && !D.wait;
    D.pct = D.took > 0 ? Math.round((D.fair / D.took - 1) * 100) : 0;
    D.is = D.pct >= P.band ? 'fast' : D.pct <= -P.band ? 'slow' : 'usual';
    D.hasty = D.is === 'fast' && D.first * 100 < P.careful * D.n;
    return D;
  }
  // Every day he finished questions, oldest first. A test is left out: its result has its own page.
  function days() {
    var P = std(); if (!P || !H.math) return null;
    var now = today(), from = H.addDays(now, -LOOK), by = {}, need = {}, open = {}; used = {};
    H.store.col('attempts').forEach(function (A, id) {
      if (!A || !A.q || kindOf(id, A) === 'test') return;
      var mine = false;
      Object.keys(A.q).forEach(function (qid) {
        var Q = A.q[qid]; if (!Q || !Q.done || !Q.at || !(Q.sec > 0)) return;
        var d = dayOf(Q.at); if (!d || d < from || d > now) return;
        if (d === now) mine = true;
        used[id] = true;
        var D = by[d] || (by[d] = { d: d, qs: [], wait: 0, lost: 0 }), f = fairOf(P, id, qid);
        if (!f) {
          var x = rd[id] || {};
          if (x.lost || (x.read && keptFair(P)[id])) D.lost++; else D.wait++;   // the set's file cannot be read, or has no such question: left out of the day
          if (!x.read || !keptFair(P)[id]) need[id] = true;
          return;
        }
        D.qs.push({ s: id, q: qid, f: f / 60, t: Math.min(Q.sec, P.cap * f) / 60, raw: Q.sec / 60, ok: Q.first === true, at: String(Q.at) });
      });
      var s = A.summary || {};
      if (mine && !A.finishedAt && !(s.total > 0 && s.done >= s.total)) open[id] = true;   // a set he is in the middle of today
    });
    want(Object.keys(need));
    var list = Object.keys(by).sort().map(function (d) {
      var D = add(by[d], P);
      if (!D.wait) return (snap[d] = D);
      return snap[d] || D;                       // a set just started is still being read: the day stays as it was for that moment
    });
    return { P: P, now: now, open: open, all: list, ok: list.filter(function (D) { return D.judged; }), wait: list.some(function (D) { return D.wait; }) };
  }

  // ---------- drawing ----------
  function S(tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function r1(x) { return Math.round(x * 10) / 10; }
  function mins(x) { return Math.round(x) + ' min'; }
  function many(n, one, more) { return n + ' ' + (n === 1 ? one : more); }
  function short(d) { return H.parseISO(d).toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + H.fmt.date(d); }
  function pol(a, r) { a = a * Math.PI / 180; return [r1(160 + r * Math.sin(a)), r1(160 - r * Math.cos(a))]; }   // a: degrees from straight up
  function arc(a0, a1, cls) { var p = pol(a0, 130), q = pol(a1, 130); return S('path', { d: 'M' + p.join(' ') + ' A130 130 0 0 1 ' + q.join(' '), class: 'pc-arc ' + cls }); }
  var EDGE = 25;                                 // half the width of the dial's middle zone, in degrees
  function angle(D, P) {                         // the needle always stands inside the zone the words name
    var b = P.band, p = D.pct;
    if (D.is === 'usual') return p / b * (EDGE - 4);
    if (D.is === 'fast') return Math.min(80, EDGE + 5 + (p - b) * 0.65);
    return -Math.min(80, EDGE + 5 + (-p - b) * 1.3);
  }
  function twice(D) { return D.fair >= 2 * D.took; }
  function words(D) { return D.is === 'fast' ? (twice(D) ? 'At least twice as fast' : Math.min(99, D.pct) + '% faster') : D.is === 'slow' ? -D.pct + '% slower' : 'His usual pace'; }
  function dial(D, P) {
    var a = angle(D, P), tip = pol(a, 100), l = pol(a - 90, 8), r = pol(a + 90, 8);
    var svg = S('svg', { viewBox: '0 0 320 192', class: 'pc-dial', role: 'img', 'aria-label': 'Dial with three parts, slower, usual and faster. The needle points to ' + (D.is === 'fast' ? 'faster' : D.is === 'slow' ? 'slower' : 'usual') + '.' });
    svg.append(arc(-90, -EDGE - 1.4, 'slow' + (D.is === 'slow' ? ' on' : '')), arc(-EDGE + 1.4, EDGE - 1.4, 'usual' + (D.is === 'usual' ? ' on' : '')), arc(EDGE + 1.4, 90, 'fast' + (D.is === 'fast' ? ' on' : '')),
      S('path', { d: 'M' + l.join(' ') + ' L' + tip.join(' ') + ' L' + r.join(' ') + ' Z', class: 'pc-needle' }), S('circle', { cx: 160, cy: 160, r: 13, class: 'pc-needle' }), S('circle', { cx: 160, cy: 160, r: 4.5, class: 'pc-pin' }),
      S('text', { x: 30, y: 187, 'text-anchor': 'middle', class: D.is === 'slow' ? 'on' : '' }, 'Slower'), S('text', { x: 290, y: 187, 'text-anchor': 'middle', class: D.is === 'fast' ? 'on' : '' }, 'Faster'));
    if (Math.abs(a) > 14) svg.append(S('text', { x: 160, y: 66, 'text-anchor': 'middle' }, 'Usual'));   // the needle would cross the word
    return svg;
  }
  function dots(D) {
    var per = D.n <= 18 ? Math.max(15, D.n) : 15, step = 300 / (per - 1), rows = Math.ceil(D.n / per);
    if (D.n > 75) return el('div', { class: 'meter', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.round(D.first / D.n * 100) + '%' }));
    var svg = S('svg', { viewBox: '0 0 318 ' + (rows * 22 - 4), class: 'pc-dots', role: 'img', 'aria-label': D.first + ' of ' + D.n + ' right on the first try' });
    for (var i = 0; i < D.n; i++) svg.append(S('circle', { cx: r1(9 + (i % per) * step), cy: 9 + 22 * Math.floor(i / per), r: per > 15 ? 7 : 7.5, class: i < D.first ? 'on' : '' }));
    return svg;
  }
  function firstTry(D) { return el('div', { class: 'pc-first' }, el('div', { class: 'pc-line' }, el('span', { text: 'Right on the first try' }), el('b', { class: 'num', text: D.first + ' of ' + D.n })), dots(D)); }
  function chart(X, sel, pick) {
    var L = X.ok.slice(-SHOW), W = 326, w = W / L.length, box = el('div', { class: 'pc-chart' });
    function y(v) { return r1(Math.max(8, Math.min(112, 60 - 80 * Math.log2(v)))); }
    var hi = y(1 + X.P.band / 100), lo = y(1 - X.P.band / 100), at = function (i) { return r1(w * (i + 0.5)); };
    var svg = S('svg', { viewBox: '0 0 ' + W + ' 120', role: 'img', 'aria-label': 'His last math days: ' + L.map(function (D) { return short(D.d) + ', ' + words(D); }).join('; ') + '.' });
    svg.append(S('rect', { x: 0, y: hi, width: W, height: r1(lo - hi), rx: 8, class: 'pc-band' }));
    if (L.length > 1) svg.append(S('polyline', { points: L.map(function (D, i) { return at(i) + ',' + y(D.fair / D.took); }).join(' '), class: 'pc-path' }));
    L.forEach(function (D, i) { svg.append(S('circle', { cx: at(i), cy: y(D.fair / D.took), r: D.d === sel ? 10 : 6.5, class: 'pc-dot ' + D.is })); });
    box.append(svg, el('div', { class: 'pc-days', style: 'grid-template-columns:repeat(' + L.length + ',minmax(0,1fr))' }, L.map(function (D) {
      return el('button', { type: 'button', class: 'pc-day num', 'data-day': D.d, 'aria-pressed': D.d === sel ? 'true' : 'false', 'aria-label': short(D.d) + ', ' + words(D), text: String(Number(D.d.slice(8))), onclick: function () { pick(D.d); } });
    })));
    return box;
  }
  var skillOf = {};                              // set|question -> name, filled when the bricks are opened
  function names(list, done) {
    var ids = []; list.forEach(function (x) { if (!(x.s + '|' + x.q in skillOf) && ids.indexOf(x.s) < 0) ids.push(x.s); });
    if (!ids.length) return;
    ids.forEach(function (id) {
      list.forEach(function (x) { if (x.s === id) skillOf[x.s + '|' + x.q] = null; });
      H.math.content(id).then(function (L) {
        if (!L || !L.sections) return;
        L.sections.forEach(function (sec) { (sec.items || []).forEach(function (it, i) { if (it && it.id) skillOf[id + '|' + it.id] = String((L.skills || {})[it.skill] || '').replace(/\borganis/g, 'organiz') || null; }); }); done();
      }, function () { list.forEach(function (x) { if (x.s === id) delete skillOf[x.s + '|' + x.q]; }); });   // tried again the next time the bricks are drawn
    });
  }
  function brickClass(x, P) { var p = Math.round((x.f / x.t - 1) * 100); return p >= P.band ? 'fast' : p <= -P.band ? 'slow' : 'usual'; }   // the same limits as the day
  function wall(D, P) {
    var W = 318, h = 30, gap = 3, big = Math.max.apply(null, D.qs.map(function (x) { return x.f; })), sc = Math.min(17.6, (W - 1) / big), x = 0, y = 0, rows = [], c = { fast: 0, usual: 0, slow: 0 };
    D.qs.forEach(function (q) {
      var k = brickClass(q, P); c[k]++;
      var bw = Math.max(5, q.f * sc); if (x && x + bw > W) { x = 0; y += h + gap; }
      rows.push(S('rect', { x: r1(x), y: y, width: r1(Math.min(bw, W - x)), height: h, rx: r1(Math.min(5, bw / 2.5)), class: 'pc-brick ' + k })); x += bw + gap;
    });
    var svg = S('svg', { viewBox: '0 0 ' + W + ' ' + (y + h), class: 'pc-wall', role: 'img', 'aria-label': many(D.n, 'brick', 'bricks') + ', one for each question: ' + c.fast + ' faster, ' + c.usual + ' usual, ' + c.slow + ' slower' });
    rows.forEach(function (r) { svg.append(r); });
    return svg;
  }
  function wallBlock(D, now, P) {
    return el('div', { class: 'pc-wallday' }, el('div', { class: 'pc-line' }, el('b', { text: D.d === now ? 'Today so far' : short(D.d) }), el('b', { class: 'pc-say ' + D.is, text: D.is === 'usual' ? 'His usual' : words(D) })), wall(D, P),
      el('p', { class: 'small muted', text: many(D.n, 'question', 'questions') + ', fair time ' + mins(D.fair) + ', he took ' + Math.round(D.took) }));
  }
  function key(c, t) { return el('span', { class: 'pc-key' }, el('i', { class: c }), t); }
  function bricks(X, D) {
    var i = X.ok.indexOf(D), before = i > 0 ? X.ok[i - 1] : null, box = el('div', { class: 'pc-bricks' }, el('h3', { text: 'Every brick is a question. A longer brick is a bigger question.' }), wallBlock(D, X.now, X.P), before ? wallBlock(before, X.now, X.P) : null,
      el('div', { class: 'pc-keys small' }, key('fast', 'faster'), key('usual', 'usual'), key('slow', 'slower')));
    var over = D.qs.filter(function (x) { return x.t - x.f >= 1 && brickClass(x, X.P) === 'slow'; }).sort(function (a, b) { return (b.t - b.f) - (a.t - a.f); }).slice(0, 3);
    if (over.length) {
      names(over, repaint);
      box.append(el('div', { class: 'pc-over' }, el('h3', { text: 'What slowed him down' }), over.map(function (x) {
        return el('div', { class: 'pc-line' }, el('span', { text: skillOf[x.s + '|' + x.q] || 'One question' }), el('b', { class: 'num', text: (r1(x.t - x.f)).toFixed(1) + ' min over' }));
      })));
    }
    return box;
  }

  // ---------- the adults' card ----------
  var picked = null, openWall = false;           // the day he or she tapped; kept while the page is open
  function redraw(view, sel) {                   // the pace cards alone are drawn again: anything being typed elsewhere on the page stays
    var old = document.getElementById('pace-' + view), a = document.activeElement, card = adultCard(view), pre = document.getElementById('paceRacePreview'), root = document.documentElement;
    var spot = sel || (old && a && old.contains(a) ? (a.dataset.day ? '[data-day="' + a.dataset.day + '"]' : a.dataset.wall ? '[data-wall]' : null) : null);
    if (!old || !card) { H.refresh(); return; }
    var was = spot && old.querySelector(spot), top = was ? was.getBoundingClientRect().top : 0;
    root.style.overflowAnchor = 'none'; old.replaceWith(card);
    if (pre) { var race = raceCard(true); if (race) pre.replaceWith(race); }
    var r = spot ? card.querySelector(spot) : null;
    if (r) { r.focus({ preventScroll: true }); if (was) window.scrollBy(0, r.getBoundingClientRect().top - top); }   // what was tapped stays under the finger
    (window.requestAnimationFrame || setTimeout)(function () { root.style.overflowAnchor = ''; });
  }
  function adultCard(view) {
    if (!isAdult()) return null;
    var X = days(); if (!X || !X.all.length) return null;
    var last = X.all[X.all.length - 1], D = X.ok.filter(function (x) { return x.d === picked; })[0] || X.ok[X.ok.length - 1], card = el('div', { class: 'card pc-card', id: 'pace-' + view });
    var isNow = D && D.d === X.now;
    card.append(el('h2', {}, 'Math pace', D ? el('span', { class: 'foldsub', text: isNow ? 'Today so far' : short(D.d) }) : null));
    if (!D) { card.append(el('p', { class: 'small muted', text: X.wait ? 'Working out his pace.' : 'Too few questions to judge yet.' })); return card; }
    var hour = el('div', { class: 'pc-top' }, dial(D, X.P), el('div', { class: 'pc-big ' + D.is, text: words(D) }), el('p', { class: 'pc-sub', text: (D.is === 'usual' ? '' : D.is === 'fast' && twice(D) ? 'as his usual, ' : 'than his usual, ') + 'for the questions he got' }));
    var side = el('div', { class: 'pc-side' },
      el('div', { class: 'pc-tiles' }, el('div', { class: 'pc-tile' }, el('span', { text: 'Fair time' }), el('b', { class: 'num', text: mins(D.fair) })), el('div', { class: 'pc-tile ' + D.is }, el('span', { text: 'He took' }), el('b', { class: 'num', text: mins(D.took) }))),
      D.hasty ? el('p', { class: 'pc-note', text: 'Fast, with ' + many(D.n - D.first, 'miss', 'misses') + ' in ' + D.n + '. Check that he is not rushing.' })
        : D.first * 2 < D.n ? el('p', { class: 'pc-note', text: 'Fewer than half were right on the first try, so look at the misses before the pace.' }) : null,
      firstTry(D),
      el('div', { class: 'pc-hist' }, el('div', { class: 'pc-line' }, el('span', { text: X.ok.length > 1 ? 'His last ' + Math.min(SHOW, X.ok.length) + ' math days. Tap one.' : 'His math days' }), el('span', { class: 'pc-key small' }, el('i', { class: 'band' }), 'his usual')),
        chart(X, D.d, function (d) { picked = d === X.ok[X.ok.length - 1].d ? null : d; redraw(view, '[data-day="' + d + '"]'); })));
    card.append(el('div', { class: 'pc-cols' }, hour, side));
    if (last !== D && !picked) card.append(el('p', { class: 'small muted', id: 'pace-few-' + view, text: (last.d === X.now ? 'Today so far: ' : short(last.d) + ': ') + (last.wait ? 'working it out.' : many(last.n + last.lost, 'question', 'questions') + ', too little to judge' + (last.d === X.now ? ' yet.' : '.')) }));
    if (D.raw - D.took >= 3) card.append(el('p', { class: 'small muted', text: 'He spent ' + mins(D.raw) + ' in all. A very long stop on one question is counted only in part.' }));
    if (D.lost) card.append(el('p', { class: 'small muted', text: many(D.lost, 'question is', 'questions are') + ' left out: the set ' + (D.lost === 1 ? 'it' : 'they') + ' came from could not be read.' }));
    card.append(el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', 'data-wall': '1', 'aria-expanded': openWall ? 'true' : 'false', text: openWall ? 'Hide the questions' : 'See the questions behind it', onclick: function () { openWall = !openWall; redraw(view, '[data-wall]'); } })));
    if (openWall) card.append(bricks(X, D));
    return card;
  }

  // ---------- his race ----------
  function car(x, y, ghost) {
    var g = S('g', { transform: 'translate(' + r1(x) + ' ' + y + ')', class: ghost ? 'pc-ghost' : 'pc-car' });
    g.append(S('path', { d: 'M2 26 Q0 16 8 15 L16 14 Q21 3.5 27 3 L34 3 Q38 3.5 44 14 L54 16.5 Q59 18 58 26 Z', class: 'body' }));
    if (!ghost) g.append(S('path', { d: 'M22 6.5 L33 6.5 L39 15 L20 15 Z', class: 'glass' }), S('rect', { x: 2, y: 17.5, width: 54, height: 3, class: 'stripe' }));
    g.append(S('circle', { cx: 15, cy: 27, r: 6.5, class: 'wheel' }), S('circle', { cx: 45, cy: 27, r: 6.5, class: 'wheel' }));
    return g;
  }
  function track(you, usual, label) {            // each car's share of the road when the first one crosses the line
    var W = 318, Ht = 196, x0 = 8, x1 = 222, xy = x0 + (x1 - x0) * you, xg = x0 + (x1 - x0) * usual, yy;
    var svg = S('svg', { viewBox: '0 0 ' + W + ' ' + Ht, class: 'pc-track', role: 'img', 'aria-label': label });
    svg.append(S('rect', { x: 0, y: 0, width: W, height: Ht, rx: 16, class: 'road' }));
    for (yy = 0; yy < Ht; yy += 14) { svg.append(S('rect', { x: 288, y: yy, width: 8, height: Math.min(7, Ht - yy), class: 'flag' })); if (yy + 7 < Ht) svg.append(S('rect', { x: 296, y: yy + 7, width: 8, height: Math.min(7, Ht - yy - 7), class: 'flag' })); }
    svg.append(S('line', { x1: 14, y1: 98, x2: 280, y2: 98, class: 'mid' }), S('text', { x: 16, y: 28, class: 'me' }, 'You'), S('text', { x: 16, y: 126, class: 'him' }, 'Your usual self'));
    [[34, 0.9], [22, 0.6], [28, 0.75]].forEach(function (l, i) { if (xy - l[0] - 6 > 8) svg.append(S('line', { x1: r1(xy - l[0] - 6), y1: 56 + i * 9, x2: r1(xy - 6), y2: 56 + i * 9, class: 'wind', opacity: l[1] })); });
    svg.append(car(xy, 46, false), car(xg, 146, true));
    return svg;
  }
  function raceWords(D) {
    var gap = Math.round(D.fair) - Math.round(D.took), ahead = many(Math.abs(gap), 'minute', 'minutes'), good = D.first >= 0.85 * D.n, again = 'Next race: read the question once more before you tap Check.';
    if (D.first * 2 < D.n && gap >= 0) return { t: 'No win this time', c: '', off: true, s: (gap ? 'You were ' + ahead + ' ahead' : 'You were level') + ', but ' + (D.first ? 'only ' + D.first : 'none') + ' of ' + D.n + (D.first === 1 ? ' was' : ' were') + ' right the first time. To win, get at least half right.', note: again };   // guessing never wins
    if (D.is === 'fast') return D.hasty ? { t: 'First over the line!', c: 'fast', s: ahead + ' ahead, with ' + many(D.n - D.first, 'miss', 'misses') + ' in ' + D.n + '.', note: again }
      : { t: 'You won by ' + ahead + '!', c: 'fast', s: 'You finished ' + many(D.n, 'question', 'questions') + '.' };
    if (D.is === 'slow') return { t: 'Your usual self was first', c: '', s: good ? 'You took your time and got ' + D.first + ' of ' + D.n + ' right the first time. New race next time.' : 'That is OK, some days take longer. New race next time.' };
    if (gap === 0) return { t: 'A tie!', c: '', tie: true, s: 'You and your usual self crossed the line together.' };
    return { t: Math.abs(D.pct) <= 8 ? 'Neck and neck!' : 'A close race!', c: '', s: gap > 0 ? 'You finished ' + ahead + ' ahead of your usual self.' : 'Your usual self was ' + ahead + ' ahead.' };
  }
  // His last math day. Today counts only the sets he has finished, so the race never moves while he works in a set: it is
  // something to look at after the work, never a clock beside it. The next day it counts everything he did. Nothing older
  // than a week.
  function raceDay(X) {
    var D = X.all[X.all.length - 1];
    if (!D || D.d < H.addDays(X.now, -7)) return null;
    if (D.d === X.now && Object.keys(X.open).length) {
      D = add({ d: D.d, qs: D.qs.filter(function (x) { return !X.open[x.s]; }), wait: D.wait, lost: D.lost }, X.P); D.part = true;
    }
    return D.judged ? D : null;
  }
  function raceCard(preview) {
    if (!preview && role() !== 'student') return null;
    var X = days(); if (!X) return null;
    var D = raceDay(X);
    if (!D) return preview ? el('div', { class: 'card pc-race preview', id: 'paceRacePreview' }, el('h2', { text: 'Race your usual self' }), el('p', { class: 'small muted', text: Object.keys(X.open).length ? 'His race shows when he finishes the set he is in.' : 'Nothing to race yet: he needs a day with enough questions.' })) : null;
    var w = raceWords(D), most = Math.max(D.fair, D.took), you = w.tie || D.fair >= D.took ? 1 : D.fair / most, usual = w.tie || D.took >= D.fair ? 1 : D.took / most;
    return el('div', { class: 'card pc-race' + (preview ? ' preview' : ''), id: preview ? 'paceRacePreview' : 'paceRace', 'data-day': D.d === X.now ? 'today' : D.d },
      el('h2', {}, 'Race your usual self', el('span', { class: 'foldsub', text: D.d === X.now ? 'Today' : short(D.d) })),
      el('div', { class: 'pc-cols' }, w.off ? null : track(you, usual, 'Two cars on a track. ' + w.t + ' ' + w.s),
        el('div', { class: 'pc-side' }, el('div', {}, el('div', { class: 'pc-rbig ' + w.c, text: w.t }), el('p', { class: 'pc-sub', text: w.s })),
          el('div', { class: 'pc-tiles' }, el('div', { class: 'pc-tile me' }, el('span', { text: 'You' }), el('b', { class: 'num', text: mins(D.took) })), el('div', { class: 'pc-tile' }, el('span', { text: 'Your usual self' }), el('b', { class: 'num', text: mins(D.fair) }))),
          firstTry(D), w.note ? el('p', { class: 'pc-note', text: w.note }) : null, D.part ? el('p', { class: 'small muted', text: 'This counts the sets you finished today.' }) : null)));
  }

  // ---------- look ----------
  var dark = '--pc-fast:#4CC38A;--pc-fast-soft:#1D4A34;--pc-usual:#8FA3AF;--pc-usual-soft:#3A4756;--pc-slow:#E3AE52;--pc-slow-soft:#4A3A18;--pc-band:#2B3645';
  var css = [
    ':root{--pc-fast:#1F8A57;--pc-fast-soft:#CFE9DB;--pc-usual:#6F8794;--pc-usual-soft:#D3DFE5;--pc-slow:#C27C0E;--pc-slow-soft:#F4DFB4;--pc-band:#DFE8EC}',
    '@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){' + dark + '}}', ':root[data-theme="dark"]{' + dark + '}',
    '.pc-card h2,.pc-race h2{display:flex;align-items:baseline;justify-content:space-between;gap:10px}.pc-card .foldsub,.pc-race .foldsub{color:var(--ink-2);font-family:var(--f-ui);font-size:.95rem;font-weight:400}',
    '.pc-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:18px 28px;align-items:center}',
    '.pc-top{display:flex;flex-direction:column;align-items:center;text-align:center}.pc-side{display:flex;flex-direction:column;gap:16px;min-width:0}',
    '.pc-dial{width:100%;max-width:330px;height:auto;display:block}.pc-dial text{font-family:var(--f-read);font-size:13px;font-weight:500;fill:var(--ink-2)}.pc-dial text.on{font-weight:600;fill:var(--ink)}',
    '.pc-arc{fill:none;stroke-width:30}.pc-arc.fast{stroke:var(--pc-fast-soft)}.pc-arc.usual{stroke:var(--pc-usual-soft)}.pc-arc.slow{stroke:var(--pc-slow-soft)}',
    '.pc-arc.fast.on{stroke:var(--pc-fast)}.pc-arc.usual.on{stroke:var(--pc-usual)}.pc-arc.slow.on{stroke:var(--pc-slow)}.pc-needle{fill:var(--ink)}.pc-pin{fill:var(--card)}',
    '.pc-big{font-family:var(--f-read);font-size:2.1rem;font-weight:600;letter-spacing:-.02em;line-height:1.15}.pc-big.fast,.pc-rbig.fast,.pc-say.fast{color:var(--good)}.pc-big.slow,.pc-say.slow{color:var(--warn)}.pc-say.usual{color:var(--ink-2)}',
    '.pc-sub{color:var(--ink-2);line-height:1.4}.pc-rbig{font-family:var(--f-read);font-size:1.65rem;font-weight:600;letter-spacing:-.02em;line-height:1.18;text-wrap:balance}',
    '.pc-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.pc-tile{background:var(--shade);border-radius:14px;padding:11px 14px;display:flex;flex-direction:column}.pc-tile span{font-size:.88rem;color:var(--ink-2)}.pc-tile b{font-family:var(--f-read);font-size:1.35rem;font-weight:600;line-height:1.3}',
    '.pc-tile.fast{background:var(--good-soft)}.pc-tile.slow{background:var(--warn-soft)}.pc-tile.me{background:var(--c-today-soft)}',
    '.pc-line{display:flex;justify-content:space-between;align-items:baseline;gap:6px 12px}.pc-line b{white-space:nowrap;flex:none}.pc-first,.pc-hist,.pc-wallday,.pc-over{display:flex;flex-direction:column;gap:8px}',
    '.pc-dots{width:100%;max-width:360px;height:auto;display:block}.pc-dots circle{fill:var(--card);stroke:var(--muted);stroke-width:2}.pc-dots circle.on{fill:var(--pc-fast);stroke:var(--pc-fast)}',
    '.pc-chart svg{display:block;width:100%;height:auto}.pc-band{fill:var(--pc-band)}.pc-path{fill:none;stroke:var(--pc-usual);stroke-width:2.5;stroke-linejoin:round;opacity:.65}.pc-dot{stroke:var(--card);stroke-width:2.5}.pc-dot.fast{fill:var(--pc-fast)}.pc-dot.usual{fill:var(--pc-usual)}.pc-dot.slow{fill:var(--pc-slow)}',
    '.pc-days{display:grid}.pc-day{font:inherit;font-size:.9rem;color:var(--ink-2);background:none;border:0;border-radius:10px;min-height:44px;padding:0;cursor:pointer}.pc-day[aria-pressed="true"]{background:var(--accent-soft);color:var(--ink);font-weight:700}',
    '.pc-note{background:var(--warn-soft);border-radius:14px;padding:11px 14px;line-height:1.4}',
    '.pc-bricks{display:flex;flex-direction:column;gap:18px;border-top:1px solid var(--rule);padding-top:16px}.pc-wall{width:100%;max-width:520px;height:auto;display:block}.pc-brick.fast,.pc-key i.fast{fill:var(--pc-fast);background:var(--pc-fast)}.pc-brick.usual{fill:var(--pc-usual);opacity:.55}.pc-key i.usual{background:var(--pc-usual);opacity:.55}.pc-brick.slow,.pc-key i.slow{fill:var(--pc-slow);background:var(--pc-slow)}',
    '.pc-keys{display:flex;flex-wrap:wrap;gap:6px 16px}.pc-key{display:inline-flex;align-items:center;gap:6px;color:var(--ink-2);white-space:nowrap}.pc-key i{width:14px;height:14px;border-radius:4px}.pc-key i.band{width:22px;height:12px;background:var(--pc-band)}',
    '.pc-over{border-top:1px solid var(--rule);padding-top:14px}',
    '.pc-track{width:100%;max-width:440px;height:auto;display:block;margin:0 auto}.pc-track .road{fill:#22323E}.pc-track .flag{fill:#fff}.pc-track .mid{stroke:#5C7180;stroke-width:3;stroke-dasharray:14 12}.pc-track text{font-family:var(--f-read);font-size:14px;font-weight:500;fill:#C9D6DD}.pc-track text.me{font-weight:600;fill:#fff}',
    '.pc-car .body{fill:#EB6834}.pc-car .glass{fill:#CFE8F5}.pc-car .stripe{fill:#fff;opacity:.85}.pc-car .wheel{fill:#13212B;stroke:#E8EEF1;stroke-width:3}.pc-track .wind{stroke:#F6B08F;stroke-width:3;stroke-linecap:round}',
    '.pc-ghost .body{fill:none;stroke:#C9D6DD;stroke-width:2.5;stroke-dasharray:5 4}.pc-ghost .wheel{fill:none;stroke:#C9D6DD;stroke-width:2.5}',
    '.pc-race.preview{border:2px dashed var(--rule)}'
  ].join('\n');
  document.head.appendChild(el('style', { id: 'paceStyle', text: css }));

  H.pace = { std: std, fairSec: fairSec, days: days, card: adultCard, race: raceCard, raceDay: raceDay, dayOf: dayOf, words: words };
})();
