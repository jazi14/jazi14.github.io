
/* Today: the day's list across every subject, plus the provider for book-based tasks (tick, optional detail and score). */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, root, openForm = null;

  function dayDoc(date) { return H.store.col('days').get(date) || null; }
  function entry(task, date) { var d = dayDoc(date); return (d && d.tasks && d.tasks[task.id]) || null; }
  function saveEntry(task, date, data) {
    var patch = { date: date, tasks: {} }; patch.tasks[task.id] = data;
    return H.store.patch('days/' + date, patch);
  }
  function describe(e, task) {
    var bits = [];
    if (e.detail) bits.push(e.detail);
    if (e.score != null && e.score !== '') bits.push(e.outOf ? e.score + ' of ' + e.outOf : 'score ' + e.score);
    if (e.minutes) bits.push(e.minutes + ' min');
    return bits.length ? bits.join(' · ') : 'Done';
  }
  H.tasks.register('book', {
    status: function (task, date) {
      var e = entry(task, date), today = date === H.today();
      if (e && e.done) return { state: 'done', title: task.label, line: describe(e, task), action: today ? { label: 'Edit', quiet: true, run: function () { openForm = task.id; paint(); } } : null };
      return {
        state: 'todo', title: task.label, line: task.hint || '',
        action: today ? { label: 'Done', run: function () { var d = { done: true, at: H.now().toISOString() }; if (task.minutes) d.minutes = task.minutes; saveEntry(task, date, d); openForm = (task.ask && task.ask.length) ? task.id : null; paint(); } } : null
      };
    }
  });

  function formFor(task, date) {
    var e = entry(task, date) || {}, ask = task.ask || [], box = el('div', { class: 'inline extra' }), inputs = {};
    if (ask.indexOf('detail') >= 0) { inputs.detail = el('input', { type: 'text', id: 'bk-' + task.id + '-detail', value: e.detail || '', maxlength: '120' }); box.append(el('label', {}, task.detailLabel || 'Detail', inputs.detail)); }
    if (ask.indexOf('score') >= 0) {
      inputs.score = el('input', { type: 'number', inputmode: 'numeric', id: 'bk-' + task.id + '-score', value: e.score == null ? '' : e.score, min: '0' });
      inputs.outOf = el('input', { type: 'number', inputmode: 'numeric', id: 'bk-' + task.id + '-outof', value: e.outOf == null ? '' : e.outOf, min: '0' });
      box.append(el('label', { style: 'flex:0 1 90px' }, 'Score', inputs.score), el('label', { style: 'flex:0 1 90px' }, 'Out of', inputs.outOf));
    }
    if (ask.indexOf('minutes') >= 0) { inputs.minutes = el('input', { type: 'number', inputmode: 'numeric', id: 'bk-' + task.id + '-min', value: e.minutes == null ? (task.minutes || '') : e.minutes, min: '0' }); box.append(el('label', { style: 'flex:0 1 90px' }, 'Minutes', inputs.minutes)); }
    box.append(el('button', { class: 'btn', type: 'button', text: 'Save', onclick: function () {
      var d = { done: true, at: e.at || H.now().toISOString() };
      if (inputs.detail) d.detail = inputs.detail.value.trim().slice(0, 120);
      if (inputs.score) { d.score = inputs.score.value === '' ? null : Number(inputs.score.value); d.outOf = inputs.outOf.value === '' ? null : Number(inputs.outOf.value); }
      if (inputs.minutes) d.minutes = inputs.minutes.value === '' ? null : Number(inputs.minutes.value);
      saveEntry(task, date, d); openForm = null; paint(); H.toast('Saved.');
    } }),
      el('button', { class: 'btn quiet', type: 'button', text: 'Not done', onclick: function () { saveEntry(task, date, { done: false }); openForm = null; paint(); } }));
    return box;
  }

  function dayState(date) {
    var tasks = H.planFor(date);
    if (!tasks.length) return 'off';
    var st = tasks.map(function (t) { return H.tasks.status(t, date).state; }).filter(function (s) { return s !== 'none'; });
    if (!st.length) return 'off';
    if (st.every(function (s) { return s === 'done'; })) return 'full';
    if (st.some(function (s) { return s === 'done' || s === 'doing'; })) return 'part';
    return '';
  }
  function weekStrip(today) {
    var box = el('div', { class: 'week', 'aria-label': 'This week' });
    H.weekOf(today).forEach(function (d) {
      var cls = 'd', s = (d > today || d < H.startDate()) ? (H.planFor(d).length && d > today ? '' : 'off') : dayState(d);
      if (s) cls += ' ' + s; if (d === today) cls += ' now';
      box.append(el('div', { class: cls, title: H.fmt.dow(d) }, el('i'), H.fmt.dow(d).slice(0, 2)));
    });
    return box;
  }

  function paint() {
    if (!root) return;
    var today = H.today(), tasks = H.planFor(today), kids = [];
    var kid = document.documentElement.getAttribute('data-role') === 'student';
    var adult = /^(parent|tutor)$/.test(document.documentElement.getAttribute('data-role') || '');
    function lineOf(t, s) { return kid && s.state !== 'done' && s.state !== 'none' && H.kidLine && H.kidLine[t.kind] ? H.kidLine[t.kind] : s.line; }
    if (H.store.mode === 'local') kids.push(el('div', { class: 'banner', text: 'Not connected, so work on this screen is not saved. Open the hub from your Claude account.' }));
    if (H.store.mode === 'error') kids.push(el('div', { class: 'banner', text: 'The connection dropped. Reload the page before doing more work.' }));
    var list = el('div', { class: 'tlist' }), done = 0, counted = 0, next = null;
    tasks.forEach(function (t) {
      var s = H.tasks.status(t, today);
      if (s.hide) return;
      if (s.state !== 'none') { counted++; if (s.state === 'done') done++; }
      if (!next && s.state !== 'done' && s.state !== 'none' && s.action && !s.action.quiet) next = { t: t, s: s };
      var row = el('div', { class: 'trow ' + (s.state === 'done' ? 'done' : s.state === 'doing' ? 'doing' : ''), 'data-task': t.id },
        el('span', { class: 'mark', 'aria-hidden': 'true', text: s.state === 'done' ? '✓' : '' }),
        el('div', { class: 'what' }, el('b', { text: s.title || t.label }), lineOf(t, s) ? el('span', { text: lineOf(t, s) }) : null),
        s.action ? el('button', { class: 'btn' + (s.state === 'done' || s.action.quiet ? ' quiet' : ''), type: 'button', text: s.action.label, onclick: s.action.run }) : el('span'));
      if (openForm === t.id && t.kind === 'book') row.append(formFor(t, today));
      list.append(row);
    });
    var head = el('div', { class: 'daybar' }, el('h2', {}, 'Today ', el('small', { text: counted ? done + ' of ' + counted + ' done' : '' })), weekStrip(today));
    if (!tasks.length) {
      kids.push(el('div', { class: 'card' }, head, el('div', { class: 'empty' }, el('b', { text: 'Rest day' }), el('span', { text: 'Nothing is planned today. Catch up on a missed day from the Math or Reading tab if you like.' }))));
    } else {
      var pct = counted ? Math.round(done / counted * 100) : 0, ring = el('div', { class: 'ring', style: '--p:' + pct, 'aria-label': done + ' of ' + counted + ' done' }, el('b', { text: done + '/' + counted }));
      if (adult) kids.push(el('div', { class: 'card', id: 'todayList' }, el('h2', {}, 'Today\'s list', el('span', { class: 'foldsub', text: counted ? done + ' of ' + counted + ' done' : '' })), weekStrip(today), list));
      else if (next) kids.push(el('div', { class: 'card hero', id: 'upNext' }, el('div', { class: 'upnext' },
        el('div', {}, el('div', { class: 'k', text: 'Up next' }), el('div', { class: 't', text: next.s.title || next.t.label }), lineOf(next.t, next.s) ? el('div', { class: 's', text: lineOf(next.t, next.s) }) : null),
        ring, el('div', { class: 'go' }, el('button', { class: 'btn big', type: 'button', text: next.s.action.label, onclick: next.s.action.run })))));
      else if (counted && done === counted) kids.push(el('div', { class: 'card hero', id: 'upNext' }, el('div', { class: 'alldone' }, ring, el('h2', { text: 'All done for today' }), el('p', { class: 'hint', text: 'Every item on the list is finished. Good work.' }))));
      if (!adult) kids.push(el('div', { class: 'card' }, head, list));
    }
    (H.todayCards || []).forEach(function (fn) { try { fn(kids, { kid: kid, today: today }); } catch (e) { console.error(e); } });   // extra cards (progress, mission)
    root.replaceChildren.apply(root, kids);
  }
  H.views.register('today', {
    render: function (r) { root = r; paint(); }, show: paint,
    refresh: function () { var a = document.activeElement; if (a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return; paint(); }
  });
  H.todayView = { dayState: dayState };
})();

