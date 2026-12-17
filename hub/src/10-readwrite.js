
/* Read and write: comprehension sets (a harder passage, the main idea from memory, questions answered from memory first,
   a paragraph drafted by hand and typed as a final copy), the parent or tutor's marks, the fix-it step at the start of
   the next set, and the monthly speed check (one minute typing, one minute copying by hand).
   Sets: meta in passages/<id> with kind 'C'; content in content/<id> (a static file next to the page when hosted).
   His work: reading/comp-<id> (kind 'comp'). Speed checks: reading/<generated> (kind 'speed'). */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, C = window.NLHCheck;
  var TOPS = ['today', 'math', 'reading', 'writing', 'science', 'progress', 'parent'];
  var QT = {
    main: 'Main idea', infer: 'Reading between the lines', vocab: 'Word meaning', evidence: 'Finding the proof',
    structure: 'How it is built', purpose: 'Why the author wrote it', detail: 'Key detail', sequence: 'Order of events',
    character: 'Character', theme: 'Theme', compare: 'Comparing'
  };
  var ROWS = [
    { k: 'answer', name: 'Answers the question', d: ['Does not answer the question yet.', 'The answer is unclear or only partly about the question.', 'Answers the question.', 'Answers the question clearly, right at the start.'] },
    { k: 'evidence', name: 'Details from the passage', d: ['No details from the passage.', 'One detail, or details that do not fit the answer.', 'Two details from the passage that fit.', 'Two or more well-chosen details, quoted or put in his own words correctly.'] },
    { k: 'explain', name: 'Explains how the details prove it', d: ['No explanation.', 'Repeats the details without explaining them.', 'Explains how most of the details support the answer.', 'Explains clearly how each detail supports the answer.'] },
    { k: 'conventions', name: 'Clear sentences and spelling', d: ['Errors make it hard to read.', 'Many errors, but it can be read.', 'A few errors that do not get in the way.', 'Complete sentences with few or no errors.'] }
  ];
  var GIST = ['Missed the main idea', 'Partly', 'Got the main idea'];
  var STEPS = ['Read', 'Main idea', 'Questions', 'Check your main idea', 'Write'];
  var COPY = [   // speed check texts: easy words, so the check measures hand and keyboard speed, not reading
    'The rain started just after lunch. At first it was only a few drops on the window, but soon the street was full of puddles. My little sister pressed her nose to the glass and counted the people running past with their coats over their heads. One man had a newspaper on his head. A dog trotted by as if nothing had changed at all. When the sun came out again, the whole street smelled clean and new, and the puddles shone like mirrors.',
    'Every spring my grandfather plants tomatoes along the back fence. He digs each hole with an old blue trowel and drops in a spoonful of crushed eggshells first. He says the shells make the plants strong. I carry the water can and he tells me stories about the farm where he grew up, where the summers were so hot that the cows stood in the river all afternoon. By August we have more tomatoes than we can eat, so we give bags of them to every house on our street.',
    'The bus was late again, so we stood at the corner and watched our breath turn into small clouds. Sam had brought a ball, and we kicked it back and forth along the sidewalk to stay warm. A woman with a stroller smiled at us and stepped around the ball. When the bus finally came around the bend, the driver waved as if to say sorry. We climbed on, found two seats near the back, and spent the whole ride guessing what the surprise in science class would be.',
    'Our class keeps a small garden next to the playground. Each group takes care of one bed for a month. My group has the bed with the sunflowers, which are now taller than our teacher. We pull the weeds on Mondays and check the soil on Thursdays. If the dirt feels dry two knuckles down, we water it. Last week a bird landed on the tallest flower and pecked out a few seeds. Nobody minded. We decided the garden was for the birds too.'
  ];

  // ---------- small helpers ----------
  function nowISO() { return H.now().toISOString(); }
  function words(s) { var m = String(s || '').trim().match(/\S+/g); return m ? m.length : 0; }
  function dayOf(iso) { try { return H.iso(new Date(iso)); } catch (e) { return ''; } }
  function adult() {
    if (window.HUB_CFG) { var r = (window.HUB_ME || {}).role; return r === 'parent' || r === 'tutor'; }
    var pin = (H.store.col('config').get('parent') || {}).pin;
    return !pin || H.parent.unlocked;
  }
  function me() { var m = window.HUB_ME || {}; return { by: m.name || 'Parent', role: m.role || 'parent' }; }
  function fromView() { var v = H.views.current; return TOPS.indexOf(v) >= 0 ? v : 'reading'; }
  function numCmp(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); }

  // ---------- sets and his work ----------
  function sets() {
    var out = [];
    H.store.col('passages').forEach(function (d, id) {
      if (d && (d.kind === 'C') && d.status !== 'archived') out.push(Object.assign({ id: d.id || id }, d));
    });
    out.sort(function (a, b) { var x = (a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order); return x || numCmp(a.id, b.id); });
    return out;
  }
  function work(id) { return H.store.col('reading').get('comp-' + id) || null; }
  function works() {
    var out = [];
    H.store.col('reading').forEach(function (d, id) { if (d && d.kind === 'comp') out.push(Object.assign({ _id: id }, d)); });
    out.sort(function (a, b) { return String(a.startedAt || '').localeCompare(String(b.startedAt || '')); });
    return out;
  }
  function queue() {
    var all = sets();
    for (var i = 0; i < all.length; i++) {
      var w = work(all[i].id);
      if (!w || !w.finishedAt) return { meta: all[i], work: w, index: i, total: all.length };
    }
    return null;
  }
  function marksOf(w) {
    var m = w && w.marks;
    if (!m) return null;
    if (m.adult && m.adult.scores) return { src: 'adult', scores: m.adult.scores, note: m.adult.note || '', gist: m.adult.gist, by: m.adult.by, at: m.adult.at, claude: m.claude || null };
    if (m.claude && m.claude.scores) return { src: 'claude', scores: m.claude.scores, note: m.claude.fix || '', gist: m.claude.gist, at: m.claude.at, claude: m.claude };
    return null;
  }
  function fixNote(w) { var m = marksOf(w); return m ? m.note : ''; }
  // The newest finished paragraph that has feedback and no rewrite yet.
  function pendingFix() {
    var list = works().filter(function (w) { return w.finishedAt && w.write && (w.write.text || w.write.pad); });
    list.sort(function (a, b) { return String(a.finishedAt).localeCompare(String(b.finishedAt)); });
    var w = list[list.length - 1];
    if (!w || w.revision || !fixNote(w)) return null;
    return w;
  }
  function speedDocs() {
    var out = [];
    H.store.col('reading').forEach(function (d, id) { if (d && d.kind === 'speed') out.push(Object.assign({ _id: id }, d)); });
    out.sort(function (a, b) { return String(a.createdAt || a.date || '').localeCompare(String(b.createdAt || b.date || '')); });
    return out;
  }
  function speedNow() {
    var hand = null, typed = null;
    speedDocs().forEach(function (s) { if (s.hand && s.hand.wpm != null) hand = s.hand; if (s.typed && s.typed.wpm != null) typed = s.typed; });
    return { hand: hand, typed: typed, keyboard: !!(hand && typed && typed.wpm >= hand.wpm && hand.wpm > 0) };
  }
  function doneLine(w) {
    var s = w.qsum || {}, bits = [];
    if (s.total) bits.push(s.right + ' of ' + s.total + ' questions right the first time');
    if (w.write && w.write.pad) bits.push('paragraph on his pad'); else if (w.write && w.write.words) bits.push('paragraph of ' + w.write.words + ' words');
    return bits.join(' · ');
  }

  var CONTENT = {};
  function loadSet(id) {
    if (CONTENT[id]) return Promise.resolve(CONTENT[id]);
    return H.store.get('content/' + id).then(function (d) { if (d && d.passage) CONTENT[id] = d; return d && d.passage ? d : null; });
  }

  // ---------- Today task providers ----------
  H.tasks.register('comp', {
    status: function (task, date) {
      var label = (task && task.label) || 'Read and write';
      if (H.research && H.research.claims(date)) return { state: 'none', hide: true, title: label, line: '' };   // research takes this Thursday
      var fin = works().filter(function (w) { return w.finishedAt && dayOf(w.finishedAt) === date; });
      if (fin.length) { var w = fin[fin.length - 1]; return { state: 'done', title: label + ': ' + (w.title || ''), line: doneLine(w) }; }
      if (date !== H.today()) return { state: 'todo', title: label, line: '' };
      var q = queue(), fix = pendingFix();
      if (!q && !fix) return { state: 'none', title: label, line: 'No set waiting. More arrive with the next build.' };
      if (!q) return { state: 'todo', title: label + ': fix your last paragraph', line: 'About 10 minutes. The next set arrives with the next build.', action: { label: 'Start', run: function () { H.go('write', { fixOnly: true, from: fromView() }); } } };
      var started = !!(q.work && q.work.startedAt);
      return {
        state: started ? 'doing' : 'todo', title: label + ': ' + q.meta.title,
        line: (fix ? 'First fix your last paragraph. Then read' : 'Read') + ', answer questions from memory, and write a paragraph. About ' + (q.meta.estMin || 35) + ' minutes.',
        action: { label: started ? 'Continue' : 'Start', run: function () { H.go('write', { set: q.meta.id, from: fromView() }); } }
      };
    }
  });
  H.tasks.register('speed', {
    status: function (task, date) {
      var label = (task && task.label) || 'Speed check', list = speedDocs();
      var todays = list.filter(function (s) { return s.date === date; });
      if (todays.length) return { state: 'done', title: label, line: speedLine(todays[todays.length - 1]) };
      if (date !== H.today()) return { state: 'none', hide: true, title: label, line: '' };
      var lastS = list[list.length - 1];
      if (lastS && H.addDays(lastS.date, 28) > date) return { state: 'none', hide: true, title: label, line: '' };
      return {
        state: 'todo', title: label + ' (once a month)', line: 'One minute of typing on his own, then one minute copying by hand while a parent times it. About 5 minutes.',
        action: { label: 'Start', run: function () { H.go('write', { mode: 'speed', from: fromView() }); } }
      };
    }
  });
  function speedLine(s) {
    var b = [];
    if (s.typed && s.typed.wpm != null) b.push('typing ' + s.typed.wpm + ' words a minute');
    if (s.hand && s.hand.wpm != null) b.push('by hand ' + s.hand.wpm);
    return b.join(' · ') || 'Saved';
  }

  // ---------- the view ----------
  var root = null, W = null, saveTimer = null;
  function stopTimers() { clearTimeout(saveTimer); saveTimer = null; if (W && W.raf) { clearTimeout(W.raf); W.raf = null; } H.wake.release(); }
  function leave() { flushDraft(); stopTimers(); H.go((W && W.from) || 'reading'); }
  function head(title) {
    var b = el('button', { class: 'btn quiet', type: 'button', id: 'cwExit', text: 'Exit' });
    b.addEventListener('click', function () {
      if (W && W.mode === 'speed' && W.run && !b.classList.contains('confirm')) {
        b.classList.add('confirm'); b.textContent = 'Leave without saving? Tap again';
        setTimeout(function () { b.classList.remove('confirm'); b.textContent = 'Exit'; }, 4000); return;
      }
      leave();
    });
    return H.cwTop(title, b);
  }
  // Shared with Research: the sticky top bar of a math lesson (Exit, title, count) with the step bar inside it
  H.cwTop = function (title, exitBtn) {
    return el('div', { class: 'ptop cw-top' }, el('div', { class: 'line' }, exitBtn, el('span', { class: 'ttl', text: title }), el('span', { class: 'count' })));
  };
  H.cwMount = function (rootEl, kids) {
    kids = kids.filter(Boolean);
    var top = kids[0];
    if (top && top.classList && top.classList.contains('cw-top')) {
      while (kids[1] && kids[1].classList && (kids[1].classList.contains('cw-steps') || kids[1].classList.contains('cw-qstrip'))) top.append(kids.splice(1, 1)[0]);
      var qs = top.querySelector('.cw-qstrip'), sb = top.querySelector('.cw-steps'), c = top.querySelector('.count');
      if (c) c.textContent = (qs && qs.getAttribute('data-count')) || (sb && sb.getAttribute('data-count')) || '';
    }
    rootEl.replaceChildren.apply(rootEl, kids); window.scrollTo(0, 0);
    var cur = rootEl.querySelector('.cw-qstrip button[aria-current="true"]'); if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  function show(kids) { H.cwMount(root, kids); }
  function msg(text) { return el('p', { class: 'small cw-msg', role: 'status', text: text || '' }); }

  function passageNode(L, id) {
    var a = el('article', { class: 'passage cw-pass', id: id || null });
    a.append(el('p', { class: 'ttl', text: L.title }));
    (L.passage || []).forEach(function (par, i) { a.append(el('p', {}, el('span', { class: 'pn', 'aria-label': 'Paragraph ' + (i + 1), text: String(i + 1) }), par)); });
    if (L.source) a.append(el('p', { class: 'small muted cw-src', text: L.source }));
    return a;
  }
  function lookPanel(onClose, hidden, kind) {
    return el('aside', { id: 'cwLook', class: 'cw-look ' + (kind || 'q'), hidden: hidden, 'aria-label': 'The passage' },
      el('div', { class: 'cw-lookbar' }, el('b', { text: 'The passage' }), el('button', { class: 'btn quiet', type: 'button', id: 'cwLookClose', text: 'Close', onclick: onClose })),
      passageNode(W.L));
  }
  function stepBar(n) {
    var bar = el('ol', { class: 'cw-steps', 'aria-label': 'Steps' });
    STEPS.forEach(function (s, i) { bar.append(el('li', { class: i < n ? 'done' : i === n ? 'now' : '', 'aria-current': i === n ? 'step' : null, text: s })); });
    bar.setAttribute('data-count', 'Step ' + (n + 1) + ' of ' + STEPS.length);
    return bar;
  }

  // ----- time and saving -----
  function stepTime() { var s = (H.ms() - W.t0) / 1000; W.t0 = H.ms(); return Math.round(Math.min(s, 1800)); }
  function save(patch) {
    patch.updatedAt = nowISO();
    H.merge(W.A, H.clone(patch));
    return H.store.patch('reading/comp-' + W.id, patch);
  }
  function addTime(key, secs) {
    var p = { activeSec: (W.A.activeSec || 0) + secs, sec: {} };
    p.sec[key] = ((W.A.sec || {})[key] || 0) + secs;
    return p;
  }
  function queueDraft(field, text) {
    W.drafts = W.drafts || {}; W.drafts[field] = text;
    clearTimeout(saveTimer); saveTimer = setTimeout(flushDraft, 4000);
  }
  function flushDraft() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!W || !W.drafts || !W.id || W.mode) return;
    var d = W.drafts; W.drafts = null;
    var p = { drafts: {} }; Object.keys(d).forEach(function (k) { p.drafts[k] = d[k]; });
    save(p);
  }

  // A parent or the tutor can send him back to the passage from the Reading tab (reopen on his row). His open page
  // picks it up on the next poll: it records where he was and shows the passage again. He cannot do this himself.
  var BACKABLE = { gist: 1, qs: 1, compare: 1 };
  H.store.on('reading', function () {
    if (!W || !W.id || W.mode || !W.A || W.A.finishedAt || H.views.current !== 'write') return;
    var row = work(W.id), r = row && row.reopen;
    if (!r || (r.n || 0) <= ((W.A.reopen || {}).n || 0)) return;
    var at = W.A.step || 'read', inFix = !!(W.fix && !W.fix.done);
    if (BACKABLE[at]) {
      // During the rewrite of his last paragraph the set waits: the passage opens when he goes on to the set.
      var p = {};
      if (!inFix) { flushDraft(); p = addTime(at, stepTime()); }
      p.step = 'read'; p.resume = at; p.reopen = H.clone(r);
      save(p);
      if (!inFix) { W.qi = null; W.qStart = null; route(); }
    } else {
      // On the read and write steps the passage is already in front of him: keep his place, and put his step back
      // if the reopen changed it.
      var keep = { reopen: H.clone(r), step: at };
      if (at !== 'read') keep.resume = null;
      save(keep);
    }
  });

  // ----- start a set -----
  function startSet(arg) {
    var q = queue(), id = arg.set || (q && q.meta.id) || null;
    var fix = pendingFix();
    if (fix && id && fix.setId === id) fix = null;
    if (arg.fixOnly) id = null;
    W = { from: TOPS.indexOf(arg.from) >= 0 ? arg.from : 'reading', id: id, t0: H.ms(), fix: fix ? { w: fix, done: false } : null };
    show([head('Read and write'), el('div', { class: 'empty' }, el('p', { text: 'Opening' }))]);
    var jobs = [id ? loadSet(id) : Promise.resolve(null), fix ? loadSet(fix.setId) : Promise.resolve(null)];
    Promise.all(jobs).then(function (r) {
      if (!W) return;
      W.L = r[0]; if (W.fix) W.fix.L = r[1];
      if (id && !W.L) { show([head('Read and write'), el('div', { class: 'empty' }, el('p', { text: 'This set did not load.' }), el('p', { class: 'small', text: 'Check the connection, then open it again from Today or the Reading tab.' }))]); return; }
      if (!id && !W.fix) { show([head('Read and write'), el('div', { class: 'empty' }, el('p', { text: 'Nothing is waiting right now.' }), el('p', { class: 'small', text: 'The next set arrives with the next build.' }))]); return; }
      if (id) {
        W.meta = sets().filter(function (s) { return s.id === id; })[0] || { id: id, title: W.L.title };
        var cur = work(id);
        if (cur) W.A = H.clone(cur);
        else {
          W.A = { kind: 'comp', setId: id, title: W.L.title, date: H.today(), startedAt: nowISO(), updatedAt: nowISO(), step: 'read', activeSec: 0, sec: {}, q: {} };
          H.store.put('reading/comp-' + id, H.clone(W.A));
        }
      }
      route();
    }, function () { show([head('Read and write'), el('div', { class: 'empty' }, el('p', { text: 'This set did not load. Check the connection and try again.' }))]); });
  }
  function route() {
    W.t0 = H.ms();
    if (W.fix && !W.fix.done) return stepFix();
    if (!W.id) return show([head('Read and write'), el('div', { class: 'card' }, el('h2', { text: 'Saved' }), el('p', { text: 'Your rewrite is saved. The next set arrives with the next build.' }), el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwBack', text: 'Done', onclick: leave })))]);
    var st = W.A.step || 'read';
    if (W.A.finishedAt) st = 'done';
    ({ read: stepRead, gist: stepGist, qs: stepQs, compare: stepCompare, write: stepWrite, done: stepDone }[st] || stepRead)();
  }
  function title() { return 'Read and write: ' + ((W.L && W.L.title) || ''); }
  // The scratch pad beside a step, saved as scratch/comp-<set>.<step or question> like a math question's pad
  function padWrap(card, qid, label, text, setId) {
    var sid = setId || (W && W.id);
    return window.HubScratch && sid ? HubScratch.layout(card, { key: 'comp-' + sid + '.' + qid, lessonId: 'comp-' + sid, qid: qid, label: label, text: text || '', locked: padLocked(qid, setId), paper: 'lined', answer: qid === 'gist' || qid === 'write' || qid === 'fix' }) : card;
  }
  /* His pad is his answer in Read and write (Taimoor, 27 Nov 2026: "The pad"). When he hands in a step, the pad for
     that step locks, like his first answer in math, and a copy is kept as his final answer for marking. */
  function padLocked(qid, setId) { var A = setId ? work(setId) : (W && W.A); return !!(A && A.pads && A.pads[qid]); }
  function padHas(qid, setId) { return !!(window.HubScratch && HubScratch.hasWork('comp-' + (setId || W.id) + '.' + qid)); }
  function handIn(qid, setId, p) {   // locks the pad and records the hand-in in the patch p
    if (!window.HubScratch) return false;
    var sid = setId || W.id, A = setId ? work(setId) : W.A, prev = A && A.pads && A.pads[qid];
    var r = HubScratch.finalize({ lessonId: 'comp-' + sid, qid: qid, n: prev ? (prev.n || 1) + 1 : 1 });
    if (!r.has) return false;
    p.pads = p.pads || {}; p.pads[qid] = { at: r.at, n: r.n };
    return true;
  }
  function padPic(v, id) {   // a picture of his handed-in pad, for his own screens
    if (!v || !window.HubScratch) return null;
    var box = el('div', { class: 'cw-padpic', id: id || null }), pic = HubScratch.drawing(v, 'lined');
    if (pic) box.append(pic);
    if (v.t && String(v.t).trim()) box.append(el('p', { class: 'qtext', text: v.t }));
    return box;
  }

  // ----- step 0: fix last paragraph -----
  function stepFix() {
    var w = W.fix.w, L = W.fix.L, m = marksOf(w);
    if (w.write && w.write.pad && !w.write.text) return stepFixPad(w, L, m);
    var ta = el('textarea', { id: 'cwFixText', class: 'cw-write', rows: '12', 'aria-label': 'Your rewritten paragraph' });
    ta.value = (w.drafts && w.drafts.fix) || w.write.text;
    var count = el('span', { class: 'small muted num', id: 'cwFixCount', text: words(ta.value) + ' words' });
    var note = msg();
    ta.addEventListener('input', function () { count.textContent = words(ta.value) + ' words'; });
    var marks = el('div', { class: 'cw-marks' });
    if (m) ROWS.forEach(function (r) { var s = m.scores[r.k]; if (s) marks.append(el('div', { class: 'cw-mrow' }, el('b', { text: r.name + ': ' + s + ' of 4' }), el('span', { class: 'small', text: r.d[s - 1] }))); });
    show([head('Fix your last paragraph'),
      el('div', { class: 'card' },
        el('h2', { text: 'First: fix your last paragraph' }),
        el('p', { class: 'hint', text: 'From "' + (w.title || '') + '". The question was:' }),
        el('p', { class: 'qtext', text: (L && L.write && L.write.prompt) || '' }),
        el('div', { class: 'sol' }, el('span', { class: 'label', text: 'One thing to fix' }), el('p', { class: 'qtext cw-fix', id: 'cwFixNote', text: m.note })),
        marks,
        el('p', { text: 'Rewrite your paragraph with that fix. Change whatever you need to; the whole paragraph is here for you to work on.' }),
        ta, count, note,
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwFixSave', text: 'Save my rewrite', onclick: function () {
          var t = ta.value.trim();
          if (words(t) < 20) { note.textContent = 'Rewrite the whole paragraph, not just one line.'; return; }
          if (t === w.write.text.trim()) { note.textContent = 'Nothing has changed yet. Make the fix, then save.'; return; }
          var secs = stepTime();
          H.store.patch('reading/comp-' + w.setId, { revision: { text: t, words: words(t), sec: secs, at: nowISO() }, updatedAt: nowISO() });
          W.fix.done = true;
          showModel(w, L);
        } })))]);
    ta.addEventListener('input', function () { clearTimeout(saveTimer); saveTimer = setTimeout(function () { H.store.patch('reading/comp-' + w.setId, { drafts: { fix: ta.value } }); }, 4000); });
  }
  // His last paragraph was on the pad: the rewrite goes on a fresh pad beside it, and locks when he saves it.
  function stepFixPad(w, L, m) {
    var note = msg(), old = el('div', { class: 'sol', id: 'cwFixOld' }, el('span', { class: 'label', text: 'Your paragraph last time' }), el('p', { class: 'small muted', text: 'Opening' }));
    if (window.HubScratch) HubScratch.finals('comp-' + w.setId).then(function (f) {
      var v = f.write; old.replaceChildren(el('span', { class: 'label', text: 'Your paragraph last time' }), v ? padPic(v) : el('p', { class: 'small muted', text: 'Not found on this device.' }));
    });
    var marks = el('div', { class: 'cw-marks' });
    if (m) ROWS.forEach(function (r) { var s = m.scores[r.k]; if (s) marks.append(el('div', { class: 'cw-mrow' }, el('b', { text: r.name + ': ' + s + ' of 4' }), el('span', { class: 'small', text: r.d[s - 1] }))); });
    show([head('Fix your last paragraph'),
      padWrap(el('div', { class: 'card' },
        el('h2', { text: 'First: fix your last paragraph' }),
        el('p', { class: 'hint', text: 'From "' + (w.title || '') + '". The question was:' }),
        el('p', { class: 'qtext', text: (L && L.write && L.write.prompt) || '' }),
        el('div', { class: 'sol' }, el('span', { class: 'label', text: 'One thing to fix' }), el('p', { class: 'qtext cw-fix', id: 'cwFixNote', text: m.note })),
        marks, old,
        el('p', { text: 'Write the whole paragraph again on the pad, with that fix. When you save it, it locks.' }),
        note,
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwFixSave', text: 'Save my rewrite', onclick: function () {
          if (!padHas('fix', w.setId)) { note.textContent = 'Write your rewrite on the pad first.'; return; }
          var p = {}; if (!handIn('fix', w.setId, p)) { note.textContent = 'Write your rewrite on the pad first.'; return; }
          var secs = stepTime();
          p.revision = { pad: true, sec: secs, at: nowISO() }; p.updatedAt = nowISO();
          H.store.patch('reading/comp-' + w.setId, p);
          W.fix.done = true;
          showModel(w, L);
        } }))), 'fix', 'Your rewrite', (L && L.write && L.write.prompt) || '', w.setId)]);
  }
  function showModel(w, L) {
    var model = L && L.write && L.write.model;
    show([head('Fix your last paragraph'),
      el('div', { class: 'card' },
        el('h2', { text: 'Rewrite saved' }),
        model ? el('div', { class: 'sol' }, el('span', { class: 'label', text: 'One strong answer to compare with yours' }), el('p', { class: 'qtext', id: 'cwModel', text: model })) : null,
        model ? el('p', { class: 'hint', text: 'Look for how it answers the question in the first sentence, which details it picks, and how it explains them.' }) : null,
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwFixNext', text: W.id ? 'Go on to today\'s set' : 'Done', onclick: function () { if (W.id) route(); else leave(); } })))]);
  }

  // ----- step 1: read -----
  // The button refuses until the passage has been open long enough to read at 400 words a minute (16 Nov 2026: a
  // second fast tap used to go through, and he moved on after 12 seconds on a 538-word passage).
  function stepRead() {
    var minSec = Math.max(30, Math.round(words((W.L.passage || []).join(' ')) / 400 * 60)), early = 0;
    var note = msg(), back = (W.A.resume && W.A.reopen) ? W.A.reopen : null;
    var spent = Math.max(0, (H.ms() - W.t0) / 1000), left = Math.max(0, minSec - spent);
    var tip = el('span', { class: 'cw-tip', id: 'cwReadTip', text: left > 0 ? 'Keep reading. The button wakes up when the bar is full.' : 'Ready when you are.' });
    var meter = el('div', { class: 'cw-meter', 'aria-hidden': 'true' }, el('i', { style: 'animation-duration:' + Math.round(minSec) + 's;animation-delay:-' + Math.round(spent) + 's' }));
    clearTimeout(W.readTimer);
    if (left > 0) W.readTimer = setTimeout(function () { var b = H.$('#cwReadDone'); if (b) b.classList.remove('cw-wait'); tip.textContent = 'Ready when you are.'; }, left * 1000);
    show([head(title()), stepBar(0),
      back ? el('div', { class: 'card cw-back', id: 'cwSentBack' },
        el('p', { class: 'rd-strong', text: (back.role === 'tutor' ? 'Your tutor' : 'Your parent') + ' sent you back to the passage.' }),
        el('p', { text: 'Read it again, all the way through. Then you go on from where you stopped.' })) : null,
      el('div', { class: 'cw-intro' },
        el('h2', { text: 'Read the passage' }),
        el('p', { class: 'hint', text: 'Read to understand it. Next, the passage closes and you tell the main idea from memory. Reread any part that is not clear.' })),
      passageNode(W.L, 'cwPassage'),
      el('div', { class: 'cw-dock' }, meter, note,
        el('div', { class: 'row' }, el('button', { class: 'btn big' + (left > 0 ? ' cw-wait' : ''), type: 'button', id: 'cwReadDone', text: 'I have read it', onclick: function () {
          var secs = (H.ms() - W.t0) / 1000;
          if (secs < minSec) { early++; note.textContent = 'That was quick. Read the whole passage once more, all the way through, then tap again.'; return; }
          var prev = W.A.read || {}, t = stepTime(), p = addTime('read', t), next = W.A.resume || 'gist';
          if (next === 'gist' && W.A.gist && (W.A.gist.text || W.A.gist.pad)) next = 'qs';
          p.step = next; p.resume = null;
          p.read = { sec: (prev.sec || 0) + t, quick: false, times: (prev.times || (prev.sec != null ? 1 : 0)) + 1, early: (prev.early || 0) + early };
          if (back && !prev.first && prev.sec != null) p.read.first = { sec: prev.sec, quick: !!prev.quick };
          save(p); route();
        } }), tip))]);
  }

  // ----- step 2: main idea from memory -----
  function stepGist() {
    var note = msg();
    show([head(title()), stepBar(1),
      padWrap(el('div', { class: 'card' },
        el('span', { class: 'cw-closed', text: 'The passage is closed now' }),
        el('h2', { text: 'The main idea, from memory' }),
        el('p', { class: 'qtext', text: 'The passage is closed. On the pad, write one or two sentences: what is this passage mostly about?' }),
        el('p', { class: 'hint', text: 'Not one detail. Tell the big idea of the whole passage, the way you would explain it to a friend who has not read it.' }),
        el('p', { text: 'Your pad is your answer. When you hand it in, it locks.' }),
        note,
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwGistSave', text: 'Hand in my main idea', onclick: function () {
          if (!padHas('gist')) { note.textContent = 'Write your main idea on the pad first.'; return; }
          var secs = stepTime(), p = addTime('gist', secs);
          if (!handIn('gist', null, p)) { note.textContent = 'Write your main idea on the pad first.'; return; }
          p.step = 'qs'; p.gist = { pad: true, sec: secs, at: nowISO() };
          W.drafts = null; save(p); route();
        } }))), 'gist', 'Main idea', 'What is this passage mostly about?')]);
  }

  // ----- step 3: questions -----
  function qState(q) { return (W.A.q || {})[q.id] || null; }
  function qResolved(s) { return !!s && (s.st === 'ok' || s.st === 'out'); }
  function stepQs() {
    var qs = W.L.questions || [], i = 0;
    while (i < qs.length && qResolved(qState(qs[i]))) i++;
    if (W.qi != null && W.qi < qs.length && W.qi <= i) i = W.qi;
    if (i >= qs.length) { finishQs(); return; }
    W.qi = i; paintQ();
  }
  function paintQ() {
    var qs = W.L.questions, q = qs[W.qi], s = qState(q), ans = q.ans, resolved = qResolved(s);
    var sel = s && s.v != null ? s.v : (ans.type === 'multi' ? [] : ans.type === 'choice' ? null : '');
    if (W.pick && W.pick.qid === q.id && !resolved) sel = W.pick.v;
    if (W.qStart == null || W.qStartId !== q.id) { W.qStart = H.ms(); W.qStartId = q.id; W.lookOpen = false; }
    var row = el('div', { class: 'prow' + (resolved ? (s.st === 'ok' ? ' ok' : ' out') : (s && s.st === 'no' ? ' no' : '')) });
    var control;
    if (ans.type === 'choice' || ans.type === 'multi') {
      control = el('div', { class: 'opts', role: 'group', 'aria-label': 'Choices' });
      ans.options.forEach(function (o, k) {
        var on = ans.type === 'multi' ? (Array.isArray(sel) && sel.indexOf(k) >= 0) : sel === k;
        var b = el('button', { type: 'button', 'aria-pressed': on ? 'true' : 'false', text: String(o), disabled: resolved, 'data-k': String(k) });
        if (resolved && s.st === 'out' && (ans.type === 'multi' ? ans.correct.indexOf(k) >= 0 : ans.correct === k)) b.classList.add('key');
        b.addEventListener('click', function () {
          if (ans.type === 'multi') { sel = Array.isArray(sel) ? sel.slice() : []; var j = sel.indexOf(k); if (j >= 0) sel.splice(j, 1); else sel.push(k); }
          else sel = k;
          W.pick = { qid: q.id, v: sel };
          H.$$('button', control).forEach(function (bb, bi) { bb.setAttribute('aria-pressed', (ans.type === 'multi' ? sel.indexOf(bi) >= 0 : sel === bi) ? 'true' : 'false'); });
        });
        control.append(b);
      });
    } else {
      control = el('div', { class: 'ansline' });
      var inp = el('input', { class: 'ans', id: 'cwAns', type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', disabled: resolved, 'aria-label': 'Your answer', placeholder: 'word or short phrase' });
      inp.value = String(sel == null ? '' : sel);
      inp.addEventListener('input', function () { sel = inp.value; W.pick = { qid: q.id, v: sel }; });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); check(); } });
      control.append(inp);
    }
    row.append(control);
    if (s && s.st) {
      var v = s.st === 'ok' ? ((s.tries || 1) <= 1 ? 'Correct' : 'Correct on the second try') : s.st === 'no' ? 'Not yet' : 'Not this time';
      row.append(el('span', { class: 'verdict', id: 'cwVerdict', text: v }));
      if (s.st === 'no' && q.hint) row.append(el('p', { class: 'hint', id: 'cwHint', text: q.hint }));
      if (s.st === 'out') row.append(el('span', { class: 'pmsg', text: 'Answer: ' + C.show(ans) }));
    }
    var why = resolved && q.why ? el('div', { class: 'sol', id: 'cwWhy' }, el('span', { class: 'label', text: 'Why' }), el('p', { class: 'qtext cw-why', text: q.why })) : null;
    var look = lookPanel(function () { lookBtn.click(); }, !W.lookOpen);
    var lookBtn = el('button', { class: 'btn ghost', type: 'button', id: 'cwLookBtn', text: W.lookOpen ? 'Close the passage' : 'Look back at the passage', onclick: function () {
      W.lookOpen = !W.lookOpen; look.hidden = !W.lookOpen; lookBtn.textContent = W.lookOpen ? 'Close the passage' : 'Look back at the passage';
      if (W.lookOpen && !qResolved(qState(q)) && !(qState(q) || {}).v1) { W.looked = W.looked || {}; W.looked[q.id] = true; }
    } });
    var note = msg();
    function check() {
      var cur = qState(q) || { tries: 0 };
      if (qResolved(cur)) return;
      if (ans.type === 'multi' ? !(Array.isArray(sel) && sel.length) : (sel == null || sel === '')) { note.textContent = ans.type === 'text' ? 'Type your answer first.' : 'Pick an answer first.'; return; }
      var r = C.check(ans, ans.type === 'choice' || ans.type === 'multi' ? sel : String(sel));
      if (r.status === 'bad' || r.status === 'empty') { note.textContent = r.msg || 'Check what you typed.'; return; }
      var right = r.status === 'ok', tries = (cur.tries || 0) + 1;
      var rec = { v: H.clone(sel), tries: tries, at: nowISO() };
      if (tries === 1) { rec.v1 = H.clone(sel); rec.first = right; rec.looked = !!(W.looked && W.looked[q.id]); }
      rec.st = right ? 'ok' : (tries >= 2 ? 'out' : 'no');
      if (qResolved(rec)) rec.sec = Math.round(Math.min((H.ms() - W.qStart) / 1000, 900));
      var p = { q: {} }; p.q[q.id] = rec;
      if (qResolved(rec)) { var t = stepTime(); Object.assign(p, addTime('qs', t)); W.qStart = null; handIn(q.id, null, p); }
      W.pick = null; save(p); paintQ();
    }
    var resolvedNow = resolved;
    var buttons = el('div', { class: 'row' });
    if (!resolvedNow) buttons.append(el('button', { class: 'btn', type: 'button', id: 'cwCheck', text: s && s.st === 'no' ? 'Check again' : 'Check', onclick: check }));
    else buttons.append(el('button', { class: 'btn', type: 'button', id: 'cwNext', text: W.qi + 1 < qs.length ? 'Next question' : 'Go on', onclick: function () { W.qi++; if (W.qi >= qs.length) finishQs(); else paintQ(); } }));
    var firstOpen = 0; while (firstOpen < qs.length && qResolved(qState(qs[firstOpen]))) firstOpen++;
    var qstrip = el('div', { class: 'strip cw-qstrip', role: 'tablist', 'aria-label': 'Questions', 'data-count': 'Question ' + (W.qi + 1) + ' of ' + qs.length });
    qs.forEach(function (qq, k) {
      var ss = qState(qq), cls = ss && ss.st === 'ok' ? ((ss.tries || 1) <= 1 ? 'first' : 'fixed') : ss && ss.st === 'out' ? 'shown' : '';
      qstrip.append(el('button', { type: 'button', class: cls, 'aria-current': k === W.qi ? 'true' : 'false', 'aria-label': 'Question ' + (k + 1), text: String(k + 1), disabled: k > firstOpen,
        onclick: function () { if (k <= firstOpen && k !== W.qi) { W.qi = k; paintQ(); } } }));
    });
    show([head(title()), stepBar(2), qstrip,
      padWrap(el('div', { class: 'card' },
        el('div', { class: 'row rd-split' }, el('h2', { text: 'Question ' + (W.qi + 1) }), el('span', { class: 'chip at', text: QT[q.type] || 'Question' })),
        W.qi === 0 && !s ? el('p', { class: 'hint', text: 'Answer from memory first. If you are not sure, look back at the passage before you check. Your first answer is your score.' }) : null,
        el('p', { class: 'qtext', id: 'cwQ', text: q.q }),
        row, note, why, buttons, lookBtn), q.id, 'Question ' + (W.qi + 1), q.q),
      look]);
  }
  function finishQs() {
    var qs = W.L.questions || [], sum = { right: 0, total: qs.length, looked: 0, byType: {} };
    qs.forEach(function (q) {
      var s = qState(q) || {}, t = q.type || 'other';
      sum.byType[t] = sum.byType[t] || [0, 0]; sum.byType[t][1]++;
      if (s.first) { sum.right++; sum.byType[t][0]++; }
      if (s.looked) sum.looked++;
    });
    save({ step: 'compare', qsum: sum }); W.qi = null; route();
  }

  // ----- step 4: compare the main idea -----
  function stepCompare() {
    var g = W.A.gist || {};
    show([head(title()), stepBar(3),
      el('div', { class: 'card' },
        el('h2', { text: 'Check your main idea' }),
        el('div', { class: 'cw-cmp' }, el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Your main idea' }),
          g.pad ? padPic(window.HubScratch && HubScratch.mine('comp-' + W.id + '.gist'), 'cwMyGist') : el('p', { class: 'qtext', id: 'cwMyGist', text: g.text || '' })),
        el('div', { class: 'sol' }, el('span', { class: 'label', text: 'A strong main idea for this passage' }), el('p', { class: 'qtext', id: 'cwModelGist', text: (W.L.gist && W.L.gist.model) || '' }))),
        W.L.gist && W.L.gist.look ? el('p', { class: 'hint', text: 'A strong main idea ' + W.L.gist.look }) : null,
        el('p', { class: 'qtext', text: 'Does yours say the same big idea?' }),
        el('div', { class: 'row cw-three' }, [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No, I missed it']].map(function (x) {
          return el('button', { class: 'btn ghost', type: 'button', 'data-self': x[0], text: x[1], onclick: function () {
            var p = addTime('compare', stepTime()); p.step = 'write'; p.gist = { self: x[0] }; save(p); route();
          } });
        })))]);
  }

  // ----- step 5: write -----
  function stepWrite() {
    var wr = W.L.write || {}, note = msg();
    var look = lookPanel(function () { lookBtn.click(); }, true, 'w');
    var lookBtn = el('button', { class: 'btn ghost', type: 'button', id: 'cwLookBtn', text: 'Look back at the passage', onclick: function () { look.hidden = !look.hidden; lookBtn.textContent = look.hidden ? 'Look back at the passage' : 'Close the passage'; } });
    var plan = el('ol', { class: 'cw-plan' });
    (wr.plan && wr.plan.length ? wr.plan : ['Your answer to the question, in one sentence.', 'A detail from the passage that supports it.', 'Another detail from the passage.', 'How those details prove your answer.', 'A closing sentence.']).forEach(function (x) { plan.append(el('li', { text: x })); });
    var armed = false;
    var hand = el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwHandIn', text: 'Hand in my paragraph', onclick: function () {
      if (!padHas('write')) { note.textContent = 'Write your paragraph on the pad first.'; return; }
      if (!armed) { armed = true; note.textContent = 'Read it over once. Did you answer the question, use two details from the passage and explain them? Tap Hand in again when it is ready. After that it locks.'; return; }
      var secs = stepTime(), p = addTime('write', secs);
      if (!handIn('write', null, p)) { note.textContent = 'Write your paragraph on the pad first.'; return; }
      p.write = { pad: true, sec: secs, at: nowISO() };
      p.step = 'done'; p.finishedAt = nowISO();
      W.drafts = null; save(p); route();
    } }));
    show([head(title()), stepBar(4),
      padWrap(el('div', { class: 'card' },
        el('h2', { text: 'Write your paragraph' }),
        el('p', { class: 'qtext', id: 'cwPrompt', text: wr.prompt || '' }),
        el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Your paragraph should have' }), plan),
        el('p', { text: 'Write your paragraph on the pad. Look back at the passage as often as you like. Your pad is your answer: when you hand it in, it locks.' }),
        note, hand, lookBtn), 'write', 'Your paragraph', wr.prompt),
      look]);
  }

  // ----- done -----
  function stepDone() {
    var s = W.A.qsum || {}, wr = W.A.write || {};
    show([head(title()),
      el('div', { class: 'card' },
        el('h2', { text: 'Set finished' }),
        el('div', { class: 'result' },
          el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Questions right the first time' }), el('span', { class: 'v num', text: (s.right || 0) + ' of ' + (s.total || 0) })),
          el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Your paragraph' }), el('span', { class: 'v num', text: wr.pad ? 'Handed in' : (wr.words || 0) + ' words' })),
          el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Time' }), el('span', { class: 'v num', text: H.fmt.mins(W.A.activeSec || 0) }))),
        el('p', { text: 'Your paragraph goes to a parent or your tutor for marks. Next time you start with one thing to fix.' }),
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwBack', text: 'Done', onclick: leave })))]);
  }

  // ---------- marking (parent or tutor) ----------
  function startMark(arg) {
    W = { mode: 'mark', from: TOPS.indexOf(arg.from) >= 0 ? arg.from : 'reading', setId: arg.set };
    if (!adult()) { show([head('Marks'), el('div', { class: 'empty' }, el('p', { text: 'Marks are for a parent or the tutor.' }))]); return; }
    show([head('Marks'), el('div', { class: 'empty' }, el('p', { text: 'Opening' }))]);
    loadSet(arg.set).then(function (L) { if (W && W.mode === 'mark') paintMark(L); });
  }
  function paintMark(L) {
    var w = work(W.setId);
    if (!w || !L) { show([head('Marks'), el('div', { class: 'empty' }, el('p', { text: 'That set has no work saved yet.' }))]); return; }
    var mk = marksOf(w), cl = (w.marks && w.marks.claude) || null, ad = (w.marks && w.marks.adult) || null;
    var lid = 'comp-' + W.setId, finP = window.HubScratch ? Promise.all([HubScratch.finals(lid), HubScratch.lesson(lid)]) : null;
    function finalBox(qid, id, o) {   // o: { label, text, quiet } quiet: show nothing while his pad is empty
      o = o || {};
      var box = el('div', { class: 'cw-padpic', id: id || null }, o.quiet ? null : el('p', { class: 'small muted', text: 'Opening his pad' }));
      if (finP) finP.then(function (r) {
        var v = HubScratch.view(r[0][qid] || r[1].mine[qid], r[1].tutor[qid], function (iso) { return H.fmt.date(dayOf(iso)); }, r[0][qid] ? 'His final answer' : null, 'lined');
        box.replaceChildren(v || (o.quiet ? '' : el('p', { class: 'small muted', text: 'Nothing on his pad.' })));
        if (v && HubScratch.canTutor()) box.append(el('button', { class: 'linkbtn noprint', type: 'button', text: r[1].tutor[qid] ? 'Change your notes on his pad' : 'Write on his pad to explain', onclick: function () {
          HubScratch.openTutor({ lessonId: lid, qid: qid, label: o.label || (qid === 'gist' ? 'Main idea' : 'His paragraph'), text: o.text || '', paper: 'lined' }, function () { H.toast('Saved. He sees it on his pad.'); });
        } }));
      });
      return box;
    }
    var picked = {}; ROWS.forEach(function (r) { picked[r.k] = (ad && ad.scores && ad.scores[r.k]) || (cl && cl.scores && cl.scores[r.k]) || null; });
    var gistPick = ad && ad.gist != null ? ad.gist : (cl && cl.gist != null ? cl.gist : null);
    var kids = [head('Marks: ' + (w.title || L.title))];
    // questions
    var qc = el('div', { class: 'card' }, el('h2', {}, 'Questions ', el('small', { text: (w.qsum ? w.qsum.right + ' of ' + w.qsum.total + ' right the first time' : '') })));
    (L.questions || []).forEach(function (q, i) {
      var s = (w.q || {})[q.id] || {}, first = s.v1 != null ? showVal(q.ans, s.v1) : 'not answered';
      qc.append(el('div', { class: 'cw-aq' },
        el('p', {}, el('b', { text: (i + 1) + '. ' + (QT[q.type] || '') + ': ' }), q.q),
        el('p', { class: 'small' + (s.first ? ' cw-good' : ' cw-bad') }, (s.first ? 'Right the first time: ' : 'First answer: ') + first + (s.first ? '' : ' · Answer: ' + C.show(q.ans)) + (s.looked ? ' · looked back first' : ' · from memory')),
        finalBox(q.id, null, { label: 'Question ' + (i + 1), text: q.q, quiet: true })));   // his working for this question, right under it
    });
    kids.push(qc);
    // main idea
    var gp = el('div', { class: 'row cw-three' });
    GIST.forEach(function (g, gi) {
      var b = el('button', { class: 'btn ghost', type: 'button', 'data-gist': String(gi), 'aria-pressed': gistPick === gi ? 'true' : 'false', text: g });
      b.addEventListener('click', function () { gistPick = gi; H.$$('button', gp).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); });
      gp.append(b);
    });
    kids.push(el('div', { class: 'card' }, el('h2', { text: 'Main idea from memory' }),
      el('div', { class: 'sol' }, el('span', { class: 'label', text: 'His main idea' + (w.gist && w.gist.self ? ' (he said: ' + ({ yes: 'same as the model', partly: 'partly the same', no: 'missed it' }[w.gist.self] || w.gist.self) + ')' : '') }),
        w.gist && w.gist.pad ? finalBox('gist', 'cwMarkGist') : el('p', { class: 'qtext', text: (w.gist && w.gist.text) || '' })),
      cl && cl.read && cl.read.gist ? el('p', { class: 'small muted', id: 'cwReadGist', text: 'Claude read: ' + cl.read.gist }) : null,
      el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Model' }), el('p', { class: 'qtext', text: (L.gist && L.gist.model) || '' })),
      gp));
    // paragraph
    var wr = w.write || {};
    var pc = el('div', { class: 'card' }, el('h2', { text: 'His paragraph' }),
      el('p', { class: 'hint', text: (L.write && L.write.prompt) || '' }),
      wr.pad ? el('div', { class: 'sol' }, el('span', { class: 'label', text: 'Handed in on his pad, ' + H.fmt.date(dayOf(wr.at)) + (wr.sec ? ', ' + H.fmt.mins(wr.sec) : '') }), finalBox('write', 'cwMarkPara'),
          cl && cl.read && cl.read.write ? el('p', { class: 'small muted', id: 'cwReadPara', text: 'Claude read: ' + cl.read.write }) : null)
        : el('div', { class: 'sol' }, el('span', { class: 'label', text: (wr.words || 0) + ' words' + (wr.typedSec ? ', typed in ' + H.fmt.mmss(wr.typedSec) : '') }), el('p', { class: 'qtext cw-para', id: 'cwMarkPara', text: wr.text || '' })));
    if (w.revision) pc.append(w.revision.pad ? el('div', { class: 'sol' }, el('span', { class: 'label', text: 'His rewrite, on his pad' }), finalBox('fix'))
      : el('div', { class: 'sol' }, el('span', { class: 'label', text: 'His rewrite (' + w.revision.words + ' words)' }), el('p', { class: 'qtext cw-para', text: w.revision.text })));
    if (L.write && L.write.model) pc.append(el('details', {}, el('summary', { text: 'Model paragraph' }), el('p', { class: 'qtext', text: L.write.model })));
    if (cl) pc.append(el('div', { class: 'anote', id: 'cwClaude' }, el('div', { class: 'small muted', text: 'Claude\'s draft marks, ' + H.fmt.date(dayOf(cl.at)) }), el('p', { text: (cl.comment ? cl.comment + ' ' : '') + (cl.fix ? 'Fix: ' + cl.fix : '') })));
    kids.push(pc);
    // older sets typed the main idea and the paragraph; any pad working he did beside them goes here
    var oldPads = [].concat(w.gist && w.gist.pad ? [] : [{ qid: 'gist', label: 'Main idea', text: 'What is this passage mostly about?' }])
      .concat(wr.pad ? [] : [{ qid: 'write', label: 'His paragraph', text: (L.write && L.write.prompt) || '' }]);
    if (window.HubScratch && oldPads.length) kids.push(HubScratch.workCard('comp-' + W.setId, oldPads, function (iso) { return H.fmt.date(dayOf(iso)); }, 'lined'));
    // rubric
    var rc = el('div', { class: 'card' }, el('h2', { text: 'Marks' }), el('p', { class: 'hint', text: ad ? 'Saved by ' + ad.by + ', ' + H.fmt.date(dayOf(ad.at)) + '. Change any row and save again.' : cl ? 'Claude\'s draft marks are filled in. Change any row, then save. Until someone saves, Claude\'s marks stand.' : 'Pick 1 to 4 for each row.' }));
    ROWS.forEach(function (r) {
      var desc = el('p', { class: 'small muted', text: picked[r.k] ? r.d[picked[r.k] - 1] : '' });
      var seg = el('div', { class: 'seg', role: 'group', 'aria-label': r.name, 'data-row': r.k });
      [1, 2, 3, 4].forEach(function (n) {
        var b = el('button', { type: 'button', 'data-n': String(n), 'aria-pressed': picked[r.k] === n ? 'true' : 'false', text: String(n) });
        b.addEventListener('click', function () { picked[r.k] = n; desc.textContent = r.d[n - 1]; H.$$('button', seg).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); });
        seg.append(b);
      });
      rc.append(el('div', { class: 'cw-rrow' }, el('b', { text: r.name }), seg, desc));
    });
    var fix = el('textarea', { id: 'cwMarkFix', rows: '3', 'aria-label': 'One thing to fix next time' });
    fix.value = (ad && ad.note) || (cl && cl.fix) || '';
    var note = msg();
    rc.append(el('label', { class: 'cw-lab', 'for': 'cwMarkFix', text: 'One thing to fix next time (he sees this)' }), fix, note,
      el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwMarkSave', text: 'Save marks', onclick: function () {
        var miss = ROWS.filter(function (r) { return !picked[r.k]; });
        if (miss.length) { note.textContent = 'Pick a mark for: ' + miss.map(function (r) { return r.name; }).join(', ') + '.'; return; }
        if (!fix.value.trim()) { note.textContent = 'Write one thing for him to fix. He rewrites his paragraph with it next time.'; return; }
        var who = me(), sc = {}; ROWS.forEach(function (r) { sc[r.k] = picked[r.k]; });
        H.store.patch('reading/comp-' + W.setId, { marks: { adult: { scores: sc, gist: gistPick, note: fix.value.trim().slice(0, 600), by: who.by, role: who.role, at: new Date().toISOString() } } })
          .then(function () { H.toast('Marks saved.'); }, function () { H.toast('Could not save. Try again.', 'warn'); });
        note.textContent = 'Saved.';
      } })));
    kids.push(rc);
    kids.push(el('details', {}, el('summary', { text: 'The passage' }), passageNode(L)));
    show(kids);
  }
  function showVal(ans, v) {
    if (ans.type === 'choice') return String(ans.options[v]);
    if (ans.type === 'multi') return (v || []).map(function (i) { return ans.options[i]; }).join('; ');
    return String(v);
  }

  // ---------- speed check ----------
  function startSpeed(arg) {
    var n = speedDocs().length;
    W = { mode: 'speed', from: TOPS.indexOf(arg.from) >= 0 ? arg.from : 'reading', textT: COPY[n % COPY.length], textH: COPY[(n + 1) % COPY.length], typed: null, hand: null, run: null };
    paintSpeedType();
  }
  function scoreTyping(src, typed) {
    var a = src.split(/\s+/), b = String(typed || '').trim().split(/\s+/).filter(Boolean), right = 0;
    function norm(x) { return String(x).toLowerCase().replace(/[^a-z0-9']/g, ''); }
    for (var i = 0; i < b.length && i < a.length; i++) if (norm(a[i]) === norm(b[i]) && norm(a[i])) right++;
    return { typed: b.length, right: right };
  }
  function clockNode() { return el('span', { class: 'clock', id: 'spClock', text: '1:00' }); }
  function tick(done) {
    var left = Math.max(0, 60 - (H.ms() - W.run.t0) / 1000), c = H.$('#spClock');
    if (c) { c.textContent = H.fmt.mmss(Math.ceil(left)); c.classList.toggle('low', left <= 10); }
    if (left <= 0) { W.raf = null; done(); return; }
    W.raf = setTimeout(function () { tick(done); }, 100);
  }
  function paintSpeedType() {
    var ta = el('textarea', { id: 'spType', rows: '8', disabled: true, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Type the text here' });
    var go = el('button', { class: 'btn big', type: 'button', id: 'spTypeGo', text: 'Start 1:00' });
    var out = el('div', { id: 'spTypeOut' });
    go.addEventListener('click', function () {
      H.sound(); go.hidden = true; ta.disabled = false; ta.focus(); W.run = { t0: H.ms() }; H.wake.hold();
      tick(function () {
        ta.disabled = true; H.beep(); H.wake.release();
        var r = scoreTyping(W.textT, ta.value); W.run = null;
        W.typed = { wpm: r.right, typed: r.typed, right: r.right };
        out.replaceChildren(el('p', { class: 'qtext', text: 'Typing: ' + r.right + ' words right in one minute.' }),
          el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'spTypeNext', text: 'Next: copy by hand', onclick: paintSpeedHand })));
      });
    });
    show([head('Speed check'),
      el('div', { class: 'card' },
        el('h2', { text: 'Part 1 of 2: Typing' }),
        el('p', { text: 'Type the text below as fast as you can without mistakes. Start at the beginning. The clock runs for one minute.' }),
        el('div', { class: 'passage cw-copy', id: 'spTextT', text: W.textT }),
        el('div', { class: 'row' }, clockNode(), go), ta, out)]);
  }
  function paintSpeedHand() {
    var go = el('button', { class: 'btn big', type: 'button', id: 'spHandGo', text: 'Start 1:00' });
    var out = el('div', { id: 'spHandOut' });
    go.addEventListener('click', function () {
      H.sound(); go.hidden = true; W.run = { t0: H.ms() }; H.wake.hold();
      tick(function () {
        H.beep(); H.wake.release(); W.run = null;
        var inp = el('input', { type: 'number', inputmode: 'numeric', id: 'spHandN', min: '0', max: '200', 'aria-label': 'Words copied correctly' });
        var note = msg();
        out.replaceChildren(el('p', { text: 'Stop. Count the words he copied correctly (skip any word that is wrong or cannot be read) and enter the number.' }),
          el('label', { class: 'cw-lab', 'for': 'spHandN', text: 'Words copied correctly' }), inp, note,
          el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'spSave', text: 'Save the speed check', onclick: function () {
            var v = Number(inp.value);
            if (inp.value === '' || !isFinite(v) || v < 0 || v > 200) { note.textContent = 'Enter the number of words, from 0 to 200.'; return; }
            W.hand = { wpm: Math.round(v) };
            var doc = { kind: 'speed', date: H.today(), createdAt: nowISO(), typed: W.typed, hand: W.hand };
            H.store.add('reading', doc).then(function () { paintSpeedDone(); }, function () { note.textContent = 'Could not save. Check the connection and tap Save again.'; });
          } })));
      });
    });
    show([head('Speed check'),
      el('div', { class: 'card' },
        el('h2', { text: 'Part 2 of 2: Copying by hand' }),
        el('p', { text: 'A parent runs this part. He copies the text below into his notebook in his normal handwriting, neat enough to read, for one minute.' }),
        el('div', { class: 'passage cw-copy', id: 'spTextH', text: W.textH }),
        el('div', { class: 'row' }, clockNode(), go), out)]);
  }
  function paintSpeedDone() {
    var t = W.typed ? W.typed.wpm : 0, h = W.hand ? W.hand.wpm : 0;
    show([head('Speed check'),
      el('div', { class: 'card' },
        el('h2', { text: 'Speed check saved' }),
        el('div', { class: 'result' },
          el('div', { class: 'stat' }, el('span', { class: 'label', text: 'Typing' }), el('span', { class: 'v num', text: t + ' words a minute' })),
          el('div', { class: 'stat' }, el('span', { class: 'label', text: 'By hand' }), el('span', { class: 'v num', text: h + ' words a minute' }))),
        el('p', { text: t >= h && h > 0 ? 'His typing has caught up with his handwriting. From now on he can write his paragraph drafts straight on the keyboard.' : 'He keeps drafting by hand and typing the final copy. Typing practice closes the gap; the next check is in about a month.' }),
        el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', id: 'cwBack', text: 'Done', onclick: leave })))]);
  }

  H.views.register('write', {
    render: function (r) { root = r; },
    show: function (arg) {
      stopTimers(); W = null; arg = arg || {};
      if (arg.mode === 'speed') return startSpeed(arg);
      if (arg.mode === 'mark') return startMark(arg);
      startSet(arg);
    },
    refresh: function () { /* never rebuild while he reads or types */ },
    hide: function () { flushDraft(); stopTimers(); }
  });

  // ---------- Reading tab card ----------
  var STEP_AT = { read: 0, gist: 1, qs: 2, compare: 3, write: 4 };
  function secText(s) { s = Math.round(s || 0); return s < 90 ? s + ' second' + (s === 1 ? '' : 's') : H.fmt.mins(s); }
  function clock(iso) { try { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } }
  // Parent and tutor only: where he is in the set he has open, how long the passage was open, and a button that
  // sends him back to the passage. He has no way back himself once the passage closes.
  function nowBox(id, w) {
    var st = w.step || 'read', i = STEP_AT[st] == null ? 0 : STEP_AT[st], rd = w.read || {}, log = w.reopens || [];
    var box = el('div', { class: 'task cw-now', id: 'cwNow' });
    box.append(el('span', { class: 'label', text: 'Now on step ' + (i + 1) + ' of 5: ' + STEPS[i] }));
    if (rd.first) box.append(el('p', { class: 'small', id: 'cwReadTime', text: 'First read: ' + secText(rd.first.sec) + (rd.first.quick ? ', too fast to have read it all' : '') + '. All reads together: ' + secText(rd.sec) + '.' }));
    else if (rd.sec != null) box.append(el('p', { class: 'small', id: 'cwReadTime', text: 'Time on the passage: ' + secText(rd.sec) + (rd.quick ? ', too fast to have read it all' : '') + '.' }));
    if (log.length) { var last = log[log.length - 1]; box.append(el('p', { class: 'small muted', id: 'cwBackLog', text: 'Sent back to the passage ' + (log.length === 1 ? 'once' : log.length + ' times') + '. Last: ' + (last.by || 'Parent') + ', ' + H.fmt.date(dayOf(last.at)) + ' at ' + clock(last.at) + '.' })); }
    if (st === 'read' && w.resume) box.append(el('p', { class: 'small muted', text: 'He is rereading the passage now. Then he goes on from where he stopped.' }));
    if (BACKABLE[st]) {
      var b = el('button', { class: 'btn ghost', type: 'button', id: 'cwSendBack', text: 'Send him back to the passage' });
      b.addEventListener('click', function () {
        if (!b.classList.contains('confirm')) {
          b.classList.add('confirm'); b.textContent = 'Tap again to send him back';
          setTimeout(function () { if (b.isConnected) { b.classList.remove('confirm'); b.textContent = 'Send him back to the passage'; } }, 4000);
          return;
        }
        var cur = work(id) || w, who = me(), from = cur.step || st;
        if (!BACKABLE[from]) { H.toast('He has moved on to a step where the passage is open, so there is nothing to send back.'); return; }
        var r = { n: ((cur.reopen || {}).n || 0) + 1, at: nowISO(), by: who.by, role: who.role, from: from };
        H.store.patch('reading/comp-' + id, { step: 'read', resume: from, reopen: r, reopens: (cur.reopens || []).concat([r]), updatedAt: nowISO() })
          .then(function () { H.toast('Sent back. His screen opens the passage within about 15 seconds.'); });
      });
      box.append(el('p', { class: 'small muted', text: 'He cannot go back to the passage himself once it closes. Answers and the main idea he already gave stay as they are.' }), b);
    }
    return box;
  }
  function avg(list) { return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null; }
  function card(box) {
    if (!box) return;
    var q = queue(), fix = pendingFix(), all = works().filter(function (w) { return w.finishedAt; }), big = adult();
    var kids = [el('div', { class: 'row rd-split' }, el('h2', { text: 'Read and write' }), el('span', { class: 'small muted', text: 'Tuesday and Thursday' }))];
    var nx = el('div', { class: 'task', id: 'cwNextSet' });
    if (q) {
      var started = !!(q.work && q.work.startedAt);
      nx.append(el('span', { class: 'label', text: q.meta.title }), el('span', { class: 'when', text: 'Set ' + (q.index + 1) + ' of ' + q.total + (fix ? ' · starts with a rewrite of the last paragraph' : '') }),
        el('p', { text: 'Read a harder passage, tell the main idea from memory, answer questions, then write a paragraph on the pad. Each pad locks when he hands it in.' }),
        el('button', { class: 'btn', type: 'button', id: 'cwStart', text: started ? 'Continue' : 'Start', onclick: function () { H.go('write', { set: q.meta.id, from: 'reading' }); } }));
    } else if (fix) {
      nx.append(el('span', { class: 'label', text: 'Fix the last paragraph' }), el('p', { text: 'The feedback is in. The next set arrives with the next build.' }),
        el('button', { class: 'btn', type: 'button', id: 'cwStart', text: 'Start', onclick: function () { H.go('write', { fixOnly: true, from: 'reading' }); } }));
    } else nx.append(el('span', { class: 'label', text: sets().length ? 'All sets done' : 'No set loaded yet' }), el('p', { text: 'More arrive with the next build.' }));
    kids.push(nx);
    if (big && q && q.work && q.work.startedAt && !q.work.finishedAt) kids.push(nowBox(q.meta.id, q.work));
    if (all.length) {
      // comprehension by kind of question, last 6 sets
      var recent = all.slice(-6), by = {}, memR = 0, memT = 0;
      recent.forEach(function (w) {
        Object.keys((w.qsum || {}).byType || {}).forEach(function (t) { by[t] = by[t] || [0, 0]; by[t][0] += w.qsum.byType[t][0]; by[t][1] += w.qsum.byType[t][1]; });
        Object.keys(w.q || {}).forEach(function (k) { var s = w.q[k]; if (s.v1 != null && !s.looked) { memT++; if (s.first) memR++; } });
      });
      var tb = el('table', { id: 'cwTypes' }, el('thead', {}, el('tr', {}, el('th', { text: 'Kind of question' }), el('th', { class: 'n', text: 'Right the first time' }))));
      var body = el('tbody');
      Object.keys(by).sort(function (a, b) { return (by[a][0] / by[a][1]) - (by[b][0] / by[b][1]); }).forEach(function (t) {
        body.append(el('tr', {}, el('td', { text: QT[t] || t }), el('td', { class: 'n', text: by[t][0] + ' of ' + by[t][1] })));
      });
      tb.append(body);
      kids.push(el('p', { class: 'small rd-strong', text: 'Understanding, last ' + recent.length + ' set' + (recent.length > 1 ? 's' : '') + ' (weakest first)' }), el('div', { class: 'tablewrap' }, tb));
      if (memT) kids.push(el('p', { class: 'small muted', text: 'Answered from memory: ' + memR + ' of ' + memT + ' right the first time.' }));
      // writing marks
      var marked = all.map(function (w) { return { w: w, m: marksOf(w) }; }).filter(function (x) { return x.m; }).slice(-5);
      if (marked.length) {
        var mt = el('table', { id: 'cwMarksT' }), mh = el('tr', {}, el('th', { text: 'Paragraph' }));
        ROWS.forEach(function (r) { mh.append(el('th', { class: 'n', text: r.name })); });
        mt.append(el('thead', {}, mh));
        var mb = el('tbody');
        marked.forEach(function (x) {
          var tr = el('tr', {}, el('td', { text: (x.w.title || '') + (x.m.src === 'claude' ? ' (Claude\'s draft)' : '') }));
          ROWS.forEach(function (r) { tr.append(el('td', { class: 'n', text: x.m.scores[r.k] != null ? String(x.m.scores[r.k]) : '' })); });
          mb.append(tr);
        });
        mt.append(mb);
        kids.push(el('p', { class: 'small rd-strong', text: 'Writing marks (1 to 4)' }), el('div', { class: 'tablewrap' }, mt));
        var ok3 = marked.slice(-3).filter(function (x) { return ROWS.every(function (r) { return (x.m.scores[r.k] || 0) >= 3; }); }).length;
        kids.push(el('p', { class: 'small muted', text: ok3 >= 3 ? 'Three solid paragraphs in a row (every row 3 or 4): ready for the next writing step.' : 'Next writing step after three solid paragraphs in a row (every row 3 or 4). Solid so far in the last three: ' + ok3 + '.' }));
      }
      if (big) {
        var need = all.filter(function (w) { return !(w.marks && w.marks.adult); }).slice(-6).reverse();
        if (need.length) {
          var list = el('div', { class: 'tasks' });
          need.forEach(function (w) {
            list.append(el('div', { class: 'task' }, el('span', { class: 'label', text: w.title || w.setId }), el('span', { class: 'when', text: (w.marks && w.marks.claude ? 'Claude\'s draft marks are in' : 'Waiting for marks') + ' · ' + H.fmt.date(dayOf(w.finishedAt)) }),
              el('button', { class: 'btn ghost', type: 'button', 'data-mark': w.setId, text: 'Read and mark', onclick: function () { H.go('write', { mode: 'mark', set: w.setId, from: 'reading' }); } })));
          });
          kids.push(el('p', { class: 'small rd-strong', text: 'Paragraphs to mark (about 2 minutes each)' }), list);
        }
      }
    }
    var sp = speedNow();
    if (sp.hand || sp.typed) kids.push(el('p', { class: 'small muted', id: 'cwSpeed', text: 'Last speed check: typing ' + (sp.typed ? sp.typed.wpm : '?') + ', by hand ' + (sp.hand ? sp.hand.wpm : '?') + ' words a minute. ' + (sp.keyboard ? 'He drafts on the keyboard now.' : 'He drafts by hand until typing catches up.') }));
    else kids.push(el('p', { class: 'small muted', id: 'cwSpeed' }, 'No speed check yet. ', el('button', { class: 'linkbtn', type: 'button', id: 'cwSpeedGo', text: 'Run one now', onclick: function () { H.go('write', { mode: 'speed', from: 'reading' }); } }), ' (about 5 minutes).'));
    box.replaceChildren.apply(box, kids);
  }

  H.write = { card: card, queue: queue, pendingFix: pendingFix, speed: speedNow, ROWS: ROWS, QT: QT };
})();

