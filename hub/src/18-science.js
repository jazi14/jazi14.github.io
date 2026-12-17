
/* Science lab: hands-on experiments and body-system activities in the Science tab (Taimoor, 29 Nov 2026:
   "not just reading but experimenting and understanding"). Each unit runs Predict, Test, Explain, then The science
   and a short Check, the 5E way (engage, explore, explain, elaborate, evaluate). A grown-up is with him for every unit.
   Units: meta in passages/<id> with kind 'X'; content in content/<id> (a static file next to the page when hosted).
   His work: reading/lab-<id> (kind 'lab'). Pads: scratch/lab-<id>.<qid> (lined for writing, grid for the record).
   Marks: marks.claude (draft) and marks.adult (wins), like Research.
   Unit content: {id, kind:'lab', strand:'chem'|'food'|'body', title, estMin, question, see:[...], safety:[...],
   gear:[{item, note, buy}], steps:[predict|test|write|learn|quiz], marks:{rows}, next}. */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, C = window.NLHCheck;
  if (!H) return;
  var TOPS = ['today', 'math', 'reading', 'writing', 'science', 'progress', 'parent'];
  var STRAND = { chem: 'Matter and chemistry', food: 'Chemistry of food and life', body: 'The human body' };

  function nowISO() { return H.now().toISOString(); }
  function dayOf(iso) { try { return H.iso(new Date(iso)); } catch (e) { return ''; } }
  function adult() {
    if (window.HUB_CFG) { var r = (window.HUB_ME || {}).role; return r === 'parent' || r === 'tutor'; }
    var pin = (H.store.col('config').get('parent') || {}).pin;
    return !pin || H.parent.unlocked;
  }
  function me() { var m = window.HUB_ME || {}; return { by: m.name || 'Parent', role: m.role || 'parent' }; }
  function fromView() { var v = H.views.current; return TOPS.indexOf(v) >= 0 ? v : 'science'; }
  function numCmp(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); }

  // ---------- units and his work ----------
  function units() {
    var out = [];
    H.store.col('passages').forEach(function (d, id) { if (d && d.kind === 'X' && d.status !== 'archived') out.push(Object.assign({ id: d.id || id }, d)); });
    out.sort(function (a, b) { var x = (a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order); return x || numCmp(a.id, b.id); });
    return out;
  }
  function work(id) { return H.store.col('reading').get('lab-' + id) || null; }
  function works() {
    var out = [];
    H.store.col('reading').forEach(function (d, id) { if (d && d.kind === 'lab') out.push(Object.assign({ _id: id }, d)); });
    out.sort(function (a, b) { return String(a.startedAt || '').localeCompare(String(b.startedAt || '')); });
    return out;
  }
  function queue() {
    var all = units();
    for (var i = 0; i < all.length; i++) { var w = work(all[i].id); if (!w || !w.finishedAt) return { meta: all[i], work: w, index: i, total: all.length, soon: all[i].status === 'planned' && !w }; }
    return null;
  }
  function marksOf(w) {
    var m = w && w.marks;
    if (!m) return null;
    if (m.adult && m.adult.scores) return { src: 'adult', scores: m.adult.scores, note: m.adult.note || '', by: m.adult.by, at: m.adult.at };
    if (m.claude && m.claude.scores) return { src: 'claude', scores: m.claude.scores, note: m.claude.fix || '', comment: m.claude.comment || '', at: m.claude.at };
    return null;
  }
  var CONTENT = {};
  function loadUnit(id) {
    if (CONTENT[id]) return Promise.resolve(CONTENT[id]);
    return H.store.get('content/' + id).then(function (d) { if (d && d.steps) CONTENT[id] = d; return d && d.steps ? d : null; });
  }

  // ---------- Today: the 'lab' task in the plan ----------
  H.tasks.register('lab', {
    status: function (task, date) {
      var label = (task && task.label) || 'Science lab';
      var fin = works().filter(function (w) { return w.finishedAt && dayOf(w.finishedAt) === date; });
      if (fin.length) { var w = fin[fin.length - 1]; return { state: 'done', title: label + ': ' + (w.title || ''), line: 'Handed in · ' + H.fmt.mins(w.activeSec || 0) }; }
      if (date !== H.today()) return { state: 'todo', title: label, line: '' };
      var q = queue();
      if (!q || q.soon) return { state: 'none', hide: true, title: label, line: '' };   // a planned lab whose content is not written yet stays off Today
      var started = !!(q.work && q.work.startedAt);
      return {
        state: started ? 'doing' : 'todo', title: label + ': ' + q.meta.title,
        line: 'With a grown-up. About ' + (q.meta.estMin || 45) + ' minutes.',
        action: { label: started ? 'Continue' : 'Start', run: function () { H.go('lab', { unit: q.meta.id, from: fromView() }); } }
      };
    }
  });

  // ---------- the view ----------
  var root = null, R = null, saveTimer = null;
  function leave() { flush(); H.go((R && R.from) || 'science'); }
  function head(title) { return H.cwTop(title, el('button', { class: 'btn quiet', type: 'button', id: 'lbExit', text: 'Exit', onclick: leave })); }
  function show(kids) { H.cwMount(root, kids); }
  function msg(text) { return el('p', { class: 'small cw-msg', role: 'status', text: text || '' }); }
  function paras(list, cls) { return (list || []).map(function (t) { return el('p', { class: cls || 'rs-read', text: t }); }); }
  function stepBar() {
    var bar = el('ol', { class: 'cw-steps', 'aria-label': 'Steps' }), cur = R.A.step || 0;
    R.L.steps.forEach(function (s, i) { bar.append(el('li', { class: i < cur ? 'done' : i === cur ? 'now' : '', 'aria-current': i === cur ? 'step' : null, text: s.short || s.title })); });
    bar.setAttribute('data-count', 'Step ' + (Math.min(cur, R.L.steps.length - 1) + 1) + ' of ' + R.L.steps.length);
    return bar;
  }
  function stepTime() { var s = (H.ms() - R.t0) / 1000; R.t0 = H.ms(); return Math.round(Math.min(s, 2400)); }
  function save(patch) { patch.updatedAt = nowISO(); H.merge(R.A, H.clone(patch)); return H.store.patch('reading/lab-' + R.id, patch); }
  function addTime(key, secs, p) { p = p || {}; p.activeSec = (R.A.activeSec || 0) + secs; p.sec = {}; p.sec[key] = ((R.A.sec || {})[key] || 0) + secs; return p; }
  function flush() { clearTimeout(saveTimer); saveTimer = null; }
  function title() { return 'Lab: ' + R.L.title; }
  function lid() { return 'lab-' + R.id; }
  function padWrap(card, qid, label, text, paper) {
    return window.HubScratch && R && R.id ? HubScratch.layout(card, { key: lid() + '.' + qid, lessonId: lid(), qid: qid, label: label, text: text || '',
      locked: !!(R.A.pads && R.A.pads[qid]), paper: paper || 'lined', answer: true }) : card;
  }
  function padHas(qid) { return !!(window.HubScratch && HubScratch.hasWork(lid() + '.' + qid)); }
  function handIn(qid, p) {
    if (!window.HubScratch) return false;
    var prev = R.A.pads && R.A.pads[qid], r = HubScratch.finalize({ lessonId: lid(), qid: qid, n: prev ? (prev.n || 1) + 1 : 1 });
    if (!r.has) return false;
    p.pads = p.pads || {}; p.pads[qid] = { at: r.at, n: r.n }; return true;
  }
  // every pad question in a unit: [{qid, label, step, paper}]
  function padQs(L) {
    var out = [];
    L.steps.forEach(function (s) {
      if (s.type === 'predict' || s.type === 'write') (s.boxes || []).forEach(function (b) { out.push({ qid: s.id + '-' + b.id, label: b.label, step: s, paper: 'lined', optional: b.optional, model: b.model }); });
      if (s.type === 'test' && s.record) out.push({ qid: s.id + '-rec', label: s.record.label, step: s, paper: 'grid' });
    });
    return out;
  }

  function startUnit(arg) {
    var q = queue(), id = arg.unit || (q && !q.soon && q.meta.id) || null;
    R = { from: TOPS.indexOf(arg.from) >= 0 ? arg.from : 'science', id: id, t0: H.ms() };
    if (!id) { show([head('Science lab'), el('div', { class: 'empty' }, el('p', { text: 'Nothing is waiting right now.' }), el('p', { class: 'small', text: 'The next experiment arrives with the next build.' }))]); return; }
    show([head('Science lab'), el('div', { class: 'empty' }, el('p', { text: 'Opening' }))]);
    loadUnit(id).then(function (L) {
      if (!R || R.id !== id) return;
      R.L = L;
      if (!L) { show([head('Science lab'), el('div', { class: 'empty' }, el('p', { text: 'This experiment did not load.' }), el('p', { class: 'small', text: 'Check the connection, then open it again from the Science tab.' }))]); return; }
      var cur = work(id);
      if (cur) R.A = H.clone(cur);
      else {
        R.A = { kind: 'lab', setId: id, title: L.title, strand: L.strand || 'chem', date: H.today(), startedAt: nowISO(), updatedAt: nowISO(), step: 0, activeSec: 0, sec: {}, q: {}, ans: {} };
        H.store.put('reading/lab-' + id, H.clone(R.A));
      }
      route();
    }, function () { show([head('Science lab'), el('div', { class: 'empty' }, el('p', { text: 'This experiment did not load. Check the connection and try again.' }))]); });
  }
  function route() {
    R.t0 = H.ms();
    if (R.A.finishedAt) return paintDone();
    if (!R.A.introSeen) return paintIntro();
    if (!R.A.gearSeen) return paintGear();
    var s = R.L.steps[R.A.step || 0];
    if (!s) return paintHandIn();
    ({ predict: paintWrite, write: paintWrite, test: paintTest, learn: paintLearn, quiz: paintQuiz }[s.type] || paintLearn)(s);
  }
  function nextStep(s, extra) { var p = addTime(s.id, stepTime(), extra || {}); p.step = (R.A.step || 0) + 1; save(p); route(); }

  // ----- intro: today's question, where you see it, safety with a grown-up -----
  function paintIntro() {
    var L = R.L, q = queue(), n = (q && q.meta.id === R.id) ? q.index + 1 : null;
    show([head(title()),
      el('div', { class: 'card lb-intro' },
        el('div', { class: 'row rd-split' }, el('span', { class: 'chip lb-strand lb-' + (L.strand || 'chem'), text: STRAND[L.strand || 'chem'] }), n ? el('span', { class: 'chip at', text: 'Lab ' + n + ' of ' + q.total }) : null),
        el('h2', { text: L.title }),
        el('div', { class: 'lb-question', id: 'lbQuestion' }, el('span', { class: 'label', text: 'Today\'s question' }), el('p', { text: L.question })),
        el('div', { class: 'sol', id: 'lbSee' }, [el('span', { class: 'label', text: 'Where you will see this' })].concat(paras(L.see)))),
      el('div', { class: 'card lb-safety', id: 'lbSafety' },
        el('h3', {}, el('span', { class: 'lb-ico', 'aria-hidden': 'true', text: '!' }), ' Safety first'),
        el('ul', { class: 'lb-rules' }, (L.safety || []).map(function (t) { return el('li', { text: t }); })),
        el('p', { class: 'small rd-ink2', text: 'A grown-up stays with you for the whole experiment. Read these rules out loud together.' }),
        el('div', { class: 'row' }, el('button', { class: 'btn big', type: 'button', id: 'lbBegin', text: 'We read them. Get the materials', onclick: function () {
          var p = addTime('intro', stepTime()); p.introSeen = true; save(p); route();
        } })))]);
  }

  // ----- gear: tick each thing as you set it out -----
  function paintGear() {
    var L = R.L, got = H.clone(R.A.gear || {}), note = msg();
    var list = el('div', { class: 'lb-gear', role: 'group', 'aria-label': 'Materials' });
    (L.gear || []).forEach(function (g, k) {
      var b = el('button', { type: 'button', class: 'lb-item', 'aria-pressed': got[k] ? 'true' : 'false', 'data-k': String(k) },
        el('span', { class: 'lb-box', 'aria-hidden': 'true' }),
        el('span', { class: 'lb-what' }, el('b', { text: g.item }), g.note ? el('span', { class: 'small muted', text: g.note }) : null),
        g.buy ? el('span', { class: 'chip lb-buy', text: 'From the shopping list' }) : null);
      b.addEventListener('click', function () { got[k] = !got[k]; b.setAttribute('aria-pressed', got[k] ? 'true' : 'false'); save({ gear: got }); });
      list.append(b);
    });
    show([head(title()),
      el('div', { class: 'card' }, el('h2', { text: 'Get your materials' }),
        el('p', { class: 'hint', text: 'Set each thing out on the table, then tap it.' }), list, note,
        el('div', { class: 'row' },
          el('button', { class: 'btn ghost', type: 'button', id: 'lbGearBack', text: 'Back', onclick: function () { save({ introSeen: false }); route(); } }),
          el('button', { class: 'btn', type: 'button', id: 'lbGearDone', text: 'Ready to predict', onclick: function () {
            var miss = (L.gear || []).filter(function (g, k) { return !got[k]; }).length;
            if (miss && !R.gearWarned) { R.gearWarned = true; note.textContent = miss + ' thing' + (miss > 1 ? 's are' : ' is') + ' not ticked yet. Tap Ready again to go on anyway.'; return; }
            var p = addTime('gear', stepTime()); p.gearSeen = true; save(p); route();
          } })))]);
  }

  // ----- predict and explain: one question at a time, each above its own pad -----
  function paintWrite(s) {
    var bs = s.boxes || [];
    if (R.wStep !== s.id) { R.wStep = s.id; R.wi = 0; }
    var i = Math.max(0, Math.min(R.wi || 0, bs.length - 1)), b = bs[i], qid = s.id + '-' + b.id, note = msg(), last = i === bs.length - 1;
    function go(j) { R.wi = j; paintWrite(s); }
    var pred = s.type === 'write' && i === 0 && s.showPrediction ? predictionBox() : null;
    var card = el('div', { class: 'card' + (s.type === 'predict' ? ' lb-predict' : '') }, [el('h2', { text: s.title })].concat(i === 0 ? paras(s.text) : [], pred ? [pred] : [], [
      el('div', { class: 'rs-q', id: 'lbQ' },
        bs.length > 1 ? el('span', { class: 'label', text: 'Question ' + (i + 1) + ' of ' + bs.length }) : null,
        el('p', { class: 'rs-qtext', text: b.label }),
        b.help ? el('p', { class: 'small muted', text: b.help }) : null,
        el('p', { class: 'small muted', text: s.type === 'predict' ? 'Write it on the pad before you test. Scientists write the prediction first so the result cannot change it.' : 'Write your answer on the pad under this question.' })),
      note,
      el('div', { class: 'row' },
        i > 0 ? el('button', { class: 'btn ghost', type: 'button', id: 'lbPrevQ', text: 'Back', onclick: function () { go(i - 1); } }) : null,
        el('button', { class: 'btn', type: 'button', id: 'lbWriteSave', text: last ? (s.type === 'predict' ? 'Lock my prediction and test' : 'Save and go on') : 'Next question', onclick: function () {
          if (!b.optional && !padHas(qid)) { note.textContent = 'Write your answer on the pad first.'; return; }
          if (!last) { go(i + 1); return; }
          var miss = -1; bs.forEach(function (x, k) { if (miss < 0 && !x.optional && !padHas(s.id + '-' + x.id)) miss = k; });
          if (miss >= 0) { go(miss); return; }
          var p = {};
          if (s.type === 'predict') bs.forEach(function (x) { if (padHas(s.id + '-' + x.id)) handIn(s.id + '-' + x.id, p); });   // the prediction locks before the test
          R.wStep = null; nextStep(s, p);
        } }))]));
    show([head(title()), stepBar(), padWrap(card, qid, b.label, s.title, 'lined')]);
  }
  function predictionBox() {   // his locked prediction, shown again when he explains
    var ps = R.L.steps.filter(function (x) { return x.type === 'predict'; })[0];
    if (!ps || !window.HubScratch) return null;
    var box = el('div', { class: 'sol', id: 'lbYourPred' }, el('span', { class: 'label', text: 'Your prediction' }));
    var any = false;
    (ps.boxes || []).forEach(function (b) {
      var m = HubScratch.mine(lid() + '.' + ps.id + '-' + b.id);
      if (m) { any = true; var pic = HubScratch.drawing(m, 'lined'); if (pic) box.append(el('div', { class: 'cw-padpic' }, pic)); if (m.t && String(m.t).trim()) box.append(el('p', { class: 'qtext', text: m.t })); }
    });
    return any ? box : null;
  }

  // ----- test: the steps as a checklist, the record on a grid pad -----
  function paintTest(s) {
    var done = H.clone((R.A.ans || {})[s.id] || {}), note = msg(), qid = s.id + '-rec';
    var list = el('ol', { class: 'lb-steps', id: 'lbSteps' });
    (s.do || []).forEach(function (t, k) {
      var li = el('li', { class: done[k] ? 'done' : '' });
      var b = el('button', { type: 'button', class: 'lb-step', 'aria-pressed': done[k] ? 'true' : 'false' },
        el('span', { class: 'lb-n', text: String(k + 1) }), el('span', { class: 'lb-t', text: typeof t === 'string' ? t : t.t }),
        t.adult ? el('span', { class: 'chip lb-adult', text: 'Grown-up does this' }) : null);
      b.addEventListener('click', function () { done[k] = !done[k]; b.setAttribute('aria-pressed', done[k] ? 'true' : 'false'); li.className = done[k] ? 'done' : ''; var a = {}; a[s.id] = done; save({ ans: a }); });
      li.append(b); list.append(li);
    });
    var tbl = null;
    if (s.record && s.record.table) {
      var T = s.record.table;
      tbl = el('table', { class: 'lb-table', id: 'lbTable' },
        el('thead', {}, el('tr', {}, T.cols.map(function (c) { return el('th', { text: c }); }))),
        el('tbody', {}, (T.rows || []).map(function (r) { return el('tr', {}, T.cols.map(function (c, j) { return el('td', { text: j === 0 ? r : '' }); })); })));
    }
    var card = el('div', { class: 'card' }, [el('h2', { text: s.title })].concat(paras(s.text), [
      s.timer ? stopwatch() : null,
      s.fair ? el('div', { class: 'note lb-fair' }, el('b', { text: 'Fair test: ' }), el('span', { text: s.fair })) : null,
      list,
      s.record ? el('div', { class: 'rs-q lb-rec' },
        el('span', { class: 'label', text: 'Record' }),
        el('p', { class: 'rs-qtext', text: s.record.label }),
        s.record.help ? el('p', { class: 'small muted', text: s.record.help }) : null,
        tbl) : null,
      note,
      el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'lbTestDone', text: 'We finished the test', onclick: function () {
        var left = (s.do || []).filter(function (t, k) { return !done[k]; }).length;
        if (left) { note.textContent = 'Tick each step as you do it. ' + left + ' left.'; return; }
        if (s.record && !padHas(qid)) { note.textContent = 'Write what you saw on the pad first.'; return; }
        nextStep(s);
      } }))]));
    show([head(title()), stepBar(), s.record ? padWrap(card, qid, s.record.label, s.title, 'grid') : card]);
  }

  // a stopwatch on the page, so he never has to leave the hub to time a test
  function stopwatch() {
    R.sw = R.sw || { acc: 0, t0: null };
    var sw = R.sw, face = el('span', { class: 'lb-time num', id: 'lbTime', 'aria-live': 'off' });
    var go = el('button', { class: 'btn', type: 'button', id: 'lbTimeGo' }), zero = el('button', { class: 'btn ghost', type: 'button', id: 'lbTimeReset', text: 'Reset' });
    function secs() { return Math.floor((sw.acc + (sw.t0 ? H.ms() - sw.t0 : 0)) / 1000); }
    function paint() { var t = secs(); face.textContent = Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); go.textContent = sw.t0 ? 'Stop' : (t ? 'Keep going' : 'Start timer'); }
    function tick() { if (!document.body.contains(face)) { clearInterval(sw.iv); sw.iv = null; return; } paint(); }
    go.addEventListener('click', function () { if (sw.t0) { sw.acc += H.ms() - sw.t0; sw.t0 = null; } else sw.t0 = H.ms(); paint(); });
    zero.addEventListener('click', function () { sw.acc = 0; sw.t0 = sw.t0 ? H.ms() : null; paint(); });
    clearInterval(sw.iv); sw.iv = setInterval(tick, 500); paint();
    return el('div', { class: 'lb-watch' }, el('span', { class: 'label', text: 'Timer' }), face, go, zero);
  }

  // ----- the science: what is going on, with the words to use -----
  function paintLearn(s) {
    var words = (s.words || []).map(function (w) { return el('div', { class: 'lb-word' }, el('b', { text: w.w }), el('span', { text: w.d })); });
    show([head(title()), stepBar(),
      el('div', { class: 'card' }, [el('h2', { text: s.title })].concat(paras(s.text),
        words.length ? [el('div', { class: 'lb-words', id: 'lbWords' }, [el('span', { class: 'label', text: 'Science words' })].concat(words))] : [],
        s.body ? [el('div', { class: 'anote lb-link', id: 'lbBody' }, el('div', { class: 'small muted', text: 'In your body and in medicine' }), el('p', { text: s.body }))] : [],
        [el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'lbLearnDone', text: 'I have read this', onclick: function () { nextStep(s); } }))]))]);
  }

  // ----- check: first answer is the score, a hint, one more try, then the answer and why -----
  function qState(q) { return (R.A.q || {})[q.id] || null; }
  function resolved(st) { return !!st && (st.st === 'ok' || st.st === 'out'); }
  function paintQuiz(s) {
    var qs = s.questions, i = 0;
    while (i < qs.length && resolved(qState(qs[i]))) i++;
    if (R.qi != null && R.qiStep === s.id && R.qi <= i) i = R.qi;
    if (i >= qs.length) return finishQuiz(s);
    R.qi = i; R.qiStep = s.id;
    var q = qs[i], st = qState(q), ans = q.ans, done = resolved(st), sel = st && st.v != null ? st.v : null;
    if (R.qStartId !== q.id) { R.qStart = H.ms(); R.qStartId = q.id; }
    var row = el('div', { class: 'prow' + (done ? (st.st === 'ok' ? ' ok' : ' out') : (st && st.st === 'no' ? ' no' : '')) });
    var opts = el('div', { class: 'opts rs-pick', role: 'group', 'aria-label': 'Choices' });
    ans.options.forEach(function (o, k) {
      var b = el('button', { type: 'button', 'aria-pressed': sel === k ? 'true' : 'false', text: String(o), disabled: done, 'data-k': String(k) });
      if (done && st.st === 'out' && ans.correct === k) b.classList.add('key');
      b.addEventListener('click', function () { sel = k; H.$$('button', opts).forEach(function (bb, bi) { bb.setAttribute('aria-pressed', bi === k ? 'true' : 'false'); }); });
      opts.append(b);
    });
    row.append(opts);
    if (st && st.st) {
      row.append(el('span', { class: 'verdict', text: st.st === 'ok' ? ((st.tries || 1) <= 1 ? 'Correct' : 'Correct on the second try') : st.st === 'no' ? 'Not yet' : 'Not this time' }));
      if (st.st === 'no' && q.hint) row.append(el('p', { class: 'hint', text: q.hint }));
      if (st.st === 'out') row.append(el('span', { class: 'pmsg', text: 'Answer: ' + C.show(ans) }));
    }
    var note = msg();
    function check() {
      var cur = qState(q) || { tries: 0 };
      if (resolved(cur)) return;
      if (sel == null) { note.textContent = 'Pick an answer first.'; return; }
      var right = C.check(ans, sel).status === 'ok', tries = (cur.tries || 0) + 1, rec = { v: sel, tries: tries, at: nowISO() };
      if (tries === 1) { rec.v1 = sel; rec.first = right; }
      rec.st = right ? 'ok' : (tries >= 2 ? 'out' : 'no');
      if (resolved(rec)) rec.sec = Math.round(Math.min((H.ms() - R.qStart) / 1000, 900));
      var p = { q: {} }; p.q[q.id] = rec; save(p); paintQuiz(s);
    }
    var btns = el('div', { class: 'row' });
    if (!done) btns.append(el('button', { class: 'btn', type: 'button', id: 'lbCheck', text: st && st.st === 'no' ? 'Check again' : 'Check', onclick: check }));
    else btns.append(el('button', { class: 'btn', type: 'button', id: 'lbNext', text: i + 1 < qs.length ? 'Next question' : 'Go on', onclick: function () { R.qi = i + 1; paintQuiz(s); } }));
    show([head(title()), stepBar(),
      el('div', { class: 'card' },
        el('div', { class: 'row rd-split' }, el('h2', { text: s.title }), el('span', { class: 'chip at', text: (i + 1) + ' of ' + qs.length })),
        i === 0 && !st && s.intro ? el('p', { class: 'hint', text: s.intro }) : null,
        el('p', { class: 'qtext', id: 'lbQtext', text: q.q }),
        row, note,
        done && q.why ? el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Why' }), el('p', { class: 'qtext', text: q.why })) : null,
        btns)]);
  }
  function finishQuiz(s) {
    var sum = { right: 0, total: 0 };
    s.questions.forEach(function (q) { sum.total++; if ((qState(q) || {}).first) sum.right++; });
    R.qi = null; nextStep(s, { qsum: { right: sum.right, total: sum.total } });
  }

  // ----- hand in and done -----
  function padPic(m, paper) {
    var box = el('div', { class: 'cw-padpic' }), pic = window.HubScratch ? HubScratch.drawing(m, paper) : null;
    if (pic) box.append(pic);
    if (m && m.t && String(m.t).trim()) box.append(el('p', { class: 'qtext', text: m.t }));
    return box;
  }
  function paintHandIn() {
    var list = el('div', {});
    padQs(R.L).forEach(function (x) {
      var m = window.HubScratch && HubScratch.mine(lid() + '.' + x.qid);
      if (m) list.append(el('div', { class: 'sol' }, el('span', { class: 'label', text: x.label }), padPic(m, x.paper)));
    });
    show([head(title()),
      el('div', { class: 'card' }, el('h2', { text: 'Read it over, then hand it in' }),
        el('p', { text: 'Check each answer once. Your prediction is already locked. When you hand it in, your other pads lock as your answers.' }), list,
        el('div', { class: 'row' },
          el('button', { class: 'btn ghost', type: 'button', id: 'lbBack', text: 'Back one step', onclick: function () { save({ step: Math.max(0, (R.A.step || 1) - 1) }); route(); } }),
          el('button', { class: 'btn', type: 'button', id: 'lbHandIn', text: 'Hand it in', onclick: function () {
            var p = addTime('handin', stepTime());
            padQs(R.L).forEach(function (x) { if (!(R.A.pads && R.A.pads[x.qid]) && padHas(x.qid)) handIn(x.qid, p); });
            p.finishedAt = nowISO(); save(p); route();
          } })))]);
  }
  function paintDone() {
    var s = R.A.qsum || {}, box = el('div', { id: 'lbModels' }), n = 0;
    padQs(R.L).forEach(function (x) {
      if (!x.model) return; n++;
      var m = window.HubScratch && HubScratch.mine(lid() + '.' + x.qid);
      box.append(el('div', { class: 'sol' }, el('span', { class: 'label', text: x.label }), m ? el('div', {}, el('p', { class: 'small muted', text: 'Yours' }), padPic(m, x.paper)) : null,
        el('p', { class: 'qtext rs-model', text: 'One strong answer: ' + x.model })));
    });
    show([head(title()),
      el('div', { class: 'card' }, el('h2', { text: 'Handed in' }),
        el('div', { class: 'result' },
          s.total ? el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Check questions right the first time' }), el('span', { class: 'v num', text: s.right + ' of ' + s.total })) : null,
          el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Time' }), el('span', { class: 'v num', text: H.fmt.mins(R.A.activeSec || 0) }))),
        el('p', { text: 'Claude reads your prediction and explanation first, then a parent or your tutor gives the final marks. ' + (R.L.next || '') }),
        n ? el('div', {}, el('h3', { text: 'Compare with strong answers' }), box) : null,
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'lbDone', text: 'Done', onclick: leave })))]);
  }

  // ---------- marking (parent or tutor) ----------
  function startMark(arg) {
    R = { mode: 'mark', from: TOPS.indexOf(arg.from) >= 0 ? arg.from : 'science', id: arg.unit };
    if (!adult()) { show([head('Marks'), el('div', { class: 'empty' }, el('p', { text: 'Marks are for a parent or the tutor.' }))]); return; }
    show([head('Marks'), el('div', { class: 'empty' }, el('p', { text: 'Opening' }))]);
    loadUnit(arg.unit).then(function (L) { if (R && R.mode === 'mark') paintMark(L); });
  }
  function paintMark(L) {
    var w = work(R.id);
    if (!w || !L) { show([head('Marks'), el('div', { class: 'empty' }, el('p', { text: 'That experiment has no work saved yet.' }))]); return; }
    var rows = (L.marks && L.marks.rows) || [], cl = (w.marks && w.marks.claude) || null, ad = (w.marks && w.marks.adult) || null, l = 'lab-' + R.id;
    var picked = {}; rows.forEach(function (r) { picked[r.k] = (ad && ad.scores && ad.scores[r.k]) || (cl && cl.scores && cl.scores[r.k]) || null; });
    var finP = window.HubScratch ? Promise.all([HubScratch.finals(l), HubScratch.lesson(l)]) : null;
    var wc = el('div', { class: 'card' }, el('h2', {}, 'His work ', el('small', { text: w.qsum && w.qsum.total ? w.qsum.right + ' of ' + w.qsum.total + ' check questions right the first time' : '' })));
    padQs(L).forEach(function (x) {
      var box = el('div', { class: 'cw-padpic' });
      if (finP) finP.then(function (r) {
        var f = r[0][x.qid], v = HubScratch.view(f || r[1].mine[x.qid], r[1].tutor[x.qid], function (iso) { return H.fmt.date(dayOf(iso)); }, f ? 'His final answer' : null, x.paper);
        if (v) box.replaceChildren(v);
      });
      wc.append(el('div', { class: 'sol' }, el('span', { class: 'label', text: x.label }), box,
        x.model ? el('details', {}, el('summary', { text: 'A strong answer' }), el('p', { class: 'qtext', text: x.model })) : null));
    });
    if (cl) wc.append(el('div', { class: 'anote' }, el('div', { class: 'small muted', text: 'Claude\'s draft marks, ' + H.fmt.date(dayOf(cl.at)) }), el('p', { text: (cl.comment ? cl.comment + ' ' : '') + (cl.fix ? 'Next time: ' + cl.fix : '') })));
    var rc = el('div', { class: 'card' }, el('h2', { text: 'Marks' }), el('p', { class: 'hint', text: ad ? 'Saved by ' + ad.by + ', ' + H.fmt.date(dayOf(ad.at)) + '. Change any row and save again.' : cl ? 'Claude\'s draft marks are picked. Change any row, then save to make them final.' : 'Pick 1 to 4 for each row.' }));
    rows.forEach(function (r) {
      var desc = el('p', { class: 'small muted', text: picked[r.k] ? r.d[picked[r.k] - 1] : '' });
      var seg = el('div', { class: 'seg', role: 'group', 'aria-label': r.name, 'data-row': r.k });
      [1, 2, 3, 4].forEach(function (n) {
        var b = el('button', { type: 'button', 'data-n': String(n), 'aria-pressed': picked[r.k] === n ? 'true' : 'false', text: String(n) });
        b.addEventListener('click', function () { picked[r.k] = n; desc.textContent = r.d[n - 1]; H.$$('button', seg).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); });
        seg.append(b);
      });
      rc.append(el('div', { class: 'cw-rrow' }, el('b', { text: r.name }), seg, desc));
    });
    var fix = el('textarea', { id: 'lbMarkFix', rows: '3', 'aria-label': 'One thing to work on next time' });
    fix.value = (ad && ad.note) || (cl && cl.fix) || '';
    var note = msg();
    rc.append(el('label', { class: 'cw-lab', 'for': 'lbMarkFix', text: 'One thing to work on next time' }), fix, note,
      el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'lbMarkSave', text: 'Save marks', onclick: function () {
        var miss = rows.filter(function (r) { return !picked[r.k]; });
        if (miss.length) { note.textContent = 'Pick a mark for: ' + miss.map(function (r) { return r.name; }).join(', ') + '.'; return; }
        var who = me(), sc = {}; rows.forEach(function (r) { sc[r.k] = picked[r.k]; });
        H.store.patch('reading/lab-' + R.id, { marks: { adult: { scores: sc, note: fix.value.trim().slice(0, 600), by: who.by, role: who.role, at: new Date().toISOString() } } })
          .then(function () { H.toast('Marks saved.'); }, function () { H.toast('Could not save. Try again.', 'warn'); });
        note.textContent = 'Saved.';
      } })));
    show([head('Marks: ' + (w.title || L.title)), wc, rc]);
  }

  H.views.register('lab', {
    render: function (r) { root = r; },
    show: function (arg) { flush(); R = null; arg = arg || {}; if (arg.mode === 'mark') return startMark(arg); startUnit(arg); },
    refresh: function () {},
    hide: function () { flush(); }
  });

  // ---------- Science tab card: next lab, the path, marks ----------
  function card(box) {
    if (!box) return;
    var all = units(), q = queue(), big = adult(), fin = works().filter(function (w) { return w.finishedAt; });
    var kids = [el('div', { class: 'row rd-split' }, el('h2', { text: 'Science lab' }), el('span', { class: 'small muted', text: fin.length + ' of ' + all.length + ' done' }))];
    var path = el('ol', { class: 'lb-path', id: 'lbPath', 'aria-label': 'Experiments' });
    all.forEach(function (u, i) {
      var w = work(u.id), done = !!(w && w.finishedAt), now = q && q.meta.id === u.id;
      path.append(el('li', { class: (done ? 'done ' : now ? 'now ' : '') + 'lb-' + (u.strand || 'chem') },
        el('span', { class: 'lb-dot', 'aria-hidden': 'true', text: done ? '✓' : String(i + 1) }),
        el('span', { class: 'lb-pt' }, el('b', { text: u.title }), el('span', { class: 'small muted', text: STRAND[u.strand || 'chem'] + (u.estMin ? ' · about ' + u.estMin + ' min' : '') }))));
    });
    var lis = H.$$('li', path), nowAt = Math.max(0, lis.findIndex(function (li) { return /now/.test(li.className); })), cut = Math.max(5, nowAt + 3);
    if (lis.length > cut + 1) {
      var more = el('ol', { class: 'lb-path', start: String(cut + 1) }); lis.slice(cut).forEach(function (li) { more.append(li); });
      kids.push(path, el('details', { class: 'lb-more' }, el('summary', { text: 'See all ' + lis.length }), more));
    } else kids.push(path);
    kids.push(el('div', { class: 'lb-key small muted' }, ['chem', 'food', 'body'].map(function (k) { return el('span', { class: 'chip lb-strand lb-' + k, text: STRAND[k] }); })));
    if (big) {
      var need = fin.filter(function (w) { return !(w.marks && w.marks.adult); }).slice(-6).reverse();
      if (need.length) {
        var list = el('div', { class: 'tasks' });
        need.forEach(function (w) {
          list.append(el('div', { class: 'task' }, el('span', { class: 'label', text: w.title || w.setId }), el('span', { class: 'when', text: w.marks && w.marks.claude ? 'Claude\'s draft marks are in' : 'Waiting for marks' }),
            el('button', { class: 'btn ghost', type: 'button', text: 'Read and mark', onclick: function () { H.go('lab', { mode: 'mark', unit: w.setId, from: 'science' }); } })));
        });
        kids.push(el('p', { class: 'small rd-strong', text: 'Experiments to mark' }), list);
      }
    }
    box.replaceChildren.apply(box, kids);
  }
  H.lab = { card: card, queue: queue, units: units, STRAND: STRAND };
})();

