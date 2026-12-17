
/* Reading trainer inside the hub: timed read (a parent scores), Maze (self-scored), reading progress.
   Views: 'reading' (tab) and 'activity' (focus view that runs one timed read or one Maze).
   Today task providers: 'fluency' and 'maze'. Two queues, no calendar: a missed day pushes the queue. */
(function () {
  'use strict';
  var Hub = window.Hub, $ = Hub.$, $$ = Hub.$$, el = Hub.el;
  var fmt1 = Hub.fmt.n1, mmss = Hub.fmt.mmss, fmtDate = Hub.fmt.date;
  var DAY = 864e5, TOPS = ['today', 'math', 'reading', 'writing', 'science', 'progress', 'parent'];

  // DIBELS 8 cut scores (lower bounds): [Above, At, Below]; anything lower is Well Below.
  var CUTS = {
    orf: { BOY: [131, 87, 62], MOY: [159, 121, 98], EOY: [159, 125, 99] },
    acc: { BOY: [96, 91], MOY: [96, 91], EOY: [96, 91] },
    maze: { BOY: [21, 14.5, 11], MOY: [23.5, 16.5, 13], EOY: [28, 17, 14] },
    comp: { BOY: [368, 331, 310], MOY: [431, 399, 380], EOY: [461, 442, 421] }
  };
  var BANDNAME = { above: 'Above Benchmark', at: 'At Benchmark', below: 'Below Benchmark', well: 'Well Below Benchmark' };
  var WINNAME = { BOY: 'Beginning', MOY: 'Middle', EOY: 'End' };
  var DEFAULTS = { checkDate: '2026-12-01', checkWindow: 'MOY', goals: { orf: 159, acc: 96, maze: 23.5, comp: 431 }, june: { orf: 159, maze: 28 }, practicePerPassage: 2 };
  var MODENAME = { cold: 'Cold read', practice: 'Practice read', hot: 'Hot read' };
  var MODEHELP = {
    cold: 'First time he sees the passage. One minute, scored. Tap any word he misses as he reads. When time is up, tap the last word he read.',
    practice: 'Practice on the same passage. He reads the whole thing aloud while the clock records how long it took. Tap any word he stalls on.',
    hot: 'After the practice reads. One minute, scored, the same way as the cold read.'
  };

  // ---------- small helpers ----------
  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function last(a) { return a.length ? a[a.length - 1] : undefined; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function plain(w) { return String(w).replace(/[^A-Za-z'\-]/g, ''); }
  function monthShort(isoDate) { return Hub.parseISO(isoDate).toLocaleDateString('en-US', { month: 'short' }); }
  function stat(lab, val, sub, none) {
    return el('div', { class: 'stat' }, el('span', { class: 'label', text: lab }), el('span', { class: none ? 'v none' : 'v', text: val }), sub ? el('span', { class: 'small muted', text: sub }) : null);
  }
  function raf(fn) { return (window.requestAnimationFrame || function (f) { return setTimeout(f, 50); })(fn); }
  function caf(id) { (window.cancelAnimationFrame || clearTimeout)(id); }
  function band(cuts, measure, win, v) {
    var c = (cuts[measure] || {})[win] || cuts[measure].MOY;
    if (v >= c[0]) return 'above'; if (v >= c[1]) return 'at';
    if (c[2] != null && v >= c[2]) return 'below';
    return c[2] == null ? 'below' : 'well';
  }
  function chip(b) { return el('span', { class: 'chip ' + b, text: BANDNAME[b] }); }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function perm3(seed) { return [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]][seed % 6]; }
  function mazeItems(p) {
    var items = [], re = /\[\[([^\]]+)\]\]/g, m;
    while ((m = re.exec(p.text))) { var opts = m[1].split('|').map(function (s) { return s.trim(); }); items.push({ answer: opts[0], opts: opts }); }
    return items;
  }
  function paragraphs(p) { return String(p.text || '').split(/\n\n+/).map(function (x) { return x.trim(); }).filter(Boolean); }

  // ---------- state derived from the store (cached until the store changes) ----------
  var cache = null, loaded = false, dirty = true;
  ['reading', 'scores', 'config', 'passages'].forEach(function (n) { Hub.store.on(n, function () { cache = null; dirty = true; }); });
  function cfg() {
    var d = Hub.store.col('config').get('reading') || {}, c = Hub.clone(DEFAULTS);
    if (d.checkDate) c.checkDate = String(d.checkDate).slice(0, 10);
    if (d.checkWindow) c.checkWindow = d.checkWindow;
    if (d.goals) Hub.merge(c.goals, Hub.clone(d.goals));
    if (d.june) Hub.merge(c.june, Hub.clone(d.june));
    c.cuts = Hub.clone(CUTS); if (d.cuts) Hub.merge(c.cuts, Hub.clone(d.cuts));
    var n = Number(d.practicePerPassage);
    c.practicePerPassage = (d.practicePerPassage != null && isFinite(n)) ? Math.max(0, Math.min(6, Math.round(n))) : DEFAULTS.practicePerPassage;
    return c;
  }
  function bank(kind) {
    var built = ((window.HUB_PASSAGES || {})[kind] || []).slice(), seen = {}, extra = [];
    built.forEach(function (p) { seen[p.id] = 1; });
    Hub.store.col('passages').forEach(function (d, id) {
      var pid = d.id || id;
      if ((d.kind || String(pid).charAt(0)) === kind && !seen[pid] && d.text) extra.push({ id: pid, title: d.title || pid, genre: d.genre || '', text: d.text, first: !!d.first });
    });
    extra.sort(function (a, b) { return String(a.id).localeCompare(String(b.id), undefined, { numeric: true }); });
    // passages marked first (the longer, harder Maze passages) run before the built-in bank
    return extra.filter(function (p) { return p.first; }).concat(built, extra.filter(function (p) { return !p.first; }));
  }
  function S() {
    if (cache) return cache;
    var ss = [], sc = [];
    Hub.store.col('reading').forEach(function (d, id) { ss.push(Object.assign({ id: id }, d)); });
    ss.sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); });
    Hub.store.col('scores').forEach(function (d, id) { if (d && d.date) sc.push(Object.assign({ id: id }, d)); });
    sc.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    var reads = ss.filter(function (s) { return s.kind === 'read'; });
    cache = {
      cfg: cfg(), sessions: ss.filter(function (s) { return s.kind === 'read' || s.kind === 'maze'; }), scores: sc, F: bank('F'), M: bank('M'), reads: reads,
      cold: reads.filter(function (s) { return s.mode === 'cold'; }),
      hot: reads.filter(function (s) { return s.mode === 'hot'; }),
      mazeAll: ss.filter(function (s) { return s.kind === 'maze'; }),
      maze: ss.filter(function (s) { return s.kind === 'maze' && !s.repeat; })
    };
    return cache;
  }
  function passage(id) {
    var st = S(), all = st.F.concat(st.M);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  // The goal the page points at. Once the check-window score is entered, goals roll to June.
  function target(st) {
    var c = st.cfg;
    var checked = st.scores.some(function (s) { return s.window === c.checkWindow && String(s.date) >= Hub.addDays(c.checkDate, -21); });
    if (checked && c.checkWindow !== 'EOY') return { label: 'June', window: 'EOY', date: null, rolled: true, goals: { orf: c.june.orf, acc: c.goals.acc, maze: c.june.maze, comp: c.cuts.comp.EOY[0] } };
    return { label: fmtDate(c.checkDate), window: c.checkWindow, date: c.checkDate, rolled: false, goals: c.goals };
  }

  // ---------- queues ----------
  function readQueue(st) {
    var tgt = st.cfg.practicePerPassage;
    for (var i = 0; i < st.F.length; i++) {
      var pid = st.F[i].id, ss = st.reads.filter(function (s) { return s.passageId === pid; });
      if (ss.some(function (s) { return s.mode === 'hot'; })) continue;
      var cold = null, prac = 0;
      ss.forEach(function (s) { if (s.mode === 'cold' && !cold) cold = s; if (s.mode === 'practice') prac++; });
      return { passage: st.F[i], index: i, total: st.F.length, mode: !cold ? 'cold' : (prac < tgt ? 'practice' : 'hot'), cold: cold, practices: prac, target: tgt };
    }
    return null;
  }
  function mazeQueue(st) {
    for (var i = 0; i < st.M.length; i++) {
      var pid = st.M[i].id;
      if (!st.maze.some(function (s) { return s.passageId === pid; })) return { passage: st.M[i], index: i, total: st.M.length };
    }
    return null;
  }
  function stepName(q) { return q.mode === 'practice' ? 'practice read ' + (q.practices + 1) + ' of ' + q.target : q.mode === 'cold' ? 'cold read' : 'hot read'; }
  function stepText(q) {
    if (q.mode === 'cold') return '1 minute, scored. The first time he sees this passage, so this number shows real growth.';
    if (q.mode === 'practice') return 'The whole passage aloud with the clock running. Afterward, read each stalled sentence to him and have him read it back.';
    return '1 minute, scored. Compare it with the cold read' + (q.cold ? ' (' + q.cold.wcpm + ' words correct per minute).' : '.');
  }
  function readLine(s) {
    if (s.mode === 'practice') return 'Practice read: whole passage in ' + mmss(s.seconds || 0) + ', ' + s.accuracy + '%';
    return (MODENAME[s.mode] || 'Read') + ': ' + s.wcpm + ' words correct per minute, ' + s.accuracy + '%';
  }
  function mazeLine(s) {
    return 'Maze ' + fmt1(s.score) + ': ' + s.correct + ' right, ' + ((s.incorrect || 0) + (s.skipped || 0)) + ' wrong' + (s.repeat ? ' (repeat run)' : '');
  }
  function fromView() { var v = Hub.views.current; return TOPS.indexOf(v) >= 0 ? v : 'reading'; }
  function openRead(pid, mode, from) { Hub.go('activity', { kind: 'read', passageId: pid, mode: mode, from: from || fromView() }); }
  function openMaze(pid, from) { Hub.go('activity', { kind: 'maze', passageId: pid, from: from || fromView() }); }

  // ---------- Today task providers ----------
  function onDate(list, date) { return list.filter(function (s) { return s.date === date; }); }
  function fluencyStatus(task, date) {
    var st = S(), label = (task && task.label) || 'Read aloud', done = onDate(st.reads, date);
    if (done.length) { var l = last(done); return { state: 'done', title: label + ': ' + l.title, line: readLine(l) }; }
    if (date !== Hub.today()) return { state: 'todo', title: label, line: '' };
    var q = readQueue(st);
    if (!q) return { state: 'none', title: label, line: 'No new passage waiting. More arrive with the next build.' };
    return {
      state: 'todo', title: label + ': ' + q.passage.title, line: cap(stepName(q)) + '. A parent scores it (about 3 minutes).',
      action: { label: 'Start', run: function () { openRead(q.passage.id, q.mode); } }
    };
  }
  function mazeStatus(task, date) {
    var st = S(), label = (task && task.label) || 'Maze', done = onDate(st.mazeAll, date);
    if (done.length) { var l = last(done); return { state: 'done', title: label + ': ' + l.title, line: mazeLine(l) }; }
    if (date !== Hub.today()) return { state: 'todo', title: label, line: '' };
    var q = mazeQueue(st);
    if (!q) return { state: 'none', title: label, line: 'No new passage waiting. More arrive with the next build.' };
    return {
      state: 'todo', title: label + ': ' + q.passage.title, line: 'He does this alone (3 minutes). Then go over the wrong picks together.',
      action: { label: 'Start', run: function () { openMaze(q.passage.id); } }
    };
  }
  Hub.tasks.register('fluency', { status: fluencyStatus });
  Hub.tasks.register('maze', { status: mazeStatus });

  // ---------- coaching notes ----------
  function coaching(st, t) {
    var out = [], g = t.goals, last3 = st.maze.slice(-3);
    if (last3.length) {
      var wrongAvg = last3.reduce(function (a, s) { return a + (s.incorrect || 0) + (s.skipped || 0); }, 0) / last3.length;
      var med = median(last3.map(function (s) { return s.score; }));
      if (wrongAvg >= 2) out.push({ tone: 'warn', title: 'Maze: wrong picks are costing points', body: 'He averages ' + fmt1(wrongAvg) + ' wrong or skipped boxes per probe, and each one takes off half a point. Before he picks, he reads to the end of the sentence. Go over every wrong pick after each probe.' });
      else if (med < g.maze) out.push({ tone: 'warn', title: 'Maze: accurate, needs more boxes', body: 'Few wrong picks, so the gap is pace (median ' + fmt1(med) + ', ' + t.label + ' goal ' + fmt1(g.maze) + '). One steady pass, no rereading whole paragraphs. The read-aloud practice builds the speed.' });
      else out.push({ tone: 'good', title: 'Maze: at the ' + t.label + ' goal', body: 'Median of the last ' + last3.length + ' probe' + (last3.length > 1 ? 's' : '') + ' is ' + fmt1(med) + '. Keep the routine' + (t.rolled ? '.' : '; the June goal is ' + fmt1(st.cfg.june.maze) + '.') });
    } else out.push({ tone: 'info', title: 'Maze: no probes yet', body: 'The first probe gives his starting point for this plan.' });
    if (st.cold.length) {
      var lc = last(st.cold);
      if (lc.accuracy < 97) out.push({ tone: 'warn', title: 'Timed read: accuracy dipped', body: 'The last cold read was ' + lc.accuracy + '% accurate. He is rushing. Go over the missed words, then have him reread those sentences.' });
      if (st.cold.length >= 3) {
        var l3 = st.cold.slice(-3).map(function (s) { return s.wcpm; });
        if (l3[2] <= l3[0]) out.push({ tone: 'warn', title: 'Timed read: no gain over three cold reads', body: 'Add a third practice read to each passage (the setting is under Pick a different passage), and spend more time rereading the sentences where he stalled.' });
      }
      var gap = g.orf - lc.wcpm;
      out.push(gap > 0 ? { tone: 'info', title: 'Timed read: ' + gap + ' words per minute to the ' + t.label + ' goal', body: 'Last cold read: ' + lc.wcpm + '. Cold reads are the honest number; hot reads after practice run higher.' }
        : { tone: 'good', title: 'Timed read: at the ' + t.label + ' goal on a cold read', body: 'Last cold read: ' + lc.wcpm + '. Goal: ' + g.orf + '.' });
    } else out.push({ tone: 'info', title: 'Timed read: no cold read yet', body: 'The first cold read sets his starting point for this plan.' });
    return out;
  }

  // ---------- charts ----------
  var NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, css) {
    var e = document.createElementNS(NS, tag), k;
    for (k in attrs) e.setAttribute(k, attrs[k]);
    for (k in (css || {})) e.style.setProperty(k, css[k]);
    return e;
  }
  function chart(box, o) {
    box.replaceChildren();
    var W = Math.max(300, box.clientWidth || 640), H = 230, L = 40, Rm = 92, T = 12, B = 30;
    var x0 = +Hub.parseISO(o.x0), x1 = +Hub.parseISO(o.x1);
    function X(d) { return L + (+Hub.parseISO(d) - x0) / (x1 - x0) * (W - L - Rm); }
    function Y(v) { return T + (1 - (v - o.yMin) / (o.yMax - o.yMin)) * (H - T - B); }
    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': o.title });
    for (var v = o.yMin; v <= o.yMax + 1e-9; v += o.yStep) {
      svg.append(sv('line', { x1: L, x2: W - Rm, y1: Y(v), y2: Y(v), 'stroke-width': 1 }, { stroke: 'var(--rule)' }));
      var yt = sv('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end', 'font-size': 11 }, { fill: 'var(--muted)' }); yt.textContent = String(v); svg.append(yt);
    }
    // month ticks: the 1st always, the 15th when there is room
    var ticks = [], d0 = new Date(x0), m = new Date(d0.getFullYear(), d0.getMonth(), 1);
    while (+m <= x1) {
      [1, 15].forEach(function (day) { var t = new Date(m.getFullYear(), m.getMonth(), day); if (+t >= x0 && +t <= x1) ticks.push(t); });
      m = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    var minGap = 56, lastX = -1e9;
    ticks.filter(function (t) { return t.getDate() === 1 || W >= 520; }).forEach(function (t) {
      var xx = X(Hub.iso(t)); if (xx - lastX < minGap) return; lastX = xx;
      var tt = sv('text', { x: xx, y: H - 8, 'text-anchor': 'middle', 'font-size': 11 }, { fill: 'var(--muted)' });
      tt.textContent = t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); svg.append(tt);
    });
    if (o.vline && +Hub.parseISO(o.vline) >= x0 && +Hub.parseISO(o.vline) <= x1) {
      var tx = X(o.vline); svg.append(sv('line', { x1: tx, x2: tx, y1: T, y2: H - B, 'stroke-width': 1, 'stroke-dasharray': '2 3' }, { stroke: 'var(--muted)' }));
    }
    o.refs.forEach(function (r) {
      var yy = Y(r.v);
      svg.append(sv('line', { x1: L, x2: W - Rm, y1: yy, y2: yy, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, { stroke: 'var(--muted)' }));
      var rt = sv('text', { x: W - Rm + 6, y: yy + 4, 'font-size': 11 }, { fill: 'var(--ink-2)' }); rt.textContent = r.label; svg.append(rt);
    });
    var tip = el('div', { class: 'tip', hidden: true }), practice = 0;
    o.series.forEach(function (se) {
      var pts = se.points.slice().sort(function (a, b) { return a.date.localeCompare(b.date) || String(a.t || '').localeCompare(String(b.t || '')); });
      if (se.shape !== 'diamond') practice += pts.length;
      if (se.line && pts.length > 1) svg.append(sv('polyline', { points: pts.map(function (p) { return X(p.date) + ',' + Y(p.v); }).join(' '), fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round' }, { stroke: 'var(' + se.color + ')' }));
      pts.forEach(function (p) {
        var cx = X(p.date), cy = Y(Math.min(Math.max(p.v, o.yMin), o.yMax));
        if (se.shape === 'diamond') svg.append(sv('rect', { x: cx - 5, y: cy - 5, width: 10, height: 10, transform: 'rotate(45 ' + cx + ' ' + cy + ')', 'stroke-width': 2 }, { fill: 'var(--card)', stroke: 'var(--ink)' }));
        else svg.append(sv('circle', { cx: cx, cy: cy, r: 5, 'stroke-width': 2 }, { fill: 'var(' + se.color + ')', stroke: 'var(--card)' }));
        var hit = sv('circle', { cx: cx, cy: cy, r: 14, fill: 'transparent', tabindex: 0 });
        function show() {
          tip.hidden = false; tip.textContent = se.name + ', ' + fmtDate(p.date) + ': ' + p.label;
          tip.style.left = (cx / W * 100) + '%'; tip.style.top = (cy / H * svg.getBoundingClientRect().height) + 'px';
        }
        function hide() { tip.hidden = true; }
        hit.addEventListener('pointerenter', show); hit.addEventListener('click', show); hit.addEventListener('focus', show);
        hit.addEventListener('pointerleave', hide); hit.addEventListener('blur', hide);
        svg.append(hit);
      });
    });
    box.append(svg, tip);
    if (!practice) box.append(el('p', { class: 'small muted', text: 'No practice results yet. Results appear here after the first session.' }));
  }
  function legend(box, items) {
    box.replaceChildren.apply(box, items.map(function (i) { return el('span', {}, el('span', { class: 'sw ' + i.cls }), i.name); }));
  }
  function mergeRefs(list) {
    var by = {}, order = [];
    list.forEach(function (r) { if (r.v == null) return; var k = String(r.v); if (!by[k]) { by[k] = { v: r.v, names: [], f: r.f }; order.push(k); } if (by[k].names.indexOf(r.name) < 0) by[k].names.push(r.name); });
    return order.map(function (k) { var r = by[k]; return { v: r.v, label: (r.f ? r.f(r.v) : String(r.v)) + ' ' + r.names.join(', ') }; });
  }
  function f1fixed(v) { return (Math.round(v * 10) / 10).toFixed(1); }

  // ---------- Reading tab ----------
  var root = null, pickSig = '', lastPaint = { day: '', width: 0 };
  function detailsBlock(id, title, open) {
    return el('details', { id: id, open: open || null }, el('summary', { text: title }), el('div', { class: 'small', id: id + 'Body' }));
  }
  function scoringRules() {
    return [
      el('p', { text: 'Say: "Read this out loud. Start at the top. If you get stuck, I\'ll tell you the word. Do your best reading." Start the clock on his first word.' }),
      el('p', { text: 'Count as missed: a word read wrong, a word skipped, or a word he stalls on for 3 seconds (say it, mark it, point to the next word). Tap the word in the passage, or tap Missed word if you cannot find it fast enough.' }),
      el('p', { text: 'Not missed: a word he fixes himself within 3 seconds, a word he adds, a repeated word, an accent or dialect pronunciation.' }),
      el('p', { text: 'Words correct per minute = words read minus missed words. Accuracy = words correct divided by words read. These match the usual DIBELS oral-reading rules. The school uses its own passages, so home numbers are a guide, not a prediction.' })
    ];
  }
  function renderReading(r) {
    root = r;
    var modeSeg = el('div', { class: 'seg', id: 'rdReadMode', role: 'group', 'aria-label': 'Kind of read' },
      el('button', { type: 'button', 'data-mode': 'cold', 'aria-pressed': 'true', text: 'Cold read' }),
      el('button', { type: 'button', 'data-mode': 'practice', 'aria-pressed': 'false', text: 'Practice' }),
      el('button', { type: 'button', 'data-mode': 'hot', 'aria-pressed': 'false', text: 'Hot read' }));
    modeSeg.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-mode]'); if (!b) return;
      $$('button', modeSeg).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    });
    var pracSeg = el('div', { class: 'seg', id: 'rdPracSeg', role: 'group', 'aria-label': 'Practice reads per passage' },
      [1, 2, 3].map(function (n) { return el('button', { type: 'button', 'data-n': String(n), 'aria-pressed': 'false', text: String(n) }); }));
    pracSeg.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-n]'); if (!b) return;
      Hub.store.patch('config/reading', { practicePerPassage: Number(b.dataset.n) });
    });
    var mazePick = el('select', { id: 'rdMazePick' });
    mazePick.addEventListener('change', paintMazeNote);
    var picker = el('details', { id: 'rdPick' }, el('summary', { text: 'Pick a different passage or kind of read' }),
      el('div', {},
        el('div', { class: 'rd-pick' }, el('label', { 'for': 'rdReadPick', text: 'Read aloud passage' }, el('select', { id: 'rdReadPick' })), modeSeg,
          el('button', { class: 'btn ghost', type: 'button', id: 'rdReadOpen', text: 'Open', onclick: function () { var pid = $('#rdReadPick').value, mb = $('#rdReadMode button[aria-pressed="true"]'); if (pid) openRead(pid, mb ? mb.dataset.mode : 'cold', 'reading'); } })),
        el('div', { class: 'rd-pick' }, el('label', { 'for': 'rdMazePick', text: 'Maze passage' }, mazePick),
          el('button', { class: 'btn ghost', type: 'button', id: 'rdMazeOpen', text: 'Open', onclick: function () { var pid = $('#rdMazePick').value; if (pid) openMaze(pid, 'reading'); } })),
        el('p', { class: 'small muted', id: 'rdMazeNote', hidden: true }),
        el('div', { class: 'rd-pick' }, el('span', { class: 'small rd-strong', text: 'Practice reads per passage' }), pracSeg)));
    var scoreForm = el('details', { id: 'rdScoreAdd' }, el('summary', { text: 'Add a school score' }),
      el('div', {},
        el('form', { class: 'form', id: 'rdScoreForm', onsubmit: function (e) { e.preventDefault(); } },
          el('label', { text: 'Test date' }, el('input', { type: 'date', id: 'rdSfDate' })),
          el('label', { text: 'Window' }, el('select', { id: 'rdSfWin' }, el('option', { value: 'BOY', text: 'Beginning of year' }), el('option', { value: 'MOY', text: 'Middle of year', selected: true }), el('option', { value: 'EOY', text: 'End of year' }))),
          el('label', { text: 'Composite' }, el('input', { type: 'number', id: 'rdSfComp', inputmode: 'numeric', min: '200', max: '700' })),
          el('label', { text: 'Words correct (ORF)' }, el('input', { type: 'number', id: 'rdSfOrf', inputmode: 'numeric', min: '0', max: '300' })),
          el('label', { text: 'Accuracy %' }, el('input', { type: 'number', id: 'rdSfAcc', inputmode: 'numeric', min: '0', max: '100' })),
          el('label', { text: 'Maze' }, el('input', { type: 'number', id: 'rdSfMaze', inputmode: 'decimal', min: '0', max: '60', step: '0.5' }))),
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'rdSfSave', text: 'Save score', onclick: saveScore }), el('span', { class: 'small muted', id: 'rdSfMsg' }))));
    root.append(
      el('div', { class: 'card hero rd-today', id: 'rdToday' }),
      el('div', { class: 'card rd-path', id: 'rdPath' }),
      el('h2', { class: 'rd-gu', text: 'For grown-ups' }),
      el('p', { class: 'hint num', id: 'rdCountdown' }),
      el('div', { class: 'card' },
        el('div', { class: 'row rd-split' }, el('h2', { text: 'Read aloud and Maze' }), el('span', { class: 'small muted', text: 'How to score, and the passage picker' })),
        el('div', { class: 'tasks', id: 'rdNext' }), picker),
      el('div', { class: 'card' },
        el('div', { class: 'row rd-split' }, el('h2', { text: 'Where he stands' }), el('span', { class: 'small muted', text: 'Goals are the top band (Above Benchmark)' })),
        el('div', { class: 'board', id: 'rdBoard' })),
      el('div', { class: 'card' }, el('h2', { text: 'What to work on' }), el('div', { class: 'notes', id: 'rdNotes' })),
      el('div', { class: 'card' }, el('h2', { text: 'Timed read: words correct per minute' }), el('div', { class: 'legend', id: 'rdLg1' }), el('div', { class: 'chart', id: 'rdChartRead' })),
      el('div', { class: 'card' }, el('h2', { text: 'Maze score' }), el('div', { class: 'legend', id: 'rdLg2' }), el('div', { class: 'chart', id: 'rdChartMaze' })),
      el('div', { class: 'card' }, el('h2', { text: 'School scores' }), el('div', { class: 'tablewrap' }, el('table', { id: 'rdScoreTable' })), scoreForm),
      el('div', { class: 'card' }, el('h2', { text: 'All sessions' }), el('div', { class: 'tablewrap' }, el('table', { id: 'rdSessTable' }))),
      el('h2', { text: 'Plan and coaching' }),
      detailsBlock('rdPlanHow', 'How the two queues work', true),
      detailsBlock('rdPlanTargets', 'The targets'),
      detailsBlock('rdPlanRead', 'Coaching the timed read'),
      detailsBlock('rdPlanMaze', 'Coaching the Maze'),
      detailsBlock('rdPlanFlags', 'How the page decides what to flag'),
      detailsBlock('rdPlanScope', 'What this does and does not train'),
      detailsBlock('rdPlanRules', 'Scoring rules for the timed read'));
    $('#rdPlanRulesBody').append.apply($('#rdPlanRulesBody'), scoringRules());
    Array.prototype.forEach.call(root.children, function (c) { if (c.id !== 'rdToday' && c.id !== 'rdPath') c.classList.add('rd-adult'); });
    Hub.store.ready.then(function () { loaded = true; dirty = true; if (Hub.views.current === 'reading') paint(); });
  }
  function saveScore() {
    var d = $('#rdSfDate').value, msg = $('#rdSfMsg');
    if (!d) { msg.textContent = 'Pick the test date first.'; return; }
    function num(id) { var v = $(id).value; return v === '' ? null : Number(v); }
    var win = $('#rdSfWin').value;
    var doc = { date: d, window: win, comp: num('#rdSfComp'), orf: num('#rdSfOrf'), acc: num('#rdSfAcc'), maze: num('#rdSfMaze'), createdAt: Hub.now().toISOString() };
    if (doc.comp == null && doc.orf == null && doc.acc == null && doc.maze == null) { msg.textContent = 'Enter at least one score.'; return; }
    var local = Hub.store.mode !== 'db';
    msg.textContent = 'Saving';
    Hub.store.put('scores/' + win + '-' + d, doc).then(function () { msg.textContent = local ? 'Kept for this visit only (not connected).' : 'Saved.'; },
      function () { msg.textContent = 'Could not save. Try again in a moment.'; });
  }
  // His reading today: the same task list as the Today tab, in his words, with one big Start (redesign, Nov 2026)
  var KIDLINE = {
    fluency: 'Read a passage out loud while a grown-up listens. About 3 minutes.',
    maze: 'Read and pick the word that fits each gap. 3 minutes, on your own.',
    comp: 'Read a passage, tell the main idea, answer questions, then write a paragraph.',
    research: 'Research day: ask good questions and find the answers.',
    speed: 'One minute of typing, then one minute copying by hand.'
  };
  Hub.kidLine = KIDLINE;
  function paintToday(st) {
    var hero = $('#rdToday'), path = $('#rdPath'); if (!hero || !path) return;
    var today = Hub.today(), kinds = ['fluency', 'maze'];
    var tasks = Hub.planFor(today).filter(function (t) { return kinds.indexOf(t.kind) >= 0; }), extra = !tasks.length;
    if (extra) tasks = [{ id: 'fluency', kind: 'fluency', label: 'Read aloud' }, { id: 'maze', kind: 'maze', label: 'Maze' }];
    var rows = [], done = 0, counted = 0, next = null;
    tasks.forEach(function (t) {
      var s = Hub.tasks.status(t, today); if (s.hide) return;
      if (s.state !== 'none') { counted++; if (s.state === 'done') done++; }
      var r = { t: t, s: s };
      if (!next && s.state !== 'done' && s.state !== 'none' && s.action && !s.action.quiet) next = r;
      rows.push(r);
    });
    function line(r) { return r.s.state === 'done' || r.s.state === 'none' ? (r.s.line || '') : (KIDLINE[r.t.kind] || r.s.line || ''); }
    var pct = counted ? Math.round(done / counted * 100) : 0;
    var ring = el('div', { class: 'ring', style: '--p:' + pct, 'aria-label': done + ' of ' + counted + ' done' }, el('b', { text: done + '/' + counted }));
    if (next) hero.replaceChildren(el('div', { class: 'upnext' },
      el('div', {}, el('div', { class: 'k', text: extra ? 'Extra reading' : 'Your reading today' }), el('div', { class: 't', text: next.s.title || next.t.label }), el('div', { class: 's', text: line(next) })),
      ring, el('div', { class: 'go' }, el('button', { class: 'btn big', type: 'button', id: 'rdGo', text: next.s.action.label, onclick: next.s.action.run }))));
    else hero.replaceChildren(el('div', { class: 'alldone' }, ring, el('h2', { text: counted ? 'Reading done for today' : 'Nothing to read right now' }),
      el('p', { class: 'hint', text: counted ? 'Every reading item for today is finished.' : 'New passages arrive with the next build.' })));
    var list = el('div', { class: 'tlist' });
    rows.forEach(function (r, i) {
      var s = r.s, isNext = r === next;
      var row = el('div', { class: 'trow ' + (s.state === 'done' ? 'done' : s.state === 'doing' ? 'doing' : '') + (isNext ? ' next' : ''), 'data-task': r.t.id },
        el('span', { class: 'mark' + (s.state === 'done' ? '' : ' n'), 'aria-hidden': 'true', text: s.state === 'done' ? '✓' : String(i + 1) }),
        el('div', { class: 'what' }, isNext ? el('span', { class: 'tag', text: 'Up next' }) : null, el('b', { text: s.title || r.t.label }), line(r) ? el('span', { text: line(r) }) : null),
        s.action && !isNext ? el('button', { class: 'btn quiet', type: 'button', text: s.action.label, onclick: s.action.run }) : el('span'));
      list.append(row);
    });
    var days = {};
    st.sessions.forEach(function (s) { if (s.date) days[s.date] = 1; });
    Hub.store.col('reading').forEach(function (d) { if (d && d.finishedAt) { try { days[Hub.iso(new Date(d.finishedAt))] = 1; } catch (e) {} } });
    var wk = el('div', { class: 'week', 'aria-label': 'Reading this week' }), n = 0;
    Hub.weekOf(today).forEach(function (d) {
      var on = !!days[d]; if (on) n++;
      wk.append(el('div', { class: 'd' + (on ? ' full' : '') + (d === today ? ' now' : ''), title: Hub.fmt.dow(d) }, el('i'), Hub.fmt.dow(d).slice(0, 2)));
    });
    path.replaceChildren(el('h2', { class: 'rd-ph' }, extra ? 'Extra reading' : 'Today\'s reading', el('small', { text: counted ? done + ' of ' + counted + ' done' : '' })), list,
      el('div', { class: 'rd-wk' }, el('span', { text: 'Reading this week: ' + n + ' day' + (n === 1 ? '' : 's') }), wk));
  }
  function nextTiles(st) {
    var box = $('#rdNext'), today = Hub.today(); box.replaceChildren();
    // read aloud
    var q = readQueue(st), doneR = onDate(st.reads, today), t1 = el('div', { class: 'task', id: 'rdNextRead' });
    t1.append(el('span', { class: 'label', text: 'Read aloud' + (q ? ': ' + q.passage.title : '') }));
    if (doneR.length) {
      t1.append(el('span', { class: 'when', text: 'Done for today' }), el('p', { class: 'num', text: readLine(last(doneR)) }));
      if (q) t1.append(el('p', { class: 'small muted', text: 'Next: ' + stepName(q) + (q.total ? ' (passage ' + (q.index + 1) + ' of ' + q.total + ')' : '') + '.' }),
        el('button', { class: 'btn quiet', type: 'button', id: 'rdReadMore', text: 'Do the next step now', onclick: function () { openRead(q.passage.id, q.mode, 'reading'); } }));
    } else if (q) {
      t1.append(el('span', { class: 'when', text: 'Next: ' + stepName(q) }), el('p', { text: stepText(q) }), el('p', { class: 'small muted', text: 'A parent scores it (about 3 minutes). Passage ' + (q.index + 1) + ' of ' + q.total + '.' }),
        el('button', { class: 'btn', type: 'button', id: 'rdReadStart', text: 'Start', onclick: function () { openRead(q.passage.id, q.mode, 'reading'); } }));
    }
    if (!q) t1.append(el('span', { class: 'when', text: doneR.length ? 'Bank finished' : 'No new passage waiting' }), el('p', { text: 'More arrive with the next build.' }));
    // maze
    var mq = mazeQueue(st), doneM = onDate(st.mazeAll, today), t2 = el('div', { class: 'task', id: 'rdNextMaze' });
    t2.append(el('span', { class: 'label', text: 'Maze' + (mq ? ': ' + mq.passage.title : '') }));
    if (doneM.length) {
      t2.append(el('span', { class: 'when', text: 'Done for today' }), el('p', { class: 'num', text: mazeLine(last(doneM)) }));
      if (mq) t2.append(el('p', { class: 'small muted', text: 'Next: probe ' + (mq.index + 1) + ' of ' + mq.total + '.' }),
        el('button', { class: 'btn quiet', type: 'button', id: 'rdMazeMore', text: 'Do another probe now', onclick: function () { openMaze(mq.passage.id, 'reading'); } }));
    } else if (mq) {
      t2.append(el('span', { class: 'when', text: 'Next: probe ' + (mq.index + 1) + ' of ' + mq.total }), el('p', { text: '3 minutes on his own, then go over every wrong pick together.' }),
        el('button', { class: 'btn', type: 'button', id: 'rdMazeStart', text: 'Start', onclick: function () { openMaze(mq.passage.id, 'reading'); } }));
    }
    if (!mq) t2.append(el('span', { class: 'when', text: doneM.length ? 'Bank finished' : 'No new passage waiting' }), el('p', { text: 'More arrive with the next build.' }));
    box.append(t1, t2);
  }
  function paintMazeNote() {
    var st = S(), pid = $('#rdMazePick').value, note = $('#rdMazeNote');
    var prior = st.maze.filter(function (s) { return s.passageId === pid; })[0];
    note.hidden = !prior;
    if (prior) note.textContent = 'He did this one on ' + fmtDate(prior.date) + ' (score ' + fmt1(prior.score) + '). A second run is saved as a repeat and left off the chart, because he has seen the answers.';
  }
  function paintPickers(st) {
    var rq = readQueue(st), mq = mazeQueue(st);
    var sig = JSON.stringify([st.F.map(function (p) { return p.id + p.title; }), st.M.map(function (p) { return p.id + p.title; }),
      st.reads.map(function (s) { return s.passageId + s.mode; }), st.maze.map(function (s) { return s.passageId + s.score; }), st.cfg.practicePerPassage]);
    if (sig === pickSig) return;
    var first = pickSig === ''; pickSig = sig;
    var rp = $('#rdReadPick'), keepR = rp.value; rp.replaceChildren();
    st.F.forEach(function (p, i) {
      var ss = st.reads.filter(function (s) { return s.passageId === p.id; });
      var mark = ss.some(function (s) { return s.mode === 'hot'; }) ? '  ✓ done' : (ss.length ? '  in progress' : '');
      rp.append(el('option', { value: p.id, text: (i + 1) + '. ' + p.title + mark }));
    });
    rp.value = (!first && keepR && st.F.some(function (p) { return p.id === keepR; })) ? keepR : (rq ? rq.passage.id : (st.F[0] ? st.F[0].id : ''));
    if (first && rq) $$('#rdReadMode button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.mode === rq.mode ? 'true' : 'false'); });
    var mp = $('#rdMazePick'), keepM = mp.value; mp.replaceChildren();
    st.M.forEach(function (p, i) {
      var run = st.maze.filter(function (s) { return s.passageId === p.id; })[0];
      mp.append(el('option', { value: p.id, text: (i + 1) + '. ' + p.title + (run ? '  ✓ ' + fmt1(run.score) : '') }));
    });
    mp.value = (!first && keepM && st.M.some(function (p) { return p.id === keepM; })) ? keepM : (mq ? mq.passage.id : (st.M[0] ? st.M[0].id : ''));
    $$('#rdPracSeg button').forEach(function (b) { b.setAttribute('aria-pressed', Number(b.dataset.n) === st.cfg.practicePerPassage ? 'true' : 'false'); });
    paintMazeNote();
  }
  function paintBoard(st, t) {
    var board = $('#rdBoard'), school = last(st.scores), lc = last(st.cold), last3 = st.maze.slice(-3), g = t.goals;
    var rows = [
      { name: 'Words correct per minute', sub: 'Timed read aloud', key: 'orf', school: school && school.orf, prac: lc && lc.wcpm, pracLabel: lc ? 'Cold read ' + fmtDate(lc.date) : 'No cold read yet', goal: g.orf, unit: '' },
      { name: 'Accuracy', sub: 'Words read correctly', key: 'acc', school: school && school.acc, prac: lc && lc.accuracy, pracLabel: lc ? 'Cold read ' + fmtDate(lc.date) : 'No cold read yet', goal: g.acc, unit: '%' },
      { name: 'Maze', sub: 'Comprehension, 3 minutes', key: 'maze', school: school && school.maze, prac: last3.length ? median(last3.map(function (s) { return s.score; })) : undefined, pracLabel: last3.length ? (last3.length === 1 ? 'Last probe' : 'Median of last ' + last3.length) : 'No probe yet', goal: g.maze, unit: '' },
      { name: 'Composite', sub: 'School only', key: 'comp', school: school && school.comp, prac: undefined, pracLabel: 'Not measured at home', goal: g.comp, unit: '' }
    ];
    board.replaceChildren();
    rows.forEach(function (r) {
      var show = function (v) { return (r.key === 'maze' ? fmt1(v) : v) + r.unit; };
      var m = el('div', { class: 'm' });
      var head = el('div', { class: 'row rd-split' }, el('div', {}, el('h3', { text: r.name }), el('p', { class: 'small muted', text: r.sub })));
      if (r.school != null) head.append(chip(band(st.cfg.cuts, r.key, school.window, r.school)));
      var cols = el('div', { class: 'cols' });
      cols.append(stat(school ? fmtDate(school.date) : 'School', r.school != null ? show(r.school) : 'Not yet', school ? 'School test' : (loaded ? 'Add under School scores' : 'Loading'), r.school == null));
      cols.append(stat('At home', r.prac != null ? show(r.prac) : 'Not yet', r.pracLabel, r.prac == null));
      cols.append(stat(t.label + ' goal', (r.key === 'maze' ? fmt1(r.goal) : r.goal) + (r.key === 'acc' ? '%+' : '+'),
        r.prac != null ? (r.prac >= r.goal ? 'Reached at home' : (r.key === 'maze' ? fmt1(r.goal - r.prac) : Math.round(r.goal - r.prac)) + ' to go') : ''));
      m.append(head, cols); board.append(m);
    });
  }
  function paintCharts(st) {
    var c = st.cfg, school = st.scores, chk = monthShort(c.checkDate);
    legend($('#rdLg1'), [{ name: 'Cold read', cls: 'rd-s1' }, { name: 'Hot read', cls: 'rd-s2' }, { name: 'School test', cls: 'rd-dia' }, { name: 'Top band', cls: 'ref' }]);
    var pt = function (s) { return { date: s.date, t: s.createdAt, v: s.wcpm, label: s.wcpm + ' wcpm, ' + s.accuracy + '%' }; };
    var cold = st.cold.map(pt), hot = st.hot.map(pt);
    var sOrf = school.filter(function (s) { return s.orf != null; }).map(function (s) { return { date: s.date, v: s.orf, label: s.orf + ' wcpm' }; });
    var mz = st.maze.map(function (s) { return { date: s.date, t: s.createdAt, v: s.score, label: fmt1(s.score) + ' (' + s.correct + ' right, ' + ((s.incorrect || 0) + (s.skipped || 0)) + ' wrong)' }; });
    var sMz = school.filter(function (s) { return s.maze != null; }).map(function (s) { return { date: s.date, v: s.maze, label: fmt1(s.maze) }; });
    var dates = cold.concat(hot, sOrf, mz, sMz).map(function (p) { return p.date; }).sort();
    var x0 = Hub.addDays(c.checkDate, -78), x1 = Hub.addDays(c.checkDate, 3);
    if (dates.length) { if (Hub.addDays(dates[0], -3) < x0) x0 = Hub.addDays(dates[0], -3); if (Hub.addDays(last(dates), 3) > x1) x1 = Hub.addDays(last(dates), 3); }
    var rv = cold.concat(hot, sOrf).map(function (p) { return p.v; });
    var lo = Math.max(0, Math.min.apply(null, [100].concat(rv.map(function (v) { return Math.floor((v - 10) / 20) * 20; }))));
    var hi = Math.max.apply(null, [200].concat(rv.map(function (v) { return Math.ceil((v + 10) / 20) * 20; })));
    chart($('#rdChartRead'), {
      title: 'Words correct per minute over time', x0: x0, x1: x1, vline: c.checkDate, yMin: lo, yMax: hi, yStep: 20,
      series: [{ name: 'Cold read', color: '--s1', line: true, points: cold }, { name: 'Hot read', color: '--s2', points: hot }, { name: 'School test', shape: 'diamond', points: sOrf }],
      refs: mergeRefs([{ v: c.cuts.orf.BOY[0], name: 'Sept' }, { v: c.goals.orf, name: chk }, { v: c.june.orf, name: 'June' }])
    });
    legend($('#rdLg2'), [{ name: 'Maze probe', cls: 'rd-s1' }, { name: 'School test', cls: 'rd-dia' }, { name: 'Top band', cls: 'ref' }]);
    var mv = mz.concat(sMz).map(function (p) { return p.v; });
    var mlo = Math.max(0, Math.min.apply(null, [10].concat(mv.map(function (v) { return Math.floor((v - 2) / 5) * 5; }))));
    var mhi = Math.max.apply(null, [30].concat(mv.map(function (v) { return Math.ceil((v + 2) / 5) * 5; })));
    chart($('#rdChartMaze'), {
      title: 'Maze score over time', x0: x0, x1: x1, vline: c.checkDate, yMin: mlo, yMax: mhi, yStep: 5,
      series: [{ name: 'Maze probe', color: '--s1', line: true, points: mz }, { name: 'School test', shape: 'diamond', points: sMz }],
      refs: mergeRefs([{ v: c.cuts.maze.BOY[0], name: 'Sept', f: f1fixed }, { v: c.goals.maze, name: chk, f: f1fixed }, { v: c.june.maze, name: 'June', f: f1fixed }])
    });
  }
  function paintTables(st) {
    var tb = $('#rdScoreTable'); tb.replaceChildren();
    tb.append(el('thead', {}, el('tr', {}, ['Date', 'Window', 'Composite', 'Words/min', 'Accuracy', 'Maze'].map(function (h, i) { return el('th', { class: i > 1 ? 'n' : null, text: h }); }))));
    var body = el('tbody');
    if (!st.scores.length) body.append(el('tr', {}, el('td', { colspan: '6', class: 'muted', text: loaded ? 'No school scores yet. Add the latest school report below.' : 'Loading' })));
    st.scores.forEach(function (s) {
      body.append(el('tr', {}, el('td', { text: fmtDate(s.date) }), el('td', { text: WINNAME[s.window] || s.window || '' }), el('td', { class: 'n', text: s.comp != null ? String(s.comp) : '' }),
        el('td', { class: 'n', text: s.orf != null ? String(s.orf) : '' }), el('td', { class: 'n', text: s.acc != null ? s.acc + '%' : '' }), el('td', { class: 'n', text: s.maze != null ? fmt1(s.maze) : '' })));
    });
    tb.append(body);
    var stb = $('#rdSessTable'); stb.replaceChildren();
    stb.append(el('thead', {}, el('tr', {}, el('th', { text: 'Date' }), el('th', { text: 'Activity' }), el('th', { text: 'Result' }), el('th', { text: '' }))));
    var sb = el('tbody'), list = st.sessions.slice().reverse();
    if (!list.length) sb.append(el('tr', {}, el('td', { colspan: '4', class: 'muted', text: loaded ? 'Nothing logged yet. Start with the cold read above.' : 'Loading' })));
    list.forEach(function (s) {
      var what = s.kind === 'maze' ? 'Maze: ' + s.title + (s.repeat ? ' (repeat)' : '') : (MODENAME[s.mode] || 'Read') + ': ' + s.title, res;
      if (s.kind === 'maze') res = fmt1(s.score) + ' · ' + s.correct + ' right, ' + (s.incorrect || 0) + ' wrong' + (s.skipped ? ', ' + s.skipped + ' skipped' : '');
      else res = (s.mode === 'practice' ? mmss(s.seconds || 0) + ' whole passage · ' + s.accuracy + '%' : s.wcpm + ' wcpm · ' + s.accuracy + '%') +
        (s.missedWords && s.missedWords.length ? ' · missed: ' + s.missedWords.map(plain).join(', ') : '') + (s.note ? ' · ' + s.note : '');
      var del = el('button', { class: 'del', type: 'button', 'data-del': s.id, text: 'Delete' });
      del.addEventListener('click', function () {
        if (!del.classList.contains('confirm')) {
          del.classList.add('confirm'); del.textContent = 'Tap to confirm';
          setTimeout(function () { del.classList.remove('confirm'); del.textContent = 'Delete'; }, 4000); return;
        }
        del.disabled = true;
        Hub.store.del('reading/' + s.id).catch(function () { del.disabled = false; del.textContent = 'Could not delete'; });
      });
      sb.append(el('tr', {}, el('td', { class: 'num', text: fmtDate(s.date) }), el('td', { text: what }), el('td', { class: 'num', text: res }), el('td', {}, del)));
    });
    stb.append(sb);
  }
  function paintPlan(st, t) {
    var c = st.cfg, school = last(st.scores), g = c.goals, chkLabel = fmtDate(c.checkDate);
    function fill(id, kids) { var b = $('#' + id + 'Body'); b.replaceChildren.apply(b, kids.filter(Boolean)); }
    // queues
    var doneF = st.F.filter(function (p) { return st.hot.some(function (s) { return s.passageId === p.id; }); }).length;
    var doneM = st.M.filter(function (p) { return st.maze.some(function (s) { return s.passageId === p.id; }); }).length;
    var gapLine = null;
    if (school && (school.orf != null || school.maze != null)) {
      var bits = [];
      if (school.orf != null) bits.push(school.orf + ' words correct per minute');
      if (school.maze != null) bits.push(fmt1(school.maze) + ' on the Maze');
      var gaps = [];
      if (school.orf != null && g.orf > school.orf) gaps.push((g.orf - school.orf) + ' more words per minute');
      if (school.maze != null && g.maze > school.maze) gaps.push(fmt1(g.maze - school.maze) + ' more Maze points');
      gapLine = 'On the ' + fmtDate(school.date) + ' school test he scored ' + bits.join(' and ') + '. ' +
        (t.rolled ? 'The June top band starts at ' + c.june.orf + ' words per minute and ' + f1fixed(c.june.maze) + ' on the Maze.'
          : 'The ' + chkLabel + ' top band starts at ' + g.orf + ' and ' + f1fixed(g.maze) + (gaps.length ? ', so staying in it means ' + gaps.join(' and ') + '.' : ', and he is already there.'));
    }
    fill('rdPlanHow', [
      gapLine ? el('p', { text: gapLine }) : null,
      el('p', { text: 'There is no fixed calendar. Each planned day the hub offers the next step in two queues. A missed day pushes the queue back by a day; nothing is skipped and nothing piles up.' }),
      el('p', { text: 'Read aloud, one step a day on the same passage: a cold read (1 minute, scored), then ' + c.practicePerPassage + ' practice read' + (c.practicePerPassage === 1 ? '' : 's') + ' (the whole passage with the clock running), then a hot read (1 minute, scored). After the hot read the next passage starts with a new cold read.' }),
      el('p', { text: 'Maze, one probe on each Maze day: 3 minutes on his own, then go over every wrong pick together.' }),
      el('p', { text: 'Bank: ' + doneF + ' of ' + st.F.length + ' read-aloud passages finished and ' + doneM + ' of ' + st.M.length + ' Maze probes done. New passages arrive with a build before the bank runs out.' }),
      el('p', { text: 'Everything else stays: the reading packages, Wordly Wise and spelling, and 20 minutes of independent reading every day. Run this block before the reading package so the Maze probe gets a fresh mind.' })
    ]);
    // targets
    var boy = st.scores.filter(function (s) { return s.window === 'BOY'; }).pop() || school;
    var cut = function (k, w) { return c.cuts[k][w][0]; };
    var trow = function (name, k, fmtv) {
      return el('tr', {}, el('td', { text: name }), el('td', { class: 'n', text: boy && boy[k] != null ? fmtv(boy[k]) : '' }),
        el('td', { class: 'n', text: fmtv(cut(k, 'BOY')) + '+' }), el('td', { class: 'n', text: fmtv(cut(k, 'MOY')) + '+' }), el('td', { class: 'n', text: fmtv(cut(k, 'EOY')) + '+' }));
    };
    var asIs = function (v) { return String(v); }, pct = function (v) { return v + '%'; };
    fill('rdPlanTargets', [
      el('div', { class: 'tablewrap' }, el('table', {},
        el('thead', {}, el('tr', {}, el('th', { text: 'Measure' }), el('th', { class: 'n', text: boy ? fmtDate(boy.date) : 'School' }), el('th', { class: 'n', text: 'Fall top band' }), el('th', { class: 'n', text: 'Winter top band' }), el('th', { class: 'n', text: 'June top band' }))),
        el('tbody', {}, trow('Words correct per minute', 'orf', asIs), trow('Accuracy', 'acc', pct), trow('Maze', 'maze', f1fixed), trow('Composite', 'comp', asIs)))),
      el('p', { class: 'muted', text: 'Cut scores: DIBELS 8th Edition benchmark goals, University of Oregon, updated July 2020. "Top band" is the range the report calls Above Benchmark. The winter band applies at the ' + chkLabel + ' check.' })
    ]);
    fill('rdPlanRead', [
      el('p', { text: 'Speed comes from fewer stalls and smooth phrasing, not from racing. Ask for "your best reading": pause at periods, read dialogue the way the character would say it.' }),
      el('p', { text: 'The cold read is the number that tracks real growth, because he has never seen the passage. The hot read shows what a few days of practice do, so it usually runs higher. The cold-read line on the chart is the one to watch.' }),
      el('p', { text: 'During practice reads, do not stop him mid-sentence. Note the stalls, then at the end read each of those sentences aloud yourself and have him read it back. If there is time, he reads the passage once more without the clock.' }),
      el('p', { text: 'Accuracy must stay at 97% or higher. If it drops while speed climbs, he is rushing: slow the next read down.' })
    ]);
    var mazeFirst = 'The Maze score is right answers minus half the wrong ones, over 3 minutes.';
    if (school && school.maze != null) {
      mazeFirst += (Math.round(school.maze * 2) % 2 === 1 ? ' His ' + fmt1(school.maze) + ' can only come from an odd number of wrong picks, so at least one wrong answer cost him on the ' + fmtDate(school.date) + ' test.' : '') +
        ' The school can give you his correct and incorrect counts; ask, because that tells you whether pace or wrong picks held him back.';
    }
    fill('rdPlanMaze', [
      el('p', { text: mazeFirst }),
      el('p', { text: 'Teach one habit: read to the end of the sentence, then pick. A word can fit the words before the box and still break the words after it.' }),
      el('p', { text: 'After every probe, he reads each missed sentence aloud with all three choices and says why the right one fits. Two minutes, every time.' }),
      el('p', { text: 'Do not stop to reread whole paragraphs. One pass, steady pace. Finishing the passage is not expected.' })
    ]);
    fill('rdPlanFlags', [
      el('p', { text: 'Maze: if he averages 2 or more wrong or skipped boxes over his last three probes, the flag is accuracy. If wrong picks are low but the median score is under the goal (' + f1fixed(t.goals.maze) + '), the flag is pace. On this page a box he skipped before his last pick counts as wrong.' }),
      el('p', { text: 'Timed read: if the last cold read is under 97% accurate, the flag is rushing. If three cold reads in a row show no gain, the note says to add a third practice read to each passage.' })
    ]);
    fill('rdPlanScope', [
      el('p', { text: 'Maze measures quick, sentence-level understanding under a clock. His deeper comprehension work, the reading packages with written summaries, stays the core of the program and is not replaced by anything here. This block adds reading speed and familiarity with the test format.' }),
      el('p', { text: 'After each school check, add the school scores under School scores. The June goals are ' + c.june.orf + ' words per minute and a Maze score of ' + f1fixed(c.june.maze) + '.' })
    ]);
  }
  function paint() {
    if (!root) return;
    var st = S(), t = target(st), c = st.cfg, today = Hub.today(), cd = $('#rdCountdown');
    if (t.rolled) cd.textContent = 'The ' + fmtDate(c.checkDate) + ' school check is in. Goals now point at June.';
    else {
      var days = Math.round((Hub.parseISO(c.checkDate) - Hub.parseISO(today)) / DAY);
      cd.textContent = days > 0 ? 'Next school check: ' + Hub.fmt.dow(c.checkDate).slice(0, 3) + ' ' + fmtDate(c.checkDate) + ', in ' + days + ' day' + (days === 1 ? '' : 's')
        : days === 0 ? 'School check today' : 'The ' + fmtDate(c.checkDate) + ' school check has passed. Add the scores under School scores.';
    }
    paintToday(st); nextTiles(st); paintPickers(st); paintBoard(st, t);
    var wbox = $('#rdWrite'); if (wbox) { wbox.hidden = !Hub.write; if (Hub.write) Hub.write.card(wbox); }
    var rbox = $('#rdResearch'); if (rbox) { rbox.hidden = !Hub.research; if (Hub.research) Hub.research.card(rbox); }
    var notes = $('#rdNotes'); notes.replaceChildren();
    coaching(st, t).forEach(function (n) { notes.append(el('div', { class: 'note ' + n.tone }, el('h3', { text: n.title }), el('p', { class: 'small rd-ink2', text: n.body }))); });
    paintCharts(st); paintTables(st); paintPlan(st, t);
    dirty = false; lastPaint = { day: today, width: root.clientWidth };
  }
  var rz = null;
  window.addEventListener('resize', function () {
    clearTimeout(rz);
    rz = setTimeout(function () { if (Hub.views.current === 'reading' && root && root.clientWidth !== lastPaint.width) { paintCharts(S()); lastPaint.width = root.clientWidth; } }, 150);
  });
  Hub.views.register('reading', {
    render: renderReading,
    show: function () { paint(); },
    refresh: function () { if (dirty || lastPaint.day !== Hub.today()) paint(); }
  });

  // ---------- activity view (one timed read or one Maze) ----------
  var aroot = null, A = { kind: null, from: 'reading' }, R = null, M = null, exitTimer = null;
  function leave() { stopAll(); Hub.go(A.from); }
  function stopAll() {
    if (R && R.raf) { caf(R.raf); R.raf = null; }
    if (M && M.raf) { caf(M.raf); M.raf = null; }
    Hub.wake.release();
    var rd = $('#rdReader'); if (rd) rd.hidden = true;
    clearTimeout(exitTimer);
  }
  function inProgress() {
    if (A.kind === 'read' && R) return R.phase === 'running' || R.phase === 'markend' || (R.phase === 'review' && !R.saved);
    if (A.kind === 'maze' && M) return M.phase === 'running';
    return false;
  }
  function exitButton() {
    var b = el('button', { class: 'btn quiet', type: 'button', id: 'actExit', text: 'Exit' });
    b.addEventListener('click', function () {
      if (inProgress() && !b.classList.contains('confirm')) {
        b.classList.add('confirm'); b.textContent = 'Leave without saving? Tap again';
        clearTimeout(exitTimer); exitTimer = setTimeout(function () { b.classList.remove('confirm'); b.textContent = 'Exit'; }, 4000);
        return;
      }
      leave();
    });
    return b;
  }
  function saveSession(doc) {
    doc.createdAt = Hub.now().toISOString();
    var local = Hub.store.mode !== 'db';
    return Hub.store.add('reading', doc).then(function () { return local ? 'local' : 'saved'; }, function () { return 'failed'; });
  }
  function savedText(r) { return r === 'saved' ? 'Saved.' : r === 'local' ? 'Kept for this visit only (not connected).' : 'Could not save. Check the connection, then save again.'; }
  // Scroll a node to the top of the screen, below the sticky clock bar (scrollIntoView would hide it under the bar).
  function toTop(node) {
    try {
      var bar = $('#raBar'), off = (bar && bar !== node && !bar.hidden) ? bar.getBoundingClientRect().height + 8 : 0;
      window.scrollTo(0, Math.max(0, node.getBoundingClientRect().top + window.pageYOffset - off));
    } catch (e) { /* ignore */ }
  }

  // ----- timed read -----
  function readerOpen(p) {
    var rd = $('#rdReader');
    if (!rd) {
      rd = el('div', { class: 'reader', id: 'rdReader', hidden: true },
        el('div', { class: 'close' }, el('button', { class: 'btn', type: 'button', id: 'rdReaderClose', text: 'Close reader view', onclick: function () { $('#rdReader').hidden = true; } })),
        el('article', { class: 'passage', id: 'rdReaderText' }));
      document.body.append(rd);
    }
    var box = $('#rdReaderText'); box.replaceChildren(el('p', { class: 'ttl', text: p.title }));
    paragraphs(p).forEach(function (par) { box.append(el('p', { text: par })); });
    rd.hidden = false; rd.scrollTop = 0;
  }
  function buildRead(p, mode) {
    R = { p: p, pid: p.id, mode: mode, phase: 'ready', words: [], tags: new Set(), extra: 0, history: [], last: null, t0: 0, elapsed: 0, raf: null, saved: false, saving: false, note: '', msg: '' };
    var text = el('article', { class: 'passage', id: 'raText' });
    text.append(el('p', { class: 'ttl', text: p.title }));
    var i = 0;
    paragraphs(p).forEach(function (par) {
      var pe = el('p'), ws = par.split(/\s+/);
      ws.forEach(function (w, j) { pe.append(el('span', { class: 'w', 'data-i': String(i), text: w })); R.words.push(w); if (j < ws.length - 1) pe.append(' '); i++; });
      text.append(pe);
    });
    text.addEventListener('click', function (e) {
      var s = e.target.closest('.w'); if (!s || R.saved) return;
      var k = +s.dataset.i;
      if (R.phase === 'running' || R.phase === 'review') {
        if (R.phase === 'review' && R.last != null && k > R.last) return;
        var on = !R.tags.has(k); if (on) R.tags.add(k); else R.tags.delete(k);
        R.history.push({ type: 'tag', i: k, on: on }); paintRead();
      } else if (R.phase === 'markend') {
        R.last = k; Array.from(R.tags).forEach(function (t) { if (t > k) R.tags.delete(t); });
        R.phase = 'review'; paintRead(); toTop($('#raResult'));
      }
    });
    aroot.append(
      el('div', { class: 'rd-acthead' }, el('span', { class: 'what', text: 'Read aloud' }), exitButton()),
      el('div', { class: 'card' },
        el('div', { class: 'row rd-split' }, el('h2', { text: MODENAME[mode] + ': ' + p.title }), el('button', { class: 'btn quiet', type: 'button', id: 'raReader', text: 'Reader view', onclick: function () { readerOpen(p); } })),
        el('p', { class: 'small rd-ink2', id: 'raHelp', text: MODEHELP[mode] })),
      el('div', { class: 'bar', id: 'raBar' },
        el('span', { class: 'clock', id: 'raClock', text: mode === 'practice' ? '0:00' : '1:00' }),
        el('button', { class: 'btn big', type: 'button', id: 'raGo', text: 'Start', onclick: readGo }),
        el('button', { class: 'btn big missbtn', type: 'button', id: 'raMiss', hidden: true, onclick: function () { if (R.saved) return; R.extra++; R.history.push({ type: 'extra' }); paintRead(); } }, 'Missed word ', el('span', { class: 'num', id: 'raMissN', text: '0' })),
        el('button', { class: 'btn quiet', type: 'button', id: 'raUndo', hidden: true, text: 'Undo', onclick: readUndo }),
        el('button', { class: 'btn quiet', type: 'button', id: 'raReset', hidden: true, text: 'Start over', onclick: function () { stopAll(); aroot.replaceChildren(); buildRead(p, mode); } })),
      el('p', { class: 'prompt', id: 'raPrompt', hidden: true }),
      el('div', { class: 'card', id: 'raResult', hidden: true }),
      text,
      el('details', { id: 'raRules' }, el('summary', { text: 'Scoring rules for the timed read' }), el('div', { class: 'small' }, scoringRules())));
    paintRead();
  }
  function missCount() { return R.tags.size + R.extra; }
  function readScore() {
    var timed = R.mode !== 'practice';
    var attempted = timed ? (R.last == null ? 0 : R.last + 1) : R.words.length;
    var missed = Math.min(missCount(), attempted), correct = attempted - missed;
    var secs = timed ? Math.min(60, R.elapsed) : R.elapsed;
    var prorated = timed && secs < 59.5 && secs > 0;
    var wcpm = timed ? Math.round(prorated ? correct * 60 / secs : correct) : (secs > 0 ? Math.round(correct * 60 / secs) : 0);
    var accuracy = attempted ? Math.round(correct / attempted * 100) : 0;
    return { attempted: attempted, missed: missed, correct: correct, secs: Math.round(secs), wcpm: wcpm, accuracy: accuracy, prorated: prorated };
  }
  function tickRead() {
    R.elapsed = (Hub.ms() - R.t0) / 1000;
    var c = $('#raClock');
    if (R.mode !== 'practice') {
      var left = Math.max(0, 60 - R.elapsed);
      c.textContent = mmss(Math.ceil(left)); c.classList.toggle('low', left <= 10);
      if (left <= 0) { R.elapsed = 60; R.raf = null; Hub.beep(); Hub.wake.release(); R.phase = 'markend'; paintRead(); toTop($('#raBar')); return; }
    } else c.textContent = mmss(R.elapsed);
    R.raf = raf(tickRead);
  }
  function readGo() {
    if (R.phase === 'ready') {
      Hub.sound(); R.phase = 'running'; R.t0 = Hub.ms(); Hub.wake.hold(); paintRead(); tickRead();
    } else if (R.phase === 'running') {
      if (R.raf) { caf(R.raf); R.raf = null; }
      R.elapsed = (Hub.ms() - R.t0) / 1000; Hub.wake.release(); $('#raClock').classList.remove('low');
      if (R.mode === 'practice') { R.last = R.words.length - 1; R.phase = 'review'; } else R.phase = 'markend';
      paintRead();
    }
  }
  function readUndo() {
    var h = R.history.pop(); if (!h) return;
    if (h.type === 'extra') R.extra = Math.max(0, R.extra - 1);
    else if (h.type === 'tag') { if (h.on) R.tags.delete(h.i); else R.tags.add(h.i); }
    paintRead();
  }
  function paintRead() {
    var timed = R.mode !== 'practice', go = $('#raGo');
    go.hidden = !(R.phase === 'ready' || R.phase === 'running');
    go.textContent = R.phase === 'running' ? (timed ? 'Stop early' : 'He finished') : (timed ? 'Start 1:00' : 'Start clock');
    $('#raMiss').hidden = !(R.phase === 'running' || (R.phase === 'review' && !R.saved));
    $('#raMissN').textContent = String(missCount());
    $('#raUndo').hidden = !(R.phase === 'running' && R.history.length);
    $('#raReset').hidden = R.phase === 'ready' || R.saved;
    $('#raText').classList.toggle('tappable', R.phase !== 'ready' && !R.saved);
    var prompt = $('#raPrompt');
    if (R.phase === 'markend') { prompt.hidden = false; prompt.textContent = 'Time. Tap the last word he read.'; }
    else if (R.phase === 'review' && !R.saved) { prompt.hidden = false; prompt.textContent = 'Check the count, tap any missed word you did not mark, then save.'; }
    else prompt.hidden = true;
    $$('#raText .w').forEach(function (s) {
      var k = +s.dataset.i;
      s.classList.toggle('miss', R.tags.has(k)); s.classList.toggle('past', R.last != null && k > R.last); s.classList.toggle('end', R.last === k);
    });
    paintReadResult();
  }
  function paintReadResult() {
    var box = $('#raResult');
    if (R.phase !== 'review') { box.hidden = true; return; }
    box.hidden = false; box.replaceChildren();
    var sc = readScore(), timed = R.mode !== 'practice', t = target(S()), goal = t.goals.orf;
    box.append(el('h2', { text: MODENAME[R.mode] }));
    var res = el('div', { class: 'result' });
    res.append(stat('Words correct per minute', String(sc.wcpm), timed ? (sc.prorated ? 'Finished in ' + sc.secs + 's, scaled to a minute' : (sc.wcpm >= goal ? 'At the ' + t.label + ' goal' : (goal - sc.wcpm) + ' under the ' + t.label + ' goal')) : 'Whole passage in ' + mmss(sc.secs)));
    res.append(stat('Accuracy', sc.accuracy + '%', sc.accuracy >= 97 ? 'Good' : 'Under 97%: slow down'));
    res.append(stat('Words read', String(sc.attempted)));
    var minus = el('button', { type: 'button', id: 'raLess', 'aria-label': 'One fewer missed word', text: '−' }), plus = el('button', { type: 'button', id: 'raMore', 'aria-label': 'One more missed word', text: '+' });
    minus.addEventListener('click', function () { if (R.saved) return; if (R.extra > 0) R.extra--; else if (R.tags.size) { R.tags.delete(Array.from(R.tags).pop()); } paintRead(); });
    plus.addEventListener('click', function () { if (R.saved) return; R.extra++; paintRead(); });
    res.append(el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Missed words' }), el('div', { class: 'stepper' }, R.saved ? null : minus, el('span', { class: 'v num', text: String(sc.missed) }), R.saved ? null : plus)));
    box.append(res);
    if (R.tags.size) box.append(el('p', { class: 'small', text: 'Words to practice: ' + Array.from(R.tags).sort(function (a, b) { return a - b; }).map(function (k) { return plain(R.words[k]); }).join(', ') }));
    if (!R.saved) {
      var note = el('input', { type: 'text', id: 'raNote', class: 'rd-full', placeholder: 'Note (optional): where he stalled, how it sounded', maxlength: '500' });
      note.value = R.note; note.addEventListener('input', function () { R.note = note.value; });
      var save = el('button', { class: 'btn', type: 'button', id: 'raSave', text: 'Save result', disabled: R.saving || null });
      save.addEventListener('click', function () {
        if (R.saving || R.saved) return;
        R.saving = true; save.disabled = true;
        var s2 = readScore();
        saveSession({
          kind: 'read', mode: R.mode, passageId: R.pid, title: R.p.title, date: Hub.today(), seconds: s2.secs, attempted: s2.attempted, missed: s2.missed,
          wcpm: s2.wcpm, accuracy: s2.accuracy, prorated: s2.prorated,
          missedWords: Array.from(R.tags).sort(function (a, b) { return a - b; }).map(function (k) { return R.words[k]; }), note: (R.note || '').slice(0, 500)
        }).then(function (r) {
          R.saving = false; R.msg = savedText(r);
          if (r !== 'failed') R.saved = true;
          paintRead();
        });
      });
      box.append(note, el('div', { class: 'row' }, save, R.msg ? el('span', { class: 'small rd-ink2', id: 'raMsg', text: R.msg }) : null));
    } else {
      box.append(el('p', { class: 'small rd-ink2', id: 'raMsg', text: R.msg }));
      if (R.mode === 'cold') box.append(el('p', { class: 'small rd-ink2', text: 'Now one full read-through without the clock. Read any sentence he stalled on, and have him read it back.' }));
      box.append(el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'raBack', text: 'Done', onclick: leave })));
    }
  }

  // ----- Maze -----
  function buildMaze(p) {
    var st = S(), prior = st.maze.filter(function (s) { return s.passageId === p.id; })[0] || null;
    M = { p: p, pid: p.id, phase: 'ready', items: mazeItems(p), choices: {}, t0: 0, raf: null, result: null, saved: false, prior: prior, secs: 0 };
    var text = el('article', { class: 'passage maze', id: 'maText', hidden: true });
    text.append(el('p', { class: 'ttl', text: p.title }));
    var n = 0;
    paragraphs(p).forEach(function (par) {
      var pe = el('p'), re = /\[\[([^\]]+)\]\]/g, lastI = 0, m;
      while ((m = re.exec(par))) {
        pe.append(par.slice(lastI, m.index));
        var opts = m[1].split('|').map(function (s) { return s.trim(); }), order = perm3(hash(p.id + ':' + n));
        var g = el('span', { class: 'mz', role: 'group', 'aria-label': 'Choice ' + (n + 1), 'data-n': String(n) });
        order.forEach(function (k) { if (opts[k] != null) g.append(el('button', { type: 'button', 'data-w': opts[k], 'aria-pressed': 'false', text: opts[k] })); });
        pe.append(g); lastI = m.index + m[0].length; n++;
      }
      pe.append(par.slice(lastI)); text.append(pe);
    });
    text.addEventListener('click', function (e) {
      var b = e.target.closest('.mz button'); if (!b || M.phase !== 'running') return;
      var g = b.parentElement;
      M.choices[+g.dataset.n] = b.dataset.w;
      $$('button', g).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      $('#maCount').textContent = Object.keys(M.choices).length + ' picked';
    });
    aroot.append(
      el('div', { class: 'rd-acthead' }, el('span', { class: 'what', text: 'Maze: ' + p.title }), exitButton()),
      el('div', { class: 'card', id: 'maReady' },
        el('h2', { text: 'Maze: 3 minutes' }),
        el('div', { class: 'howto' },
          el('p', { text: 'Read the story to yourself.' }),
          el('p', { text: 'When you reach three words in a box, pick the one that makes sense.' }),
          el('p', { text: 'Read to the end of the sentence before you pick.' }),
          el('p', { text: 'Keep going. Careful picks count more than fast guesses.' })),
        prior ? el('p', { class: 'small prompt', id: 'maRepeat', text: 'He did this one on ' + fmtDate(prior.date) + ' (score ' + fmt1(prior.score) + '). This run is saved as a repeat and left off the chart, because he has seen the answers.' }) : null,
        el('div', { class: 'row' }, el('button', { class: 'btn big', type: 'button', id: 'maGo', text: 'Start 3:00', onclick: mazeGo }))),
      el('div', { class: 'bar', id: 'maBar', hidden: true },
        el('span', { class: 'clock', id: 'maClock', text: '3:00' }),
        el('span', { class: 'small muted num', id: 'maCount', text: '0 picked' }),
        el('button', { class: 'btn quiet', type: 'button', id: 'maDone', text: 'I\'m finished', onclick: function () { if (M.phase === 'running') finishMaze((Hub.ms() - M.t0) / 1000); } })),
      el('div', { class: 'card', id: 'maResult', hidden: true }),
      text);
  }
  function mazeGo() {
    if (!M.items.length) return;
    Hub.sound(); M.phase = 'running'; M.t0 = Hub.ms(); Hub.wake.hold();
    $('#maReady').hidden = true; $('#maBar').hidden = false; $('#maText').hidden = false;
    tickMaze(); window.scrollTo(0, 0);
  }
  function tickMaze() {
    var left = Math.max(0, 180 - (Hub.ms() - M.t0) / 1000), c = $('#maClock');
    c.textContent = mmss(Math.ceil(left)); c.classList.toggle('low', left <= 15);
    if (left <= 0) { M.raf = null; finishMaze(180); return; }
    M.raf = raf(tickMaze);
  }
  function scoreMaze() {
    var answered = Object.keys(M.choices).map(Number), reach = answered.length ? Math.max.apply(null, answered) : -1;
    var correct = 0, incorrect = 0, skipped = 0, wrong = [];
    for (var i = 0; i <= reach; i++) {
      var c = M.choices[i];
      if (c == null) { skipped++; wrong.push({ n: i + 1, chose: null, answer: M.items[i].answer }); }
      else if (c === M.items[i].answer) correct++;
      else { incorrect++; wrong.push({ n: i + 1, chose: c, answer: M.items[i].answer }); }
    }
    return { correct: correct, incorrect: incorrect, skipped: skipped, reached: reach + 1, total: M.items.length, score: Math.max(0, correct - 0.5 * (incorrect + skipped)), wrong: wrong };
  }
  function finishMaze(secs) {
    if (M.phase !== 'running') return;
    if (M.raf) { caf(M.raf); M.raf = null; }
    Hub.wake.release(); Hub.beep();
    M.phase = 'done'; M.secs = Math.min(180, secs);
    var r = M.result = scoreMaze(), t = target(S()), goal = t.goals.maze;
    $('#maBar').hidden = true;
    var box = $('#maText'); box.classList.add('locked');
    $$('.mz', box).forEach(function (g) {
      var n = +g.dataset.n, ans = M.items[n].answer, c = M.choices[n];
      $$('button', g).forEach(function (b) { if (b.dataset.w === ans) b.classList.add('ans'); b.disabled = true; });
      if (n >= r.reached) g.classList.add('unreached'); else if (c == null) g.classList.add('skip'); else g.classList.add(c === ans ? 'ok' : 'no');
    });
    var res = $('#maResult'); res.hidden = false; res.replaceChildren();
    res.append(el('div', { class: 'row rd-split' }, el('h2', { text: 'Maze result' }),
      M.prior ? el('span', { class: 'chip at', text: 'Repeat run' }) : (r.score >= goal ? el('span', { class: 'chip above', text: 'At the ' + t.label + ' goal' }) : null)));
    var grid = el('div', { class: 'result' });
    grid.append(stat('Score', fmt1(r.score), r.score >= goal ? 'At the ' + t.label + ' goal' : fmt1(goal - r.score) + ' under the ' + t.label + ' goal'));
    grid.append(stat('Right', String(r.correct)));
    grid.append(stat('Wrong', String(r.incorrect), r.skipped ? 'plus ' + r.skipped + ' skipped' : null));
    grid.append(stat('Boxes reached', r.reached + ' of ' + r.total, M.secs < 179 ? 'Finished at ' + mmss(M.secs) : null));
    res.append(grid);
    res.append(el('p', { class: 'small rd-ink2', text: r.wrong.length ? 'Go over each box marked in red or dashed: he reads the sentence aloud with all three words and says why the green one fits.' : 'No wrong picks. Next time, the same care at a slightly quicker pace.' }));
    var msg = el('p', { class: 'small muted', id: 'maMsg', text: 'Saving' }), again = el('button', { class: 'btn quiet', type: 'button', id: 'maRetry', hidden: true, text: 'Save again' });
    res.append(msg, el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'maBack', text: 'Done', onclick: leave }), again));
    function send() {
      again.hidden = true; msg.textContent = 'Saving';
      saveSession({
        kind: 'maze', passageId: M.pid, title: M.p.title, date: Hub.today(), seconds: Math.round(M.secs), total: r.total, reached: r.reached,
        correct: r.correct, incorrect: r.incorrect, skipped: r.skipped, score: r.score, repeat: !!M.prior, wrong: r.wrong
      }).then(function (out) { M.saved = out !== 'failed'; msg.textContent = savedText(out); again.hidden = out !== 'failed'; });
    }
    again.addEventListener('click', send);
    send();
    window.scrollTo(0, 0);
  }

  Hub.views.register('activity', {
    render: function (r) { aroot = r; try { r.style.setProperty('--navh', '0px'); } catch (e) { /* ignore */ } },
    show: function (arg) {
      stopAll(); R = null; M = null; aroot.replaceChildren();
      arg = arg || {};
      A = { kind: arg.kind, from: TOPS.indexOf(arg.from) >= 0 ? arg.from : 'reading' };
      var p = arg.passageId ? passage(arg.passageId) : null;
      if (!p || (arg.kind !== 'read' && arg.kind !== 'maze')) {
        A.kind = null;
        aroot.append(el('div', { class: 'rd-acthead' }, el('span', { class: 'what', text: 'Reading' }), exitButton()),
          el('div', { class: 'empty' }, el('p', { text: 'That passage is not available yet.' }), el('p', { class: 'small', text: 'Go back and start from Today or the Reading tab.' })));
        return;
      }
      if (arg.kind === 'read') buildRead(p, MODENAME[arg.mode] ? arg.mode : 'cold'); else buildMaze(p);
    },
    refresh: function () { /* never rebuild a running activity or a review */ },
    hide: function () { stopAll(); }
  });

  // for other modules (Progress) that want the reading picture
  Hub.reading = {
    state: S, target: function () { return target(S()); },
    next: function () { var st = S(); return { read: readQueue(st), maze: mazeQueue(st) }; },
    status: { fluency: fluencyStatus, maze: mazeStatus }
  };
})();

