
/* Parent: answers to check, requests for Claude, the builder's last note, and a simple PIN gate. */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, C = window.NLHCheck, root, reviewCache = {}, loading = {}, pinMsg = '', sent = '', visited = false, genDraft = '', reqDraft = '', reqKind = '';
  function loaded() { return H.store.mode === 'local' || !!H.store._first.config; }

  function pinDoc() { return H.store.col('config').get('parent') || {}; }
  // Hosted version: roles replace the PIN. hosted() is null inside Claude, otherwise the signed-in person.
  function hosted() { return window.HUB_CFG ? (window.HUB_ME || {}) : null; }
  function locked() { if (hosted()) return false; var p = pinDoc().pin; return !!p && !H.parent.unlocked; }

  // What waits for a parent or tutor, counted from his answers (the saved summary comes from his page's copy, which
  // never holds adult marks, so it can be too high or too low). The summary is used only when there are no answers.
  function waitCount(a) {
    if (!a) return 0;
    if (!a.q || typeof a.q !== 'object') return a.summary ? (a.summary.pending || 0) + (a.summary.flags || 0) : 0;
    var n = 0;
    Object.keys(a.q).forEach(function (k) {
      var Q = a.q[k]; if (!Q || typeof Q !== 'object' || !Q.done) return;
      if (Q.flag && !Q.flagDone) n++;
      Object.keys(Q.p || {}).forEach(function (pk) { var ps = Q.p[pk]; if (ps && /^self-|^pending$/.test(ps.st || '') && !ps.rv) n++; });
    });
    return n;
  }
  function waiting(a) { return waitCount(a) > 0; }
  // Cards only for sets he has finished: his page saves whole questions from its own copy, so an Accept made while he
  // is still in the set is undone by his next save of that question (independent review 10).
  // A set he can no longer open counts as finished too: archived (a corrected copy replaced it) or gone from the list.
  function finishedSet(id) {
    var a = H.store.col('attempts').get(id); if (!a) return false;
    if (a.finishedAt) return true;
    var m = H.store.col('lessons').get(id);
    return !!(H.store._first && H.store._first.lessons) && (!m || m.status === 'archived');
  }
  function needs() {
    var n = 0, later = 0;
    H.store.col('attempts').forEach(function (a, id) { var k = waitCount(a); if (finishedSet(id)) n += k; else later += k; });
    return { n: n, later: later };
  }
  function pending() {                 // attempts that have something for a parent to check
    var out = [];
    H.store.col('attempts').forEach(function (a, id) { if (waiting(a)) out.push(id); });
    return out;
  }
  function ensureContent(ids) {
    ids.forEach(function (id) {
      if (reviewCache[id] || loading[id]) return;
      loading[id] = true;
      H.math.content(id).then(function (L) { loading[id] = false; if (L) { reviewCache[id] = L; paint(); if (H.views.current === 'tutor') H.refresh(); } }, function () { loading[id] = false; });
    });
  }
  function lockCard(ev) {              // one decision per card: the card is drawn again once the review lands or fails
    var box = ev && ev.currentTarget && ev.currentTarget.parentNode;
    if (box) Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = true; });
  }
  function reviewCards(only) {
    var cards = [], ids = pending().filter(function (id) { return typeof only !== 'function' || only(id); });
    ensureContent(ids);
    ids.forEach(function (id) {
      var L = reviewCache[id], A = H.math.attempt(id); if (!L || !A) return;
      H.math.flat(L).forEach(function (x) {
        var Q = (A.q || {})[x.it.id]; if (!Q || !Q.done) return;
        x.it.parts.forEach(function (p) {
          var k = H.math.pkey(p), ps = Q.p && Q.p[k];
          if (p.ans.type !== 'self' || !ps || ps.rv) return;
          cards.push(el('div', { class: 'rev' },
            el('span', { class: 'label', text: H.math.label(Object.assign({ id: id }, H.store.col('lessons').get(id) || { kind: L.kind, n: L.n })) + ', question ' + x.n + (p.label ? ' part ' + p.label : '') }),
            el('div', { class: 'qq', text: x.it.q }), p.prompt ? el('div', { class: 'qq', text: p.prompt }) : null,
            el('span', { class: 'label', text: 'He wrote (and marked it as ' + (ps.st === 'self-ok' ? 'matching' : 'different') + ')' }), el('div', { class: 'his', text: ps.v || '(nothing written)' }),
            el('span', { class: 'label', text: 'Model answer' }), el('div', { class: 'model', text: p.ans.model + (p.ans.look ? '\nLook for: ' + p.ans.look : '') }),
            el('div', { class: 'actions' },
              el('button', { class: 'btn', type: 'button', text: 'Accept', onclick: function (ev) { lockCard(ev); H.math.review(id, x.it.id, k, 'ok'); } }),
              el('button', { class: 'btn ghost', type: 'button', text: 'Not yet', onclick: function (ev) { lockCard(ev); H.math.review(id, x.it.id, k, 'no'); } }))));
        });
        if (Q.flag && !Q.flagDone) {
          var lines = x.it.parts.filter(function (p) { return p.ans.type !== 'self'; }).map(function (p) {
            var ps = Q.p && Q.p[H.math.pkey(p)], v = ps ? ps.v : '';
            if (p.ans.type === 'choice') v = v === '' || v == null ? '' : p.ans.options[Number(v)];
            if (p.ans.type === 'multi') v = (v || []).map(function (i) { return p.ans.options[i]; }).join('; ');
            return (p.label ? p.label + ') ' : '') + 'he typed "' + (v == null ? '' : v) + '", the key is "' + (p.show || C.show(p.ans)) + '"' + (ps && ps.st === 'ok' ? ' (marked right)' : '');
          });
          cards.push(el('div', { class: 'rev' },
            el('span', { class: 'label', text: H.math.label(Object.assign({ id: id }, H.store.col('lessons').get(id) || { kind: L.kind, n: L.n })) + ', question ' + x.n + ': he thinks his answer is right' }),
            el('div', { class: 'qq', text: x.it.q }),
            el('div', { class: 'his', text: lines.join('\n') }),
            el('div', { class: 'actions' },
              el('button', { class: 'btn', type: 'button', text: 'Accept his answer', onclick: function (ev) { lockCard(ev); H.math.review(id, x.it.id, null, 'accept'); } }),
              el('button', { class: 'btn ghost', type: 'button', text: 'Keep as marked', onclick: function (ev) { lockCard(ev); H.math.review(id, x.it.id, null, 'keep'); } }))));
        }
      });
    });
    return cards;
  }

  function requestsCard() {
    var ta = el('textarea', { id: 'reqText', placeholder: 'For example: he found negative answers hard, give more of those. Or: no lessons next week, we are away.', maxlength: '800' });
    var kind = el('select', { id: 'reqKind' }, el('option', { value: 'note', text: 'A note for the next build' }), el('option', { value: 'hardening', text: 'Extra practice on a skill' }), el('option', { value: 'pause', text: 'Pause or change the schedule' }));
    ta.value = reqDraft; ta.addEventListener('input', function () { reqDraft = ta.value; });
    if (reqKind) kind.value = reqKind; kind.addEventListener('change', function () { reqKind = kind.value; });
    var list = el('div', { class: 'notes' }), reqs = [];
    H.store.col('requests').forEach(function (r, id) { reqs.push(Object.assign({ id: id }, r)); });
    reqs.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    reqs.slice(0, 6).forEach(function (r) {
      list.append(el('div', { class: 'note ' + (r.status === 'done' ? 'good' : 'info') }, el('h3', { text: (r.status === 'done' ? 'Done' : 'Waiting for the next build') + ' · ' + H.fmt.date(String(r.createdAt).slice(0, 10)) }),
        el('p', { class: 'small', style: 'color:var(--ink-2)', text: r.text || '' }), r.doneNote ? el('p', { class: 'small', text: 'Reply: ' + r.doneNote }) : null));
    });
    return el('div', { class: 'card' }, el('h2', { text: 'Tell Claude' }),
      el('p', { class: 'hint', text: 'Anything typed here is read at the next build, so you do not need to open a chat.' }),
      kind, ta,
      el('div', { class: 'actions' }, el('button', { class: 'btn', type: 'button', text: 'Send', onclick: function () {
        var t = ta.value.trim(); if (!t) { H.toast('Type the request first.'); return; }
        H.store.add('requests', { kind: kind.value, text: t.slice(0, 800), status: 'queued', createdAt: H.now().toISOString() });
        reqDraft = ''; reqKind = ''; sent = 'Sent. It will be picked up at the next build.'; paint();
      } }), sent ? el('span', { class: 'small muted', text: sent }) : null),
      reqs.length ? list : null);
  }

  function builderCard() {
    var b = H.store.col('state').get('builder'), q = H.math.queue(), cur = q.current;
    var card = el('div', { class: 'card', id: 'buildCard' }, el('h2', { text: 'This morning\'s build' }));
    if (!b) { card.append(el('p', { class: 'small muted', text: 'No build has been recorded yet.' })); return card; }
    var note = String(b.note || ''), lines = [], X = H.nx && H.nx.mastery ? H.nx.mastery() : null;
    if (cur) { var A0 = H.math.attempt(cur.id), s0 = A0 && A0.summary; lines.push('Today\'s set: ' + H.math.label(cur) + ', ' + (cur.count || (s0 && s0.total) || '?') + ' questions' + (cur.estMin ? ', about ' + Math.round(Number(cur.estMin)) + ' min' : '') + (s0 ? ' (' + s0.done + ' done)' : '') + '.'); }
    if (X && X.gate === 'open') lines.push('Mastery gate: open. New lessons are coming again.');
    else if (X && X.core != null) lines.push('Mastery: ' + X.core + ' misses left, ' + (X.left == null ? '?' : X.left) + ' skills to pass, ' + X.passed + ' passed.');
    var rest = note.replace(/^(?:Mastery gate:[\s\S]*?)?Revision today:[\s\S]*?Spare set:[^.]*\.\s*/, ''), first = ((rest.match(/^[\s\S]*?\.(\s|$)/) || [rest])[0] || '').trim();
    if (first) lines.push(first.length > 220 ? first.slice(0, 217).replace(/\s+\S*$/, '') + '...' : first);
    card.append(el('div', { class: 'nx-lines' }, lines.map(function (t) { return el('p', { text: t }); })));
    card.append(el('p', { class: 'small muted', text: 'Last build: ' + (b.lastRunAt ? H.fmt.long(H.iso(new Date(b.lastRunAt))) : 'not recorded') + (b.built && b.built.length ? ' · built ' + b.built.join(', ') : '') }));
    if (note) { var det = el('details', {}, el('summary', { text: 'Read the full note' }), el('p', { text: note })); if (H.parent.noteOpen) det.open = true;
      det.addEventListener('toggle', function () { H.parent.noteOpen = det.open; }); card.append(det); }
    return card;
  }
  function builderCardOld() {
    var b = H.store.col('state').get('builder'), q = H.math.queue(), waiting = (q.current ? 1 : 0) + q.waiting.length;
    var card = el('div', { class: 'card' }, el('h2', { text: 'Lesson builder' }));
    card.append(el('p', { class: 'hint', text: waiting + (waiting === 1 ? ' lesson is' : ' lessons are') + ' waiting for him. The builder keeps two ahead, picks review questions from his weakest skills, and adds a practice set first when a lesson goes badly.' }));
    if (b) {
      card.append(el('p', { class: 'small muted', text: 'Last build: ' + (b.lastRunAt ? H.fmt.long(H.iso(new Date(b.lastRunAt))) : 'not recorded') + (b.built && b.built.length ? ' · built ' + b.built.join(', ') : '') }));
      if (b.note) card.append(el('p', { text: b.note }));
    } else card.append(el('p', { class: 'small muted', text: 'No build has been recorded yet.' }));
    return card;
  }

  function answersCard() {
    if (!H.math || !H.answers) return null;
    var ms = H.math.metas();
    if (!ms.length) return null;
    return el('div', { class: 'card', id: 'answerBook' }, el('h2', { text: 'Answer book' }),
      el('p', { class: 'hint', text: 'Every question with its answer and method, and his first and second tries as he works. Open it during a session or after.' }),
      el('div', { class: 'llist' }, ms.map(function (m) {
        var a = H.math.attempt(m.id), s = a && a.summary;
        var line = !a ? 'Not started' : (a.finishedAt ? 'Finished' : 'In progress') + (s ? ' · ' + s.done + ' of ' + s.total + ' answered · ' + s.first + ' right on the first try' : '');
        var dec = H.store.col('decisions').get(m.id), rec = H.math.recommend(m, a), D = H.math.DEC, code = dec && D[dec.code] ? dec.code : rec.code;
        var pill = code ? el('span', { class: 'pill ' + (code === 'move_on' ? 'good' : code === 'redo' || code === 'retest' ? 'bad' : 'warn'), text: (dec ? '' : 'Suggested: ') + D[code][0] }) : null;
        return el('div', { class: 'lrow' }, el('div', {}, el('div', { class: 't', text: H.math.label(m) + ': ' + m.title }), el('div', { class: 's', text: line }), pill),
          el('button', { class: 'btn ghost', type: 'button', text: 'Answers', 'data-answers': m.id, onclick: function () { H.go('answers', { id: m.id, from: H.views.current === 'tutor' ? 'tutor' : 'parent' }); } }));
      })));
  }

  function catchupCard() {
    if (!H.math || !H.math.catchupState) return null;
    var cu = H.math.catchupState();
    var card = el('div', { class: 'card', id: 'cuList' }, el('h2', { text: 'Practice list' }),
      el('p', { class: 'hint', text: 'Every question he did not get right on the first try. Each morning the builder writes a new version of up to 6 of them (new numbers, or a new story for a word problem), and they come first in his next session. Right on the first try clears it.' }));
    if (!cu.open.length && !cu.cleared.length) { card.append(el('p', { class: 'small muted', text: 'Nothing on the list yet.' })); return card; }
    card.append(el('p', { text: cu.open.length + ' open, ' + cu.cleared.length + ' cleared.' }));
    if (cu.open.length) card.append(el('div', { class: 'llist' }, cu.open.slice(0, 12).map(function (c) {
      return el('div', { class: 'lrow' }, el('div', {},
        el('div', { class: 't', text: 'Lesson ' + (c.n || c.lessonId) + ', question ' + c.qid.replace(/^q/, '') + (c.skillName ? ' · ' + c.skillName : '') }),
        el('div', { class: 's', text: (c.rounds.length ? 'New versions tried: ' + c.rounds.length + '. ' : '') + (c.pending ? 'A new version is in his catch-up set.' : 'New version comes with the next morning build.') })),
        el('button', { class: 'btn quiet', type: 'button', text: 'Answers', onclick: function () { H.go('answers', { id: c.lessonId, from: 'parent' }); } }));
    })));
    if (cu.open.length > 12) card.append(el('p', { class: 'small muted', text: 'And ' + (cu.open.length - 12) + ' more.' }));
    return card;
  }

  function remarksCard() {
    var all = [];
    H.store.col('notes').forEach(function (v, id) { if (v) all.push(v); });
    all.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    var tut0 = all.filter(function (v) { return v.role === 'tutor'; })[0]; if (tut0) all = [tut0].concat(all.filter(function (v) { return v !== tut0; }));
    var card = el('div', { class: 'card', id: 'recentRemarks' }, el('h2', { text: 'Notes' }),
      el('p', { class: 'hint', text: 'The tutor\'s newest note is first. The morning build reads every note.' }));
    if (!all.length) card.append(el('p', { class: 'small muted', text: 'No remarks yet.' }));
    all.slice(0, 6).forEach(function (v) {
      card.append(el('div', { class: 'anote' + (v.role === 'tutor' ? ' tutor' : '') }, el('div', { class: 'small muted', text: v.by + ' (' + v.role + '), ' + H.fmt.date(H.iso(new Date(v.at))) + (v.lessonTitle ? ' · ' + v.lessonTitle + (v.qid ? ', question ' + v.qid.replace(/^q/, '') : '') : ' · general') }), el('p', { text: v.text })));
    });
    var ta = el('textarea', { id: 'genRemark', rows: '2', placeholder: 'A general remark, for example: he is tired on Fridays, keep Friday work light.' });
    ta.value = genDraft; ta.addEventListener('input', function () { genDraft = ta.value; });
    card.append(ta, el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', id: 'genRemarkSave', text: 'Save remark', onclick: function () {
      var t = String(ta.value || '').trim(); if (!t) { H.toast('Write the remark first.'); return; }
      var m = window.HUB_ME || {};
      H.store.add('notes', { lessonId: null, qid: null, text: t, by: m.name || 'Parent', role: m.role || 'parent', at: new Date().toISOString() }).then(function () { genDraft = ''; H.toast('Remark saved.'); paint(); });
    } })));
    return card;
  }

  H.parent.reviewCards = reviewCards; H.parent.answersCard = answersCard;   // the tutor's tab shows the same cards
  H.parent.needs = needs; H.parent.finished = finishedSet;                  // one count for the Parent tab, the Tutor tab and Today
  function settingsCard() {
    var has = !!pinDoc().pin;
    var inp = el('input', { type: 'text', inputmode: 'numeric', id: 'pinNew', maxlength: '6', placeholder: '4 digits', autocomplete: 'off' });
    return el('div', { class: 'card' }, el('h2', { text: 'Parent PIN' }),
      el('p', { class: 'hint', text: has ? 'This tab asks for the PIN each time the page opens. Model answers and answer keys sit behind it.' : 'Optional. Set a PIN so the model answers on this tab stay out of his reach.' }),
      el('div', { class: 'pin' }, inp,
        el('button', { class: 'btn ghost', type: 'button', text: has ? 'Change PIN' : 'Set PIN', onclick: function () {
          var v = inp.value.trim(); if (!/^\d{4,6}$/.test(v)) { H.toast('Use 4 to 6 digits.'); return; }
          H.store.patch('config/parent', { pin: v }); H.parent.unlocked = true; H.toast('PIN saved.'); paint();
        } }),
        has ? el('button', { class: 'btn quiet', type: 'button', text: 'Remove PIN', onclick: function () { H.store.patch('config/parent', { pin: '' }); H.toast('PIN removed.'); paint(); } }) : null));
  }

  function paint() {
    if (!root) return;
    if (!loaded()) { root.replaceChildren(el('div', { class: 'card' }, el('h2', { text: 'Parent area' }), el('p', { class: 'hint', text: 'Loading.' }))); return; }
    if (hosted() && hosted().role !== 'parent' && hosted().role !== 'tutor') {
      root.replaceChildren(el('div', { class: 'card', id: 'parentLocked' }, el('h2', { text: 'Parent area' }),
        el('p', { class: 'hint', text: 'This part is for a parent or tutor. To open it, sign out and sign in with their account.' }),
        el('div', {}, el('button', { class: 'btn ghost', type: 'button', text: 'Switch account', onclick: function () { window.HUB_AUTH.signOut(); } }))));
      return;
    }
    if (locked()) {
      var inp = el('input', { type: 'password', inputmode: 'numeric', id: 'pinTry', maxlength: '6', autocomplete: 'off', 'aria-label': 'Parent PIN' });
      function tryPin() { if (inp.value.trim() === String(pinDoc().pin)) { H.parent.unlocked = true; pinMsg = ''; paint(); } else { pinMsg = 'That PIN does not match.'; paint(); } }
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') tryPin(); });
      root.replaceChildren(el('div', { class: 'card' }, el('h2', { text: 'Parent area' }), el('p', { class: 'hint', text: 'Enter the PIN to see answers waiting to be checked.' }),
        el('div', { class: 'pin' }, inp, el('button', { class: 'btn', type: 'button', text: 'Open', onclick: tryPin })), pinMsg ? el('p', { class: 'small', style: 'color:var(--bad)', text: pinMsg }) : null));
      return;
    }
    if (!pinDoc().pin && visited) H.parent.unlocked = true;
    var kids = [], cards = reviewCards(finishedSet), ids = pending().filter(finishedSet), nd = needs();
    var rv = el('div', { class: 'card', id: 'needsYou' }, el('h2', {}, 'Needs you ', el('small', { text: cards.length ? String(cards.length) : '' })));
    if (cards.length) cards.forEach(function (c) { rv.append(c); });
    else if (ids.length) rv.append(el('p', { class: 'small muted', text: 'Loading the answers to check.' }));
    else rv.append(el('div', { class: 'empty' }, el('b', { text: 'Nothing to check' }), el('span', { text: 'Typed answers are checked by the hub. Written reasons, and any answer he believes was marked wrong, wait here for you.' })));
    if (nd.later) rv.append(el('p', { class: 'small muted', text: nd.later + (nd.later === 1 ? ' more answer waits' : ' more answers wait') + ' until he finishes the set he is on.' }));
    kids.push(rv, builderCard(), remarksCard());
    var ab = answersCard(); if (ab) kids.push(ab);
    var cc = catchupCard(); if (cc) kids.push(cc);
    kids.push(requestsCard());
    if (hosted()) (H.parent.cards || []).forEach(function (fn) { var c = fn(paint); if (c) kids.push(c); });
    else kids.push(settingsCard());
    kids.push(el('details', {}, el('summary', { text: 'How the hub works' }), el('div', { class: 'small' },
      el('p', { text: 'Today lists his work for the day. Math and the reading trainer run on this page and save themselves. Book work (Wordly Wise, spelling, reading packages, Seerah, his own reading) is one tap to tick.' }),
      el('p', { text: 'Math: he works on paper, types the final answer, and gets two tries. The score is the count of questions right on the first try. After two misses he sees the method and picks what went wrong.' }),
      el('p', { text: 'Tests: no checking until the day is finished, a 60-minute clock that keeps running, and the time of every answer saved. All correct inside the hour on both days is the pass mark; inside 50 minutes is the second goal.' }),
      el('p', { text: 'Queues, not calendars: a missed day pushes the next item to tomorrow. Nothing goes stale.' }),
      el('p', { text: hosted() ? 'To add the tutor or another parent, use People on this tab. Each person signs in with their own email and password.' : 'To let the tutor use the hub, share it from the page menu with an email invitation as an editor. A view-only share cannot save answers.' }))));
    root.replaceChildren.apply(root, kids);
  }
  H.views.register('parent', {
    render: function (r) { root = r; paint(); }, show: function () { sent = ''; visited = true; paint(); }, hide: function () { visited = false; },
    refresh: function () { var a = document.activeElement; if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; paint(); }
  });
})();

