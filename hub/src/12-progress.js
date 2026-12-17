
/* Progress: the parent's week-at-a-glance across every subject, math detail by lesson and by skill. Reading detail lives on the Reading tab.
   The week card steps back to any week since the hub started (Monday to Sunday), read from the data already saved for each day. */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, root, wkPick = null;   // wkPick: Monday of the week shown, null = this week

  function skillNames() {
    var names = {};
    var cfg = H.store.col('config').get('skills'); if (cfg && cfg.map) Object.keys(cfg.map).forEach(function (k) { names[k] = cfg.map[k].name || cfg.map[k]; });
    H.store.col('lessons').forEach(function (m) { if (m && m.skills) Object.keys(m.skills).forEach(function (k) { names[k] = m.skills[k]; }); });
    return names;
  }
  function finished() {
    var out = [];
    H.store.col('attempts').forEach(function (a, id) { if (a && a.finishedAt) out.push(Object.assign({ id: id }, a)); });
    out.sort(function (x, y) { return String(y.finishedAt).localeCompare(String(x.finishedAt)); });
    return out;
  }
  function skillStats() {               // newest attempts first; counts over the last 6 attempts that touched each skill
    var agg = {};
    var all = []; H.store.col('attempts').forEach(function (a, id) { if (a && a.summary && a.summary.bySkill) all.push(a); });
    all.sort(function (x, y) { return String(y.updatedAt).localeCompare(String(x.updatedAt)); });
    all.forEach(function (a) {
      Object.keys(a.summary.bySkill).forEach(function (k) {
        var v = a.summary.bySkill[k], s = agg[k] = agg[k] || { first: 0, total: 0, n: 0, last: a.updatedAt };
        if (s.n >= 6) return; s.n++; s.first += v[0]; s.total += v[1];
      });
    });
    return agg;
  }
  function level(s) {
    if (s.total < 4) return ['New', 'plain', ''];
    var r = s.first / s.total;
    if (r >= 0.85) return ['Solid', 'good', 'good'];
    if (r >= 0.6) return ['Shaky', 'warn', 'warn'];
    return ['Needs work', 'bad', 'bad'];
  }
  function stat(lab, v, sub) { return el('div', { class: 'stat' }, el('span', { class: 'label', text: lab }), el('span', { class: 'bignum', text: v }), sub ? el('span', { class: 'small muted', text: sub }) : null); }

  function attention() {
    var out = [], today = H.today(), names = skillNames();
    var pend = 0;                       // the same count as Needs you and Today: from his answers, in sets he can no longer change
    if (H.parent && H.parent.needs) pend = H.parent.needs().n;
    else H.store.col('attempts').forEach(function (a) { if (a && a.summary) pend += (a.summary.pending || 0) + (a.summary.flags || 0); });
    if (pend) out.push({ tone: 'info', title: pend + (pend === 1 ? ' answer is' : ' answers are') + ' waiting for you to check', body: 'Written answers and any "I think my answer is right" marks are on the Parent tab.', go: 'parent' });
    var fin = finished().filter(function (a) { return a.kind !== 'test'; });
    if (fin.length) {
      var a = fin[0], s = a.summary || {};
      if (s.total && s.first / s.total < 0.8) out.push({ tone: 'warn', title: (a.n ? 'Lesson ' + a.n : a.title) + ': ' + s.first + ' of ' + s.total + ' right on the first try', body: (s.firstMissPart ? 'Misses started in ' + s.firstMissPart + '. ' : '') + 'A practice set on the missed skills comes before the next lesson.' });
    }
    var st = skillStats(), weak = Object.keys(st).filter(function (k) { return st[k].total >= 4 && st[k].first / st[k].total < 0.6; }).sort(function (x, y) { return st[x].first / st[x].total - st[y].first / st[y].total; }).slice(0, 3);
    if (weak.length) out.push({ tone: 'warn', title: 'Weakest skills', body: weak.map(function (k) { return (names[k] || k) + ' (' + st[k].first + ' of ' + st[k].total + ')'; }).join('; ') + '.' });
    var tests = finished().filter(function (x) { return x.kind === 'test' && x.test && x.test.result === 'not_ready'; });
    if (tests.length) out.push({ tone: 'warn', title: tests[0].title + ': not ready yet', body: 'Score ' + tests[0].test.right + ' of ' + tests[0].test.total + ', time ' + H.fmt.mmss(tests[0].test.usedSec || 0) + '. Back to the lessons for the missed or slow skills, then a new two-day test.' });
    // quiet subjects over the last 4 planned days
    var quiet = {}, d = today, seen = 0;
    for (var i = 1; i <= 7 && seen < 4; i++) {
      d = H.addDays(today, -i); if (d < H.startDate()) break; var tasks = H.planFor(d); if (!tasks.length) continue; seen++;
      tasks.forEach(function (t) { var s2 = H.tasks.status(t, d).state; quiet[t.id] = quiet[t.id] || { label: t.label, planned: 0, done: 0 }; quiet[t.id].planned++; if (s2 === 'done' || s2 === 'doing') quiet[t.id].done++; });
    }
    var silent = Object.keys(quiet).filter(function (k) { return quiet[k].planned >= 2 && quiet[k].done === 0; }).map(function (k) { return quiet[k].label; });
    if (silent.length) out.push({ tone: 'warn', title: 'Nothing logged in the last few days', body: silent.join(', ') + '.' });
    if (!out.length) out.push({ tone: 'good', title: 'Nothing needs you right now', body: 'Results appear here as he works.' });
    return out;
  }

  function weekGrid(today, week) {
    var plan = H.plan(), ids = [], start = H.startDate();
    function onPlan(id, d) { var t = plan.tasks[id]; return !!t && (plan.days[H.dowKey(d)] || []).indexOf(id) >= 0 && !(t.from && d < t.from); }
    week.forEach(function (d) { (plan.days[H.dowKey(d)] || []).forEach(function (id) { if (ids.indexOf(id) < 0 && plan.tasks[id]) ids.push(id); }); });
    var g = el('div', { class: 'wgrid', role: 'table', 'aria-label': 'Week of ' + H.fmt.date(week[0]) + ' by subject' });
    g.append(el('span', { class: 'h' }));
    week.forEach(function (d) { g.append(el('span', { class: 'h' + (d === today ? ' now' : '') }, H.fmt.dow(d).slice(0, 2), el('span', { class: 'dn', text: String(+d.slice(8)) }))); });
    ids.forEach(function (id) {
      var t = Object.assign({ id: id }, plan.tasks[id]);
      g.append(el('span', { class: 'n', text: t.short || t.label }));
      week.forEach(function (d) {
        var planned = onPlan(id, d);
        var s = H.tasks.status(t, d).state, cls = 'c';
        if (s === 'done') cls += ' done'; else if (s === 'doing') cls += ' part'; else if (!planned || s === 'none' || d < start || d > today) cls += ' none'; else if (d < today) cls += ' miss';
        g.append(el('span', { class: cls, text: s === 'done' ? '✓' : '', title: (t.label) + ', ' + H.fmt.dow(d) + ' ' + H.fmt.date(d) + ': ' + (s === 'done' ? 'done' : s === 'doing' ? 'started' : / miss/.test(cls) ? 'missed' : (planned && s !== 'none' && d >= start && d >= today) ? 'planned' : 'not planned') }));
      });
    });
    return g;
  }

  function paint() {
    if (!root) return;
    var today = H.today(), kids = [], names = skillNames();
    // needs attention
    var at = el('div', { class: 'notes' });
    attention().forEach(function (n) {
      at.append(el('div', { class: 'note ' + n.tone }, el('h3', { text: n.title }), el('p', { class: 'small', style: 'color:var(--ink-2)', text: n.body }),
        n.go ? el('div', {}, el('button', { class: 'linkbtn', type: 'button', text: 'Open the Parent tab', onclick: function () { H.go(n.go); } })) : null));
    });
    kids.push(el('div', { class: 'card' }, el('h2', { text: 'Needs attention' }), at));
    // week (this week, or an earlier one picked with the arrows)
    var thisMon = H.weekOf(today)[0], firstMon = H.weekOf(H.startDate())[0];
    if (wkPick && (wkPick >= thisMon || wkPick < firstMon)) wkPick = null;
    var mon = wkPick || thisMon, isNow = mon === thisMon, sw = H.weekOf(mon);
    var wSec = 0, wQs = 0, wLes = 0, wBooks = 0, plan0 = H.plan();
    sw.forEach(function (d) {
      var ds = H.math.dayStats(d); wSec += ds.sec; wQs += ds.answered;
      var day = H.store.col('days').get(d); if (day && day.tasks) Object.keys(day.tasks).forEach(function (id) { var e = day.tasks[id]; if (e && e.done && plan0.tasks[id] && plan0.tasks[id].kind === 'book') wBooks++; });
    });
    finished().forEach(function (a) { var d = H.iso(new Date(a.finishedAt)); if (a.kind !== 'test' && d >= sw[0] && d <= sw[6]) wLes++; });
    function goWeek(m) { wkPick = (!m || m >= thisMon) ? null : m; paint(); var c = root && root.querySelector('.wkstep'); if (c) c.scrollIntoView({ block: 'nearest' }); }
    var range = H.fmt.date(sw[0]) + ' to ' + H.fmt.date(sw[6]);
    var step = el('div', { class: 'wkstep' },
      el('button', { type: 'button', class: 'wkarrow', 'aria-label': 'Earlier week', text: '‹', disabled: mon <= firstMon, onclick: function () { goWeek(H.addDays(mon, -7)); } }),
      el('div', { class: 'wkmid', 'aria-live': 'polite' }, el('b', { text: isNow ? 'This week' : (H.addDays(mon, 7) === thisMon ? 'Last week' : 'Week of ' + H.fmt.date(mon)) }), el('span', { text: range })),
      el('button', { type: 'button', class: 'wkarrow', 'aria-label': 'Later week', text: '›', disabled: isNow, onclick: function () { goWeek(H.addDays(mon, 7)); } }));
    var sum = el('div', { class: 'wksum' },
      el('span', {}, 'Math ', el('b', { text: H.math.hm(wSec) }), ', ' + wQs + (wQs === 1 ? ' question' : ' questions')),
      el('span', {}, el('b', { text: String(wLes) }), wLes === 1 ? ' lesson finished' : ' lessons finished'),
      el('span', {}, el('b', { text: String(wBooks) }), wBooks === 1 ? ' book task ticked' : ' book tasks ticked'));
    kids.push(el('div', { class: 'card' }, el('h2', { text: 'Week by subject' }), step, weekGrid(today, sw), sum,
      el('p', { class: 'small muted', text: 'Green: done. Yellow: started. Red tint: planned and missed. Dashed: not planned that day.' + (isNow ? '' : ' Past weeks are checked against today\u2019s plan, so a task added to the plan later can show as missed on days before it was added.') }),
      isNow ? null : el('div', {}, el('button', { class: 'linkbtn', type: 'button', text: 'Back to this week', onclick: function () { goWeek(null); } }))));
    var wk = H.weekOf(today), sec = 0, qs = 0;
    wk.forEach(function (d) { var ds = H.math.dayStats(d); sec += ds.sec; qs += ds.answered; });
    // math
    var fin = finished(), lessons = fin.filter(function (a) { return a.kind !== 'test'; }), q = H.math.queue();
    var recent = lessons.slice(0, 5), f = 0, t = 0; recent.forEach(function (a) { if (a.summary) { f += a.summary.first || 0; t += a.summary.total || 0; } });
    var kv = el('div', { class: 'kv' });
    kv.append(stat('Math time this week', H.math.hm(sec), qs + ' questions'), stat('First-try rate', t ? Math.round(f / t * 100) + '%' : 'No data', t ? 'last ' + recent.length + (recent.length === 1 ? ' lesson' : ' lessons') : 'after the first finished lesson'),
      stat('Lessons finished', String(lessons.length), (q.current ? 1 : 0) + q.waiting.length + ' waiting'));
    var mathCard = el('div', { class: 'card' }, el('h2', { text: 'Math' }), kv);
    if (fin.length) {
      var tb = el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Finished' }), el('th', { text: 'Lesson' }), el('th', { class: 'n', text: 'First try' }), el('th', { class: 'n', text: 'Time' }), el('th', { text: 'Misses start' }))));
      var body = el('tbody');
      fin.slice(0, 10).forEach(function (a) {
        var s = a.summary || {}, isT = a.kind === 'test';
        body.append(el('tr', {}, el('td', { class: 'num', text: H.fmt.date(H.iso(new Date(a.finishedAt))) }),
          el('td', { text: (a.n ? 'L' + a.n + ' ' : '') + a.title }),
          el('td', { class: 'n', text: isT && a.test ? a.test.right + ' / ' + a.test.total : (s.total ? s.first + ' / ' + s.total : '') }),
          el('td', { class: 'n', text: isT && a.test ? H.fmt.mmss(a.test.usedSec || 0) : H.math.hm(a.activeSec || 0) }),
          el('td', { text: isT && a.test ? (a.test.result === 'excellence' ? 'All correct inside ' + '50 min' : a.test.result === 'mastery' ? 'All correct in time' : 'Not ready') : (s.firstMissPart || 'No misses') })));
      });
      tb.append(body); mathCard.append(el('div', { class: 'tablewrap' }, tb));
    } else mathCard.append(el('div', { class: 'empty' }, el('b', { text: 'No finished lesson yet' }), el('span', { text: 'Each finished lesson lands here with the first-try score, the time it took, and the part where misses started.' })));
    kids.push(mathCard);
    // skills
    var st = skillStats(), keys = Object.keys(st).sort(function (x, y) { return (st[x].total < 4) - (st[y].total < 4) || st[x].first / Math.max(1, st[x].total) - st[y].first / Math.max(1, st[y].total); });
    if (keys.length) {
      var box = el('div', {});
      keys.forEach(function (k) {
        var s = st[k], lv = level(s), pct = s.total ? Math.round(s.first / s.total * 100) : 0;
        box.append(el('div', { class: 'skill' }, el('span', { class: 'nm', text: names[k] || k }),
          el('div', { class: 'meter ' + lv[2] }, el('i', { style: 'width:' + pct + '%' })),
          el('span', { class: 'ct' }, s.first + ' of ' + s.total + ' ', el('span', { class: 'pill ' + lv[1], text: lv[0] }))));
      });
      kids.push(el('div', { class: 'card' }, el('h2', {}, 'Skills ', el('small', { text: 'right on the first try, last 6 lessons that used each skill' })), box));
    }
    // miss reasons
    var why = {}, wtot = 0; H.store.col('attempts').forEach(function (a) { if (a && a.summary && a.summary.why) Object.keys(a.summary.why).forEach(function (k) { why[k] = (why[k] || 0) + a.summary.why[k]; wtot += a.summary.why[k]; }); });
    if (wtot) {
      var row = el('div', { class: 'row' });
      H.math.WHY.forEach(function (w) { if (why[w[0]]) row.append(el('span', { class: 'pill plain', text: w[1] + ': ' + why[w[0]] })); });
      kids.push(el('div', { class: 'card' }, el('h2', {}, 'Why he missed ', el('small', { text: 'his own reasons' })), row));
    }
    // book subjects
    var rows = [], plan = H.plan();
    H.store.col('days').forEach(function (d, date) { if (d && d.tasks) Object.keys(d.tasks).forEach(function (id) { var e = d.tasks[id]; if (e && e.done && plan.tasks[id]) rows.push({ date: date, label: plan.tasks[id].label, e: e }); }); });
    rows.sort(function (a, b) { return b.date.localeCompare(a.date); });
    var other = el('div', { class: 'card' }, el('h2', { text: 'Books and reading log' }));
    if (rows.length) {
      var tb2 = el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Date' }), el('th', { text: 'Task' }), el('th', { text: 'Detail' }), el('th', { class: 'n', text: 'Score' }), el('th', { class: 'n', text: 'Min' })))), b2 = el('tbody');
      rows.slice(0, 14).forEach(function (r) { b2.append(el('tr', {}, el('td', { class: 'num', text: H.fmt.date(r.date) }), el('td', { text: r.label }), el('td', { text: r.e.detail || '' }), el('td', { class: 'n', text: r.e.score != null && r.e.score !== '' ? (r.e.outOf ? r.e.score + ' / ' + r.e.outOf : String(r.e.score)) : '' }), el('td', { class: 'n', text: r.e.minutes ? String(r.e.minutes) : '' }))); });
      tb2.append(b2); other.append(el('div', { class: 'tablewrap' }, tb2));
    } else other.append(el('div', { class: 'empty' }, el('b', { text: 'Nothing ticked yet' }), el('span', { text: 'Wordly Wise, spelling, reading packages, Seerah and his own reading are ticked on the Today tab and listed here.' })));
    kids.push(other);
    kids.push(el('p', { class: 'small muted', text: 'Reading fluency and Maze results, with the 1 Dec goals, are on the Reading tab.' }));
    root.replaceChildren.apply(root, kids);
  }
  H.views.register('progress', { render: function (r) { root = r; wkPick = null; paint(); }, show: function () { wkPick = null; paint(); }, refresh: paint });
})();

