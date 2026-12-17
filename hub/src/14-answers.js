
/* Answer book for a parent or tutor: one lesson at a time, every question with its answer and method, his first and
   second tries, time and his own reason for a miss, and the idea card that opens each part. Live while he works. */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, C = window.NLHCheck, root = null, cur = null, onlyMiss = false, sig = '', openQ = null, drafts = {}, cuNow = null, work = null, stopLive = null;
  // His scratch-pad working and the tutor's notes for the open lesson. Read when the lesson opens and after the tutor saves.
  function loadWork(force) {
    if (!window.HubScratch || !cur) return;
    if (!force && work && work.id === cur.id) return;
    var want = cur.id;
    work = { id: want, d: (work && work.id === want && work.d) || { mine: {}, tutor: {} } };
    HubScratch.lesson(want).then(function (d) { if (cur && cur.id === want) { work = { id: want, d: d }; paint(true); goLive(want); } });
  }
  // While the lesson is open, his working and the tutor's notes refresh on their own as they are written.
  function goLive(want) {
    if (stopLive) stopLive();
    stopLive = HubScratch.live ? HubScratch.live(want, function () { return work && work.id === want ? work.d : null; }, function (d) {
      if (!cur || cur.id !== want) return;
      var a = document.activeElement; if (a && root && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;   // not while typing
      work = { id: want, d: d }; sig = ''; paint(false);
    }) : null;
  }
  var WHYTXT = {};
  function adult() {
    if (window.HUB_CFG) { var r = (window.HUB_ME || {}).role; return r === 'parent' || r === 'tutor'; }
    var pin = (H.store.col('config').get('parent') || {}).pin;
    return !pin || H.parent.unlocked;
  }
  function me() { var m = window.HUB_ME || {}; return { by: m.name || 'Parent', role: m.role || 'parent' }; }
  var ROLEN = { parent: 'parent', tutor: 'tutor', student: 'student' };
  function when(iso) { try { return H.fmt.date(H.iso(new Date(iso))); } catch (e) { return ''; } }
  function notesFor(lessonId, qid) {
    var out = [];
    H.store.col('notes').forEach(function (v, id) { if (v && v.lessonId === lessonId && (qid === undefined || (v.qid || null) === qid)) out.push(Object.assign({ id: id }, v)); });
    return out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  }
  function noteRow(v) {
    return el('div', { class: 'anote' }, el('div', { class: 'small muted', text: v.by + ' (' + (ROLEN[v.role] || v.role) + '), ' + when(v.at) + (v.qid ? '' : '') }), el('p', { text: v.text }));
  }
  // A text box that keeps what was typed across repaints. kind: 'lesson' or a question id.
  function remarkBox(key, qid, placeholder) {
    var ta = el('textarea', { id: 'rem-' + key, rows: '3', placeholder: placeholder });
    ta.value = drafts[key] || '';
    ta.addEventListener('input', function () { drafts[key] = ta.value; });
    var btn = el('button', { class: 'btn', type: 'button', id: 'remSave-' + key, text: 'Save remark', onclick: function () {
      var t = String(ta.value || '').trim(); if (!t) { H.toast('Write the remark first.'); return; }
      var m = H.store.col('lessons').get(cur.id) || {}, who = me();
      btn.disabled = true;
      H.store.add('notes', { lessonId: cur.id, lessonTitle: (m.n ? 'Lesson ' + m.n + ': ' : '') + (m.title || cur.id), qid: qid || null, text: t, by: who.by, role: who.role, at: new Date().toISOString() })
        .then(function () { drafts[key] = ''; if (qid) openQ = null; H.toast('Remark saved.'); paint(true); }, function () { btn.disabled = false; });
    } });
    return el('div', { class: 'aremark' }, ta, el('div', { class: 'row' }, btn));
  }
  function setDecision(code, note) {
    var who = me();
    H.store.put('decisions/' + cur.id, { lessonId: cur.id, code: code, note: String(note || '').trim(), by: who.by, role: who.role, at: new Date().toISOString() })
      .then(function () { drafts.decNote = ''; H.toast('Decision saved. The lesson builder follows it.'); paint(true); });
  }
  function decisionCard(L, A) {
    var D = H.math.DEC, rec = H.math.recommend(L, A), dec = H.store.col('decisions').get(cur.id), test = L.kind === 'test';
    var card = el('div', { class: 'card', id: 'decisionCard' }, el('h2', { text: 'What comes next' }));
    card.append(el('div', { class: 'adec' }, el('span', { class: 'label', text: 'The hub suggests' }), el('p', { id: 'decSuggest', text: rec.text })));
    rec.why.forEach(function (t) { card.append(el('p', { class: 'small muted', text: t })); });
    if (dec && D[dec.code]) card.append(el('div', { class: 'adec set', id: 'decSet' }, el('span', { class: 'label', text: 'Decided' }),
      el('p', {}, el('b', { text: D[dec.code][0] + '. ' }), 'Set by ' + dec.by + ' (' + (ROLEN[dec.role] || dec.role) + '), ' + when(dec.at) + '.' + (dec.note ? ' ' + dec.note : ''))));
    var codes = test ? ['move_on', 'retest'] : L.kind === 'catchup' ? [] : ['move_on', 'redo'];
    var note = el('input', { type: 'text', id: 'decNote', placeholder: 'Reason, optional (for example: needs more on cancelling)' });
    note.value = drafts.decNote || '';
    note.addEventListener('input', function () { drafts.decNote = note.value; });
    if (!codes.length) return card;
    card.append(el('p', { class: 'hint', text: 'Your decision tells the lesson builder what to make next, and it wins over the suggestion. The suggestion: 60% or more right on the first try moves on, and every missed question comes back as catch-up until he gets it right; under 60% redoes the lesson.' }),
      el('div', { class: 'row adecbtns' }, codes.map(function (c) {
        return el('button', { class: 'btn ghost', type: 'button', 'data-dec': c, 'aria-pressed': dec && dec.code === c ? 'true' : 'false', text: D[c][0], onclick: function () { setDecision(c, note.value); } });
      })), note);
    if (dec) card.append(el('div', {}, el('button', { class: 'linkbtn', type: 'button', id: 'decClear', text: 'Clear the decision and go back to the suggestion', onclick: function () { H.store.del('decisions/' + cur.id).then(function () { paint(true); }); } })));
    return card;
  }
  function remarksCard() {
    var list = notesFor(cur.id, null), all = notesFor(cur.id), qn = all.length - list.length;
    var card = el('div', { class: 'card', id: 'remarksCard' }, el('h2', { text: 'Remarks on this lesson' }),
      el('p', { class: 'hint', text: 'For the parent, the tutor and the lesson builder. He does not see these.' + (qn ? ' ' + qn + (qn === 1 ? ' remark is' : ' remarks are') + ' on single questions below.' : '') }));
    list.forEach(function (v) { card.append(noteRow(v)); });
    card.append(remarkBox('lesson', null, 'How did the lesson go? What should the next one practice?'));
    return card;
  }

  H.answers = { allowed: adult };

  function back() { var from = (cur && cur.from) || 'parent'; H.go(from); }
  function bar(title, watch) {
    return el('div', { class: 'ptop' }, el('div', { class: 'line' },
      el('button', { class: 'btn quiet', type: 'button', text: 'Back', onclick: back }),
      el('span', { class: 'ttl', text: title }),
      el('button', { class: 'btn quiet noprint', type: 'button', text: 'Print', onclick: function () { window.print(); } })),
      watch ? el('div', { class: 'herebar fixed none noprint', id: 'hereBarA', role: 'status', 'aria-live': 'polite' }, el('span', { class: 'heredot', 'aria-hidden': 'true' }), el('span', { class: 'heretxt', text: 'Checking where he is.' })) : null);
  }
  // Where he is now (4 Dec 2026): the question he has open or is writing on, while this lesson's answers are open.
  var guideOpenA = {};
  var here = { id: null, stop: null, v: null };
  function hereWatch(id) {
    if (here.id === id) return;
    if (here.stop) here.stop();
    here = { id: id, stop: null, v: null };
    if (id && window.HubScratch && HubScratch.where) here.stop = HubScratch.where(id, function (v) { if (cur && cur.id === id) { here.v = v; hereMark(); } });
  }
  function hereMark() {
    if (!root || !cur || !cur.L) return;
    var v = here.v, x = null;
    if (v && v.qid) H.math.flat(cur.L).forEach(function (y) { if (y.it.id === v.qid) x = y; });
    var show = !!x && v.show;
    H.$$('.aq[data-q]', root).forEach(function (c) {
      var on = show && c.getAttribute('data-q') === v.qid, tag = H.$('.heretag', c);
      c.classList.toggle('here', on && v.fresh); c.classList.toggle('herewas', on && !v.fresh);
      if (!on) { if (tag) tag.remove(); return; }
      if (!tag) { tag = el('span', { class: 'pill heretag noprint' }); var hd = H.$('.qhead', c); if (hd) hd.insertBefore(tag, hd.children[1] || null); }
      tag.textContent = v.fresh ? (v.writing ? 'He is writing here now' : 'He is here now') : v.left ? 'He just left this question' : v.saved ? 'He last wrote here ' + v.agoText : 'He was here ' + v.agoText;
    });
    var hb = H.$('#hereBarA', root); if (!hb) return;
    if (!show) {
      hb.className = 'herebar fixed none noprint';
      hb.replaceChildren(el('span', { class: 'heredot', 'aria-hidden': 'true' }), el('span', { class: 'heretxt', text: !v || !v.ready ? 'Checking where he is.' : 'He is not working in this lesson right now.' }));
      return;
    }
    hb.replaceChildren();
    hb.className = 'herebar fixed noprint' + (v.fresh ? '' : ' was') + (v.fresh && v.moved ? ' moved' : '') + (v.fresh && v.writing ? ' writing' : '');
    hb.append(el('span', { class: 'heredot', 'aria-hidden': 'true' }),
      el('span', { class: 'heretxt' }, v.fresh ? (v.moved ? 'He just moved to Question ' : 'He is on Question ') + x.n + '.' : v.left ? 'He left Question ' + x.n + '.' : v.saved ? 'He last wrote on Question ' + x.n + ', ' + v.agoText + '.' : 'He was last on Question ' + x.n + ', ' + v.agoText + '.',
        v.fresh && v.writing ? el('b', { class: 'herenow', 'aria-hidden': 'true', text: ' Writing now.' }) : null),
      el('button', { class: 'btn ghost', type: 'button', id: 'hereShow', text: 'Show Question ' + x.n, onclick: function () {
        var q = here.v && here.v.qid; if (!q) return;
        function find() { return H.$$('.aq[data-q]', root).filter(function (c) { return c.getAttribute('data-q') === q; })[0]; }
        if (!find() && onlyMiss) { onlyMiss = false; paint(true); H.toast('Showing all questions, so his question is on the list.'); }
        var c = find(); if (!c) return;
        var top = H.$('.ptop', root), off = (top ? top.getBoundingClientRect().height : 0) + 12;
        window.scrollTo(0, Math.max(0, c.getBoundingClientRect().top + window.scrollY - off));
      } }));
  }
  function keyText(p) {
    var a = p.ans;
    if (a.type === 'self') return a.model || '';
    return (p.show || C.show(a)) + (p.unit ? ' ' + p.unit : '');
  }
  function said(p, v) {
    if (v == null || v === '') return '(blank)';
    var a = p.ans;
    if (a.type === 'choice') return a.options[Number(v)] != null ? String(a.options[Number(v)]) : String(v);
    if (a.type === 'multi') return (Array.isArray(v) ? v : []).map(function (i) { return a.options[i]; }).join('; ') || '(none picked)';
    if (a.type === 'self') return String(v);
    return C.pretty ? C.pretty(String(v)) : String(v);
  }
  function tryRow(lab, v, ok, extra) {
    return el('div', { class: 'atry ' + (ok ? 'ok' : 'no') }, el('span', { class: 'label', text: lab }), el('span', { class: 'av', text: v }),
      el('span', { class: 'amark', text: ok ? 'Right' : (extra || 'Wrong') }));
  }
  function partHis(p, ps, test) {
    if (!ps || (ps.v == null && !ps.st)) return [el('p', { class: 'small muted', text: 'Not answered yet.' })];
    var a = p.ans;
    if (a.type === 'self') {
      var st = ps.rv ? (H.math.partOk(ps) ? 'Accepted by a parent' : 'Marked to redo') : (ps.st === 'self-ok' ? 'He says it matches the model' : ps.st === 'self-no' ? 'He says it is different' : 'Waiting');
      return [el('div', { class: 'atry' }, el('span', { class: 'label', text: 'His answer' }), el('span', { class: 'av', text: said(p, ps.v) }), el('span', { class: 'amark plain', text: st }))];
    }
    var n = ps.tries || 0, out = [];
    if (!n) {
      if (ps.st === 'form') return [tryRow(test ? 'His answer' : 'Typed', said(p, ps.v), false, 'Wrong form')];
      return [el('p', { class: 'small muted', text: 'Typed but not checked yet: ' + said(p, ps.v) })];
    }
    if (n === 1) out.push(tryRow(test ? 'His answer' : 'First try', said(p, ps.v), ps.st === 'ok', ps.st === 'form' ? 'Wrong form' : ps.st === 'no' ? 'Wrong, second try open' : 'Wrong'));
    else {
      out.push(tryRow('First try', ps.v1 != null ? said(p, ps.v1) : '(not recorded)', false));
      out.push(tryRow('Second try', said(p, ps.v), ps.st === 'ok'));
    }
    if (ps.ov) out.push(el('p', { class: 'small muted', text: 'A parent accepted this answer.' }));
    return out;
  }
  function status(it, Q) {
    if (!Q || !Q.done) return Q && Q.p && Object.keys(Q.p).length ? ['Started', 'plain'] : ['Not answered', 'plain'];
    if (H.math.qFirst(it, Q)) return ['Right on the first try', 'good'];
    if (!Q.shown && H.math.qAllOk(it, Q)) return ['Fixed on the second try', 'warn'];
    return ['Needed the method', 'bad'];
  }
  function mins(sec) { sec = Math.round(sec || 0); return sec < 60 ? sec + ' s' : Math.round(sec / 60) + ' min'; }
  function itemCard(x, Q, test) {
    var it = x.it, s = status(it, Q), box = el('div', { class: 'card aq', 'data-q': it.id });
    var head = el('div', { class: 'qhead' }, el('span', { class: 'qn', text: 'Question ' + x.n }));
    if (it.tag) head.append(el('span', { class: 'pill plain', text: it.tag }));
    if (it.real) head.append(el('span', { class: 'pill', text: 'Real job' }));
    if (it.stretch) head.append(el('span', { class: 'pill', text: 'Stretch' }));
    head.append(el('span', { class: 'pill ' + s[1], text: s[0] }));
    box.append(head, el('div', { class: 'qtext', text: it.q }));
    H.math.figBlock(it).forEach(function (f) { box.append(f); });
    it.parts.forEach(function (p) {
      var ps = Q && Q.p && Q.p[H.math.pkey(p)];
      var row = el('div', { class: 'apart' });
      if (p.label || p.prompt) row.append(el('div', { class: 'pp' }, p.label ? el('b', { text: p.label + ') ' }) : null, p.prompt || ''));
      row.append(el('div', { class: 'akey' }, el('span', { class: 'label', text: p.ans.type === 'self' ? 'Model answer' : 'Answer' }), el('span', { class: 'kv', text: keyText(p) })));
      partHis(p, ps, test).forEach(function (n) { row.append(n); });
      box.append(row);
    });
    box.append(el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Method' }), el('ol', {}, (it.a || []).map(function (t) { return el('li', { text: t }); }))));
    if (H.guides && window.HUB_CFG && !test) box.append(H.guides.block(cur.id, it.id, cur.id + '/' + it.id, guideOpenA, it.from));
    var meta = [];
    if (it.hint) meta.push('Hint he sees after a first miss: ' + it.hint);
    if (Q && Q.sec) meta.push('Time on this question: ' + mins(Q.sec) + '.');
    if (Q && Q.why) meta.push('His reason for the miss: ' + (WHYTXT[Q.why] || Q.why) + '.');
    if (Q && Q.flag) meta.push(Q.flagDone ? 'He asked for this to be checked; a parent has answered.' : 'He thinks his answer is right. It waits on the Parent tab.');
    if (it.min) meta.push('Planned time: ' + it.min + ' min.');
    meta.forEach(function (t) { box.append(el('p', { class: 'small muted', text: t })); });
    var c = cuNow && cuNow.byKey[cur.id + '/' + it.id];
    if (c) {
      var hist = c.rounds.map(function (r) { return when(r.at) + (r.ok ? ' right' : ' wrong'); }).join(', ');
      box.append(el('p', { class: 'acu ' + (c.cleared ? 'ok' : 'open'), text: c.cleared ? 'Catch-up: cleared after ' + c.rounds.length + (c.rounds.length === 1 ? ' new version' : ' new versions') + ' (' + hist + ').'
        : 'On his catch-up list' + (c.rounds.length ? ' (' + hist + ')' : '') + '. ' + (c.pending ? 'A new version is waiting in his catch-up set.' : 'The next morning build writes a new version.') }));
    }
    if (it.from) box.append(el('p', { class: 'acu', text: 'New version of ' + it.from.replace(/^L0*(\d+)\//, 'Lesson $1, question ').replace(/question q/, 'question ') + (it.round ? ', try ' + it.round : '') + '.' }));
    if (window.HubScratch && work && work.id === cur.id) {
      var wm = work.d.mine[it.id], wt = work.d.tutor[it.id], wv = HubScratch.view(wm, wt, when);
      if (wv) box.append(wv);
      if (HubScratch.canTutor()) box.append(el('div', { class: 'noprint' }, el('button', { class: 'linkbtn', type: 'button', 'data-explain': it.id,
        text: wt ? 'Change your notes on his pad' : 'Write on his pad to explain', onclick: function () {
          HubScratch.openTutor({ lessonId: cur.id, qid: it.id, label: 'Question ' + x.n, text: it.q }, function () { H.toast('Saved. He sees it on his pad.'); loadWork(true); });
        } })));
    }
    notesFor(cur.id, it.id).forEach(function (v) { box.append(noteRow(v)); });
    if (openQ === it.id) box.append(remarkBox(it.id, it.id, 'A remark on question ' + x.n));
    else box.append(el('div', { class: 'noprint' }, el('button', { class: 'linkbtn', type: 'button', 'data-remark': it.id, text: 'Add a remark on this question', onclick: function () { openQ = it.id; paint(true); var t = H.$('#rem-' + it.id, root); if (t) t.focus(); } })));
    return box;
  }
  function ideaBlock(sec, si, A) {
    var rec = A && A.learn && A.learn['s' + si], line = rec && rec.at ? 'He read it: ' + mins(rec.sec) + ', opened ' + (rec.opens || 1) + (rec.opens === 1 ? ' time' : ' times') + '.' : 'He has not opened it yet.';
    var d = el('details', { class: 'aidea' }, el('summary', {}, 'Idea card: ' + sec.learn.title, el('span', { class: 'small muted', text: ' · ' + line })));
    var inner = el('div', { class: 'aidea-body' });
    d.addEventListener('toggle', function () { if (d.open && !inner.childNodes.length) H.math.learnBody(sec, { all: true }).forEach(function (n) { inner.append(n); }); });
    d.append(inner);
    return d;
  }
  function signature() {
    var A = cur && H.math.attempt(cur.id);
    var d = cur && H.store.col('decisions').get(cur.id), cs = H.math.catchupState();
    return [cur && cur.id, !!(cur && cur.L), onlyMiss, adult(), A ? (A.rev || 0) + '|' + (A.updatedAt || '') : '-', cur ? notesFor(cur.id).length : 0, d ? d.at + d.code : '-', cs.open.length + ':' + cs.cleared.length].join('/');
  }
  function paint(force) {
    if (!root || !cur) return;
    var s0 = signature();
    if (!force && s0 === sig) return;
    sig = s0;
    var m = H.store.col('lessons').get(cur.id) || {}, title = 'Answers: ' + (m.title ? H.math.label(Object.assign({ id: cur.id }, m)) : cur.id);
    if (!adult()) {
      root.replaceChildren(bar('Answers'), el('div', { class: 'card' }, el('h2', { text: 'Answers' }),
        el('p', { class: 'hint', text: window.HUB_CFG ? 'This part is for a parent or tutor.' : 'Open the Parent tab with the PIN first.' })));
      return;
    }
    if (!cur.L) {
      root.replaceChildren(bar(title), el('div', { class: 'empty' }, el('span', { text: 'Loading the lesson.' })));
      var want = cur.id;
      H.math.content(want).then(function (L) { if (cur && cur.id === want) { cur.L = L || false; paint(true); } }, function () { if (cur && cur.id === want) { cur.L = false; paint(true); } });
      return;
    }
    if (cur.L === false) { root.replaceChildren(bar(title), el('div', { class: 'banner', text: 'The questions for this lesson could not be loaded. Check the connection and try again.' })); return; }
    var L = cur.L, A = H.math.attempt(cur.id), test = L.kind === 'test', kids = [bar(title, true)];
    loadWork(false);
    cuNow = H.math.catchupState();
    var head = el('div', { class: 'card' }, el('h1', { text: L.title }));
    if (A) {
      var sm = A.summary || H.math.summarize(L, A);
      head.append(el('p', { text: (A.finishedAt ? 'Finished ' + H.fmt.date(H.iso(new Date(A.finishedAt))) : 'In progress') + '. ' + sm.done + ' of ' + sm.total + ' answered, ' + sm.first + ' right on the first try, ' + sm.fixed + ' fixed on the second try, ' + sm.shown + ' needed the method. Time on task ' + H.math.hm(A.activeSec || (A.test && A.test.usedSec) || 0) + '.' }));
      if (sm.firstMissPart) head.append(el('p', { class: 'hint', text: 'Misses started in ' + sm.firstMissPart + '.' }));
    } else head.append(el('p', { class: 'hint', text: 'He has not started this one. The answers and methods are below.' }));
    head.append(el('div', { class: 'row noprint' },
      el('button', { class: 'btn ghost', type: 'button', id: 'ansAll', 'aria-pressed': onlyMiss ? 'false' : 'true', text: 'All questions', onclick: function () { onlyMiss = false; paint(true); } }),
      el('button', { class: 'btn ghost', type: 'button', id: 'ansMiss', 'aria-pressed': onlyMiss ? 'true' : 'false', text: 'Only his misses', disabled: !A, onclick: function () { onlyMiss = true; paint(true); } })));
    kids.push(head, decisionCard(L, A), remarksCard());
    var items = H.math.flat(L), shown = 0;
    (L.sections || []).forEach(function (sec, si) {
      var mine = items.filter(function (x) { return x.si === si; }).filter(function (x) {
        if (!onlyMiss) return true;
        var Q = A && A.q && A.q[x.it.id];
        return !!(Q && ((Q.done && !H.math.qFirst(x.it, Q)) || Q.flag));
      });
      if (onlyMiss && !mine.length) return;
      var secCard = el('div', { class: 'asec' }, el('h2', { text: sec.name }), sec.desc ? el('p', { class: 'hint', text: sec.desc }) : null);
      if (sec.learn) secCard.append(ideaBlock(sec, si, A));
      kids.push(secCard);
      var Aq = (A && A.q) || {};
      mine.forEach(function (x) { kids.push(itemCard(x, Aq[x.it.id], test)); shown++; });
    });
    if (!shown) kids.push(el('div', { class: 'empty' }, el('b', { text: 'No misses so far' }), el('span', { text: 'Every answered question was right on the first try.' })));
    var y = window.scrollY;
    root.replaceChildren.apply(root, kids);
    hereWatch(cur.id); hereMark();
    if (!force) window.scrollTo(0, y);
  }
  H.views.register('answers', {
    render: function (r) { root = r; (H.math.WHY || []).forEach(function (w) { WHYTXT[w[0]] = w[1]; }); },
    show: function (arg) { cur = { id: arg && arg.id, from: (arg && arg.from) || 'parent', L: null }; onlyMiss = false; openQ = null; sig = ''; paint(true); },
    refresh: function () { var a = document.activeElement; if (a && root && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; paint(false); },
    hide: function () { cur = null; sig = ''; work = null; if (stopLive) { stopLive(); stopLive = null; } hereWatch(null); }
  });
})();

