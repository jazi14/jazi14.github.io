
/* Highlights first (Taimoor, 9 Dec 2026): the parent's and tutor's Today cards, and the Tutor tab, which the tutor sees
   in place of the Parent tab. Visual and read-only, apart from one write: a note (col notes), the same shape the old
   note boxes saved. Mastery numbers come from the first line of the builder's note (rule G7 of the builder prompt). */
(function () {
  'use strict';
  var H = window.Hub, el = H.el;
  function role() { return (window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as) || ''; }
  function st(id) { return H.store.col('state').get(id) || null; }
  function nyDay(iso) { try { return iso ? H.iso(new Date(iso)) : ''; } catch (e) { return ''; } }
  function pct(v) { return v == null ? '' : Math.round(v * 100) + '%'; }
  function skillName(k) {
    var nm = null;
    H.store.col('lessons').forEach(function (m) { if (!nm && m && m.skills && m.skills[k]) nm = m.skills[k]; });
    return typeof nm === 'string' ? nm : String(k);
  }
  // Answers waiting for an adult: written reasons and "I think my answer is right" flags (the Parent tab's own count).
  function needsCount() {                // answers to check in sets he has finished, counted the same way as the Parent tab
    if (H.parent && H.parent.needs) return H.parent.needs().n;
    var n = 0;
    H.store.col('attempts').forEach(function (a) { var s = a && a.summary; if (s && a.finishedAt) n += (s.pending || 0) + (s.flags || 0); });
    return n;
  }
  function mastery() {
    var b = st('builder') || {}, note = String(b.note || ''), M = b.mastery || {}, passed = 0;
    var m = note.match(/Open misses (\d+) \(core (\d+)\)/), s = note.match(/skills left to pass: ([^.]*)\./);
    Object.keys(M.skills || {}).forEach(function (k) { if (M.skills[k] && M.skills[k].passed) passed++; });
    var left = s ? s[1].split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x && !/^none/i.test(x); }).length : null;
    var C = M.counts || {}, closed = M.gate === 'closed';
    return { gate: M.gate || null, open: C.open != null ? C.open : (closed && m ? Number(m[1]) : null), core: C.core != null ? C.core : (closed && m ? Number(m[2]) : null),
      left: C.left != null ? C.left : (closed ? left : null), passed: passed };
  }
  function notes() {
    var out = [];
    H.store.col('notes').forEach(function (v) { if (v && v.text) out.push(v); });
    out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return out;
  }
  function tutorNoteToday() { var d = H.today(); return notes().some(function (v) { return v.role === 'tutor' && nyDay(v.at) === d; }); }
  function mins() {
    var d = H.today(), s = H.math ? H.math.dayStats(d).sec : 0, g = H.mathGoal ? H.mathGoal(d) : 0;
    return { min: Math.floor(s / 60), goal: g };
  }
  function current() {
    var q = H.math ? H.math.queue() : {}, m = q.current || null;
    return { m: m, a: m ? H.math.attempt(m.id) : null };
  }
  function bar(v, of) {
    var p = of ? Math.max(0, Math.min(100, Math.round(v / of * 100))) : 0;
    return el('div', { class: 'nx-bar', role: 'img', 'aria-label': v + ' of ' + of + ' minutes' }, el('i', { style: 'width:' + p + '%' }));
  }
  function num(v, lab) { return el('div', { class: 'nx-num' }, el('b', { text: v == null ? '?' : String(v) }), el('span', { text: lab })); }
  function nums(x) {
    return el('div', { class: 'nx-nums' }, num(x.core, x.core === 1 ? 'miss left' : 'misses left'), num(x.left, 'skills to pass'), num(x.passed, x.passed === 1 ? 'skill passed' : 'skills passed'));
  }
  function noteLine(v, hi) {
    var who = (v.by || (v.role === 'tutor' ? 'Tutor' : 'Parent')) + (v.role ? ' (' + v.role + ')' : '') + ' · ' + H.fmt.date(nyDay(v.at));
    return el('div', { class: 'nx-note' + (hi ? ' hi' : '') }, el('div', { class: 'small ' + (hi ? 'nx-k' : 'muted'), text: who + (v.lessonTitle ? ' · ' + v.lessonTitle : '') }), el('div', { text: v.text }));
  }
  var drafts = {}, saving = {};
  function noteBox(key, label, ph) {
    var me = role(), ta = el('textarea', { id: 'nx-' + key, rows: '2', placeholder: ph }); ta.value = drafts[key] || '';
    ta.addEventListener('input', function () { drafts[key] = ta.value; });
    var btn = el('button', { class: 'btn', type: 'button', id: 'nxSave-' + key, text: saving[key] ? 'Saving' : 'Save', disabled: !!saving[key], onclick: function () {
      var t = String(ta.value || '').trim(); if (!t) { H.toast('Write it first.'); return; }
      if (saving[key]) return;
      var m = window.HUB_ME || {}; saving[key] = true; btn.disabled = true; btn.textContent = 'Saving';
      H.store.add('notes', { lessonId: null, qid: null, kind: me === 'tutor' ? 'session' : 'idea', text: t.slice(0, 2000), by: m.name || (me === 'tutor' ? 'Tutor' : 'Parent'), role: m.role || me || 'parent', at: new Date().toISOString() })
        .then(function () { saving[key] = false; drafts[key] = ''; H.toast('Saved. The next morning build reads it.'); H.refresh(); },
          function () { saving[key] = false; H.toast('Not saved. Try again.'); H.refresh(); });
    } });
    return el('div', { class: 'nx-box' }, el('label', { for: 'nx-' + key, class: 'small muted', text: label }), ta, el('div', { class: 'row' }, btn));
  }
  function focusOn(id) { var t = document.getElementById(id); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } }

  // ---------- the adults' Today cards ----------
  // ---------- which set he is in, and which comes first (11 Dec 2026) ----------
  var W = { v: null, k: '', on: false };
  function whereNow() {
    var r = role();                     // listen only once the page knows it is the parent's or the tutor's
    if (!W.on && (r === 'parent' || r === 'tutor') && window.HubScratch && HubScratch.whereAny) {
      W.on = !!HubScratch.whereAny(function (v) { var k = JSON.stringify(v); if (k === W.k) return; W.k = k; W.v = v; setTimeout(whereRepaint, 0); });
    }
    return W.v || { live: false, checking: true };
  }
  function whereRepaint() {           // only the cards that show where he is; a field being typed in is left alone
    var a = document.activeElement;
    [['nxNow', function (o) { return rightNow(o.getAttribute('data-from') || 'today'); }], ['nxList', function () { return listCard(); }], ['tuSession', function () { return sessionCard(); }]].forEach(function (x) {
      var old = document.getElementById(x[0]); if (!old) return;
      if (a && old.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      var neu = null; try { neu = x[1](old); } catch (e) { return; }
      if (neu) old.replaceWith(neu); else old.remove();
    });
  }
  function meta(id) { var m = id ? H.store.col('lessons').get(id) : null; return m ? Object.assign({ id: id }, m) : null; }
  function setProgress(m) {
    var a = m && H.math.attempt(m.id), s = a && a.summary;
    if (a && a.finishedAt) return 'Finished';
    if (a && m.kind === 'test') {          // test answers are marked only when the day ends: count what he has typed
      var n = Object.keys(a.q || {}).filter(function (k) { var Q = a.q[k]; return Q && Q.p && Object.keys(Q.p).some(function (pk) { var ps = Q.p[pk]; return ps && ps.v != null && String(ps.v).trim() !== ''; }); }).length;
      return n + (s && s.total ? ' of ' + s.total : '') + ' answered';
    }
    return s && s.total ? s.done + ' of ' + s.total + ' done' : a ? 'Started' : 'Not started';
  }
  // His time, never a parent's or tutor's: hisAt is written by his page only. Older records without it use his own
  // answer times and the finish time, which an adult's review never writes (independent reviews 12 and 13).
  function hisTime(a) {
    if (!a) return null;
    if (a.hisAt) return a.hisAt;
    var best = typeof a.finishedAt === 'string' ? a.finishedAt : null;
    function see(x) { if (typeof x === 'string' && (!best || x > best)) best = x; }
    Object.keys(a.q || {}).forEach(function (k) { var Q = a.q[k]; if (!Q || typeof Q !== 'object') return; see(Q.at); Object.keys(Q.p || {}).forEach(function (pk) { see(Q.p[pk] && Q.p[pk].at); }); });
    return best || a.startedAt || null;
  }
  function lastWorked() {
    var best = null;
    H.store.col('attempts').forEach(function (a, id) { var at = hisTime(a); if (at && (!best || String(at) > String(best.at))) best = { id: id, at: at }; });
    var m = best && meta(best.id);
    return m ? { m: m, at: best.at } : null;
  }
  function whenText(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    if (H.iso(d) === H.today()) return 'at ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return 'on ' + d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function sinceText(ms) {
    var d = new Date(ms);
    return H.iso(d) === H.today() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function whereBox(w) {
    if (w.asleep) {
      var sm = meta(w.lessonId);
      return el('div', { class: 'nx-where' }, el('div', { class: 'nx-wk' }, el('span', { class: 'nx-wd', 'aria-hidden': 'true' }), 'His screen is off'),
        el('div', { class: 'small', text: 'Last in' }), el('div', { class: 'nx-wn', text: sm ? H.math.setName(sm) : 'a set that is not in his list' }),
        w.mode === 'q' && w.n ? el('div', { class: 'small', text: 'Question ' + w.n + (w.of ? ' of ' + w.of : '') }) : null);
    }
    if (w.live) {
      var m = meta(w.lessonId);
      var pos = w.mode === 'q' && w.n ? 'Question ' + w.n + (w.of ? ' of ' + w.of : '') : w.mode === 'learn' ? 'Reading an idea card' : w.mode === 'end' ? 'On the last page of the set' : 'On the first page of the set';
      return el('div', { class: 'nx-where live' }, el('div', { class: 'nx-wk' }, el('span', { class: 'nx-wd', 'aria-hidden': 'true' }), 'He is in \u00b7 live'),
        el('div', { class: 'nx-wn', text: m ? H.math.setName(m) : 'A set that is not in his list' }), m && m.title ? el('div', { class: 'small', text: m.title }) : null,
        el('div', { class: 'small', text: pos }));
    }
    var lw = lastWorked(), head = w.lost ? 'No word from his device since ' + sinceText(w.since) : w.none ? 'No word from his device yet' : w.off ? 'Not in a set right now' : 'Checking where he is';
    return el('div', { class: 'nx-where' }, el('div', { class: 'nx-wk' }, el('span', { class: 'nx-wd', 'aria-hidden': 'true' }), head),
      lw ? [el('div', { class: 'small', text: 'Last worked ' + whenText(lw.at) + ' in' }), el('div', { class: 'nx-wn', text: H.math.setName(lw.m) }), el('div', { class: 'small', text: setProgress(lw.m) })]
        : el('div', { class: 'small', text: 'No math saved yet.' }));
  }
  function warnLine(w, first) {
    if (!w.live || !first || w.lessonId === first.id) return null;
    var m = meta(w.lessonId), a = m && H.math.attempt(m.id), fn = H.math.setName(first), mn = m ? H.math.setName(m) : '';
    if (mn && mn === fn) { fn += ' (' + (first.title || first.id) + ')'; mn += ' (' + (m.title || m.id) + ')'; }   // never "X comes before X"
    var t = !m ? 'He is in a set that is not in his list. ' + fn + ' comes first.'
      : mn === fn ? 'He is in another copy of the set that comes first. ' + fn + ' comes first.'
      : a && a.finishedAt ? 'He is looking back at a finished set. ' + fn + ' comes first.'
      : m.spare ? 'He is in a spare set. ' + fn + ' comes first.'
      : 'He is not in the set that comes first. ' + fn + ' comes before ' + mn + '.';
    return el('div', { class: 'nx-warn', text: t });
  }
  function rightNow(from) {
    var t = mins(), first = current().m, w = whereNow(), lw = w.live ? null : lastWorked();
    var target = w.live || w.asleep ? w.lessonId : lw ? lw.m.id : first ? first.id : null;
    var card = el('div', { class: 'card nx-now', id: 'nxNow', 'data-from': from || 'today' }, el('h2', { text: 'Right now' }),
      el('div', { class: 'nx-row' }, el('b', { text: 'Math today' }), el('b', { text: t.min + ' of ' + t.goal + ' min' })), bar(t.min, t.goal), whereBox(w));
    if (target) card.append(el('div', { class: 'actions' },
      el('button', { class: 'btn', type: 'button', id: 'nxWatch', text: w.live ? 'Watch him live' : 'Open where he stopped', onclick: function () { H.go('lesson', { id: target, from: from }); } }),
      el('button', { class: 'btn ghost', type: 'button', id: 'nxBook', text: 'Answer book', onclick: function () { H.go('answers', { id: target, from: from }); } })));
    card.append(first ? el('div', { class: 'nx-first' }, el('div', { class: 'nx-wk', text: w.off ? 'Do first next time' : 'Do first' }),
      el('div', { class: 'nx-wn', text: H.math.setName(first) }), first.title ? el('div', { class: 'small', text: first.title }) : null, el('div', { class: 'small', text: setProgress(first) }))
      : el('p', { class: 'small', text: 'Nothing waiting in his math list.' }));
    var wl = warnLine(w, first); if (wl) card.append(wl);
    return card;
  }
  function listCard() {
    var q = H.math ? H.math.queue() : null, w = W.v || {}; if (!q) return null;
    var open = (q.current ? [q.current] : []).concat(q.waiting || []); if (!open.length) return null;
    var card = el('div', { class: 'card', id: 'nxList' }, el('h2', { text: 'His list, in order' }));
    open.slice(0, 8).forEach(function (m, i) {
      var tags = [];
      if (i === 0) tags.push(el('span', { class: 'nx-tag first', text: 'Do first' }));
      if (w.live && w.lessonId === m.id) tags.push(el('span', { class: 'nx-tag now', text: 'In now' }));
      if (i > 0 && m.spare && !tags.length) tags.push(el('span', { class: 'nx-tag', text: 'Spare' }));
      card.append(el('div', { class: 'nx-li' }, el('div', { class: 'nx-row' }, el('span', {}, el('b', { text: (i + 1) + '. ' }), H.math.setName(m)), el('span', { class: 'nx-tags' }, tags)),
        el('div', { class: 'small muted', text: (m.title ? m.title + ' \u00b7 ' : '') + setProgress(m) })));
    });
    if (open.length > 8) card.append(el('p', { class: 'small muted', text: (open.length - 8) + ' more in his Math tab.' }));
    return card;
  }
  function needsCard() {
    var me = role(), n = needsCount(), rows = [];
    if (n) rows.push(el('div', { class: 'nx-row' }, el('span', { text: n + (n === 1 ? ' answer to check' : ' answers to check') }),
      el('button', { class: 'btn ghost', type: 'button', id: 'nxMark', text: 'Mark', onclick: function () { H.go(me === 'tutor' ? 'tutor' : 'parent'); } })));
    if (me === 'tutor' && !tutorNoteToday()) rows.push(el('div', { class: 'nx-row' }, el('span', { text: 'Leave today\'s 1-minute note' }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Write', onclick: function () { focusOn('nx-today'); } })));
    if (!rows.length) return null;
    return el('div', { class: 'card nx-need', id: 'nxNeed' }, el('h2', {}, 'Needs you ', el('span', { class: 'nx-count', text: String(rows.length) })), rows);
  }
  function notesCard(key) {
    var all = notes(), tut = all.filter(function (v) { return v.role === 'tutor'; })[0], rest = all.filter(function (v) { return v !== tut; }).slice(0, tut ? 1 : 2);
    var card = el('div', { class: 'card nx-notes', id: 'nxNotes' }, el('h2', { text: 'Notes' }));
    card.append(tut ? noteLine(tut, true) : el('p', { class: 'small muted', text: 'No note from the tutor yet.' }));
    rest.forEach(function (v) { card.append(noteLine(v, false)); });
    card.append(noteBox(key, 'Note for tomorrow\'s build', role() === 'tutor' ? 'Worked on, stuck on, try next' : 'Anything that should change: pace, a skill, how a question is asked'));
    return card;
  }
  function masteryCard() {
    var x = mastery();
    if (x.gate === 'open') return el('div', { class: 'card nx-mastery', id: 'nxMastery' }, el('h2', { text: 'Mastery' }), el('p', { text: 'The gate is open: new lessons are coming again. Revision keeps going every day.' }));
    if (x.core == null && !x.passed) return null;
    return el('div', { class: 'card nx-mastery', id: 'nxMastery' }, el('h2', { text: 'Mastery' }), nums(x),
      x.gate === 'closed' ? el('p', { class: 'small muted', text: 'New lessons start when misses and skills to pass reach zero.' }) : null);
  }

  // ---------- the Tutor tab ----------
  var root = null, cache = {}, loading = {}, tries = 0, timer = null;
  function soft() {
    clearTimeout(timer); timer = null;
    if (!root || H.views.current !== 'tutor') return;
    var a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { timer = setTimeout(soft, 1500); return; }
    paint();
  }
  function sectionsLine(m) {
    if (!m || !H.math) return null;
    var L = cache[m.id];
    if (!L) {
      if (!loading[m.id]) { loading[m.id] = true; H.math.content(m.id).then(function (x) { loading[m.id] = false; if (x) { cache[m.id] = x; soft(); } }, function () { loading[m.id] = false; }); }
      return null;
    }
    var names = (L.sections || []).map(function (s) { return s.name; }).filter(Boolean);
    return names.length ? 'In it: ' + names.slice(0, 5).join(' · ') + (names.length > 5 ? ', and ' + (names.length - 5) + ' more' : '') : null;
  }
  function focusLine() {
    var b = st('builder') || {}, T = b.tutorToday || {}, wf = st('weekly-focus') || {}, tt = wf.tutor || {};
    if (T.focus) return String(T.focus);
    var f = Array.isArray(tt.focusSkills) ? tt.focusSkills.filter(Boolean).map(skillName) : [];
    return f.length ? 'Skills to work on this week: ' + f.join(', ') + '.' : null;
  }
  function watchList() {
    var b = st('builder') || {}, T = b.tutorToday || {}, wf = st('weekly-focus') || {};
    var w = Array.isArray(T.watch) && T.watch.length ? T.watch : (Array.isArray(wf.slipsToTarget) ? wf.slipsToTarget : []);
    return w.filter(Boolean).slice(0, 3).map(String);
  }
  function heldList() {
    var M = (st('builder') || {}).misses || {}, d = H.today(), out = [];
    Object.keys(M).forEach(function (k) { var h = M[k] && M[k].holdUntil; if (h && String(h).slice(0, 10) >= d) out.push(k); });
    return out.map(function (k) { var p = k.split('/'), n = (String(p[0]).match(/^L0*(\d+)/) || [])[1]; return (n ? 'Lesson ' + n : p[0]) + ', question ' + String(p[1] || '').replace(/^q/, ''); });
  }
  function sessionCard() {
    var t = mins(), c = current(), s = c.a && c.a.summary, sl = sectionsLine(c.m), f = focusLine();
    var r = role(), w = whereNow(), card = el('div', { class: 'card nx-session', id: 'tuSession' }, el('h2', { text: 'Today\'s session' }), r === 'tutor' || r === 'parent' ? whereBox(w) : null);
    var wl = warnLine(w, c.m); if (wl) card.append(wl);
    card.append(el('p', {}, el('b', { text: c.m ? (r === 'tutor' || r === 'parent' ? 'Do first: ' : '') + H.math.label(c.m) + ': ' + (c.m.title || '') + (c.m.estMin ? ', about ' + Math.round(Number(c.m.estMin)) + ' min' : '') : 'Nothing waiting in his math list.' })));
    if (sl) card.append(el('p', { class: 'small', text: sl }));
    if (f) card.append(el('div', { class: 'nx-note hi' }, el('div', { class: 'small nx-k', text: 'Your focus' }), el('div', { text: f })));
    card.append(el('div', { class: 'nx-row' }, el('span', { class: 'small', text: 'Math today: ' + t.min + ' of ' + t.goal + ' min' }),
      el('span', { class: 'small', text: s ? s.done + ' of ' + s.total + ' done · ' + s.first + ' right first try' : (c.m ? 'not started yet' : '') })), bar(t.min, t.goal));
    if (c.m) card.append(el('div', { class: 'actions' },
      el('button', { class: 'btn', type: 'button', id: 'tuPad', text: 'Go to his pad', onclick: function () { H.go('lesson', { id: (w.live || w.asleep) && w.lessonId ? w.lessonId : c.m.id, from: 'tutor' }); } }),
      el('button', { class: 'btn ghost', type: 'button', id: 'tuGuide', text: 'How to guide him', onclick: function () { H.go('answers', { id: (w.live || w.asleep) && w.lessonId ? w.lessonId : c.m.id, from: 'tutor' }); } })));
    return card;
  }
  function watchCard() {
    var w = watchList(); if (!w.length) return null;
    return el('div', { class: 'card', id: 'tuWatch' }, el('h2', { text: 'Watch for' }), el('ul', { class: 'nx-list' }, w.map(function (x) { return el('li', { text: x }); })));
  }
  // Only sets he has finished: his page saves whole questions from its own copy, so an Accept made while he is still in
  // the set is undone by his next save of that question. Counted the same way as the Parent tab (from his answers).
  function finished(id) { if (H.parent && H.parent.finished) return H.parent.finished(id); var a = H.math.attempt(id); return !!(a && a.finishedAt); }
  function needsFinished() {
    if (H.parent && H.parent.needs) return H.parent.needs();
    var n = 0, later = 0; H.store.col('attempts').forEach(function (a) { var s = a && a.summary, k = s ? (s.pending || 0) + (s.flags || 0) : 0; if (a && a.finishedAt) n += k; else later += k; }); return { n: n, later: later };
  }
  function tutorNeeds() {
    var nf = needsFinished(), n = nf.n, held = heldList(), done = tutorNoteToday(), cards = n && H.parent && H.parent.reviewCards ? H.parent.reviewCards(finished) : [];
    if (!n && !nf.later && !held.length && done) return null;
    var card = el('div', { class: 'card nx-need', id: 'tuNeed' }, el('h2', {}, 'Needs you ', el('span', { class: 'nx-count', text: String((n ? 1 : 0) + (held.length ? 1 : 0) + (done ? 0 : 1)) })));
    if (n) {
      card.append(el('p', { class: 'small', text: n + (n === 1 ? ' answer to check' : ' answers to check') + '. Accept or not, right here.' }));
      cards.forEach(function (x) { card.append(x); });
      if (cards.length < n) { card.append(el('p', { class: 'small muted', text: 'Loading the answers to check.' })); if (tries < 20 && !timer) { tries++; timer = setTimeout(soft, 1500); } }
    }
    if (nf.later) card.append(el('p', { class: 'small muted', text: nf.later + (nf.later === 1 ? ' more answer waits' : ' more answers wait') + ' until he finishes the set he is on.' }));
    held.forEach(function (h) { card.append(el('div', { class: 'nx-row' }, el('span', { text: h + ': saved for a sitting with you' }))); });
    if (!done) card.append(el('div', { class: 'nx-row' }, el('span', { text: 'Leave today\'s 1-minute note' }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Write', onclick: function () { focusOn('nx-tutor'); } })));
    return card;
  }
  function progressCard() {
    var x = mastery(), P = st('progress'), w = P && P.weeks && P.weeks.length ? P.weeks[P.weeks.length - 1] : null;
    var card = el('div', { class: 'card', id: 'tuProgress' }, el('h2', { text: 'His progress' }), x.gate === 'open' ? el('p', { text: 'The mastery gate is open: new lessons are coming again.' }) : nums(x));
    if (w) {
      var bits = [w.mathDays != null ? w.mathDays + ' math days' : '', w.lessonFirstTry != null ? pct(w.lessonFirstTry) + ' right first try' : '', w.independence != null ? pct(w.independence) + ' solved alone' : ''].filter(Boolean);
      if (bits.length) card.append(el('p', { class: 'small', text: 'Week of ' + H.fmt.date(w.start) + ': ' + bits.join(' · ') }));
    }
    if (x.gate === 'closed') card.append(el('p', { class: 'small muted', text: 'New lessons start when misses and skills to pass reach zero.' }));
    return card;
  }
  function tutorNoteCard() {
    var all = notes(), mine = all.filter(function (v) { return v.role === 'tutor'; })[0], par = all.filter(function (v) { return v.role === 'parent'; })[0];
    var card = el('div', { class: 'card', id: 'tuNote' }, el('h2', { text: 'Session note' }), noteBox('tutor', 'Worked on, stuck on, try next (1 minute)', 'Today\'s note'));
    if (par) card.append(noteLine(par, false));
    if (mine) card.append(noteLine(mine, true));
    return card;
  }
  function planCard() {
    var wf = st('weekly-focus') || {}, T = wf.tutor || {}, tasks = Array.isArray(T.sessionTasks) ? T.sessionTasks.filter(Boolean) : [], f = Array.isArray(T.focusSkills) ? T.focusSkills.filter(Boolean).map(skillName) : [];
    var card = el('div', { class: 'card', id: 'tuPlan' }, el('h2', {}, 'This week\'s plan', tasks.length ? el('span', { class: 'foldsub', text: tasks.length + (tasks.length === 1 ? ' activity' : ' activities') }) : null));
    if (wf.week) card.append(el('p', { class: 'small muted', text: 'Set by the weekly review for the week of ' + H.fmt.date(wf.week) + '.' }));
    if (f.length) card.append(el('p', { text: 'Skills to work on: ' + f.join(', ') + '.' }));
    if (tasks.length) card.append(el('ol', { class: 'pg-tasks' }, tasks.map(function (t) { return el('li', { text: t }); })));
    if (!f.length && !tasks.length) card.append(el('p', { class: 'small muted', text: 'The Monday weekly review sets this.' }));
    return card;
  }
  function bookCard() { var c = H.parent && H.parent.answersCard ? H.parent.answersCard() : null; if (c) c.id = 'tuBook'; return c; }
  function briefCard() {
    var T = (st('weekly-focus') || {}).tutor || {}; if (!T.brief || !/^https:\/\//.test(String(T.brief))) return null;   // only a plain https link
    return el('div', { class: 'card', id: 'tuBrief' }, el('h2', { text: 'Weekly brief' }), el('p', { class: 'small', text: 'Written each Monday for you: what we are working on and why.' }),
      el('a', { class: 'linkbtn', href: String(T.brief), target: '_blank', rel: 'noopener', text: 'Open the weekly brief' }));
  }
  function howCard() {
    return el('div', { class: 'card', id: 'tuHow' }, el('h2', { text: 'How the hub works' }),
      el('p', { class: 'small', text: 'He works each question on his pad or in his notebook and types only the final answer. His first try is his score; a wrong first try gets a hint and one more try.' }),
      el('p', { class: 'small', text: 'Your purple pen writes on his pad live. He cannot erase your notes, and you cannot erase his working.' }),
      el('p', { class: 'small', text: 'Every morning the builder reads his answers, his pads and your notes, then builds the day\'s practice. Your 1-minute note shapes the next morning.' }),
      el('p', { class: 'small', text: 'Tests have no hints and no help. Each test day is a 75-minute sitting.' }));
  }
  function paint() {
    if (!root || !H.math) return;
    var me = role();
    if (!window.HUB_CFG && H.answers && H.answers.allowed && !H.answers.allowed()) { root.replaceChildren(el('div', { class: 'card', id: 'tuLocked' }, el('h2', { text: 'Tutor' }), el('p', { class: 'hint', text: 'Open the Parent tab and enter the PIN first.' }))); return; }
    if (me && me !== 'tutor' && me !== 'parent') { root.replaceChildren(el('div', { class: 'card', id: 'tuLocked' }, el('h2', { text: 'Tutor' }), el('p', { class: 'hint', text: 'This part is for the tutor.' }))); return; }
    var kids = [];
    [sessionCard, watchCard, tutorNeeds, function () { return H.pace ? H.pace.card('tutor') : null; }, progressCard, tutorNoteCard, planCard, bookCard, briefCard, howCard].forEach(function (fn) { try { var c = fn(); if (c) kids.push(c); } catch (e) { console.error(e); } });
    root.replaceChildren.apply(root, kids);
  }
  H.views.register('tutor', {
    render: function (r) { root = r; paint(); }, show: function () { tries = 0; paint(); },
    refresh: function () { var a = document.activeElement; if (a && root && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; paint(); }
  });
  H.nx = { role: role, mastery: mastery, needsCount: needsCount, notes: notes, rightNow: rightNow, listCard: listCard, needsCard: needsCard, notesCard: notesCard, masteryCard: masteryCard };
})();
