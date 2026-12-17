
/* Writing and Science and research tabs (structure proposal, Nov 2026). Today stays the one place he starts a session;
   each subject tab shows its next step, its progress and its past work. No new data: these read the same
   Read and write and Research records the Reading tab used to show. */
(function () {
  'use strict';
  var H = window.Hub, el = H.el;
  function heroCard(box, o) {
    if (!o) { box.hidden = true; return; }
    box.hidden = false;
    if (o.done) { box.replaceChildren(el('div', { class: 'alldone' }, el('div', { class: 'big', 'aria-hidden': 'true', text: '✓' }), el('h2', { text: o.t }), o.s ? el('p', { class: 'hint', text: o.s }) : null)); return; }
    box.replaceChildren(el('div', { class: 'upnext' },
      el('div', {}, el('div', { class: 'k', text: o.k }), el('div', { class: 't', text: o.t }), o.s ? el('div', { class: 's', text: o.s }) : null),
      o.side || el('span'),
      o.go ? el('div', { class: 'go' }, el('button', { class: 'btn big', type: 'button', id: o.id || null, text: o.go.label, onclick: o.go.run })) : null));
  }
  function count(i, n) { return el('div', { class: 'sj-count' }, el('b', { text: String(i) }), el('span', { text: 'of ' + n })); }

  // ---------- Writing ----------
  var wroot = null;
  function paintWriting() {
    if (!wroot || !H.write) return;
    if (!wroot.firstChild) wroot.append(
      el('div', { class: 'card hero', id: 'wrToday' }),
      el('div', { class: 'card', id: 'wrSpeedNow', hidden: true }),
      el('div', { class: 'card', id: 'wrCard' }));
    var today = H.today(), s = H.tasks.status({ kind: 'comp', label: 'Read and write' }, today), q = H.write.queue(), fix = H.write.pendingFix();
    var o = null;
    if (s.state === 'done') o = { done: true, t: 'Writing done for today', s: s.line || '' };
    else if (q) o = { k: 'Next writing set', t: q.meta.title, id: 'wrGo',
      s: (fix ? 'First fix your last paragraph. Then read' : 'Read') + ' a passage, tell the main idea, answer questions, then write a paragraph. About ' + (q.meta.estMin || 35) + ' minutes.',
      side: count(q.index + 1, q.total),
      go: { label: q.work && q.work.startedAt ? 'Continue' : 'Start', run: function () { H.go('write', { set: q.meta.id, from: 'writing' }); } } };
    else if (fix) o = { k: 'Next writing step', t: 'Fix your last paragraph', s: 'About 10 minutes. Use the one fix from your feedback.', id: 'wrGo',
      go: { label: 'Start', run: function () { H.go('write', { fixOnly: true, from: 'writing' }); } } };
    else o = { done: true, t: 'No writing set waiting', s: 'New sets arrive with the next build.' };
    heroCard(H.$('#wrToday'), o);
    var sp = H.tasks.status({ kind: 'speed', label: 'Speed check' }, today), spBox = H.$('#wrSpeedNow');
    spBox.hidden = sp.state !== 'todo';
    if (sp.state === 'todo') spBox.replaceChildren(el('div', { class: 'trow' }, el('span', { class: 'mark', 'aria-hidden': 'true' }),
      el('div', { class: 'what' }, el('b', { text: 'Speed check (once a month)' }), el('span', { text: 'One minute of typing, then one minute copying by hand. About 5 minutes.' })),
      el('button', { class: 'btn quiet', type: 'button', text: 'Start', onclick: function () { H.go('write', { mode: 'speed', from: 'writing' }); } })));
    H.write.card(H.$('#wrCard'));
    var h2 = H.$('#wrCard h2'); if (h2) h2.textContent = 'Your writing';
    if (!H.$('#wrCard table')) H.$('#wrCard').append(el('p', { class: 'hint', text: 'Finished sets show here with their marks.' }));
  }
  H.views.register('writing', { render: function (r) { wroot = r; }, show: paintWriting, refresh: paintWriting });

  // ---------- Science and research ----------
  var sroot = null;
  function paintScience() {
    if (!sroot || !H.research) return;
    if (!sroot.firstChild) sroot.append(
      el('div', { class: 'card hero', id: 'scLabToday' }),
      el('div', { class: 'card', id: 'scLabCard' }),
      el('div', { class: 'card hero', id: 'scToday' }),
      el('div', { class: 'card', id: 'scCard' }),
      el('div', { class: 'card sj-soon' }, el('h2', { text: 'Science reading' }),
        el('p', { class: 'hint', text: 'Short science passages with charts and tables, every other Tuesday in the plan. They will show here once they are built.' })));
    var today = H.today(), q = H.research.queue(), o;
    if (q) {
      var nextThu = today; for (var k = 0; k < 15 && !H.research.isWeek(nextThu); k++) nextThu = H.addDays(today, k + 1);
      var when = H.research.isWeek(today) ? 'Today is a research day.' : H.research.isWeek(nextThu) ? 'Next research day: ' + H.fmt.dow(nextThu) + ' ' + H.fmt.date(nextThu) + '.' : '';
      var stage = q.meta.stage || 1;
      o = { k: 'Next research unit', t: q.meta.title, id: 'scGo',
        s: 'Stage ' + stage + ' of 5: ' + (H.research.LADDER[stage - 1] || '') + '. About ' + (q.meta.estMin || 40) + ' minutes. ' + when,
        side: count(q.index + 1, q.total),
        go: { label: q.work && q.work.startedAt ? 'Continue' : 'Start', run: function () { H.go('research', { unit: q.meta.id, from: 'science' }); } } };
    } else o = { done: true, t: 'No research unit waiting', s: 'New units arrive with the next build.' };
    heroCard(H.$('#scToday'), o);
    if (H.lab) {
      var lq = H.lab.queue(), lu = H.lab.units(), lfrom = (H.plan().tasks.lab || {}).from;
      var lopen = lfrom && H.today() < lfrom ? ' First lab: ' + new Date(lfrom + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + '.' : '';
      heroCard(H.$('#scLabToday'), lq && lq.soon ? { k: 'Next experiment', t: lq.meta.title, s: 'Coming soon. It will be ready before its Sunday.', side: count(lq.index + 1, lq.total) }
        : lq ? { k: 'Next experiment', t: lq.meta.title, id: 'scLabGo',
        s: (lq.meta.question ? lq.meta.question + ' ' : '') + 'With a grown-up. About ' + (lq.meta.estMin || 45) + ' minutes.' + lopen,
        side: count(lq.index + 1, lq.total),
        go: { label: lq.work && lq.work.startedAt ? 'Continue' : 'Start', run: function () { H.go('lab', { unit: lq.meta.id, from: 'science' }); } } }
        : lu.length ? { done: true, t: 'Every experiment is done', s: 'New ones arrive with the next build.' } : null);
      H.$('#scLabCard').hidden = !lu.length;
      if (lu.length) H.lab.card(H.$('#scLabCard'));
    }
    H.research.card(H.$('#scCard'));
    var h2 = H.$('#scCard h2'); if (h2) h2.textContent = 'Research';
    if (!H.$('#scCard .tasks')) H.$('#scCard').append(el('p', { class: 'hint', text: 'Finished units show here with their marks.' }));
  }
  H.views.register('science', { render: function (r) { sroot = r; }, show: paintScience, refresh: paintScience });
})();
