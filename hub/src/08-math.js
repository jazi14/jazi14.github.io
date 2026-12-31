
/* Math: lesson list, lesson player, timed test mode, Today provider. See ARCHITECTURE.md (Lesson format, Attempt). */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, C = window.NLHCheck;
  var WHY = [['setup', 'Set it up wrong'], ['arith', 'Arithmetic slip'], ['read', 'Misread the question'], ['rush', 'Went too fast'], ['new', 'Did not know the method']];
  var CONTENT = {};

  // ---------- data ----------
  function metas() {
    var out = []; H.store.col('lessons').forEach(function (m, id) { if (m && m.status !== 'archived') out.push(Object.assign({ id: id }, m)); });
    out.sort(function (a, b) { return (a.order || 0) - (b.order || 0) || fx(b) - fx(a) || String(a.id).localeCompare(String(b.id)); });
    return out;
  }
  function fx(m) { return /^FX-/.test(String(m.id)) ? 1 : 0; }
  function att(id) { return H.store.col('attempts').get(id) || null; }
  function queue() {
    var all = metas(), cur = null, waiting = [], done = [];
    all.forEach(function (m) { var a = att(m.id); if (a && a.finishedAt) done.push(m); else waiting.push(m); });
    cur = waiting.filter(function (m) { var a = att(m.id); return m.kind === 'test' && a && a.test && a.test.startedAt; })[0] || waiting[0] || null;
    waiting = waiting.filter(function (m) { return m !== cur; });
    done.sort(function (a, b) { return String(att(b.id).finishedAt).localeCompare(String(att(a.id).finishedAt)); });
    return { current: cur, waiting: waiting, done: done };
  }
  /* Sets in order (Taimoor, 16 Dec 2026: "only what he really needs to work on first will be unlocked, the rest stay
     locked till he finishes it"). On his page only the set at the front of the queue opens; every other unfinished set
     is locked and shows its place in line, wherever he tries to open it from. Finished sets stay open to look back at.
     Parent and tutor pages are never locked. config/hub.lockOrder false turns it off; his account cannot write
     config/hub. */
  function lockOn() {
    var r = window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as;
    return r !== 'parent' && r !== 'tutor' && (H.store.col('config').get('hub') || {}).lockOrder !== false;
  }
  var SKIP = {};                     // a front set that would not load, passed over on this page until it reloads
  function front() { var q = queue(); return [q.current].concat(q.waiting).filter(function (m) { return m && !SKIP[m.id]; })[0] || null; }
  function lockedFor(id) {
    if (!lockOn() || SKIP[id]) return false;
    var a = att(id); if (a && a.finishedAt) return false;
    var f = front(); return !(f && f.id === id);
  }
  function content(id) {
    if (CONTENT[id]) return Promise.resolve(CONTENT[id]);
    return H.store.get('content/' + id).then(function (L) { if (L) CONTENT[id] = L; return L; });
  }
  function flat(L) {
    var out = [], n = 0;
    (L.sections || []).forEach(function (s, si) { (s.items || []).forEach(function (it) { n++; out.push({ it: it, n: n, sec: s, si: si }); }); });
    return out;
  }
  function pkey(p) { return p.label || '_'; }
  function label(m) {
    if (m.kind === 'test') return 'Test' + (m.timed ? ', Day ' + m.timed.day + ' of ' + m.timed.of : '');
    if (m.kind === 'practice') return 'Practice';
    if (m.kind === 'review') return 'Review';
    if (m.kind === 'catchup') return 'Catch-up';
    return m.n ? 'Lesson ' + m.n : 'Lesson';
  }
  // A set's name for the parent and tutor: its kind and the date in its id (11 Dec 2026)
  var SETKIND = { CU: 'Daily practice', TH: 'Thinking set', XP: 'More practice', CK: 'Check-up' }, SETMON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function setName(m) {
    if (!m) return '';
    var id = String(m.id || ''), k = SETKIND[id.split('-')[0]], d = /(\d{4})-(\d{2})-(\d{2})(?:-R\d+)?$/.exec(id);
    var name = k || label(m), r = /-R(\d+)$/.exec(id);
    if (r) name += ', redo ' + r[1];
    return d && SETMON[+d[2] - 1] ? name + ' \u00b7 ' + (+d[3]) + ' ' + SETMON[+d[2] - 1] : name;
  }
  function hm(sec) { var m = Math.round(sec / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function dayStats(date) {
    var sec = 0, answered = 0, finished = [];
    H.store.col('attempts').forEach(function (a, id) {
      var d = a.days && a.days[date]; if (d) { sec += d.sec || 0; answered += d.answered || 0; }
      if (a.finishedAt && H.iso(new Date(a.finishedAt)) === date) finished.push(id);
    });
    return { sec: sec, answered: answered, finished: finished };
  }

  // ---------- scoring ----------
  function partOk(ps) { return !!ps && (ps.st === 'ok' || (ps.st === 'self-ok' && ps.rv !== 'no') || (ps.st === 'self-no' && ps.rv === 'ok')); }
  function partResolved(ps) { return !!ps && ['ok', 'out', 'self-ok', 'self-no', 'form'].indexOf(ps.st) >= 0; }
  function qFirst(it, Q) {            // every part right on the first check
    if (!Q || !Q.p) return false;
    return it.parts.every(function (p) {
      var ps = Q.p[pkey(p)];
      if (!partOk(ps)) return false;
      return p.ans.type === 'self' ? true : (ps.tries || 1) <= 1;
    });
  }
  function qAllOk(it, Q) { return !!Q && !!Q.p && it.parts.every(function (p) { return partOk(Q.p[pkey(p)]); }); }
  function summarize(L, A) {
    var items = flat(L), s = { total: items.length, done: 0, first: 0, fixed: 0, shown: 0, pending: 0, flags: 0, bySkill: {}, byPart: [], firstMissPart: null, why: {}, miss: [], firstIds: [], openIds: [] };
    (L.sections || []).forEach(function (sec) { s.byPart.push([0, 0, sec.items.length]); });
    items.forEach(function (x) {
      var Q = (A.q || {})[x.it.id];
      if (!Q || !Q.done) { s.openIds.push(x.it.id); return; }
      s.done++; s.byPart[x.si][1]++;
      var first = qFirst(x.it, Q), sk = x.it.skill || 'other';
      s.bySkill[sk] = s.bySkill[sk] || [0, 0]; s.bySkill[sk][1]++;
      if (first) { s.first++; s.byPart[x.si][0]++; s.bySkill[sk][0]++; s.firstIds.push(x.it.id); }
      else {
        s.miss.push([x.it.id, x.it.skill || null]);
        if (Q.shown || !qAllOk(x.it, Q)) s.shown++; else s.fixed++;
        if (!s.firstMissPart) s.firstMissPart = x.sec.name;
        if (Q.why) s.why[Q.why] = (s.why[Q.why] || 0) + 1;
      }
      if (Q.flag && !Q.flagDone) s.flags++;
      x.it.parts.forEach(function (p) { var ps = Q.p && Q.p[pkey(p)]; if (p.ans.type === 'self' && ps && !ps.rv) s.pending++; });
    });
    return s;
  }
  function gradeTest(L, A) {          // fill st for every part; returns {right, total}
    var right = 0, items = flat(L);
    items.forEach(function (x) {
      var Q = A.q[x.it.id] = A.q[x.it.id] || { p: {} }; Q.p = Q.p || {};
      var all = true;
      x.it.parts.forEach(function (p) {
        var ps = Q.p[pkey(p)] = Q.p[pkey(p)] || { v: '' };
        if (p.ans.type === 'self') { if (!ps.st || ps.st === 'pending') ps.st = 'self-ok'; return; }
        var r = C.check(p.ans, ps.v);
        ps.tries = 1;
        if (r.status === 'ok') ps.st = 'ok';
        else if (r.status === 'nudge') { ps.st = 'form'; ps.msg = r.msg; all = false; }
        else { ps.st = 'out'; if (r.status === 'bad') ps.unread = true; all = false; }
      });
      Q.done = true; Q.first = all; if (!all) Q.shown = true;
      if (all) right++;
    });
    return { right: right, total: items.length };
  }
  function testTiming(L, A) {
    var T = L.timed || {}, t0 = new Date(A.test.startedAt).getTime(), items = flat(L);
    function at(min) {
      var cut = t0 + min * 60000, answered = 0, reached = 0;
      items.forEach(function (x) {
        var Q = (A.q || {})[x.it.id], any = false, allp = true;
        x.it.parts.forEach(function (p) { var ps = Q && Q.p && Q.p[pkey(p)]; var ok = ps && ps.at && new Date(ps.at).getTime() <= cut && String(ps.v == null ? '' : ps.v) !== ''; if (ok) any = true; else allp = false; });
        if (any) reached = x.n; if (allp) answered++;
      });
      return { answered: answered, reached: reached };
    }
    var used = Math.round((new Date(A.test.finishedAt).getTime() - t0) / 1000);
    return { usedSec: used, atTarget: at(T.target || 50), atLimit: at(T.minutes || 60) };
  }
  function testResult(L, A, g, tm) {
    var T = L.timed || {}, limit = (T.minutes || 60) * 60, target = (T.target || 50) * 60, bar = T.retest ? target : limit;
    if (g.right === g.total && tm.usedSec <= target) return 'excellence';
    if (g.right === g.total && tm.usedSec <= bar) return 'mastery';
    return 'not_ready';
  }

  // ---------- catch-up loop (Taimoor, 12 Nov 2026) ----------
  // Every lesson question not right on the first try goes on his catch-up list. Each morning the builder writes a new
  // version of up to 6 of them (new numbers, or a new story for a word problem) as a catch-up set (kind 'catchup'),
  // which comes first in his next session. A new version right on the first try clears the original; otherwise it
  // stays on the list and another new version follows. Worked out from saved attempts and the sets' meta (items[].from).
  // kit/catchup.py applies the same rules for the builder.
  function catchupState() {
    var ms = metas(), by = {}, list = [];
    ms.forEach(function (m) {
      if (m.kind !== 'lesson') return;
      var A = att(m.id), s = A && A.summary; if (!s || !s.miss) return;
      var ids = s.miss.slice();
      if (A.finishedAt) (s.openIds || []).forEach(function (id) { ids.push([id, null]); });
      ids.forEach(function (x) {
        var Q = (A.q || {})[x[0]] || {}, key = m.id + '/' + x[0];
        by[key] = { key: key, lessonId: m.id, qid: x[0], n: m.n, title: m.title, skill: x[1], skillName: x[1] ? (m.skills || {})[x[1]] || x[1] : '',
          missedAt: Q.at || A.finishedAt || A.updatedAt, rounds: [], cleared: false, clearedAt: null, pending: null };
      });
    });
    ms.forEach(function (m) {
      if (m.kind !== 'catchup') return;
      var A = att(m.id), s = A && A.summary;
      (m.items || []).forEach(function (x) {
        var c = by[x.from]; if (!c) return;
        var Q = A && A.q && A.q[x.id];
        if (Q && Q.done && s) {
          var ok = (s.firstIds || []).indexOf(x.id) >= 0;
          c.rounds.push({ set: m.id, id: x.id, at: Q.at || A.updatedAt, ok: ok });
          if (ok && !c.cleared) { c.cleared = true; c.clearedAt = Q.at || A.updatedAt; }
        } else if (A && A.finishedAt) c.rounds.push({ set: m.id, id: x.id, at: A.finishedAt, ok: false });
        else c.pending = { set: m.id, id: x.id };
      });
    });
    Object.keys(by).forEach(function (k) { list.push(by[k]); });
    list.sort(function (a, b) { return String(a.missedAt).localeCompare(String(b.missedAt)); });
    return { open: list.filter(function (c) { return !c.cleared; }), cleared: list.filter(function (c) { return c.cleared; }), byKey: by };
  }

  // ---------- what comes after a lesson: the hub's suggestion (a parent or tutor decision wins) ----------
  var DEC = {
    move_on: ['Move on', 'Ready for the next lesson.'],
    practice_parts: ['Short practice, then move on', 'Move on after a short practice set (10 to 15 questions) on the weak parts.'],
    practice: ['Practice first', 'Stay on these skills: a practice set of 20 to 30 questions on what he missed, then the next lesson.'],
    redo: ['Redo the lesson', 'Redo the lesson: a new version with new numbers, starting again from the idea cards.'],
    retest: ['Practice, then retest', 'Not ready yet: a few days of practice on the missed and slow question types, then a new two-day retest.']
  };
  // L may be the content (section names) or just the meta; A is the attempt. Thresholds are Claude's proposal.
  function recommend(L, A) {
    if (!A || !A.q) return { code: null, text: 'Not started yet.', why: [] };
    var test = (L && L.kind === 'test') || A.kind === 'test';
    var s = (L && L.sections) ? summarize(L, A) : (A.summary || null);
    if (!s || !s.total) return { code: null, text: 'Not started yet.', why: [] };
    if ((L && L.kind === 'catchup') || A.kind === 'catchup') return { code: null, text: 'Catch-up set: each question right on the first try comes off his list; the others come back with new numbers.', why: [] };
    var names = (L && L.sections) ? L.sections.map(function (x) { return x.name; }) : null;
    var done = !!A.finishedAt, why = [];
    if (test) {
      var r = A.test && A.test.result;
      if (!done || !r) return { code: null, text: 'Test in progress.', why: [] };
      why.push(s.first + ' of ' + s.total + ' right' + (A.test.usedSec ? ', ' + hm(A.test.usedSec) + ' used' : '') + '.');
      if (r === 'not_ready') return { code: 'retest', text: DEC.retest[1], why: why };
      return { code: 'move_on', text: r === 'excellence' ? 'Excellent: all correct inside 50 minutes. Move on.' : 'Mastery: all correct inside 60 minutes. Move on, and keep these question types in reviews until he finishes inside 50.', why: why };
    }
    var weak = [];
    (s.byPart || []).forEach(function (b, i) {
      var nm = names ? names[i] : 'Part ' + String.fromCharCode(65 + i);
      var base = done ? b[2] : b[1];
      if (i === 0 && (!names || /review/i.test(nm))) { if (base && b[0] < base) why.push('Review part: ' + b[0] + ' of ' + base + ' right on the first try, so the older skill still needs work.'); return; }
      if (base >= 2 && b[0] / base < 0.6) weak.push(nm);
    });
    if (!done) return { code: null, text: 'In progress: ' + s.done + ' of ' + s.total + ' answered, ' + s.first + ' right on the first try so far.', why: weak.length ? ['Weak so far: ' + weak.join(', ') + '.'].concat(why) : why };
    var rate = s.first / s.total;
    why.unshift(s.first + ' of ' + s.total + ' right on the first try (' + Math.round(rate * 100) + '%).');
    if (weak.length) why.push('Under 60% on the first try: ' + weak.join(', ') + '.');
    if (((s.why || {}).new || 0) >= 3) why.push('He chose "Did not know the method" ' + s.why.new + ' times: go over those idea cards with him before more practice.');
    var missed = s.total - s.first;
    if (rate < 0.6) return { code: 'redo', text: DEC.redo[1], why: why };
    return { code: 'move_on', text: missed ? 'Move on. The ' + missed + (missed === 1 ? ' question he missed comes' : ' questions he missed come') + ' back as catch-up, with new numbers, until he gets each one right.' : 'Move on. Every question was right on the first try.', why: why };
  }

  // ---------- Today provider ----------
  H.tasks.register('math', {
    status: function (task, date) {
      var today = H.today(), ds = dayStats(date), goal = (H.mathGoal ? H.mathGoal(date) : (H.plan().mathMinutes || 35)) * 60;
      if (date !== today) {
        if (ds.finished.filter(function (id) { return !/^FX-/.test(id); }).length || ds.sec >= goal) return { state: 'done', title: 'Math', line: hm(ds.sec) + ', ' + ds.answered + ' questions' };
        if (ds.sec > 60) return { state: 'doing', title: 'Math', line: hm(ds.sec) };
        return { state: 'todo', title: 'Math', line: '' };
      }
      var q = queue(), cur = lockOn() ? front() || q.current : q.current;
      var doneToday = ds.finished.filter(function (id) { return !/^FX-/.test(id); }).length > 0 || ds.sec >= goal;
      var todayLine = ds.sec > 30 || ds.answered ? ' Today: ' + ds.answered + ' questions, ' + hm(ds.sec) + '.' : '';
      if (!cur) {
        if (doneToday) return { state: 'done', title: 'Math', line: 'Finished for today.' + todayLine };
        return { state: 'none', title: 'Math', line: H.store.col('lessons').size ? 'No lesson waiting. A new one arrives with the next build.' : 'No lesson is loaded yet.' };
      }
      var a = att(cur.id), s = a && a.summary, started = !!(a && (a.rev || a.test));
      var title = label(cur) + ': ' + cur.title, line;
      if (cur.kind === 'test') line = started ? 'In progress. The clock keeps running.' : (cur.timed ? cur.timed.minutes + ' minutes in one sitting, no checking until the end.' : 'Timed test.');
      else if (cur.kind === 'catchup') line = (cur.count || '') + ' questions you missed before, with new numbers. Then back to your lesson.' + todayLine;
      else line = (started && s ? 'Question ' + Math.min((s.done || 0) + 1, cur.count || s.total) + ' of ' + (cur.count || s.total) + '.' : (cur.count || '') + ' questions. Work on paper, type each answer.') + todayLine;
      return {
        state: doneToday ? 'done' : (started && ds.sec > 0 ? 'doing' : 'todo'), title: title, line: line,
        action: { label: doneToday ? 'Keep going' : (started ? 'Continue' : 'Start'), run: function () { H.go('lesson', { id: cur.id, from: 'today' }); } }
      };
    }
  });

  // ---------- Math tab ----------
  var listRoot;
  function renderList() {
    if (!listRoot) return;
    var q = queue(), kids = [];
    if (!H.store.col('lessons').size) {
      kids.push(el('div', { class: 'card' }, el('h2', { text: 'Math lessons' }),
        el('div', { class: 'empty' }, el('b', { text: H.store.mode === 'connecting' ? 'Loading lessons' : 'No lesson is loaded yet' }),
          el('span', { text: 'New lessons appear here when they are built. He works each one on paper and types his answers; the hub checks them and saves every question.' }))));
      listRoot.replaceChildren.apply(listRoot, kids); return;
    }
    var lk = lockOn();
    if (lk) { var fr = front(); if (fr && q.current && fr.id !== q.current.id) q = { current: fr, waiting: [q.current].concat(q.waiting).filter(function (m) { return m !== fr; }), done: q.done }; }
    function row(m, kind, i) {
      var a = att(m.id), s = a && a.summary, right = el('div', { class: 'row' }), sub = '';
      if (kind === 'wait' && lk && lockedFor(m.id)) {
        right.append(el('span', { class: 'pill plain', text: 'Locked' }));
        return el('div', { class: 'lrow locked', 'data-locked': m.id }, el('div', {}, el('div', { class: 't', text: '\ud83d\udd12 ' + (i + 2) + '. ' + label(m) + ': ' + m.title }),
          el('div', { class: 's', text: i === 0 ? 'Opens when you finish number 1' : 'Opens after number ' + (i + 1) })), right);
      }
      if (kind === 'done') {
        var tr = a.test && a.test.result;
        sub = 'Finished ' + H.fmt.date(H.iso(new Date(a.finishedAt))) + ' · first try ' + (s ? s.first : 0) + ' of ' + (s ? s.total : m.count) + ' · ' + hm(a.activeSec || (a.test && a.test.usedSec) || 0);
        if (tr) right.append(el('span', { class: 'pill ' + (tr === 'not_ready' ? 'warn' : 'good'), text: tr === 'excellence' ? 'Inside 50 minutes' : tr === 'mastery' ? 'All correct in time' : 'Back to practice' }));
        else if (s && s.total) right.append(el('span', { class: 'pill ' + (s.first / s.total >= 0.8 ? 'good' : 'warn'), text: Math.round(s.first / s.total * 100) + '%' }));
        right.append(el('button', { class: 'btn quiet', type: 'button', text: 'Look', onclick: function () { H.go('lesson', { id: m.id, from: 'math' }); } }));
      } else {
        var started = !!(a && (a.rev || a.test));
        sub = (m.count || '?') + ' questions' + (m.estMin ? ' · about ' + m.estMin + ' min of work' : '') + (started && s ? ' · ' + (s.done || 0) + ' done' : '');
        if (m.kind === 'test' && m.timed) sub = m.timed.minutes + '-minute sitting' + (m.timed.retest ? ' · retest, goal ' + m.timed.target + ' minutes' : '') + ' · ' + (m.count || '?') + ' questions';
        right.append(el('button', { class: 'btn' + (kind === 'cur' ? '' : ' ghost'), type: 'button', text: started ? 'Continue' : (kind === 'cur' ? 'Start' : 'Open'), onclick: function () { H.go('lesson', { id: m.id, from: 'math' }); } }));
      }
      if (window.HUB_CFG && H.answers && H.answers.allowed()) right.append(el('button', { class: 'btn quiet', type: 'button', text: 'Answers', 'data-answers': m.id, onclick: function () { H.go('answers', { id: m.id, from: 'math' }); } }));
      var num = kind === 'cur' ? '1. ' : kind === 'wait' ? (i + 2) + '. ' : '';
      return el('div', { class: 'lrow' }, el('div', {}, el('div', { class: 't', text: num + label(m) + ': ' + m.title }), el('div', { class: 's', text: sub })), right);
    }
    if (q.current) kids.push(el('div', { class: 'card', id: 'mathNow' }, el('h2', { text: lk ? 'Do this now' : 'Now' }),
      lk && q.waiting.length ? el('p', { class: 'hint', text: 'This is the only one open. The rest open one at a time, in this order, as you finish.' }) : null,
      el('div', { class: 'llist' }, row(q.current, 'cur'))));
    else kids.push(el('div', { class: 'card' }, el('h2', { text: 'Now' }), el('div', { class: 'empty' }, el('b', { text: 'No lesson waiting' }), el('span', { text: 'Every loaded lesson is finished. A new one arrives with the next build.' }))));
    if (q.waiting.length) kids.push(el('div', { class: 'card', id: 'mathWaiting' }, el('h2', { text: lk ? 'Locked until you finish number 1' : 'Waiting' }),
      adultView() && (H.store.col('config').get('hub') || {}).lockOrder !== false ? el('p', { class: 'hint', text: 'He sees these locked, in this order. Each one opens for him when the one before it is finished.' }) : null,
      el('div', { class: 'llist' }, q.waiting.map(function (m, i) { return row(m, 'wait', i); }))));
    if (q.done.length) kids.push(el('div', { class: 'card' }, el('h2', { text: 'Finished' }), el('div', { class: 'llist' }, q.done.map(function (m) { return row(m, 'done'); }))));
    var cu = catchupState();
    if (cu.open.length || cu.cleared.length) kids.splice(lk && q.current ? 1 : 0, 0, el('div', { class: 'card', id: 'cuCard' }, el('h2', { text: 'Catch-up list' }),
      el('p', { text: cu.open.length ? cu.open.length + (cu.open.length === 1 ? ' question is' : ' questions are') + ' still on your list. Each one comes back with new numbers until you get it right on the first try.' : 'Your list is empty. Every question you missed, you have now got right.' }),
      cu.cleared.length ? el('p', { class: 'hint', text: cu.cleared.length + (cu.cleared.length === 1 ? ' question has' : ' questions have') + ' come off the list so far.' }) : null));
    var map = (H.store.col('config').get('map') || {}).next || [], have = {};
    metas().forEach(function (m) { if (m.n) have[m.n] = true; });
    var next = map.filter(function (x) { return !(x.n && have[x.n]); }).slice(0, 6);
    if (next.length) kids.push(el('div', { class: 'card', id: 'comingNext' }, el('h2', { text: 'Coming next' }),
      el('p', { class: 'hint', text: 'New lessons are built a couple at a time from his results, so each one starts with review of what he missed.' }),
      el('div', { class: 'llist' }, next.map(function (x) {
        return el('div', { class: 'lrow' }, el('div', {}, el('div', { class: 't', text: (x.n ? 'Lesson ' + x.n + ': ' : '') + x.title }), x.strand ? el('div', { class: 's', text: x.strand }) : null), el('span', { class: 'pill plain', text: 'Not built yet' }));
      }))));
    listRoot.replaceChildren.apply(listRoot, kids);
  }
  H.views.register('math', { render: function (root) { listRoot = root; renderList(); }, show: renderList, refresh: renderList });

  // ---------- player ----------
  var root, P = null, ticker = null;
  function nowISO() { return H.now().toISOString(); }
  function newAttempt(m, L) {
    return { lessonId: m.id, kind: L.kind, title: L.title, n: L.n == null ? null : L.n, startedAt: nowISO(), updatedAt: nowISO(), finishedAt: null, rev: 0, activeSec: 0, days: {}, q: {}, summary: summarize(L, { q: {} }), review: { status: 'none' } };
  }
  function openLesson(arg) {
    stopTicker();
    var id = arg && arg.id, m = H.store.col('lessons').get(id);
    if (lockedFor(id)) { P = null; H.openSet = null; hereWatch(); sayWhere(); showLocked(arg); return; }
    lockedArg = null; P = null; hereWatch(); typeWatch(); H.openSet = id;
    root.replaceChildren(el('div', { class: 'ptop' }, el('div', { class: 'line' }, el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: function () { H.go((arg && arg.from) || 'today'); } }), el('span', { class: 'ttl', text: 'Opening' }))),
      el('div', { class: 'empty' }, el('span', { text: 'Loading the lesson.' })));
    if (!m) { fail('This lesson is not in the hub any more.', arg); return; }
    Promise.all([content(id), att(id) ? Promise.resolve(att(id)) : H.store.get('attempts/' + id)]).then(function (r) {
      var L = r[0], A = r[1];
      if (!L) { fail('The questions for this lesson have not finished loading. Try again in a minute.', arg, true); return; }
      delete SKIP[id];                       // it opens now: back in its place in line
      var local = H.ls.get('att.' + id), resync = false;
      if (!adultView()) {                  // what this device still owes the database for this set (17 Dec 2026)
        var un0 = unsent(id), ok0 = H.ls.get('attok.' + id) || 0, srv = A, items0 = flat(L);
        // While a whole record is owed, this page's own list can hold its unconfirmed copy (a save writes the list
        // before the database answers): that copy is no proof the database ever had the set.
        if (A && !un0['*'] && !((A.rev || 0) <= ok0)) H.ls.set('attok.' + id, A.rev || 0);
        if (local && local.lessonId === id) {
          if (!A) {
            if (ok0 && !un0['*'] && H.store._db) { setAside(id); settled(); local = null; }   // it was in the database before and no whole record is owed: an adult removed it, so it starts again
            else { A = local; resync = true; markUnsent(id, [], local.rev || 0, true); }   // it never arrived
          } else if ((local.rev || 0) > (A.rev || 0)) {
            A = H.clone(local); if (takeMarksInto(A, srv, items0)) A.summary = summarize(L, A);   // the device's copy is newer; an adult's marks made meanwhile stay, and his counts include them
            resync = true; markUnsent(id, Object.keys(local.q || {}), local.rev || 0, false, true);
          } else if (Object.keys(un0).length) {                         // a question's save never arrived: take those from this device
            var same = (local.rev || 0) === (A.rev || 0); A = H.clone(A); A.q = A.q || {};
            Object.keys(un0).forEach(function (q) { if (q !== '*' && q !== '+' && local.q && local.q[q] && (same || !A.q[q])) A.q[q] = H.clone(local.q[q]); });
            if (takeMarksInto(A, srv, items0)) A.summary = summarize(L, A);
            resync = true;
          }
        }
      }
      var fresh = !A;
      A = A ? H.clone(A) : newAttempt(Object.assign({ id: id }, m), L);
      A.q = A.q || {}; A.days = A.days || {};
      P = { id: id, m: m, L: L, A: A, items: flat(L), idx: 0, from: (arg && arg.from) || 'today', draft: {}, saved: !fresh, lastMs: H.ms(), lastTouch: H.ms(), unsavedTime: 0, test: L.kind === 'test', teachOpen: false };
      if (adultView()) P.A0 = H.clone(A);   // his attempt as opened: her own taps on her page change P.A, never this
      typeWatch();
      if (resync) flushUnsent();           // the owed parts go now, and again until the database confirms them
      if (P.test) return startTestView();
      var firstOpen = P.items.findIndex(function (x) { var Q = A.q[x.it.id]; return !(Q && Q.done); });
      if (A.finishedAt) { P.idx = 0; P.mode = 'end'; }
      else if (!A.rev) P.mode = 'intro';
      else { P.idx = firstOpen < 0 ? 0 : firstOpen; P.mode = 'q'; }
      startTicker(); paint();
    }).catch(function (e) { console.error(e); fail('The lesson could not be opened. Check the connection and try again.', arg); });
  }
  var lockedArg = null, lockedFront = null;
  function showLocked(arg) {
    var cur = front(), a = cur && att(cur.id), s = a && a.summary, total = cur ? (cur.count || (s && s.total) || 0) : 0, left = Math.max(0, total - ((s && s.done) || 0));
    lockedArg = arg; lockedFront = cur ? cur.id : null;
    root.replaceChildren(el('div', { class: 'ptop' }, el('div', { class: 'line' }, el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: function () { H.go((arg && arg.from) || 'math'); } }), el('span', { class: 'ttl', text: 'Locked' }))),
      el('div', { class: 'card', id: 'lockedSet' }, el('h2', { text: '\ud83d\udd12 This one is locked' }),
        cur ? el('p', {}, el('span', { text: 'Number 1 is ' }), el('b', { text: cur.title }), el('span', { text: '. Finish it first.' + (left ? ' It has ' + left + (left === 1 ? ' question' : ' questions') + ' left.' : '') }))
          : el('p', { text: 'Nothing is open for you right now.' }),
        el('p', { class: 'hint', text: 'Your sets open one at a time, in order.' }),
        cur ? el('button', { class: 'btn', type: 'button', id: 'lockedGo', text: 'Go to number 1', onclick: function () { H.go('lesson', { id: cur.id, from: (arg && arg.from) || 'math' }); } }) : null));
  }
  function fail(msg, arg, missing) {
    var f = missing && lockOn() && arg && arg.id ? front() : null, nx = null;
    if (f && f.id === arg.id) { var q = queue(); nx = [q.current].concat(q.waiting).filter(function (m) { return m && m.id !== arg.id && !SKIP[m.id]; })[0] || null; }
    if (nx) {          // number 1 would not open: never leave him with nothing to do (independent review 21)
      root.replaceChildren(el('div', { class: 'ptop' }, el('div', { class: 'line' }, el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: function () { H.go((arg && arg.from) || 'math'); } }), el('span', { class: 'ttl', text: 'Lesson' }))),
        el('div', { class: 'banner', text: msg }),
        el('div', { class: 'card', id: 'lockedSkip' }, el('p', { text: 'Tell your tutor or a parent that this set did not open. You can do the next one for now.' }),
          el('button', { class: 'btn', type: 'button', id: 'lockedNext', text: 'Open the next one', onclick: function () { SKIP[arg.id] = true; H.go('lesson', { id: nx.id, from: (arg && arg.from) || 'math' }); } })));
      return;
    }
    root.replaceChildren(el('div', { class: 'ptop' }, el('div', { class: 'line' }, el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: function () { H.go((arg && arg.from) || 'today'); } }), el('span', { class: 'ttl', text: 'Lesson' }))),
      el('div', { class: 'banner', text: msg }));
  }

  // ----- saving -----
  function touchDay() { var d = H.today(); P.A.days[d] = P.A.days[d] || { sec: 0, answered: 0 }; return P.A.days[d]; }
  /* Parent and tutor: their lesson page shows his lesson and his pad, but it never writes his attempt. Their copy is
     only a snapshot of his, so a save from it (time on the page, an idea card, a test answer locking as they move
     between questions) would write old values over his newer ones (independent review, 4 Dec 2026). */
  function adultView() { var r = (window.HUB_ME || {}).role; return r === 'parent' || r === 'tutor'; }
  /* Tutor guides (Taimoor, 4 Dec 2026): for each question, how to explain it simply with a real-world example, what
     to ask him in order, what to watch for and what his saved work shows. Rows guides/<lessonId> in the database,
     which his account cannot read; they are never in the public lesson files. Only a parent or tutor page asks for
     them. A practice question with no guide of its own shows the guide of the question it came back from. */
  var GUIDES = {}, WAITING = {}, guideOpen = { lesson: false };
  /* Answers under the question, for the parent and tutor only (Sehrish, 13 Dec 2026): always shown, so she never has
     to open the answer book for them. The worked steps are one tap away and stay open as she moves between
     questions, so his pad below is not pushed far down on long questions. */
  var stepsOpen = false;
  function answerBox(it) {
    if (!adultView()) return document.createDocumentFragment();          // never drawn on his page, whoever calls it
    var box = el('div', { class: 'anskey noprint', 'data-ans': it.id }, el('div', { class: 'ahead' }, el('b', { text: 'Answers' }), el('span', { text: 'For you only. He never sees this.' })));
    (it.parts || []).forEach(function (p) {
      var a = p.ans || {}, self = a.type === 'self', v = '';
      try {
        v = self ? String(a.model || '') : String(p.show || C.show(a) || '');
        if (/undefined|^null$|^NaN$/.test(v)) v = '';                     // an odd key: say there is none, never print junk
        var u = p.unit ? ' ' + String(p.unit) : '';
        if (v && !self && u && v.slice(-u.length) !== u) v += u;          // a key that already names its unit keeps one
      } catch (e) { v = ''; }
      box.append(el('div', { class: 'arow' + (self ? ' model' : '') }, el('span', { class: 'al', text: p.label ? p.label + ')' : '' }),
        el('span', {}, self ? el('span', { class: 'mk', text: 'Model answer: ' }) : null, el('span', { class: 'av', text: v || 'No key in this question' }))));
      if (P && !P.test) { try { box.append(typingLine(it, p)); } catch (e) { /* the key stays shown */ } }
    });
    var steps = (Array.isArray(it.a) ? it.a : typeof it.a === 'string' && it.a ? [it.a] : []).filter(function (t) { return typeof t === 'string' && t; });
    if (steps.length) {
      var d = el('details', { class: 'asteps' }, el('summary', { text: 'How to solve it' }), el('ol', {}, steps.map(function (t) { return el('li', { text: t }); })));
      if (stepsOpen) d.open = true;
      d.addEventListener('toggle', function () { stepsOpen = d.open; });
      box.append(d);
    }
    return box;
  }
  /* His typing, live in the Answers box of the parent's and tutor's lesson page (Taimoor, 16 Dec 2026: "I should be
     able to see it right away in the answer block"). His page sends each change to an answer and each Check over the
     live link (HubScratch.typed); nothing is stored by it, his saved attempt stays the record. Lessons and practice
     sets only, never a test. */
  function shownAns(p, v) {
    var ans = p.ans || {};
    if ((ans.type === 'choice' || ans.type === 'multi') && v !== '' && v != null) return (Array.isArray(v) ? v : [v]).map(function (i) { return String((ans.options || [])[i]); }).join(', ');
    return v == null ? '' : String(v);
  }
  /* Each message carries at (his clock: when he typed it, or when the part was checked, the same time his saved copy
     keeps), so the adult's page keeps the newest of the live messages and his saved attempt, and age (how long ago he
     typed it) for "is typing" (review 23). Never lets an error reach his saving. */
  function tellPart(it, p, v, ps, resend) {
    try {
      if (!P || P.test || adultView() || !window.HubScratch || !HubScratch.typed) return;
      var key = it.id + '|' + pkey(p), now = H.now().getTime(), at;
      P.typedAt = P.typedAt || {};
      P.typedSt = P.typedSt || {};
      if (ps && ps.st && ps.st !== 'nudge') at = Date.parse(ps.at) || now;
      else if (resend) at = P.typedAt[key] || now;
      else { at = P.typedAt[key] = now; P.typedSt[key] = ps && ps.st === 'nudge' ? 'nudge' : null; }   // a resend keeps "not graded" (review 24)
      HubScratch.typed({ lessonId: P.id, qid: it.id, part: pkey(p), v: shownAns(p, v), st: ps ? ps.st : null, tries: ps ? ps.tries || 0 : 0, at: at, age: Math.max(0, now - at) });
    } catch (e) { /* the live line is a nicety; his work saves regardless */ }
  }
  function tellChecked(it, Q) { it.parts.forEach(function (p) { var ps = Q.p && Q.p[pkey(p)]; if (ps && ps.st) tellPart(it, p, ps.v, ps); }); }
  setInterval(function () {      // an adult page opened while he is mid-answer gets what he has typed within 10 s
    if (!P || P.test || P.mode !== 'q' || adultView() || document.visibilityState === 'hidden') return;
    var x = P.items[P.idx], d = x && P.draft[x.it.id]; if (!d) return;
    var Q = P.A.q[x.it.id] || { p: {} };
    x.it.parts.forEach(function (p) {
      var k = pkey(p), ps = (Q.p || {})[k];
      if (d[k] == null || d[k] === '' || partResolved(ps) || (ps && JSON.stringify(ps.v) === JSON.stringify(d[k]))) return;
      tellPart(x.it, p, d[k], P.typedSt && P.typedSt[x.it.id + '|' + k] === 'nudge' ? { st: 'nudge', tries: 0 } : null, true);
    });
  }, 10000);
  var TYW = { id: null, stop: null, live: {}, chk: {}, iv: null };
  function typeWatch() {                   // parent and tutor: listen for his typing in the set they have open
    try {
      var want = P && adultView() && !P.test && window.HubScratch && HubScratch.typing ? P.id : null;
      if (TYW.id === want) return;
      if (TYW.stop) TYW.stop();
      clearInterval(TYW.iv);
      TYW = { id: want, stop: null, live: {}, chk: {}, iv: null };
      if (!want) return;
      var listen = function () {
        TYW.stop = HubScratch.typing(want, function (m) {
          if (!P || P.id !== want) return;
          var key = m.qid + '|' + m.part, chk = m.st && m.st !== 'nudge', box = chk ? TYW.chk : TYW.live, old = box[key];
          if (old && (chk ? later(old, m) : (old.at || 0) > (m.at || 0))) return;     // an older message arriving late never wins
          m.got = Date.now(); box[key] = m;
          paintTyping(m.qid);
        });
      };
      listen();
      TYW.iv = setInterval(function () {      // "is typing" turns to "typed, not checked" after a minute; his saved copy catches up
        if (!TYW.stop && TYW.id === want) listen();
        var x = P && P.mode === 'q' && P.items[P.idx]; if (x) paintTyping(x.it.id);
      }, 15000);
    } catch (e) { /* the live lines are a nicety; her lesson page opens regardless */ }
  }
  // checked states rank by tries first (a part only moves forward: 1st try, then 2nd), then by his clock (review 24)
  function later(a, b) { return (a.tries || 0) !== (b.tries || 0) ? (a.tries || 0) > (b.tries || 0) : (a.at || 0) > (b.at || 0); }
  function newerPart(a, b) { return !a ? b : !b ? a : (Date.parse(b.at) || 0) > (Date.parse(a.at) || 0) ? b : a; }
  function tailOf(v, n) { v = String(v || ''); n = n || 60; return v.length > n ? '…' + v.slice(-n) : v; }
  function typingLine(it, p) {
    var k = pkey(p), key = it.id + '|' + k, ans = p.ans || {}, self = ans.type === 'self', choice = ans.type === 'choice' || ans.type === 'multi';
    var Q0 = P && P.A0 && P.A0.q && P.A0.q[it.id], sA = P && att(P.id), sQ = sA && sA.q && sA.q[it.id];
    var ps = newerPart(Q0 && Q0.p && Q0.p[k], sQ && sQ.p && sQ.p[k]), psAt = ps ? Date.parse(ps.at) || 0 : 0;   // his saved copies only, never her own taps
    var lc = TYW.chk[key], lv = TYW.live[key];
    // the latest of his saved copy and the live messages (reviews 23 and 24: a live message can be lost or late)
    var saved = ps && ps.st && ps.st !== 'pending' ? { v: shownAns(p, ps.v), st: ps.st, tries: ps.tries || 1, at: psAt, ov: !!ps.ov } : null;
    var chk = lc && saved ? (later(saved, lc) ? saved : lc) : lc || saved;
    var typ = lv && lv.v !== '' && (!chk || lv.at > chk.at) ? lv : null;
    if (!typ && !chk && !lv && ps && !ps.st && ps.v != null && ps.v !== '') typ = { v: shownAns(p, ps.v), st: 'nudge', at: psAt, got: 0, age: 0 };
    var first = chk && chk.st === 'no' ? tailOf(chk.v, 12) : null;     // his wrong first try stays on the line while he types the second
    var line = el('div', { class: 'atyping', 'data-ty': key, role: 'status' }), narrow = (window.innerWidth || 1000) < 480;   // short words on a phone (review 24)
    if (typ) {
      var fresh = typ.st !== 'nudge' && Date.now() - (typ.got || 0) + (typ.age || 0) < 60000;
      line.classList.add('typing');
      if (fresh) line.append(el('span', { class: 'dot', 'aria-hidden': 'true' }));
      line.append(el('span', { class: 'lab', text: typ.st === 'nudge' ? (narrow ? 'Not graded:' : 'Not graded yet:') : fresh ? (self ? (narrow ? 'Writing:' : 'He is writing:') : choice ? (narrow ? 'Picked:' : 'He picked:') : (narrow ? 'Typing:' : 'He is typing:')) : (narrow ? 'Not checked:' : 'Typed, not checked:') }),
        el('span', { class: 'val', text: self ? tailOf(typ.v) : typ.v || '' }));
      if (first != null) line.append(el('span', { class: 'res', text: (narrow ? '1st: ' : '1st try: ') + first }));      // append(null) would print "null"
      else if (typ.st === 'nudge') line.append(el('span', { class: 'res', text: 'Form to fix' }));
      return line;
    }
    if (!chk) { line.classList.add('wait'); line.append(el('span', { class: 'lab', text: 'Not started yet' })); return line; }
    var res = chk.ov ? 'Accepted' : chk.st === 'ok' ? ((chk.tries || 1) <= 1 ? 'Right' : 'Right, 2nd try') : chk.st === 'no' ? 'Wrong, 1 try left' : chk.st === 'out' ? 'Wrong twice' : chk.st === 'form' ? 'Wrong form'
      : chk.st === 'self-ok' ? 'Says it matches' : chk.st === 'self-no' ? 'Says it differs' : '';
    line.classList.add(chk.ov || chk.st === 'ok' || chk.st === 'self-ok' ? 'chk' : 'bad');
    line.append(el('span', { class: 'lab', text: self ? (narrow ? 'Wrote:' : 'He wrote:') : (narrow ? 'Checked:' : 'He checked:') }), el('span', { class: 'val', text: self ? tailOf(chk.v) : chk.v || '' }));
    if (res) line.append(el('span', { class: 'res', text: res }));
    return line;
  }
  function paintTyping(qid) {
    if (!P || !root) return;
    var x = P.items.filter(function (y) { return y.it.id === qid; })[0]; if (!x) return;
    var esc = window.CSS && CSS.escape ? CSS.escape : function (t) { return String(t).split('"').join(''); };
    x.it.parts.forEach(function (p) {
      var old = root.querySelector('.atyping[data-ty="' + esc(qid + '|' + pkey(p)) + '"]'); if (!old) return;
      var nu = typingLine(x.it, p);
      if (nu.className !== old.className || nu.textContent !== old.textContent) old.replaceWith(nu);   // unchanged lines are left alone
    });
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function guideFor(id) {
    if (!adultView() || !id) return Promise.resolve(null);
    if (!GUIDES[id]) GUIDES[id] = H.store.get('guides/' + id).then(function (g) {
      setTimeout(function () { delete GUIDES[id]; }, g ? 600000 : 60000);   // the next question opened after 1 minute (no row) or 10 minutes reads it again
      var w = WAITING[id]; delete WAITING[id];                              // panels that failed for this lesson load now
      if (w) setTimeout(function () { w.forEach(function (x) { x.f(); }); }, 0);
      return g || null;
    }, function () {                                                        // a failed read is not "no guide"; held 5 s so repaints
      setTimeout(function () { delete GUIDES[id]; }, 5000);                 // do not read again at once (Try again reads at once)
      return { error: true };
    });
    return GUIDES[id];
  }
  function guideUsable(e) {
    if (!e || typeof e !== 'object') return false;
    function s(x) { return typeof x === 'string' && !!x; }
    function a(x) { return Array.isArray(x) ? x.some(s) : s(x); }
    return s(e.idea) || s(e.picture) || s(e.stuck) || a(e.ask) || a(e.watch) || a(e.his);
  }
  function guideParts(e, g, note) {
    function arr(x) { return Array.isArray(x) ? x.filter(function (t) { return typeof t === 'string' && t; }) : typeof x === 'string' && x ? [x] : []; }
    function lab(t) { return el('span', { class: 'glabel', text: t }); }
    function list(tag, xs) { return el(tag, {}, xs.map(function (t) { return el('li', { text: t }); })); }
    var out = [];
    e = e && typeof e === 'object' ? e : {};                               // no entry: say there is no guide yet
    if (typeof e.idea === 'string' && e.idea) out.push(lab('The idea'), el('p', { text: e.idea }));
    if (typeof e.picture === 'string' && e.picture) out.push(lab('Picture it'), el('p', { text: e.picture }));
    var ask = arr(e.ask), watch = arr(e.watch), his = arr(e.his);
    if (ask.length) out.push(lab('Ask him, in this order'), list('ol', ask));
    if (watch.length) out.push(lab('Watch for'), list('ul', watch));
    if (his.length) {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec((g && (g.asOf || g.at)) || ''), ok = m && MONTHS[+m[2] - 1] && +m[3] >= 1 && +m[3] <= new Date(+m[1], +m[2], 0).getDate(), when = ok ? ', as of ' + (+m[3]) + ' ' + MONTHS[+m[2] - 1] : '';
      out.push(el('div', { class: 'ghis' }, lab('From his saved work' + when), list('ul', his)));
    }
    if (typeof e.stuck === 'string' && e.stuck) out.push(lab('If he is stuck'), el('p', { text: e.stuck }));
    if (!out.length) return [el('p', { class: 'small muted', text: 'No guide for this question yet.' })];
    return note ? [el('p', { class: 'gfrom', text: note })].concat(out) : out;
  }
  // key: where to remember whether it is open (the lesson page keeps one setting for every question).
  // from: "L038/q3" on a practice question that came back from a lesson question.
  function guideBlock(lessonId, qid, key, store, from) {
    if (!adultView()) return document.createDocumentFragment();          // never drawn on his page, whoever calls it
    store = store || guideOpen;
    var d = el('details', { class: 'guide noprint', 'data-guide': qid }), body = el('div', { class: 'gbody' }, el('p', { class: 'small muted', text: 'Loading the guide.' }));
    d.append(el('summary', {}, el('span', { class: 'gtitle', text: 'How to guide him' }), el('span', { class: 'gnote', text: 'For you only. He never sees this.' })), body);
    if (store[key]) d.open = true;
    d.addEventListener('toggle', function () { store[key] = d.open; });
    function show(nodes) { body.replaceChildren.apply(body, nodes); }
    var queued = false;
    function retry() { show([el('p', { class: 'small muted', text: 'Loading the guide.' })]); load(); }
    function fail(id) {
      // reloads by itself when another panel's read succeeds: one entry per panel, and panels no longer on the page are dropped
      var list = (WAITING[id] || []).filter(function (x) { return x.d.isConnected; });
      if (!queued) { queued = true; list.push({ d: d, f: function () { queued = false; if (d.isConnected) retry(); } }); }
      WAITING[id] = list;
      show([el('p', { class: 'small muted', text: 'Could not load the guide. Check the connection, then tap Try again.' }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Try again', onclick: function () { delete GUIDES[id]; retry(); } })]);
    }
    function load() { guideFor(lessonId).then(function (g) {
      if (g && g.error) { fail(lessonId); return null; }
      var e = g && g.q && g.q[qid];
      if (guideUsable(e)) { show(guideParts(e, g)); return null; }        // an empty entry of its own falls back to the source guide
      var src = String(from || '').split('/');
      if (src.length !== 2) { show(guideParts(null)); return null; }
      return guideFor(src[0]).then(function (g2) {
        if (g2 && g2.error) { fail(src[0]); return; }
        var e2 = g2 && g2.q && g2.q[src[1]];
        if (!e2 || typeof e2 !== 'object') { show(guideParts(null)); return; }
        var n = (/^L0*(\d+)$/.exec(src[0]) || [])[1], qn = (/^q(\d+)$/.exec(src[1]) || [])[1];
        show(guideParts(e2, g2, 'This is the guide for the question this one came back from' + (n && qn ? ' (Lesson ' + n + ', question ' + qn + ')' : '') + '. The numbers here are different.'));
      });
    }).then(null, function () { show([el('p', { class: 'small muted', text: 'The guide for this question could not be shown.' })]); }); }
    load();
    return d;
  }
  function adultFresh() {                  // his newest saved attempt, before an adult moves to another question
    if (!adultView() || !P) return;
    var f = att(P.id); if (!f) return;
    P.A = H.clone(f); P.A.q = P.A.q || {}; P.A.days = P.A.days || {}; P.draft = {};
  }
  // ---- answers the database has not confirmed yet (17 Dec 2026) ----
  // attq.<set> on the device: { <question id>: save count, '*': the whole record is owed, '+': its top-level fields are }.
  // attok.<set>: the highest save count the database confirmed (so a set an adult removed is not brought back).
  var flushT = null, flushTry = 0, flushing = false;
  function unsent(id) { var u = H.ls.get('attq.' + id); return u && typeof u === 'object' ? u : {}; }
  function markUnsent(id, qids, rev, whole, top) {
    var u = unsent(id); (qids || []).forEach(function (q) { u[q] = rev; });
    if (whole) u['*'] = rev; if (top) u['+'] = rev;
    if (Object.keys(u).length) H.ls.set('attq.' + id, u);
  }
  function confirmSent(id, rev) {
    var u = unsent(id), left = {};
    Object.keys(u).forEach(function (k) { if (u[k] > rev) left[k] = u[k]; });
    if (Object.keys(left).length) H.ls.set('attq.' + id, left); else H.ls.del('attq.' + id);
    if (!(H.ls.get('attok.' + id) >= rev)) H.ls.set('attok.' + id, rev);
    settled();
  }
  function settled() { if (!H.ls.keys('attq.').length) { flushTry = 0; if (H.store.owed) { H.store.owed = false; H.store.repaint(); } } }
  function owe() { if (!H.store.owed) { H.store.owed = true; H.store.repaint(); } retryUnsent(); }
  function topOf(A, S) {                   // his own top-level fields; S: the database's copy as this page last saw it (may be null)
    var t = H.clone(A); delete t.q; delete t.review;
    if (!t.finishedAt) delete t.finishedAt;                      // never un-finish a set: he may have finished it on another device
    if (t.test && typeof t.test === 'object') {
      if (!t.test.finishedAt) delete t.test.finishedAt;
      if (S && S.test && S.test.result != null) { delete t.test.right; delete t.test.result; }   // a result is saved already; an adult may have changed it since
    }
    if (t.finishedAt && !(S && S.review && S.review.status === 'done'))                          // the finishing save carries the review status; an adult's "done" is never undone
      t.review = { status: t.summary && (t.summary.pending || t.summary.flags) ? 'pending' : 'none' };
    return t;
  }
  function setAside(id) {                  // an adult removed this set: keep the device's copy out of the way, never delete it
    var l = H.ls.get('att.' + id); if (l) H.ls.set('attgone.' + id, l);
    H.ls.del('att.' + id); H.ls.del('attq.' + id); H.ls.del('attok.' + id);
  }
  function retryUnsent() {
    if (flushT) return;
    var waitMs = [8000, 20000, 60000][Math.min(flushTry, 2)]; flushTry++;
    flushT = setTimeout(function () { flushT = null; flushUnsent(); }, waitMs);
  }
  function flushOne(id) {
    var un = unsent(id);
    if (!Object.keys(un).length) return Promise.resolve(true);
    // A whole record is owed: look at the database first (review 34). A save can land while its reply is lost, and an
    // adult may have marked the set since; then only a change is sent, never the whole old record over it.
    var look = un['*'] ? H.store.get('attempts/' + id).then(function (S) { return { S: S, read: true }; }) : Promise.resolve({ S: att(id), read: false });
    return look.then(function (r) { return sendOwed(id, r.S, r.read); }, function () { return false; });   // could not look: still owed
  }
  function sendOwed(id, S, read) {
    var un = unsent(id), open = !!(P && P.id === id);
    if (!Object.keys(un).length) return Promise.resolve(true);
    if (open && takeMarks(S)) { P.A.summary = summarize(P.L, P.A); H.ls.set('att.' + id, P.A); }   // marks an adult put on it meanwhile, and his counts with them
    var src = open ? P.A : H.ls.get('att.' + id);
    if (!src || (src.lessonId && src.lessonId !== id)) { H.ls.del('attq.' + id); settled(); return Promise.resolve(true); }   // nothing on this device to send
    var rev = src.rev || 0, job, marked = false;
    // behind: his page saved the database's copy later than this copy (he went on with this set on another device).
    // Save counts are per page, so the time of his last save decides; the count is used only for records without one.
    var behind = !!S && (S.hisAt && src.hisAt ? S.hisAt > src.hisAt : !open && (S.rev || 0) > rev);
    if (un['*'] && read && !S) job = H.store.put('attempts/' + id, src);       // the database has no record of this set: the whole record goes
    else {
      var delta = behind ? {} : topOf(src, S), qs = un['*'] ? Object.keys(src.q || {}) : Object.keys(un); delta.q = {};   // a retry always carries his top-level fields: the save that failed did
      qs.forEach(function (q) {
        if (q === '*' || q === '+' || !src.q || !src.q[q] || (behind && S && S.q && S.q[q])) return;
        var out = H.clone(src.q[q]);
        if (!open && S && S.q && marksOnto(out, S.q[q])) { delete out.first; if (S.q[q].shown !== undefined) out.shown = S.q[q].shown; }   // an adult marked it: the count stays as the adult's page left it
        delta.q[q] = out;
      });
      if (!open && S && S.q && src.q) marked = Object.keys(S.q).some(function (q) { return !!src.q[q] && marksOnto(H.clone(src.q[q]), S.q[q]); });
      if (marked) delete delta.summary;      // an adult marked something his copy has not got: only an open set can count again, so the adult's count stays
      if (!Object.keys(delta.q).length && Object.keys(delta).length === 1) { H.ls.del('attq.' + id); settled(); return Promise.resolve(true); }   // nothing of it is still needed
      job = H.store.patch('attempts/' + id, delta, { noCreate: true });
    }
    return job.then(function () {
      confirmSent(id, rev);
      if (src.finishedAt) { var l = H.ls.get('att.' + id); if (l && l.rev === rev) { H.ls.del('att.' + id); H.ls.del('attok.' + id); } }
      return true;
    }, function (e) {
      if (e && e.code === 'invalid_argument' && e.message === 'no such document') {   // the record is not in the database
        if (H.ls.get('attok.' + id) && !unsent(id)['*']) { setAside(id); settled(); return true; }   // it was there before and no whole record is owed: an adult removed it
        markUnsent(id, [], rev, true); return false;                  // it never arrived: the whole record goes next
      }
      return false;                                                   // a refusal or a passing error: still owed, tried again later
    });
  }
  function flushUnsent() {
    if (flushing || adultView() || !H.store._db) return Promise.resolve();
    var ids = H.ls.keys('attq.');
    if (!ids.length) { flushTry = 0; if (H.store.owed) { H.store.owed = false; H.store.repaint(); } return Promise.resolve(); }
    flushing = true;
    return Promise.all(ids.map(function (id) { return flushOne(id).then(null, function () { return false; }); })).then(function (r) {
      flushing = false;
      if (r.indexOf(false) >= 0) owe();
    });
  }
  H.flushUnsent = flushUnsent;
  // Marks a parent or tutor put on the set since this copy was opened. The database keeps them whatever his page sends
  // (keep_marks.sql); taking them here keeps his own counts right, which only the page can work out.
  function sameV(a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b); }
  function marksOnto(Q, so) {              // an adult's marks on the database's copy of a question (so), put on his copy (Q); true when one was taken
    var hit = false;
    if (!so || !Q || typeof so !== 'object' || typeof Q !== 'object') return false;
    Object.keys(so.p || {}).forEach(function (k) {
      var sp = so.p[k], ps = Q.p && Q.p[k];
      if (!sp || !ps || typeof sp !== 'object' || typeof ps !== 'object' || !sameV(sp.v, ps.v)) return;   // he has changed that answer
      if (sp.rv !== undefined && ps.rv !== sp.rv) { ps.rv = sp.rv; hit = true; }
      if (sp.ov === true && sp.st === 'ok' && sp.tries === 1 && (ps.ov !== true || ps.st !== 'ok' || ps.tries !== 1)) { ps.st = 'ok'; ps.tries = 1; ps.ov = true; hit = true; }
    });
    if (so.flagDone === true && Q.flagDone !== true && !!so.flag === !!Q.flag) { Q.flagDone = true; hit = true; }
    return hit;
  }
  function takeMarksInto(A, S, items) {
    var n = 0;
    if (!S || !A || S === A || !S.q || !A.q) return 0;
    items.forEach(function (x) {
      var so = S.q[x.it.id], Q = A.q[x.it.id];
      if (marksOnto(Q, so)) { if (so.shown !== undefined) Q.shown = so.shown; Q.first = qFirst(x.it, Q); n++; }
    });
    return n;
  }
  function takeMarks(S) { return P && P.A && !adultView() ? takeMarksInto(P.A, S, P.items) : 0; }
  function reviewNow(A, S) {
    var waits = !!(A.summary && (A.summary.pending || A.summary.flags));
    if (!waits && S && S.review && S.review.status === 'done') return H.clone(S.review);   // an adult has been through it and nothing waits
    return { status: waits ? 'pending' : 'none' };
  }
  function settleMarks(id) {               // he has finished: one fresh look for a mark this page had not seen yet
    if (adultView() || !H.store._db) return;
    H.store.get('attempts/' + id).then(function (S) {
      if (!S || !P || P.id !== id || !takeMarks(S)) return;
      save([], { review: reviewNow(P.A, S) });
    }, function () { /* the database keeps the marks either way */ });
  }
  window.addEventListener('online', function () { flushUnsent(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') flushUnsent(); });
  H.store.ready.then(function () { setTimeout(function () { if (!adultView() && H.ls.keys('attq.').length) { H.store.owed = true; H.store.repaint(); flushUnsent(); } }, 4000); });

  function save(qids, extra) {
    if (adultView()) {
      if (qids && qids.length) H.toast('Shown for you only. Answers typed on a parent or tutor account do not save to his record.');
      return Promise.resolve();
    }
    var A = P.A, d = H.today();
    takeMarks(att(P.id));                            // marks an adult has put on this set since this copy was opened
    H.lastSave = { id: P.id, t: Date.now(), q: (qids || []).slice() };   // read by the progress module's winning moments
    A.rev = (A.rev || 0) + 1; A.updatedAt = nowISO(); A.hisAt = A.updatedAt; A.summary = summarize(P.L, A);   // hisAt: only his page writes it
    if (extra && extra.review) extra.review = reviewNow(A, att(P.id));
    if (extra) Object.keys(extra).forEach(function (k) { A[k] = H.clone(extra[k]); });   // on his copy too: a whole-record save must carry them
    H.ls.set('att.' + P.id, A);
    var p, firstSave = !P.saved, un;
    markUnsent(P.id, qids, A.rev, firstSave);        // owed until the database confirms this save
    un = unsent(P.id);
    if (firstSave || un['*']) { P.saved = true; p = H.store.put('attempts/' + P.id, A); }
    else {
      var delta = { rev: A.rev, updatedAt: A.updatedAt, hisAt: A.hisAt, activeSec: Math.round(A.activeSec), summary: A.summary, days: {}, q: {} };
      if (un['+']) { delta = topOf(A, att(P.id)); delta.activeSec = Math.round(A.activeSec); delta.days = delta.days || {}; delta.q = {}; }   // an earlier save failed: every top-level field of his goes again
      delta.days[d] = H.clone(touchDay());
      Object.keys(un).forEach(function (id) { if (id !== '*' && id !== '+' && A.q[id]) delta.q[id] = H.clone(A.q[id]); });   // this question, and any still owed
      if (A.learn) delta.learn = H.clone(A.learn);
      if (extra) Object.keys(extra).forEach(function (k) { delta[k] = H.clone(extra[k]); });
      p = H.store.patch('attempts/' + P.id, delta);
    }
    P.unsavedTime = 0;
    var sid = P.id, srev = P.A.rev, sfin = !!P.A.finishedAt;   // as of this save: it can finish after he left the lesson
    return p.then(function () {
      confirmSent(sid, srev);
      var l = H.ls.get('att.' + sid); if (l && l.rev === srev && sfin) { H.ls.del('att.' + sid); H.ls.del('attok.' + sid); }
    }, function () { markUnsent(sid, [], srev, false, true); owe(); /* toast already shown; the device's copy keeps the work and it is sent again */ });
  }
  function startTicker() {
    stopTicker(); P.lastMs = H.ms(); P.lastTouch = H.ms();
    ticker = setInterval(tick, 1000);
  }
  function stopTicker() { if (ticker) clearInterval(ticker); ticker = null; }
  function tick() {
    if (!P) return stopTicker();
    var now = H.ms(), dt = (now - P.lastMs) / 1000; P.lastMs = now;
    if (P.test) { paintClock(); return; }
    if (adultView()) return;                                                      // her time is not his time
    if ((P.mode !== 'q' && P.mode !== 'learn') || document.visibilityState !== 'visible' || P.A.finishedAt) return;
    if (dt <= 0 || dt > 5 * (window.__HUB_SPEED__ || 1)) return;                 // tab was asleep
    if (now - P.lastTouch > 150000 * 1) return;                                   // idle for 2.5 minutes: stop counting
    if (P.mode === 'learn') {
      var lr = P.lv && P.A.learn && P.A.learn[lkey(P.lv.si)];
      if (lr) lr.sec = (lr.sec || 0) + dt;
      P.A.activeSec = (P.A.activeSec || 0) + dt; touchDay().sec += dt; P.unsavedTime += dt;
      if (P.unsavedTime >= 60 && P.saved) save([]);
      return;
    }
    var x = P.items[P.idx], Q = x && P.A.q[x.it.id];
    if (Q && Q.done) return;                                                      // reading feedback is not timed
    P.A.activeSec = (P.A.activeSec || 0) + dt; touchDay().sec += dt; P.unsavedTime += dt;
    if (x) { P.qsec = P.qsec || {}; P.qsec[x.it.id] = (P.qsec[x.it.id] || 0) + dt; }
    if (P.unsavedTime >= 60 && P.saved) save([]);
  }
  function flushTime() { if (P && !P.test && P.saved && P.unsavedTime > 3) save([]); }
  ['pointerdown', 'keydown', 'input'].forEach(function (ev) { document.addEventListener(ev, function () { if (P) P.lastTouch = H.ms(); }, true); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushTime(); });

  // ----- painting -----
  function qState(x) {
    var Q = P.A.q[x.it.id];
    if (!Q) return '';
    if (P.test && !P.A.finishedAt) return x.it.parts.every(function (p) { var ps = Q.p && Q.p[pkey(p)]; return ps && String(ps.v == null ? '' : ps.v) !== ''; }) ? 'saved' : (Q.p && Object.keys(Q.p).length ? 'part' : '');
    if (!Q.done) return Q.p && Object.keys(Q.p).length ? 'part' : '';
    if (qFirst(x.it, Q)) return 'first';
    return (Q.shown || !qAllOk(x.it, Q)) ? 'shown' : 'fixed';
  }
  function topBar(title, right) {
    var strip = el('div', { class: 'strip', role: 'tablist', 'aria-label': 'Questions' }), lastSec = -1;
    P.items.forEach(function (x, i) {
      if (x.si !== lastSec && lastSec >= 0) strip.append(el('span', { class: 'gap' }));
      lastSec = x.si;
      strip.append(el('button', { type: 'button', class: qState(x), 'data-qid': x.it.id, text: String(x.n), 'aria-current': (P.mode === 'q' && i === P.idx) ? 'true' : null, 'aria-label': 'Question ' + x.n, onclick: function () { leaveQuestion(); P.idx = i; P.mode = 'q'; paint(); } }));
    });
    var bar = el('div', { class: 'ptop' },
      el('div', { class: 'line' },
        el('button', { class: 'btn quiet', type: 'button', text: 'Exit', 'aria-label': 'Exit', onclick: exit }),
        el('span', { class: 'ttl', text: title }), right || null),
      strip);
    if (hereWatch()) {
      strip.classList.add('watching'); bar.append(el('div', { class: 'herebar fixed noprint', id: 'hereBar', role: 'status', 'aria-live': 'polite' }));
      var ln = bar.firstChild; ln.insertBefore(el('span', { class: 'hst noprint', role: 'status', 'aria-live': 'polite' }), ln.children[2] || null);   // shown only on a phone (compact header)
      hereShow(bar);
    }
    return bar;
  }
  /* ----- Where he is, for the parent and tutor (4 Dec 2026) -----
     The question he has open or is writing on is orange in the question strip, and a line under the strip says where he
     is ("He just moved to Question 7." for a few seconds after he moves), with a button to go there. Never on his screen. */
  var here = { id: null, stop: null, v: null }, other = { stop: null, v: null };
  // His page only: which set and question he has open, for the parent's and tutor's screens (HubScratch.say)
  function sayWhere(mode) {
    if (!window.HubScratch || !HubScratch.say || adultView()) return;
    if (!P) { HubScratch.say(null); return; }
    mode = mode || P.mode;
    var x = mode === 'q' ? P.items[P.idx] : null;
    HubScratch.say({ lessonId: P.id, qid: x ? x.it.id : null, n: x ? x.n : null, of: P.items.length, mode: mode });
  }
  function hereWatch() {
    var r = (window.HUB_ME || {}).role, want = P && (r === 'parent' || r === 'tutor') && window.HubScratch && HubScratch.where ? P.id : null;
    if (here.id !== want) {
      if (here.stop) here.stop();
      here = { id: want, stop: null, v: null };
      if (want) here.stop = HubScratch.where(want, function (v) { if (P && P.id === want) { here.v = v; hereShow(); } });
    }
    if (want && !other.stop && HubScratch.whereAny) other.stop = HubScratch.whereAny(function (v) { other.v = v; if (P) hereShow(); }) || null;
    if (!want && other.stop) { other.stop(); other = { stop: null, v: null }; }
    return !!want;
  }
  function hereShow(scope) {
    scope = scope || root; if (!scope || !P) return;
    var v = here.v, i = -1;
    if (v && v.qid) for (var k = 0; k < P.items.length; k++) if (P.items[k].it.id === v.qid) { i = k; break; }
    var show = i >= 0 && v.show;
    H.$$('.strip button[data-qid]', scope).forEach(function (b) {
      var on = show && b.getAttribute('data-qid') === v.qid;
      b.classList.toggle('here', on && v.fresh); b.classList.toggle('herewas', on && !v.fresh); b.classList.toggle('heremoved', on && v.fresh && v.moved);
      b.setAttribute('aria-label', 'Question ' + b.textContent + (on ? (v.fresh ? ', he is working here' : ', where he was last') : ''));
    });
    var bar = H.$('#hereBar', scope); if (!bar) return;
    var x = show ? P.items[i] : null, same = !!x && P.mode === 'q' && P.idx === i, name = !x ? '' : same ? 'this question' : 'Question ' + x.n;
    var say = !v || (!show && !v.ready) ? 'Checking where he is.' : !show ? 'He is not working in this lesson right now.'
      : v.fresh ? (v.moved ? 'He just moved to ' : 'He is on ') + name + '.'
      : v.left ? 'He left ' + name + '.'
      : v.saved ? 'He last wrote on ' + name + ', ' + v.agoText + '.'
      : 'He was last on ' + name + ', ' + v.agoText + '.';
    // he is not in this set but is live in another one: name it, with a button to go there (11 Dec 2026)
    // he is live in another set and not working in this one now: name it, with a button to go there; he is in this
    // set but on a page with no pad (first page, idea card, last page): say so (11 Dec 2026)
    var ov = other.v, ovLive = !!ov && ov.live && !!ov.lessonId, fresh = show && v.fresh;
    var away = ovLive && ov.lessonId !== P.id && !fresh, inHere = ovLive && ov.lessonId === P.id && !show, om = away ? H.store.col('lessons').get(ov.lessonId) : null;
    if (away) say = 'Not in this set. He is in ' + (om ? H.math.setName(Object.assign({ id: ov.lessonId }, om)) : 'a set not in his list') + (ov.mode === 'q' && ov.n ? ', question ' + ov.n : '') + '.';
    else if (inHere) say = 'He is in this set, ' + (ov.mode === 'learn' ? 'reading an idea card' : ov.mode === 'end' ? 'on its last page' : ov.mode === 'q' && ov.n ? 'question ' + ov.n : 'on its first page') + '.';
    bar.className = 'herebar fixed noprint' + (away ? ' away' : inHere ? '' : !show ? ' none' : v.fresh ? '' : ' was') + (show && v.fresh && v.moved ? ' moved' : '') + (show && v.fresh && v.writing ? ' writing' : '');
    bar.replaceChildren(el('span', { class: 'heredot', 'aria-hidden': 'true' }),
      el('span', { class: 'heretxt' }, say, show && v.fresh && v.writing ? el('b', { class: 'herenow', 'aria-hidden': 'true', text: ' Writing now.' }) : null));
    // the line has a fixed height, so showing or hiding the button never moves the pad below
    var go = away ? el('button', { class: 'btn ghost', type: 'button', id: 'hereOther', 'aria-label': 'Go to the set he is in', onclick: function () { H.go('lesson', { id: ov.lessonId, from: P ? P.from : 'today' }); } },
      el('span', { class: 'lg', text: 'Go there' }), el('span', { class: 'sm', text: 'Go there' })) : el('button', { class: 'btn ghost', type: 'button', id: 'hereGo', 'aria-label': x ? 'Go to Question ' + x.n : 'Go', onclick: function () { if (i < 0 || !P) return; P.idx = i; P.mode = 'q'; paint(); } },
      el('span', { class: 'lg', text: x ? 'Go to Question ' + x.n : 'Go' }), el('span', { class: 'sm', text: 'Go there' }));
    if (!away && (!x || same)) go.hidden = true;
    bar.append(go);
    // the compact header on a phone (17 Dec 2026): the same news in a few words under the set's name, with Go there
    var hs = H.$('.hst', scope);
    if (hs) {
      var nm = !x ? '' : same ? 'this question' : 'Q' + x.n, sh;
      if (away) sh = 'In ' + (om ? H.math.setName(Object.assign({ id: ov.lessonId }, om)) : 'another set') + (ov.mode === 'q' && ov.n ? ', Q' + ov.n : '');
      else if (inHere) sh = 'In this set, ' + (ov.mode === 'learn' ? 'idea card' : ov.mode === 'end' ? 'last page' : ov.mode === 'q' && ov.n ? 'Q' + ov.n : 'first page');
      else sh = !v || (!show && !v.ready) ? 'Checking where he is' : !show ? 'Not in this set now'
        : v.fresh ? (v.moved ? 'Just moved to ' : 'On ') + nm + (v.writing ? ', writing' : '')
        : v.left ? 'Left ' + nm : (v.saved ? 'Last wrote on ' : 'Was on ') + nm + ', ' + v.agoText;
      hs.className = 'hst noprint' + (away ? ' away' : inHere ? '' : !show ? ' none' : v.fresh ? '' : ' was');
      var hk = [el('i', { 'aria-hidden': 'true' }), el('span', { class: 'hstx', text: sh })];
      if (!go.hidden) hk.push(el('button', { class: 'hstgo', type: 'button', text: 'Go there', onclick: function () { go.click(); } }));
      hs.replaceChildren.apply(hs, hk);
    }
  }
  function exit() { leaveQuestion(); flushTime(); stopTicker(); var from = P ? P.from : 'today'; P = null; hereWatch(); sayWhere(); H.go(from); }
  function paint() {
    if (!P) return;
    if (adultView() && P.mode === 'q' && P.adultIdx !== P.idx) { adultFresh(); P.adultIdx = P.idx; }   // any way she moves, she sees his newest work
    if (P.mode === 'q' && !P.test && !readOnly() && !adultView()) {
      var cx = P.items[P.idx];
      if (cx && cx.sec.learn && !learnSeen(cx.si)) { leaveQuestion(); P.mode = 'learn'; P.lv = { si: cx.si, step: 0, ex: 0, back: null }; countOpen(cx.si); }
    }
    sayWhere();
    if (P.mode === 'learn') return paintLearn();
    if (P.mode === 'intro') return paintIntro();
    if (P.mode === 'end') return paintEnd();
    paintQuestion();
  }
  function sceneBlock(L) {
    if (!L.scene) return null;
    return el('div', { class: 'scene' }, el('h3', { text: L.scene.title || 'Where you will see this' }), (L.scene.text || []).map(function (t) { return el('p', { text: t }); }), L.scene.ask ? el('p', { class: 'ask', text: L.scene.ask }) : null);
  }
  function teachBlock(L) {
    if (!L.teach || !L.teach.length) return null;
    return el('div', { class: 'card teach' }, el('h2', { text: 'The rule and worked examples' }), L.teach.map(function (t) {
      return el('div', { class: 'teach' }, el('h3', { text: t.h || '' }), (t.text || []).map(function (x) { return el('p', { class: 'qtext', style: 'font-size:1.05rem', text: x }); }),
        (t.ex || []).map(function (ex) { return el('div', { class: 'ex' }, el('b', { text: ex.q }), el('ol', {}, (ex.steps || []).map(function (s) { return el('li', { text: s }); }))); }));
    }));
  }
  function paintIntro() {
    var L = P.L, s = P.A.summary || {};
    var parts = el('div', { class: 'partlist' }, (L.sections || []).map(function (sec) { return el('div', {}, el('span', {}, sec.name, sec.learn ? el('small', { class: 'idea', text: 'Idea: ' + sec.learn.title }) : null), el('span', { class: 'num muted', text: sec.items.length + (sec.items.length === 1 ? ' question' : ' questions') })); }));
    var est = P.items.reduce(function (a, x) { return a + (x.it.min || 0); }, 0);
    root.replaceChildren(
      topBar(label(P.m)),
      el('div', {}, el('h1', { text: L.title }), L.note ? el('p', { class: 'hint', style: 'margin-top:6px', text: L.note }) : null),
      L.kind === 'catchup' ? el('div', { class: 'card' }, el('h2', { text: 'Catch-up' }), el('p', { text: 'These are questions you missed before, with new numbers or a new story. Get one right on the first try and it comes off your list. If not, it comes back another day in a new way. Work on paper, then type the answer.' })) : null,
      sceneBlock(L), hasLearn(L) ? el('div', { class: 'card' }, el('h2', { text: 'How this lesson works' }), el('p', { text: 'Each new part starts with a short picture lesson: where people use the idea, the idea step by step, and a worked example from real life. Read it, try the example on paper, then answer the questions. You can open the idea again from any question.' })) : teachBlock(L),
      el('div', { class: 'card' }, el('h2', { text: P.items.length + ' questions, easiest to hardest' }), parts,
        est ? el('p', { class: 'small muted', text: 'About ' + hm(est * 60) + ' of work. You can stop any time and continue later; every answer is saved.' }) : null,
        el('p', { class: 'hint', text: L.instructions || '' }),
        el('div', { class: 'actions' }, el('button', { class: 'btn big', type: 'button', id: 'lessonStart', text: P.A.rev ? 'Continue' : 'Start question 1', onclick: function () { H.sound(); var i = P.items.findIndex(function (x) { var Q = P.A.q[x.it.id]; return !(Q && Q.done); }); P.idx = i < 0 ? 0 : i; P.mode = 'q'; paint(); } }))));
    Array.prototype.slice.call(root.childNodes).forEach(function (n) { if (n.nodeType === 3 && n.data === 'null') n.remove(); }); // an empty slot printed the word null
    window.scrollTo(0, 0);
  }
  // ----- New idea cards: the picture lesson that opens a part (section.learn) -----
  function lkey(si) { return 's' + si; }
  function hasLearn(L) { return (L.sections || []).some(function (s) { return !!s.learn; }); }
  function learnSeen(si) { var l = P.A.learn && P.A.learn[lkey(si)]; return !!(l && l.at); }
  function shortPart(sec) { return String(sec.name || '').split(':')[0]; }
  function countOpen(si) {
    if (readOnly()) return;
    var A = P.A; A.learn = A.learn || {};
    var l = A.learn[lkey(si)] = A.learn[lkey(si)] || { sec: 0, opens: 0 };
    l.opens = (l.opens || 0) + 1;
  }
  function openLearn(si, back) {
    leaveQuestion();
    var sec = P.L.sections[si], seen = learnSeen(si), exN = sec.learn.example ? sec.learn.example.steps.length : 0;
    P.mode = 'learn'; P.lv = { si: si, step: 0, ex: seen || readOnly() ? exN : 0, back: back };
    countOpen(si); paint();
  }
  function svgImg(svg, alt) { return el('img', { class: 'lfig', alt: alt || 'Picture', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg || '') }); }
  // o.all: everything at once (the answer book). Otherwise o.step, o.ex and the o.nav / o.more callbacks.
  function learnBody(sec, o) {
    var Ln = sec.learn, steps = Ln.steps || [], ex = Ln.example || null, all = !!o.all, out = [];
    var step = all ? steps.length - 1 : Math.max(0, Math.min(o.step || 0, steps.length - 1));
    var exShown = all ? (ex ? ex.steps.length : 0) : (o.ex || 0);
    out.push(el('div', { class: 'lhead' }, el('span', { class: 'pill', text: 'New idea' }), el('span', { class: 'pill plain', text: sec.name })));
    out.push(el('h1', { class: 'ltitle', text: Ln.title }));
    if (Ln.where && Ln.where.length) out.push(el('div', { class: 'scene' }, el('h3', { text: 'Where people use this' }), Ln.where.map(function (t) { return el('p', { text: t }); })));
    function frame(f, i) {
      var box = el('div', { class: 'card lframe', 'data-step': String(i + 1) }, el('figure', { class: 'lfigwrap' }, svgImg(f.svg, f.alt)), el('p', { class: 'ltext', text: f.text }));
      if (steps.length > 1) {
        var dots = el('div', { class: 'ldots', 'aria-label': 'Picture ' + (i + 1) + ' of ' + steps.length }, steps.map(function (_, k) { return el('span', { class: k === i ? 'on' : '' }); }));
        if (o.nav) box.append(el('div', { class: 'lnav' },
          el('button', { class: 'btn quiet', type: 'button', id: 'learnBack', text: 'Back', disabled: i === 0, onclick: function () { o.nav(i - 1); } }), dots,
          el('button', { class: 'btn', type: 'button', id: 'learnNext', text: 'Next picture', hidden: i === steps.length - 1, onclick: function () { o.nav(i + 1); } })));
        else box.append(dots);
      }
      return box;
    }
    if (all) steps.forEach(function (f, i) { out.push(frame(f, i)); });
    else if (steps.length) out.push(frame(steps[step], step));
    var lastFrame = step >= steps.length - 1;
    if (ex && (all || lastFrame)) {
      var card = el('div', { class: 'card lex', id: 'learnEx' }, el('h2', { text: 'Worked example' }), el('p', { class: 'qtext', text: ex.q }));
      if (!all && exShown < ex.steps.length) card.append(el('p', { class: 'hint', text: exShown ? 'Check the step against your paper, then go on.' : 'Try it on paper first. Then show one step at a time.' }));
      if (exShown) card.append(el('ol', { class: 'lsteps' }, ex.steps.slice(0, exShown).map(function (t) { return el('li', { text: t }); })));
      if (exShown < ex.steps.length && o.more) card.append(el('div', {}, el('button', { class: 'btn ghost', type: 'button', id: 'learnStep', text: exShown ? 'Show the next step' : 'Show the first step', onclick: o.more })));
      else card.append(el('p', { class: 'lans' }, el('b', { text: 'Answer: ' }), ex.answer));
      out.push(card);
      if (exShown >= ex.steps.length && sec.desc) out.push(el('div', { class: 'lrule' }, el('b', { text: 'Remember' }), el('p', { text: sec.desc })));
    }
    return out;
  }
  function paintLearn() {
    var lv = P.lv, sec = P.L.sections[lv.si], ro = readOnly();
    var exN = sec.learn.example ? sec.learn.example.steps.length : 0, nSteps = (sec.learn.steps || []).length;
    var ready = ro || learnSeen(lv.si) || (lv.step >= nSteps - 1 && lv.ex >= exN);
    function keep() { var y = window.scrollY; paintLearn(); window.scrollTo(0, y); }
    var kids = [topBar(label(P.m) + (P.L.title ? ': ' + P.L.title : ''))].concat(learnBody(sec, {
      step: lv.step, ex: lv.ex,
      nav: function (i) { lv.step = Math.max(0, Math.min(i, nSteps - 1)); paintLearn(); var f = H.$('.lframe', root); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'start' }); },
      more: function () { lv.ex = Math.min(exN, lv.ex + 1); keep(); }
    }));
    var goText = lv.back != null ? 'Back to question ' + P.items[lv.back].n : 'Start the ' + shortPart(sec) + ' questions';
    kids.push(el('div', { class: 'actions' }, ready ? el('button', { class: 'btn big', type: 'button', id: 'learnGo', text: goText, onclick: finishLearn })
      : el('span', { class: 'hint', text: 'Go through the pictures and the worked example. Then the questions open.' })));
    root.replaceChildren.apply(root, kids);
  }
  function finishLearn() {
    var lv = P.lv;
    if (!readOnly()) {
      var A = P.A; A.learn = A.learn || {};
      var l = A.learn[lkey(lv.si)] = A.learn[lkey(lv.si)] || { sec: 0, opens: 1 };
      if (!l.at) l.at = nowISO();
      save([]);
    }
    if (lv.back != null) P.idx = lv.back;
    P.mode = 'q'; P.lv = null; paint();
  }
  function figBlock(it) {
    var out = [];
    (it.figs || []).forEach(function (f) {
      var img = el('img', { alt: f.alt || 'Figure', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(f.svg || '') });
      out.push(el('figure', { class: 'fig', style: 'margin:0' }, img, f.label ? el('figcaption', { text: f.label }) : null));
    });
    if (it.table && it.table.rows) {
      var t = el('table', {}, it.table.head ? el('thead', {}, el('tr', {}, it.table.head.map(function (h) { return el('th', { text: String(h) }); }))) : null,
        el('tbody', {}, it.table.rows.map(function (r) { return el('tr', {}, r.map(function (c) { return el('td', { text: String(c) }); })); })));
      out.push(el('div', { class: 'qtable' }, t));
    }
    return out;
  }
  function readOnly() { return !!P.A.finishedAt; }
  function leaveQuestion() {
    if (!P || P.mode !== 'q') return;
    if (adultView()) return;
    if (P.test) lockTestAnswers();
    var x = P.items[P.idx]; if (!x) return;
    var add = P.qsec && P.qsec[x.it.id];
    if (add) { var Q = P.A.q[x.it.id] = P.A.q[x.it.id] || { p: {} }; Q.sec = Math.round((Q.sec || 0) + add); P.qsec[x.it.id] = 0; }
  }
  function draftOf(qid) { return P.draft[qid] = P.draft[qid] || {}; }

  function paintQuestion() {
    var x = P.items[P.idx], it = x.it, L = P.L, A = P.A, Q = A.q[it.id] || { p: {} }, ro = readOnly(), test = P.test;
    var answeredCount = P.items.filter(function (y) { var q = A.q[y.it.id]; return q && q.done; }).length;
    var right = test ? el('span', { class: 'tclock', id: 'testClock', text: '' }) : el('span', { class: 'count', text: answeredCount + ' / ' + P.items.length });
    if (!test && window.HubNudge) right = HubNudge.withButton(right, { key: P.id + '.' + it.id, lessonId: P.id, qid: it.id, item: it, now: (it.parts.filter(function (p) { return !partResolved(Q.p && Q.p[pkey(p)]) && p.ans.type !== 'self'; })[0] || {}).label || '', min: it.min || 3, done: ro || !!Q.done, label: 'Question ' + x.n,
      wrong: it.parts.filter(function (p) { var ps = Q.p && Q.p[pkey(p)]; return ps && ps.st === 'no'; }).map(pkey),
      wrongAt: it.parts.reduce(function (m, p) { var ps = Q.p && Q.p[pkey(p)]; return ps && ps.st === 'no' && ps.at > m ? ps.at : m; }, '') });
    var card = el('div', { class: 'qcard', id: 'qcard' });
    var head = el('div', { class: 'qhead' }, el('span', { class: 'qn', text: 'Question ' + x.n }), el('span', { class: 'pill plain', text: x.sec.name }));
    if (it.real) head.append(el('span', { class: 'pill', text: 'Real job' }));
    if (it.stretch) head.append(el('span', { class: 'pill', text: 'Stretch' }));
    if (it.tag && (ro || H.parent.unlocked)) head.append(el('span', { class: 'pill plain', text: it.tag }));
    card.append(head, el('div', { class: 'qtext', text: it.q }));
    figBlock(it).forEach(function (f) { card.append(f); });
    var partsBox = el('div', { class: 'parts' }), autoOpen = it.parts.some(function (p) { return p.ans.type !== 'self' && !partResolved(Q.p[pkey(p)]); });
    it.parts.forEach(function (p) { partsBox.append(partRow(it, p, Q, ro, test, autoOpen)); });
    card.append(partsBox);
    var sym = el('div', { class: 'symbar', id: 'symbar', hidden: true }); card.append(sym);
    var fb = el('div', { id: 'qfb' }); card.append(fb);
    if (adultView() && (!test || P.A.finishedAt)) {                     // a timed test: only once he has finished the day
      try { card.append(answerBox(it)); } catch (e) { console.warn('answers box skipped', e); }   // never stops her page
    }
    if (adultView() && !test) card.append(guideBlock(P.id, it.id, 'lesson', null, it.from));
    var kids = [topBar(label(P.m) + (L.title ? ': ' + L.title : ''), right)];
    if (!test && x.sec.learn) {
      kids.push(el('div', {}, el('button', { class: 'linkbtn', type: 'button', id: 'learnAgain', text: 'See the idea for ' + shortPart(x.sec) + ' again', onclick: function () { openLearn(x.si, P.idx); } })));
    } else if (!test && L.teach && L.teach.length && !ro) {
      kids.push(el('div', {}, el('button', { class: 'linkbtn', type: 'button', text: P.teachOpen ? 'Hide the rule and examples' : 'Show the rule and examples', onclick: function () { P.teachOpen = !P.teachOpen; paint(); } })));
      if (P.teachOpen) kids.push(teachBlock(L));
    }
    kids.push(window.HubScratch ? HubScratch.layout(card, { key: P.id + '.' + it.id, lessonId: P.id, qid: it.id, label: 'Question ' + x.n, text: it.q }) : card);
    root.replaceChildren.apply(root, kids);
    paintFeedback();
    if (test) paintClock();
    var cur = H.$('.strip button[aria-current="true"]', root); if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
    window.scrollTo(0, 0);
  }

  function partRow(it, p, Q, ro, test, autoOpen) {
    var k = pkey(p), ps = Q.p[k] || null, ans = p.ans, d = draftOf(it.id);
    var locked = ro || (ps && partResolved(ps)) || (test && !!P.A.finishedAt) || (test && !!(ps && ps.lock));
    var cls = 'prow';
    if (ps && !test) cls += ps.st === 'ok' || ps.st === 'self-ok' ? ' ok' : ps.st === 'out' || ps.st === 'self-no' ? ' out' : ps.st === 'no' ? ' no' : '';
    if (ps && test && P.A.finishedAt) cls += ps.st === 'ok' ? ' ok' : ' out';
    var row = el('div', { class: cls, 'data-part': k });
    if (p.label || p.prompt) row.append(el('div', { class: 'pp' }, p.label ? el('b', { text: p.label + ')' }) : null, p.prompt || ''));
    var val = d[k] != null ? d[k] : (ps && ps.v != null ? ps.v : '');
    if (ans.type === 'choice' || ans.type === 'multi') {
      var sel = ans.type === 'multi' ? (Array.isArray(val) ? val.slice() : []) : (val === '' ? null : Number(val));
      var box = el('div', { class: 'opts', role: 'group', 'aria-label': 'Choices' + (p.label ? ' for part ' + p.label : '') });
      ans.options.forEach(function (o, i) {
        var on = ans.type === 'multi' ? sel.indexOf(i) >= 0 : sel === i;
        var b = el('button', { type: 'button', 'aria-pressed': on ? 'true' : 'false', text: String(o), disabled: locked });
        var showKey = (ps && ps.st === 'out' && (!test || H.parent.unlocked || P.L.kind !== 'test')) && (ans.type === 'multi' ? ans.correct.indexOf(i) >= 0 : ans.correct === i);
        if (showKey) b.classList.add('key');
        b.addEventListener('click', function () {
          if (ans.type === 'multi') { var j = sel.indexOf(i); if (j >= 0) sel.splice(j, 1); else sel.push(i); d[k] = sel.slice(); }
          else { sel = i; d[k] = i; }
          tellPart(it, p, d[k]);
          H.$$('button', box).forEach(function (bb, bi) { bb.setAttribute('aria-pressed', (ans.type === 'multi' ? sel.indexOf(bi) >= 0 : sel === bi) ? 'true' : 'false'); });
          if (test) saveTestAnswer(it, p);
        });
        box.append(b);
      });
      row.append(box);
    } else if (ans.type === 'self') {
      var waiting = autoOpen && !test;
      var ta = el('textarea', { id: 'ans-' + it.id + '-' + k, placeholder: waiting ? 'Answer the parts above first.' : 'Write your answer here.', disabled: locked || waiting, 'aria-label': 'Your written answer' + (p.label ? ' for part ' + p.label : '') });
      ta.value = String(val || '');
      ta.addEventListener('input', function () { d[k] = ta.value; tellPart(it, p, ta.value); });
      if (test) ta.addEventListener('change', function () { saveTestAnswer(it, p); });
      row.append(ta);
      if (!test) {
        var revealed = !!(ps && (ps.st === 'self-ok' || ps.st === 'self-no')) || !!P.reveal && P.reveal[it.id + k];
        if (!revealed && !locked && !waiting) row.append(el('div', { class: 'actions' }, el('button', { class: 'btn ghost', type: 'button', text: 'Compare with the model answer', onclick: function () { if (!String(ta.value).trim()) { H.toast('Write your answer first.'); return; } P.reveal = P.reveal || {}; P.reveal[it.id + k] = true; paintKeep(); } })));
        if (revealed) {
          row.append(el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Model answer' }), el('p', { class: 'qtext', style: 'font-size:1.02rem', text: ans.model }), ans.look ? el('p', { class: 'small muted', text: 'Look for: ' + ans.look }) : null));
          if (!ps || (ps.st !== 'self-ok' && ps.st !== 'self-no')) {
            row.append(el('div', { class: 'actions' }, el('span', { class: 'hint', text: 'Does your answer say the same thing?' }),
              el('button', { class: 'btn', type: 'button', text: 'Yes, mine matches', onclick: function () { selfMark(it, p, 'self-ok', ta.value); } }),
              el('button', { class: 'btn ghost', type: 'button', text: 'No, mine is different', onclick: function () { selfMark(it, p, 'self-no', ta.value); } })));
          } else row.append(el('span', { class: 'verdict', text: ps.rv ? (partOk(ps) ? 'A parent accepted this answer.' : 'A parent marked this one to redo.') : (ps.st === 'self-ok' ? 'You marked it as matching. A parent will check.' : 'You marked it as different. A parent will check.') }));
        }
      }
    } else {
      var line = el('div', { class: 'ansline' });
      if (p.pre) line.append(el('span', { class: 'pre', text: p.pre }));
      var inp = el('input', { class: 'ans', id: 'ans-' + it.id + '-' + k, type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', inputmode: 'text', placeholder: C.describe(ans), disabled: locked, 'aria-label': 'Answer' + (p.label ? ' for part ' + p.label : '') });
      inp.value = String(val == null ? '' : val);
      inp.addEventListener('input', function () { d[k] = inp.value; var r = inp.closest('.prow'); if (r) r.classList.remove('nudge', 'bad'); tellPart(it, p, inp.value); });
      inp.addEventListener('focus', function () { showSymbols(ans, inp); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (test) { saveTestAnswer(it, p); focusNext(inp); } else checkQuestion(); } });
      if (test) inp.addEventListener('change', function () { saveTestAnswer(it, p); });
      line.append(inp);
      if (p.unit) line.append(el('span', { class: 'unit', text: p.unit }));
      row.append(line);
    }
    // verdict line for auto-checked parts
    if (ps && ans.type !== 'self' && (!test || P.A.finishedAt)) {
      var v = null, showAns = (ps.st === 'out' || ps.st === 'form') && (P.L.kind !== 'test' || H.parent.unlocked);
      if (ps.st === 'ok') v = (ps.tries || 1) <= 1 ? 'Correct' : 'Correct on the second try';
      else if (ps.st === 'no') v = 'Not yet';
      else if (ps.st === 'form') v = 'Right value, wrong form';
      else if (ps.st === 'out') v = test ? 'Not correct' : 'Not this time';
      if (v) row.append(el('span', { class: 'verdict', text: v + (ps.ov ? ' (accepted by a parent)' : '') }));
      if (showAns) row.append(el('span', { class: 'pmsg', text: 'Answer: ' + (p.show || C.show(ans)) + (p.unit ? ' ' + p.unit : '') }));
    }
    if (test && !P.A.finishedAt && ps && ps.lock) row.append(el('span', { class: 'verdict', text: 'Locked' }));
    row.append(el('span', { class: 'pmsg', 'data-msg': k, hidden: true }));
    return row;
  }
  function focusNext(inp) { var all = H.$$('input.ans:not(:disabled), textarea:not(:disabled):not(.spad-text)', root), i = all.indexOf(inp); if (i >= 0 && all[i + 1]) all[i + 1].focus(); else inp.blur(); }
  function showSymbols(ans, inp) {
    var bar = H.$('#symbar', root); if (!bar) return;
    var syms = C.symbols(ans); bar.replaceChildren(); bar.hidden = !syms.length;
    syms.forEach(function (s) {
      var b = el('button', { type: 'button', text: s, 'aria-label': 'Type ' + s });
      b.addEventListener('pointerdown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () {
        var a = inp.selectionStart == null ? inp.value.length : inp.selectionStart, z = inp.selectionEnd == null ? a : inp.selectionEnd;
        inp.value = inp.value.slice(0, a) + s + inp.value.slice(z); inp.focus();
        try { inp.setSelectionRange(a + s.length, a + s.length); } catch (e) { /* ignore */ }
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      });
      bar.append(b);
    });
  }
  function paintKeep() { var y = window.scrollY; paintQuestion(); window.scrollTo(0, y); }

  function paintFeedback() {
    var fb = H.$('#qfb', root); if (!fb || !P) return;
    var x = P.items[P.idx], it = x.it, Q = P.A.q[it.id] || { p: {} }, ro = readOnly(), kids = [];
    var last = P.idx === P.items.length - 1;
    if (P.test) {
      if (!P.A.finishedAt) {
        kids.push(el('div', { class: 'actions' },
          P.idx > 0 ? el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: function () { leaveQuestion(); P.idx--; paint(); } }) : null,
          el('span', { class: 'grow' }),
          last ? el('button', { class: 'btn big', type: 'button', id: 'testFinish', text: 'Finish the day', onclick: askFinishTest }) : el('button', { class: 'btn big', type: 'button', id: 'qNext', text: 'Next', onclick: function () { leaveQuestion(); P.idx++; paint(); } })));
        if (P.askFinish) kids.push(finishConfirm());
      } else {
        if (H.parent.unlocked) kids.push(solBlock(it));
        kids.push(navRow(last));
      }
      fb.replaceChildren.apply(fb, kids); return;
    }
    var resolved = it.parts.every(function (p) { return partResolved(Q.p[pkey(p)]); });
    var anyNo = it.parts.some(function (p) { var ps = Q.p[pkey(p)]; return ps && ps.st === 'no'; });
    var anyOut = it.parts.some(function (p) { var ps = Q.p[pkey(p)]; return ps && (ps.st === 'out' || ps.st === 'self-no'); });
    if (Q.done || resolved) {
      var first = qFirst(it, Q);
      if (first) kids.push(el('div', { class: 'fb ok' }, el('b', { text: 'Correct, first try.' })));
      else if (!anyOut) kids.push(el('div', { class: 'fb info' }, el('b', { text: 'Fixed it on the second try.' })));
      else kids.push(el('div', { class: 'fb out' }, el('b', { text: 'Here is the method.' }), el('p', { text: 'Read each step, then find the step where your work went a different way.' })));
      if (anyOut && !ro && !adultView() && window.HubNudge && HubNudge.why) {      // from his own number to the idea he missed, then one new question
        var lost = it.parts.filter(function (p) { var ps = Q.p[pkey(p)]; return p.ans.type !== 'self' && ps && ps.st === 'out'; })[0];
        var wb = lost && Q.done && HubNudge.why({ key: P.id + '.' + it.id, lessonId: P.id, qid: it.id, item: it, now: lost.label || '', label: 'Question ' + x.n, typed: shownAns(lost, Q.p[pkey(lost)].v), at: Q.at });
        if (wb) kids.push(wb);
      }
      if (anyOut || P.showSol === it.id || ro) kids.push(solBlock(it));
      else kids.push(el('div', {}, el('button', { class: 'linkbtn', type: 'button', text: 'See the method', onclick: function () { P.showSol = it.id; paintFeedback(); } })));
      if (!first && !ro) {
        var chips = el('div', { class: 'why', role: 'group', 'aria-label': 'What happened' });
        WHY.forEach(function (w) { chips.append(el('button', { type: 'button', 'aria-pressed': Q.why === w[0] ? 'true' : 'false', text: w[1], onclick: function () { Q.why = Q.why === w[0] ? null : w[0]; P.A.q[it.id] = Q; save([it.id]); paintFeedback(); } })); });
        kids.push(el('div', { class: 'card', style: 'gap:8px' }, el('span', { class: 'label', text: 'What happened on this one?' }), chips));
      }
      if (!first && !ro && it.parts.some(function (p) { return p.ans.type !== 'self'; })) {
        kids.push(el('div', {}, Q.flag ? el('span', { class: 'small muted', text: 'Marked for a parent to check.' }) : el('button', { class: 'linkbtn', type: 'button', text: 'I think my answer is right', onclick: function () { if (adultView()) { H.toast('Only he can ask for a check. Answers typed on a parent or tutor account do not save to his record.'); return; } Q.flag = true; P.A.q[it.id] = Q; save([it.id]); H.toast('Marked for a parent to check.'); paintFeedback(); } })));
      }
      kids.push(navRow(last));
    } else {
      if (anyNo) {
        kids.push(el('div', { class: 'fb no' }, el('b', { text: 'Not yet.' }), el('p', { text: 'Look at the part marked in red, check your steps on paper, and try once more.' })));
        if (it.hint) kids.push(el('div', { class: 'fb info' }, el('b', { text: 'Hint' }), el('p', { text: it.hint })));
      }
      kids.push(el('div', { class: 'actions' },
        el('button', { class: 'btn big', type: 'button', id: 'qCheck', text: 'Check', onclick: checkQuestion }),
        el('span', { class: 'grow' }),
        el('button', { class: 'btn quiet', type: 'button', id: 'qSkip', text: 'Skip for now', onclick: function () { leaveQuestion(); if (last) { P.mode = 'end'; } else P.idx++; paint(); } })));
    }
    fb.replaceChildren.apply(fb, kids);
  }
  function navRow(last) {
    return el('div', { class: 'actions' },
      P.idx > 0 ? el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: function () { leaveQuestion(); P.idx--; paint(); } }) : null,
      el('span', { class: 'grow' }),
      el('button', { class: 'btn big', type: 'button', id: 'qNext', text: last ? (readOnly() ? 'Back to the summary' : 'Finish') : 'Next', onclick: function () { leaveQuestion(); if (last) { P.mode = 'end'; } else P.idx++; paint(); } }));
  }
  function solBlock(it) {
    return el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Method' }), el('ol', {}, (it.a || []).map(function (s) { return el('li', { text: s }); })));
  }

  // ----- checking (lessons) -----
  // A typo inside a number answer is not an answer: o, i or l between two digits ("1o2"), any other letter between two
  // digits unless it reads as a unit with a power ("12m2"), or a lone o or i right after a number ("3/1o" or "3/1 o" typed
  // for 3/10). It comes back like a form problem, so it uses no try. Units after the number ("24cm", "3 miles", "0.5 l")
  // still grade as before. Skipped when the answer key itself holds a letter.
  var TYPO_TYPES = { num: 1, ratio: 1, pair: 1, list: 1 };
  function typoIn(ans, v) {
    if (!ans || !TYPO_TYPES[ans.type] || typeof v !== 'string') return '';
    var key = [ans.value, ans.a, ans.b, ans.x, ans.y].concat(ans.values || []).filter(function (x) { return x != null; }).join(' ');
    if (/[a-z]/i.test(key)) return '';
    var s = v.toLowerCase().replace(/^\s*[a-z]\s*=\s*/, '');
    if (ans.type === 'ratio') s = s.replace(/(\d)\s*to\s*(\d)/g, '$1:$2');
    if (ans.type === 'list') s = s.replace(/(\d)\s*and\s*(\d)/g, '$1,$2');
    var m = /\d([oil])\d/.exec(s) || (/\d[a-z][23]$/.test(s) ? null : /\d([a-z])\d/.exec(s)) || /\d\s*([oi])[oi]*(?![a-z])/.exec(s);
    if (!m) return '';
    return 'There is a letter (' + m[1] + ') in your number. Check for a typo, type it again, then tap Check. This does not use a try.';
  }
  function setMsg(k, cls, text) {
    var row = H.$('.prow[data-part="' + k + '"]', root); if (!row) return;
    row.classList.remove('nudge', 'bad'); if (cls) row.classList.add(cls);
    var m = H.$('[data-msg="' + k + '"]', row); if (m) { m.textContent = text || ''; m.hidden = !text; }
  }
  // the same wrong answer typed or picked again (30 Dec 2026: since 1 Dec it had used up his second try on 21 questions)
  function sameAnswer(ans, a, b) {
    if (ans.type === 'num' && typeof a === 'string' && typeof b === 'string') {      // 5 and 5.0, 1/2 and 0.5, 12 and 12 cm are one answer
      try { var x = C.parseNum(a), y = C.parseNum(b); if (x && y && x.val && y.val && !x.percent === !y.percent && C._r.req(x.val, y.val)) return true; } catch (e) { /* compare the text */ }
    }
    function n(v) { return Array.isArray(v) ? JSON.stringify(v.slice().sort()) : String(v == null ? '' : v).toLowerCase().replace(/[\u2212\u2013]/g, '-').replace(/\s*([\/:,=+*\u00d7()-])\s*/g, '$1').replace(/\s+/g, ' ').trim(); }
    return n(a) === n(b);
  }
  function checkQuestion() {
    if (!P || P.test || readOnly()) return;
    H.sound();
    var x = P.items[P.idx], it = x.it, Q = P.A.q[it.id] = P.A.q[it.id] || { p: {} }, d = draftOf(it.id);
    Q.p = Q.p || {};
    var open = it.parts.filter(function (p) { return p.ans.type !== 'self' && !partResolved(Q.p[pkey(p)]); });
    if (!open.length) return;
    var results = open.map(function (p) {
      var k = pkey(p), ps = Q.p[k], v = d[k] != null ? d[k] : (ps && ps.v != null ? ps.v : '');
      return { p: p, k: k, v: v, r: C.check(p.ans, v) };
    });
    results.forEach(function (r) { var t = typoIn(r.p.ans, r.v); if (t) r.r = { status: 'bad', msg: t }; });
    var empties = results.filter(function (r) { return r.r.status === 'empty'; });
    if (empties.length) { empties.forEach(function (r) { setMsg(r.k, 'bad', 'Type an answer for this part.'); }); if (empties.length === results.length || true) { H.toast('Answer every part first, or skip this question for now.'); return; } }
    var soft = results.filter(function (r) { return r.r.status === 'bad' || r.r.status === 'nudge'; });
    results.forEach(function (r) { setMsg(r.k, '', ''); });
    if (soft.length) {
      soft.forEach(function (r) {
        setMsg(r.k, r.r.status === 'nudge' ? 'nudge' : 'bad', r.r.msg);
        if (r.r.status === 'nudge') { var ps0 = Q.p[r.k] = Q.p[r.k] || { v: r.v, tries: 0 }; ps0.nudges = (ps0.nudges || 0) + 1; }
      });
      soft.forEach(function (r) { tellPart(it, r.p, r.v, { st: 'nudge', tries: 0 }); });
      return;                                         // fix the form first; nothing is graded yet
    }
    // a wrong answer he has not changed is not graded again: it says so, uses no try, and the helper offers there
    var same = results.filter(function (r) { var ps = Q.p[r.k]; return ps && ps.st === 'no' && r.r.status !== 'ok' && sameAnswer(r.p.ans, ps.v, r.v); });
    results = results.filter(function (r) { return same.indexOf(r) < 0; });
    same.forEach(function (r) { var ps = Q.p[r.k]; ps.same = (ps.same || 0) + 1; });
    function saySame() {
      same.forEach(function (r) { if (!partResolved(Q.p[r.k])) { setMsg(r.k, 'bad', 'Same answer as before, so this did not use a try. Change it, then tap Check.'); var m = H.$('[data-msg="' + r.k + '"]', root); if (m) m.classList.add('same'); } });
      if (same.length && window.HubNudge && HubNudge.same) HubNudge.same(P.id + '.' + it.id, same[0].p.label || '');
    }
    if (!results.length) { save([it.id]); saySame(); return; }
    var changed = false;
    results.forEach(function (r) {
      var ps = Q.p[r.k] = Q.p[r.k] || { tries: 0 };
      ps.v = r.v; ps.tries = (ps.tries || 0) + 1; ps.at = nowISO();
      if (ps.tries === 1) ps.v1 = r.v;                // the answer book shows his first try next to his second
      if (r.r.status === 'ok') ps.st = 'ok';
      else ps.st = ps.tries >= 2 ? 'out' : 'no';
      changed = true;
    });
    if (!changed) return;
    tellChecked(it, Q);
    finishIfResolved(it, Q);
    if (!Q.done) touchDay();
    leaveTimeInto(it, Q);
    save([it.id]);
    var y = window.scrollY; paintQuestion(); window.scrollTo(0, y);
    saySame();
    var fb = H.$('#qfb', root); if (fb && fb.scrollIntoView) fb.scrollIntoView({ block: 'nearest' });
  }
  function leaveTimeInto(it, Q) { var add = P.qsec && P.qsec[it.id]; if (add) { Q.sec = Math.round((Q.sec || 0) + add); P.qsec[it.id] = 0; } }
  function finishIfResolved(it, Q) {
    var resolved = it.parts.every(function (p) { return partResolved(Q.p[pkey(p)]); });
    if (resolved && !Q.done) {
      Q.done = true; Q.at = nowISO(); Q.first = qFirst(it, Q);
      Q.shown = it.parts.some(function (p) { var ps = Q.p[pkey(p)]; return ps && ps.st === 'out'; });
      touchDay().answered++;
    }
  }
  function selfMark(it, p, st, text) {
    var Q = P.A.q[it.id] = P.A.q[it.id] || { p: {} }; Q.p = Q.p || {};
    Q.p[pkey(p)] = { v: String(text || ''), st: st, tries: 1, at: nowISO() };
    tellPart(it, p, String(text || ''), Q.p[pkey(p)]);
    finishIfResolved(it, Q); leaveTimeInto(it, Q);
    save([it.id]); paintKeep();
  }

  // ----- end of lesson -----
  function paintEnd() {
    var L = P.L, A = P.A, s = summarize(L, A), kids = [topBar(label(P.m))];
    var open = P.items.filter(function (x) { var Q = A.q[x.it.id]; return !(Q && Q.done); });
    if (P.test) return paintTestEnd();
    if (lockOn()) P.askFinish = false;    // with sets in order he finishes every question; no skipping to the next set
    if (!A.finishedAt && open.length) {
      kids.push(el('div', { class: 'card' }, el('h2', { text: open.length + (open.length === 1 ? ' question is' : ' questions are') + ' still open' }),
        el('div', { class: 'row' }, open.map(function (x) { return el('button', { class: 'btn ghost', type: 'button', text: 'Question ' + x.n, onclick: function () { P.idx = x.n - 1; P.mode = 'q'; paint(); } }); })),
        P.askFinish ? el('div', { class: 'banner' }, el('span', { text: 'Open questions count as not answered. Finish anyway?' }), el('div', { class: 'actions', style: 'margin-top:8px' },
          el('button', { class: 'btn', type: 'button', text: 'Yes, finish the lesson', onclick: function () { P.askFinish = false; finishLesson(); } }), el('button', { class: 'btn quiet', type: 'button', text: 'Keep working', onclick: function () { P.askFinish = false; paint(); } })))
          : lockOn() ? el('p', { class: 'hint', id: 'finishAll', text: 'Answer these to finish this set and open the next one.' })
          : el('div', {}, el('button', { class: 'linkbtn', type: 'button', text: 'Finish with open questions', onclick: function () { P.askFinish = true; paint(); } }))));
      root.replaceChildren.apply(root, kids); window.scrollTo(0, 0); return;
    }
    if (!A.finishedAt) { finishLesson(); return; }
    var kv = el('div', { class: 'kv' });
    function stat(lab, v, sub) { return el('div', { class: 'stat' }, el('span', { class: 'label', text: lab }), el('span', { class: 'bignum', text: v }), sub ? el('span', { class: 'small muted', text: sub }) : null); }
    kv.append(stat('Right on the first try', s.first + ' of ' + s.total), stat('Fixed on the second try', String(s.fixed)), stat('Needed the method', String(s.shown + (s.total - s.done))), stat('Time on task', hm(A.activeSec || 0)));
    kids.push(el('div', { class: 'card' }, el('h2', { text: 'Lesson finished' }), kv,
      s.pending ? el('p', { class: 'hint', text: 'A parent will check your ' + s.pending + ' written ' + (s.pending === 1 ? 'answer' : 'answers') + '.' }) : null));
    var parts = el('div', { class: 'partlist' });
    (L.sections || []).forEach(function (sec, i) { var b = s.byPart[i]; parts.append(el('div', {}, el('span', { text: sec.name }), el('span', { class: 'num', text: b[0] + ' of ' + b[2] + ' first try' }))); });
    kids.push(el('div', { class: 'card' }, el('h2', { text: 'By part' }), parts,
      L.kind === 'catchup' ? el('p', { class: 'hint', text: s.first + (s.first === 1 ? ' question' : ' questions') + ' came off your catch-up list.' + (s.total - s.first === 1 ? ' The other one comes back another day in a new way.' : s.total - s.first ? ' The other ' + (s.total - s.first) + ' come back another day in a new way.' : '') })
        : (s.total - s.first) ? el('p', { class: 'hint', text: (s.total - s.first) + (s.total - s.first === 1 ? ' question goes' : ' questions go') + ' on your catch-up list. ' + (s.total - s.first === 1 ? 'It comes' : 'They come') + ' back with new numbers until you get ' + (s.total - s.first === 1 ? 'it' : 'each one') + ' right.' + (s.firstMissPart ? ' Misses started in ' + s.firstMissPart + '.' : '') })
        : el('p', { class: 'hint', text: 'No misses in any part.' })));
    kids.push(el('div', { class: 'actions' }, el('button', { class: 'btn big', type: 'button', text: 'Done', onclick: exit }), el('button', { class: 'btn ghost', type: 'button', text: 'Look through my answers', onclick: function () { P.idx = 0; P.mode = 'q'; paint(); } })));
    root.replaceChildren.apply(root, kids); window.scrollTo(0, 0);
  }
  function finishLesson() {
    if (adultView()) { H.toast('Only he can finish his lesson. This page shows his answers.'); return; }
    leaveQuestion();
    P.A.finishedAt = nowISO();
    save(Object.keys(P.A.q), { finishedAt: P.A.finishedAt, review: { status: summarize(P.L, P.A).pending || summarize(P.L, P.A).flags ? 'pending' : 'none' } });
    settleMarks(P.id);
    H.beep(); paint();
  }

  // ----- timed tests -----
  function startTestView() {
    var A = P.A;
    if (A.finishedAt) { P.mode = 'end'; paint(); return; }
    if (A.test && A.test.startedAt) {
      if (H.now().getTime() >= new Date(A.test.deadlineAt).getTime() && !adultView()) { finishTest(true); return; }
      P.mode = 'q'; P.idx = Math.max(0, P.items.findIndex(function (x) { return qState(x) !== 'saved'; })); startTicker(); paint(); return;
    }
    var T = P.L.timed || { minutes: 60, target: 50, day: 1, of: 2 };
    sayWhere('intro');
    root.replaceChildren(
      el('div', { class: 'ptop' }, el('div', { class: 'line' }, el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: exit }), el('span', { class: 'ttl', text: label(P.m) }))),
      el('div', {}, el('h1', { text: P.L.title })),
      el('div', { class: 'card' }, el('h2', { text: (T.retest ? 'Retest, ' : '') + 'Day ' + T.day + ' of ' + T.of + '. Time allowed: ' + T.minutes + ' minutes.' }),
        el('div', { class: 'prose' }, el('ul', {},
          el('li', { text: 'Work every problem on paper, then type the answer. ' + P.items.length + ' questions.' }),
          el('li', { text: 'Nothing is checked until you finish the day. An answer locks when you move to another question, so check it on paper before you press Next. A part you leave blank stays open, and you can come back to it.' }),
          el('li', { text: 'The clock starts when you press Start and keeps running, even if the page closes. Sit down ready, with paper and pencil.' }),
          T.retest ? el('li', { text: 'Goal for this retest: finish in ' + T.target + ' minutes.' }) : null)),
        adultView() ? el('p', { class: 'hint', id: 'testWaitAdult', text: 'He has not started this test yet. Once he starts it on his iPad, open it again here to see his answers.' }) :
        el('div', { class: 'actions' }, el('button', { class: 'btn big', type: 'button', id: 'testStart', text: 'Start the ' + T.minutes + ' minutes', onclick: function () {
          H.sound(); H.wake.hold();
          var t0 = H.now(); A.test = { startedAt: t0.toISOString(), deadlineAt: new Date(t0.getTime() + T.minutes * 60000).toISOString(), finishedAt: null };
          P.mode = 'q'; P.idx = 0; save([], { test: A.test }); startTicker(); paint();
        } }))));
    window.scrollTo(0, 0);
  }
  function paintClock() {
    if (!P || !P.test || !P.A.test || P.A.finishedAt) return;
    var left = (new Date(P.A.test.deadlineAt).getTime() - H.now().getTime()) / 1000;
    var c = H.$('#testClock', root); if (c) { c.textContent = H.fmt.mmss(Math.max(0, Math.ceil(left))); c.classList.toggle('low', left <= 300); }
    if (left <= 0 && !adultView()) finishTest(true);                    // only his own page ends his test
  }
  function saveTestAnswer(it, p) {
    if (!P || !P.test || P.A.finishedAt || !P.A.test) return;
    var Q = P.A.q[it.id] = P.A.q[it.id] || { p: {} }, d = draftOf(it.id), k = pkey(p); Q.p = Q.p || {};
    var v = d[k]; if (v === undefined) return;
    var prev = Q.p[k];
    if (prev && JSON.stringify(prev.v) === JSON.stringify(v)) return;
    var stamp = H.now(), dl = new Date(P.A.test.deadlineAt);
    Q.p[k] = { v: v, st: 'pending', at: (stamp.getTime() > dl.getTime() ? dl : stamp).toISOString() };
    save([it.id]);
    var b = H.$$('.strip button', root)[P.idx]; if (b) b.className = qState(P.items[P.idx]);
  }
  // Tests: an answer locks when he moves to another question (Taimoor, 12 Nov 2026). A part left blank stays open.
  function lockTestAnswers() {
    if (!P || !P.test || P.A.finishedAt || P.mode !== 'q') return;
    var x = P.items[P.idx]; if (!x) return;
    var Q = P.A.q[x.it.id], changed = false;
    x.it.parts.forEach(function (p) {
      saveTestAnswer(x.it, p);
      var ps = Q && Q.p && Q.p[pkey(p)];
      if (!ps && P.A.q[x.it.id]) { Q = P.A.q[x.it.id]; ps = Q.p && Q.p[pkey(p)]; }
      if (ps && !ps.lock && String(ps.v == null ? '' : (Array.isArray(ps.v) ? ps.v.join(',') : ps.v)).trim() !== '') { ps.lock = true; changed = true; }
    });
    if (changed) save([x.it.id]);
  }
  function captureDrafts() {           // typed but not yet committed (no change event)
    if (!P || !P.test || P.mode !== 'q') return;
    var x = P.items[P.idx]; if (!x) return;
    x.it.parts.forEach(function (p) { saveTestAnswer(x.it, p); });
  }
  function askFinishTest() { captureDrafts(); P.askFinish = true; paintFeedback(); }
  function finishConfirm() {
    var open = P.items.filter(function (x) { return qState(x) !== 'saved'; }).length;
    return el('div', { class: 'banner' }, el('span', { text: (open ? open + (open === 1 ? ' question has' : ' questions have') + ' no answer yet. ' : '') + 'After you finish, answers cannot be changed. Finish the day?' }),
      el('div', { class: 'actions', style: 'margin-top:8px' }, el('button', { class: 'btn', type: 'button', id: 'testFinishYes', text: 'Yes, finish', onclick: function () { P.askFinish = false; finishTest(false); } }),
        el('button', { class: 'btn quiet', type: 'button', text: 'Keep working', onclick: function () { P.askFinish = false; paintFeedback(); } })));
  }
  function finishTest(timeUp) {
    if (!P || P.A.finishedAt) return;
    if (adultView()) { H.toast('Only he can finish his test. This page shows his answers.'); return; }
    captureDrafts();
    var A = P.A, end = timeUp ? new Date(A.test.deadlineAt) : H.now();
    if (end.getTime() > new Date(A.test.deadlineAt).getTime()) end = new Date(A.test.deadlineAt);
    A.test.finishedAt = end.toISOString(); A.test.timeUp = !!timeUp;
    var g = gradeTest(P.L, A), tm = testTiming(P.L, A);
    A.test.usedSec = tm.usedSec; A.test.answeredAtTarget = tm.atTarget.answered; A.test.reachedAtTarget = tm.atTarget.reached;
    A.test.answeredAtLimit = tm.atLimit.answered; A.test.reachedAtLimit = tm.atLimit.reached;
    A.test.right = g.right; A.test.total = g.total; A.test.result = testResult(P.L, A, g, tm);
    A.activeSec = tm.usedSec; var d = touchDay(); d.sec += tm.usedSec; d.answered += tm.atLimit.answered;
    A.finishedAt = A.test.finishedAt;
    H.wake.release(); H.beep();
    P.saved = true; A.rev = (A.rev || 0) + 1; A.updatedAt = nowISO(); A.hisAt = A.updatedAt; A.summary = summarize(P.L, A);
    H.ls.set('att.' + P.id, A);
    var fid = P.id, frev = A.rev;                     // as of this save: another lesson may be open when it finishes
    markUnsent(fid, Object.keys(A.q || {}), frev, true, true);    // owed until confirmed: the whole record, result included, is sent again if this fails
    H.store.put('attempts/' + fid, A).then(function () { confirmSent(fid, frev); var l = H.ls.get('att.' + fid); if (l && l.rev === frev) { H.ls.del('att.' + fid); H.ls.del('attok.' + fid); } }, function () { owe(); /* the device's copy stays and is sent again */ });
    P.mode = 'end'; paint();
  }
  function paintTestEnd() {
    var A = P.A, T = P.L.timed || {}, t = A.test || {}, kids = [topBar(label(P.m))];
    var kv = el('div', { class: 'kv' });
    function stat(lab, v, sub) { return el('div', { class: 'stat' }, el('span', { class: 'label', text: lab }), el('span', { class: 'bignum', text: v }), sub ? el('span', { class: 'small muted', text: sub }) : null); }
    kv.append(stat('Correct', (t.right || 0) + ' of ' + (t.total || P.items.length)), stat('Time used', H.fmt.mmss(t.usedSec || 0), t.timeUp ? 'Time ran out' : 'of ' + (T.minutes || 60) + ' minutes'),
      stat('Answered by ' + (T.target || 50) + ' minutes', String(t.answeredAtTarget || 0)));
    var msg = t.result === 'excellence' ? 'Every answer correct, inside ' + (T.target || 50) + ' minutes.' : t.result === 'mastery' ? 'Every answer correct, inside the hour.' : 'Not there yet. The missed or slow skills go back to practice, then a new test.';
    var missed = P.items.filter(function (x) { var Q = A.q[x.it.id]; return !(Q && Q.first); }).map(function (x) { return x.n; });
    kids.push(el('div', { class: 'card' }, el('h2', { text: 'Day ' + (T.day || 1) + ' is saved' }), kv, el('p', { class: 'hint', text: msg }),
      missed.length ? el('p', { class: 'hint', text: 'Questions to look at: ' + missed.join(', ') + '.' }) : null,
      (T.day || 1) < (T.of || 2) ? el('p', { class: 'hint', text: 'Day ' + ((T.day || 1) + 1) + ' is next, on another day.' }) : null));
    kids.push(el('div', { class: 'actions' }, el('button', { class: 'btn big', type: 'button', text: 'Done', onclick: exit }), el('button', { class: 'btn ghost', type: 'button', text: 'Look through my answers', onclick: function () { P.idx = 0; P.mode = 'q'; paint(); } })));
    root.replaceChildren.apply(root, kids); window.scrollTo(0, 0);
  }

  // ---------- parent review hooks ----------
  // Parent tab review (fix B, 5 Dec 2026, after two independent reviews). Each review reads his record fresh and sends
  // only the marks it changes, so a copy on this page that is older than his work can never put an old answer back (the
  // database also refuses anything but marks from a parent or tutor page). Reviews of one lesson run one after another,
  // so quick clicks cannot read the same record twice. A review does not raise rev: only his page counts his saves.
  // The chain waits for each review to finish for real, so the next review of the lesson never reads his record before
  // the last one's write has landed or failed (independent review 10, 9 Dec 2026). Only the person who clicked hears
  // back after 25 s; a slow review still saves when the connection answers.
  var reviewChain = {};
  function review(lessonId, qid, key, verdict) {     // verdict: 'ok' | 'no' for a self part; 'accept' | 'keep' for a flagged question
    function run() { return Promise.resolve(H.store._chains['attempts/' + lessonId]).then(function () { return reviewOnce(lessonId, qid, key, verdict); }); }
    var p = (reviewChain[lessonId] || Promise.resolve()).then(run, run);
    reviewChain[lessonId] = p.then(null, function () { /* keep the chain alive */ });
    var slow = new Promise(function (r) { setTimeout(function () { r('slow'); }, 25000); });
    return Promise.race([p, slow]).then(function (v) {
      if (v === 'slow') { H.toast('Not saved yet: the connection is slow. It will save when the connection answers; look at Needs you again in a minute.', 'warn'); return false; }
      return v;
    });
  }
  // Put back each value a failed review wrote into this page's copy, as it was read, where the copy still holds that
  // value. Anything that changed meanwhile (his newer work arriving) is kept.
  function unpatch(cur, was, wrote) {
    Object.keys(wrote).forEach(function (k) {
      var w = wrote[k], b = was && typeof was === 'object' ? was[k] : undefined, c = cur[k];
      if (w && typeof w === 'object' && !Array.isArray(w)) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) return;
        unpatch(c, b, w);
        if (b === undefined && !Object.keys(c).length) delete cur[k];     // an object only this review made, now empty
        return;
      }
      if (JSON.stringify(c) !== JSON.stringify(w)) return;
      if (b === undefined) delete cur[k]; else cur[k] = H.clone(b);
    });
  }
  function reviewOnce(lessonId, qid, key, verdict) {
    return content(lessonId).then(function (L) {
      if (!L) return false;
      return H.store.get('attempts/' + lessonId).then(function (A) {
        if (!A) {                                    // his record is gone (a reset): drop this page's copy so the card goes
          H.toast('Not saved: this set\'s saved work is no longer there, so there is nothing to mark.', 'warn');
          H.store.col('attempts').delete(lessonId);
          (H.store._fns.attempts || []).forEach(function (fn) { try { fn(); } catch (x2) { /* a listener failed */ } });
          H.refresh(); return false;
        }
        if (!A.q) return false;
        var x = flat(L).find(function (y) { return y.it.id === qid; }); if (!x) return false;
        var Q = A.q[qid]; if (!Q) return false;
        var before = H.clone(A), pq = { p: {} };
        if (verdict === 'ok' || verdict === 'no') {
          if (!(Q.p && Q.p[key])) return false;
          Q.p[key].rv = verdict; pq.p[key] = { rv: verdict };
        } else {
          Q.flagDone = true; pq.flagDone = true;
          if (verdict === 'accept') {
            x.it.parts.forEach(function (p) {
              var k = pkey(p), ps = Q.p && Q.p[k];
              if (ps && p.ans.type !== 'self' && ps.st !== 'ok') { ps.st = 'ok'; ps.tries = 1; ps.ov = true; pq.p[k] = { st: 'ok', tries: 1, ov: true }; }
            });
            Q.shown = false; pq.shown = false;
          }
        }
        if (!Object.keys(pq.p).length) delete pq.p;   // a question with no parts gets no empty p
        Q.first = qFirst(x.it, Q); pq.first = Q.first;
        A.updatedAt = nowISO(); A.summary = summarize(L, A);
        var patch = { updatedAt: A.updatedAt, summary: A.summary, q: {}, review: { status: (A.summary.pending || A.summary.flags) ? 'pending' : 'done', at: nowISO() } };
        patch.q[qid] = pq;
        if (A.test && A.test.result) {                  // a parent override can change a test result
          var right = flat(L).filter(function (y) { return A.q[y.it.id] && A.q[y.it.id].first; }).length;
          patch.test = { right: right, result: testResult(L, A, { right: right, total: flat(L).length }, { usedSec: A.test.usedSec }) };
        }
        return H.store.patch('attempts/' + lessonId, patch, { noCreate: true }).then(function () { return true; }, function (e) {
          // the page's own copy took this review's values before sending: put them back and repaint, so the card comes back
          var m = H.store.col('attempts'), now = m.get(lessonId);
          if (now) { var cur = H.clone(now); unpatch(cur, before, patch); m.set(lessonId, cur); }
          (H.store._fns.attempts || []).forEach(function (fn) { try { fn(); } catch (x2) { /* a listener failed */ } });
          H.refresh();
          if (e && e.code === 'permission_denied') H.toast('Not saved: his work changed while this page was open. Wait a few seconds and try again.', 'warn');
          else H.toast('Not saved. Check the connection, then try again.', 'warn');
          return false;
        });
      });
    }).then(null, function () { H.toast('Could not read his work. Check the connection, then try again.', 'warn'); return false; });
  }

  /* One tap to put the hub on a phone's home screen, for the parent and tutor (17 Dec 2026): Chrome on Android offers
     it only when it can install the hub as an app, and only then does this card show on Today. Opened from that icon,
     the hub runs full screen without the browser bars. */
  var INST = { e: null };
  window.addEventListener('beforeinstallprompt', function (e) { try { e.preventDefault(); } catch (x) { /* older browsers */ } INST.e = e; if (H.refresh) H.refresh(); });
  window.addEventListener('appinstalled', function () { INST.e = null; if (H.refresh) H.refresh(); });
  (H.todayCards = H.todayCards || []).push(function (kids) {
    if (!INST.e || !adultView() || (H.ls.get('installLater') || 0) > Date.now()) return;
    if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) return;   // a phone or tablet, not a computer (review 25)
    var at = 0; while (at < kids.length && kids[at].classList && kids[at].classList.contains('banner')) at++;   // under any warning banners
    kids.splice(at, 0, el('div', { class: 'card', id: 'installCard' }, el('h2', { text: 'Use the hub full screen' }),
      el('p', { text: 'Put the hub on this phone\u2019s home screen. Opened from there, it runs without the browser bars, so the question and the pad get more room.' }),
      el('div', { class: 'actions' },
        el('button', { class: 'btn', type: 'button', id: 'installGo', text: 'Put it on my home screen', onclick: function () { var e = INST.e; INST.e = null; try { var pr = e && e.prompt ? e.prompt() : null; if (pr && pr.catch) pr.catch(function () { /* declined or not allowed */ }); } catch (x) { /* nothing to show */ } H.refresh(); } }),
        el('button', { class: 'btn quiet', type: 'button', id: 'installLater', text: 'Not now', onclick: function () { H.ls.set('installLater', Date.now() + 7 * 864e5); H.refresh(); } }))));
  });
  H.guides = { block: guideBlock };
  H.math = { queue: queue, metas: metas, attempt: att, content: content, flat: flat, summarize: summarize, review: review, dayStats: dayStats, label: label, setName: setName, hm: hm, partOk: partOk, pkey: pkey, WHY: WHY, DEC: DEC, recommend: recommend, catchupState: catchupState, learnBody: learnBody, figBlock: figBlock, qFirst: qFirst, qAllOk: qAllOk };
  H.views.register('lesson', {
    render: function (r) { root = r; },
    show: openLesson,
    hide: function () { if (P) { leaveQuestion(); flushTime(); captureDrafts(); } stopTicker(); H.wake.release(); P = null; hereWatch(); sayWhere(); typeWatch(); if (!adultView() && window.HubScratch && HubScratch.typed) HubScratch.typed(null); if (window.HubNudge && HubNudge.left) HubNudge.left(); },
    refresh: function () {
      if (!P) {                     // the locked screen follows the queue: a new number 1, or the set he asked for opens
        if (!lockedArg || H.views.current !== 'lesson') return;
        if (!lockedFor(lockedArg.id)) { openLesson(lockedArg); return; }
        var f = front(); if ((f ? f.id : null) !== lockedFront) showLocked(lockedArg);
        return;
      }
      // a set he has open is never closed while he works in it (independent review 21); only a set left open on a
      // device he put down for 10 minutes or more, in the first minute after he picks it up again
      if (!backAt || P.lastTouch > backMs || !lockedFor(P.id)) return;
      var arg = { id: P.id, from: P.from };
      backAt = 0; backMs = 0; leaveQuestion(); flushTime(); captureDrafts(); stopTicker(); H.wake.release();
      openLesson(arg);
    }
  });
  var awayAt = 0, backAt = 0, backMs = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { awayAt = Date.now(); backAt = 0; }
    else if (awayAt && Date.now() - awayAt >= 600000) { backAt = Date.now(); backMs = H.ms(); awayAt = 0; }
    else awayAt = 0;
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) { backAt = Date.now(); backMs = H.ms(); } });   // a page restored from the back-forward cache
})();

