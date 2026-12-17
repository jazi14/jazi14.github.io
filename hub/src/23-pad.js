
/* Scratch pad beside each question.
   His working is kept on this device (localStorage, key nlh.pad.<lessonId>.<qid>) and, when he is signed in as the
   student, also saved to the database as scratch/<lessonId>.<qid> so the tutor and the parent can see it in the answer book.
   The tutor writes on a separate layer, scratchtutor/<lessonId>.<qid>, drawn over his work in its own color. The tutor
   layer never changes or erases his strokes, and he can hide it. Database rules: only the student writes scratch,
   only the tutor writes scratchtutor. Strokes use a 1000-unit-wide space so a drawing scales with the pad. Never graded. */
(function () {
  'use strict';
  var LINE = 56, MARGIN = 80, PRE = 'nlh.pad.', KEEP = 150, BUDGET = 1500000, U = 1000, ERASE_R = 16, SYNC_MS = 1500, MAXWAIT = 4000, LIVE_MS = 3000, MAXB = 300000, CACHE_MAX = 8, LINK_MS = 400, LINK_POLL = 15000, LINK_FRESH = 45000, LINK_PING = 20000, LINK_MAX = 200000, HERE_FRESH = 50000, HERE_WRITE = 6000, HERE_MOVED = 8000, HERE_KEEP = 1800000, HERE_POLL = 15000, HERE_GRACE = 5000, PEN_MS = 8000, ZMIN = 0.5, ZMAX = 4, PINCH_GAP = 350;
  // iPad Safari treats a Pencil or palm resting on the pad as a long-press and starts selecting the page's text, which then
  // spreads over the whole page as he writes (Taimoor, 30 Nov 2026). While a stroke is going, and for 1.5 s after the
  // Pencil was last seen, no selection may start outside a text box, and any selection already made is cleared.
  var PENAT = 0;
  function penBusy(on) {
    var r = document.documentElement;
    if (!on) { r.classList.remove('spad-drawing'); return; }
    r.classList.add('spad-drawing');
    try { var sel = window.getSelection(); if (sel && sel.rangeCount && !sel.isCollapsed) sel.removeAllRanges(); } catch (x) { /* ignore */ }
  }
  function inTextBox(t) { var el = t && (t.nodeType === 1 ? t : t.parentElement); return !!(el && el.closest && el.closest('textarea,input,[contenteditable="true"]')); }
  document.addEventListener('selectstart', function (e) {
    if (inTextBox(e.target)) return;
    var t = e.target, el = t && (t.nodeType === 1 ? t : t.parentElement);
    // any page where he can write on a pad: his palm rests on the page around the pad too (30 Nov 2026, the Learning today badge)
    if (document.documentElement.classList.contains('spad-drawing') || Date.now() - PENAT < 1500 || (el && el.closest && el.closest('.spad')) || document.querySelector('.spad:not(.spad-view)')) e.preventDefault();
  });
  var cache = {}, tutorPad = null, tutorShut = null, tutorPath = null;
  // Where the pad goes. Side by side only on a wide screen with a mouse; on a tablet or phone it sits under the question.
  var root = document.documentElement;
  var mqWide = window.matchMedia ? window.matchMedia('(min-width: 960px) and (hover: hover) and (pointer: fine)') : null;
  var mqTouch = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
  function setMode() {
    var force = !!window.HUB_PAD_STACK;
    root.classList.toggle('spad-stack', force || !(mqWide && mqWide.matches));
    root.classList.toggle('spad-touch', force || !!(mqTouch && mqTouch.matches));
  }
  function stacked() { return root.classList.contains('spad-stack'); }
  // A parent or tutor on a phone (the short side 600 px or less): the pad docks to the bottom of the screen.
  var DOCK_KEY = 'hub.padDock';
  function dockSize() { var v = null; try { v = localStorage.getItem(DOCK_KEY); } catch (e) { /* private mode */ } return v === 'hide' || v === 'tall' ? v : 'half'; }
  function docked() { return root.classList.contains('spad-dock'); }
  function paintDock() {
    var sz = root.getAttribute('data-dock') || 'half';
    [].forEach.call(document.querySelectorAll('.spad-dockseg'), function (g) {
      var has = !!g.querySelector('[data-size="' + sz + '"]');
      [].forEach.call(g.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.size === (has ? sz : 'half'))); });
    });
  }
  // A phone, not a window: a touch screen whose short side is 600 px or less (an iPad in Split View is still an iPad),
  // held upright (on its side there is no room for a dock under the lesson's top bar). Upright is read from the page's
  // width, which the on-screen keyboard, pinch zoom and a page wider than the screen never change.
  function dockCheck() {
    var r = role(), sc = window.screen || {}, side = Math.min(sc.width || 9999, sc.height || 9999);
    var on = (r === 'tutor' || r === 'parent') && !!db() && side <= 600 && !!(mqTouch && mqTouch.matches) && (root.clientWidth || window.innerWidth || 9999) <= side + 1;
    root.classList.toggle('spad-dock', on);
    if (on && !root.getAttribute('data-dock')) root.setAttribute('data-dock', dockSize());
    // the answer book's pad: docked and the book usable on a phone upright; full screen and the page locked otherwise
    var book = tutorPad && tutorPad.el && tutorPad.el.isConnected;
    if (book && on && root.classList.contains('spad-lock')) { root.classList.remove('spad-lock'); root.classList.add('spad-booking'); }
    if (!on && root.classList.contains('spad-booking')) { root.classList.remove('spad-booking'); if (book) root.classList.add('spad-lock'); }
    paintDock();
    return on;
  }
  // the top of the dock in Tall stays below the lesson's top bar
  function dockTop() { var pt = [].filter.call(document.querySelectorAll('.ptop'), function (e) { return !!e.offsetParent; })[0], b = (pt ? pt.getBoundingClientRect().bottom : 0) - (window.HubViewport ? HubViewport.offset() : 0); root.style.setProperty('--dock-top', Math.max(0, Math.round(b)) + 'px'); }
  // the button she tapped last (Safari does not focus a tapped button), so her pad can keep that question in view
  var lastTap = null;
  document.addEventListener('click', function (e) { var b = e.target && e.target.closest ? e.target.closest('button') : null; if (b) lastTap = { el: b, at: Date.now() }; }, true);
  function setDock(sz) {
    try { localStorage.setItem(DOCK_KEY, sz); } catch (e) { /* private mode */ }
    root.setAttribute('data-dock', sz); dockTop(); paintDock(); sizeAll();
    if (tutorPad && tutorPad.size) tutorPad.size();
  }
  setMode();
  [mqWide, mqTouch].forEach(function (m) { if (m && m.addEventListener) m.addEventListener('change', function () { setMode(); sizeAll(); }); });
  var ICON = {
    pad: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    red: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
    eraser: '<path d="M8 20h12"/><path d="M4 15l9-9 6 6-7 7H8z"/><path d="M9 10l6 6"/>',
    type: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    clear: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
    big: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    done: '<path d="M5 12l5 5 9-10"/>',
    tutor: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/><circle cx="19" cy="19" r="2.5" fill="currentColor" stroke="none"/>'
  };
  function svg(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + '</svg>'; }
  function btn(name, label, extra) {
    var b = document.createElement('button'); b.type = 'button'; b.className = extra || ''; b.setAttribute('aria-label', label); b.title = label;
    b.innerHTML = svg(name) + '<span class="lbl">' + label + '</span>'; return b;
  }
  function div(cls, text) { var d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; return d; }
  function lsGet(k) { try { var v = localStorage.getItem(PRE + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsDel(k) { try { localStorage.removeItem(PRE + k); } catch (e) { /* ignore */ } }
  /* Pads kept on this device are a copy: when he is signed in, the database has them too. Keep at most KEEP pads and
     about BUDGET characters, so the pads never crowd out the hub's own saved lesson attempts in the same storage.
     The oldest pads go first; pads not yet sent to the database go last; the pad being written is never dropped. */
  function prune(keepKey, room, extra) {
    try {
      var rows = [], total = 0;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!k || k.indexOf(PRE) !== 0 || k === keepKey) continue;
        var raw = localStorage.getItem(k) || '', at = 0, pend = 0;
        try { var j = JSON.parse(raw); at = j.at || 0; pend = j.pend ? 1 : 0; } catch (e) { /* ignore */ }
        rows.push([k, at, raw.length, pend]); total += raw.length;
      }
      rows.sort(function (a, b) { return (a[3] - b[3]) || (a[1] - b[1]); });
      var max = KEEP - room, lim = BUDGET - extra;
      for (var n = 0; n < rows.length && (rows.length - n > max || total > lim); n++) { localStorage.removeItem(rows[n][0]); total -= rows[n][2]; }
    } catch (e) { /* ignore */ }
  }
  function lsSet(k, v) {
    var s = JSON.stringify(v), full = PRE + k;
    try { if (localStorage.getItem(full) == null) prune(full, 1, s.length); } catch (e) { /* ignore */ }
    try { localStorage.setItem(full, s); return true; } catch (e) {
      prune(full, 40, s.length + 200000); try { localStorage.setItem(full, s); return true; } catch (e2) { return false; }
    }
  }

  // ---------- database (only when signed in; the local version of the hub keeps everything on the device) ----------
  // What the last Clear removed, kept on this device for a week so it can be brought back
  var CLR = 'nlh.padclr.', CLR_MS = 7 * 864e5;
  function clrGet(k) { try { var v = JSON.parse(localStorage.getItem(CLR + k) || 'null'); if (v && Date.now() - (v.at || 0) > CLR_MS) { localStorage.removeItem(CLR + k); v = null; } return v; } catch (e) { return null; } }
  function clrSet(k, v) { try { if (v) localStorage.setItem(CLR + k, JSON.stringify(v)); else localStorage.removeItem(CLR + k); } catch (e) { /* full: no copy */ } }
  function role() { return (window.HUB_ME || {}).role || ''; }
  function db() { var s = window.Hub && window.Hub.store; return s && s._db ? s._db : null; }
  function copy(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function rGet(path) {
    var d = db(); if (!d) return Promise.resolve(null);
    return d.doc(path).get().then(function (s) { return s.exists ? copy(s.data()) : null; }, function () { return undefined; });   // undefined: could not read
  }
  function rSet(path, body) {
    var d = db(); if (!d) return Promise.resolve('local');
    if (JSON.stringify(body).length > MAXB) return Promise.resolve('big');
    return d.doc(path).set(body).then(function () { return 'ok'; }, function () { return 'fail'; });
  }
  function rList(col, lessonId, strict) {
    var d = db(); if (!d) return Promise.resolve({});
    return d.collection(col).where('lessonId', '==', lessonId).get().then(function (snap) {
      var out = {}; snap.docs.forEach(function (x) { var v = x.data(); if (v && v.qid) out[v.qid] = copy(v); }); return out;
    }, function () { return strict ? null : {}; });   // strict: a failed read is null, never an empty lesson
  }
  function link(topic, onMsg) { var d = db(); return d && d.live && role() ? d.live(topic, onMsg) : null; }
  function msOf(v) { return v ? (v.atMs || Date.parse(v.at) || 0) : 0; }
  function has(v) { return !!(v && ((v.s && v.s.length) || (v.t && String(v.t).trim()))); }
  function sig(st) { return JSON.stringify([st.c || '', +st.w || 0, st.p || []]); }   // the database reorders keys, so never compare raw JSON
  function maxX(list) { var m = 0; list.forEach(function (st) { for (var i = 0; i < (st.p || []).length; i += 2) if (st.p[i] > m) m = st.p[i]; }); return m; }
  function maxY(list) { var m = 0; list.forEach(function (st) { for (var i = 1; i < (st.p || []).length; i += 2) if (st.p[i] > m) m = st.p[i]; }); return m; }

  function colors(node) {
    var cs = getComputedStyle(node), g = function (n, d) { return cs.getPropertyValue(n).trim() || d; };
    return { ink: g('--ink', '#13212B'), red: g('--bad', '#c0392b'), tutor: g('--spad-tutor', '#7b3fe4') };
  }
  function strokePath(ctx, s, k) {
    var p = s.p;
    if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0] * k, p[1] * k, s.w * k / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(p[0] * k, p[1] * k);
    for (var i = 2; i < p.length - 2; i += 2) { var mx = (p[i] + p[i + 2]) / 2, my = (p[i + 1] + p[i + 3]) / 2; ctx.quadraticCurveTo(p[i] * k, p[i + 1] * k, mx * k, my * k); }
    ctx.lineTo(p[p.length - 2] * k, p[p.length - 1] * k); ctx.stroke();
  }

  /* One pad. o.mode: 'student' (his own pad, also saved to the database when signed in), 'local' (this device only) or
     'tutor' (the tutor's layer over his work; his strokes and typed text show underneath and cannot be changed).
     o.inline: a tutor pad that sits beside the question on the lesson page (not full screen) and reads both layers itself.
     o.view: a parent's view of his pad and the tutor's notes, live, with nothing to write. */
  function makePad(key, o) {
    var inline = !!o.inline, view = !!o.view, locked = false, lined = o.paper === 'lined';
    var tutorMode = o.mode === 'tutor', sync = o.mode === 'student' && !!db(), path = o.lessonId && o.qid ? o.lessonId + '.' + o.qid : null;
    var seeMsg = lined ? 'Saved. Your tutor and parent see it once you hand it in.' : 'Your tutor and parent can see this.';
    var saved = tutorMode ? (o.mine || {}) : (lsGet(key) || {});
    var S = { tool: 'pen', strokes: saved.s || [], undo: [], penAt: 0, curType: '', cur: null, erasing: null, scale: 1, ox: 0, timer: null,
      under: tutorMode ? ((o.his && o.his.s) || []) : [], over: [], overText: '', showOver: true, dirty: false, rtimer: null, touched: false,
      inflight: null, last: null, dueAt: 0, baseMs: 0, baseSig: {}, baseT: '', clearAt: 0, oy: 0, sx: 0, sy: 0, sw: 0, sh: 0, vw: 0, vh: 0, z: 1, k: 1, touches: {}, pinch: null, pan: null, rf: 0 };
    // The copy on the server that this pad last read or wrote. Used to merge in work saved from another device
    // instead of writing over it. After a reload only its time is known, so a merge then keeps strokes from both.
    function setBase(v) { S.baseMs = msOf(v); S.baseSig = {}; S.baseT = (v && v.t) || ''; ((v && v.s) || []).forEach(function (st) { S.baseSig[sig(st)] = 1; }); }
    if (tutorMode) setBase(o.mine); else S.baseMs = saved.bms || 0;
    var el = div('spad' + (tutorMode ? ' spad-tutormode' + (inline ? ' spad-inline' : ' full') : '') + (view ? ' spad-view' : '') + (lined ? ' spad-lined' : '')); el.dataset.tool = 'pen';
    var bar = div('spad-bar');
    var title = div('spad-title'); title.innerHTML = svg(tutorMode && !view ? 'tutor' : 'pad') + '<span>' + (view ? 'His scratch pad' : inline ? 'His pad. Write on it in purple' : tutorMode ? 'Your notes on his work' : lined ? 'Writing pad' : 'Scratch pad') + '</span>';
    var tools = div('spad-tools'); tools.setAttribute('role', 'group'); tools.setAttribute('aria-label', 'Tools');
    var bPen = btn(tutorMode ? 'tutor' : 'pen', 'Pen', tutorMode ? 'tpen' : ''), bRed = btn('red', 'Red', 'red'), bEr = btn('eraser', 'Eraser'), bType = btn('type', 'Type');
    if (view) { /* nothing to write */ } else if (tutorMode) tools.append(bPen, bEr); else tools.append(bPen, bRed, bEr, bType);
    var acts = div('spad-acts');
    var bUndo = btn('undo', 'Undo'), bClear = btn('clear', tutorMode ? 'Clear mine' : 'Clear'), bBig = btn('big', 'Bigger', 'spad-big'), bDone = btn('done', 'Done', 'spad-done');
    var bTut = btn('tutor', 'Tutor', 'spad-tut'); bTut.hidden = true; bTut.title = 'Show or hide your tutor’s notes';
    if (view) acts.append(bBig, bDone); else if (inline) acts.append(bUndo, bClear, bBig, bDone); else if (tutorMode) acts.append(bUndo, bClear, bDone); else acts.append(bTut, bUndo, bClear, bBig, bDone);
    bar.append(title, tools, acts);
    // on a phone: the pad's name and Hide, Half, Tall (the answer book's pad: Half and Tall, it closes with Done)
    var dockbar = null, dname = null;
    if (tutorMode) {
      dockbar = div('spad-dockbar'); dname = document.createElement('span'); dname.className = 'spad-dockname';
      dname.textContent = view ? 'His pad, live' : inline ? 'His pad: you write in purple' : 'Your notes on his work';
      var seg = div('spad-dockseg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Pad size');
      (inline ? [['hide', 'Hide'], ['half', 'Half'], ['tall', 'Tall']] : [['half', 'Half'], ['tall', 'Tall']]).forEach(function (x) {
        var b = document.createElement('button'); b.type = 'button'; b.dataset.size = x[0]; b.textContent = x[1];
        b.title = x[0] === 'hide' ? 'Hide the pad' : x[0] === 'half' ? 'Pad on half the screen' : 'Pad on most of the screen';
        var cur = root.getAttribute('data-dock') || dockSize(); if (!inline && cur === 'hide') cur = 'half';
        b.setAttribute('aria-pressed', String(x[0] === cur));
        b.addEventListener('click', function () { setDock(x[0]); });
        seg.append(b);
      });
      if (inline && !view) { dockbar.append(dname); bar.append(seg); } else dockbar.append(dname, seg);   // on a phone it sits in the one toolbar (17 Dec 2026)
    }
    var q = div('spad-question');
    var tnote = div('spad-tnote'); tnote.hidden = true;
    var surf = div('spad-surf');
    var cv = document.createElement('canvas'); cv.setAttribute('aria-label', view ? 'His scratch pad, shown live as he writes.' : tutorMode ? 'His scratch pad. Your marks go on top in your own color and never change his.' : 'Scratch pad. Draw with a finger, a stylus or the mouse.');
    var ta = document.createElement('textarea'); ta.className = 'spad-text'; ta.setAttribute('aria-label', 'Typed notes on the scratch pad');
    ta.placeholder = ''; ta.spellcheck = false; ta.setAttribute('autocomplete', 'off'); ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off');
    surf.append(cv);
    // Scroll bars: the page is bigger than the pad and grows as he writes near its edges
    var vbar = div('spad-vbar'), vthumb = div('spad-thumb'), hbar = div('spad-hbar'), hthumb = div('spad-thumb');
    [[vbar, 'vertical', 'Scroll the pad up and down'], [hbar, 'horizontal', 'Scroll the pad left and right']].forEach(function (x) {
      x[0].setAttribute('role', 'scrollbar'); x[0].setAttribute('aria-orientation', x[1]); x[0].setAttribute('aria-label', x[2]); x[0].title = x[2];
    });
    vthumb.setAttribute('aria-label', 'Drag to scroll up and down'); hthumb.setAttribute('aria-label', 'Drag to scroll left and right');
    vbar.append(vthumb); hbar.append(hthumb); surf.append(vbar, hbar);
    // Shows the zoom when it is not 100%; a tap puts it back to 100%
    var zchip = document.createElement('button'); zchip.type = 'button'; zchip.className = 'spad-zoom'; zchip.hidden = true;
    zchip.title = 'Back to normal size'; surf.append(zchip);
    var tnoteIn = null;
    if (tutorMode) {
      var underEl = div('spad-under', (o.his && o.his.t) || ''); surf.append(underEl);
      tnoteIn = document.createElement('textarea'); tnoteIn.className = 'spad-tnote-in'; tnoteIn.rows = 2;
      tnoteIn.placeholder = 'Typed note for him (optional)'; tnoteIn.setAttribute('aria-label', 'Typed note for him'); tnoteIn.value = saved.t || '';
    } else { ta.value = saved.t || ''; surf.append(ta); }
    var foot = div('spad-foot'), footL = document.createElement('span'), footR = document.createElement('span');
    footL.textContent = view ? 'His working, live. Purple is the tutor’s.' : tutorMode ? 'He sees your notes on his pad as you write.' : lined ? (o.answer ? 'Your pad is your answer. It locks when you hand it in.' : 'For your working. It locks when this question is done.') : 'For your working. Not graded.';
    footR.textContent = tutorMode ? (o.mine && has(o.mine) ? 'Saved' : '') : sync ? seeMsg : 'Saved on this device';
    var clrKey = (tutorMode ? 't.' : '') + key;
    var bBack = document.createElement('button'); bBack.type = 'button'; bBack.className = 'spad-back'; bBack.hidden = true;
    bBack.textContent = 'Bring back what you cleared';
    foot.append(footL, bBack, footR);
    // For the tutor and parent: a button that goes to his newest writing when it is out of view
    var bJump = document.createElement('button'); bJump.type = 'button'; bJump.className = 'spad-jump'; bJump.hidden = true;
    bJump.textContent = 'Go to his latest'; if (tutorMode) surf.append(bJump);
    if (view) el.append(bar, q, tnote, surf, foot); else if (tutorMode) el.append(bar, q, surf, tnoteIn, foot); else el.append(bar, q, tnote, surf, foot);
    if (dockbar) el.insertBefore(dockbar, el.firstChild);
    // Note (17 Dec 2026): on a phone her typed note opens over the pad only when she asks for it; a dot shows one is there
    var bNote = null;
    function noteDot() { if (bNote) bNote.classList.toggle('has', !!(tnoteIn && String(tnoteIn.value || '').trim()) && !el.classList.contains('noteopen')); }
    if (tutorMode && inline && !view && tnoteIn) {
      bNote = document.createElement('button'); bNote.type = 'button'; bNote.className = 'spad-note'; bNote.textContent = 'Note';
      bNote.title = 'Typed note for him'; bNote.setAttribute('aria-expanded', 'false');
      bNote.addEventListener('click', function () {
        var open = !el.classList.contains('noteopen');
        if (open && root.getAttribute('data-dock') === 'hide') setDock('half');   // a note needs room (review 25)
        el.classList.toggle('noteopen', open); bNote.textContent = open ? 'Done' : 'Note'; bNote.setAttribute('aria-expanded', String(open));
        if (open) { try { tnoteIn.focus(); } catch (e) { /* the box is still open */ } } else { try { tnoteIn.blur(); } catch (e) { /* closed */ } }
        noteDot();
      });
      acts.append(bNote);
      tnoteIn.addEventListener('input', noteDot);
      noteDot();
      // her footer shows on a phone only when it has something to say: a save that failed, or Bring back (review 25)
      var footSync = function () { var t = String(footR.textContent || '').trim(); foot.classList.toggle('warn', !bBack.hidden || (t !== '' && t !== 'Saving' && t !== 'Saved')); };
      if (window.MutationObserver) new MutationObserver(footSync).observe(foot, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
      footSync();
    }
    var ctx = cv.getContext('2d');
    // Finished strokes are drawn once into a second canvas; while he writes, only the stroke in progress is drawn on
    // top of it, once per screen frame, so a full pad stays quick.
    var base = document.createElement('canvas'), bctx = base.getContext('2d'), col = null, raf = 0;
    /* 18 Dec 2026: while the pad only moves (a pan, the scroll bars, Go to his latest), each frame copies the visible
       part of one picture of every finished stroke, drawn once at this size, instead of drawing every stroke again.
       Anything else (a stroke, erasing, undo, a live update, zoom, colours) draws the old way, and the picture is made
       again on the next move. Pictures over PAGE_PX pixels (zoomed far in) keep the old way. */
    var page = document.createElement('canvas'), pctx = page.getContext('2d'), PAGE_PX = 6000000, PAGE_SIDE = 8192;
    var pg = null, lastSig = null, lastPos = null, onPage = false, pgDrop = null;
    function dropPage() {                    // 3 s after the last move: free the picture (pads stay alive for every question)
      clearTimeout(pgDrop); pgDrop = null; pg = null; page.width = page.height = 0;
      if (onPage) { onPage = false; redraw(); }
    }
    function sigNow() {
      var dpr = window.devicePixelRatio || 1, ov = S.showOver ? S.over : null;
      return { u: S.under, ul: S.under.length, s: S.strokes, sl: S.strokes.length, o: ov, ol: ov ? ov.length : -1,
               k: S.scale, d: dpr, c: JSON.stringify(col || {}), t: tutorMode };
    }
    function sameSig(a, b) { return !!a && !!b && a.u === b.u && a.ul === b.ul && a.s === b.s && a.sl === b.sl && a.o === b.o && a.ol === b.ol && a.k === b.k && a.d === b.d && a.c === b.c && a.t === b.t; }
    function buildPage(sig) {
      var lists = [S.under, S.strokes, S.showOver ? S.over : []], x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, wmax = 0;
      lists.forEach(function (l) { l.forEach(function (st) { var p = st.p || []; if (p.length < 2) return; wmax = Math.max(wmax, st.w || 0);
        for (var i = 0; i + 1 < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1]; } }); });
      var dpr = sig.d, k = S.scale * dpr;
      if (x1 < x0) { pg = { sig: sig, empty: true }; return true; }
      var pad = wmax + 2, X0 = Math.floor((x0 - pad) * k), Y0 = Math.floor((y0 - pad) * k), W = Math.ceil((x1 + pad) * k) - X0, H = Math.ceil((y1 + pad) * k) - Y0;
      if (W < 1 || H < 1 || W > PAGE_SIDE || H > PAGE_SIDE || W * H > PAGE_PX) { pg = null; return false; }
      if (page.width !== W || page.height !== H) { page.width = W; page.height = H; }
      pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.clearRect(0, 0, W, H); pctx.setTransform(dpr, 0, 0, dpr, -X0, -Y0);
      S.under.forEach(function (st) { drawStroke(pctx, st, st.c === 'red' ? 'red' : 'ink'); });
      S.strokes.forEach(function (st) { drawStroke(pctx, st, tutorMode ? 'tutor' : st.c === 'red' ? 'red' : 'ink'); });
      if (S.showOver) S.over.forEach(function (st) { drawStroke(pctx, st, 'tutor'); });
      pg = { sig: sig, X0: X0, Y0: Y0 };
      return true;
    }

    function drawStroke(c2, s, c) {
      if (!s.p || s.p.length < 2) return;
      c2.strokeStyle = col[c || s.c] || col.ink; c2.fillStyle = c2.strokeStyle; c2.lineWidth = s.w * S.scale; c2.lineCap = 'round'; c2.lineJoin = 'round';
      strokePath(c2, s, S.scale);
    }
    function setT(c2) { var dpr = window.devicePixelRatio || 1; c2.setTransform(dpr, 0, 0, dpr, S.ox * dpr, S.oy * dpr); }
    function compose() {
      raf = 0; if (!cv.width) return;
      if (onPage && !(pg && sameSig(pg.sig, sigNow()))) { onPage = false; redraw(); return; }   // changed since: the old way
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      if (onPage) { var dpr = window.devicePixelRatio || 1; if (!pg.empty) ctx.drawImage(page, Math.round(pg.X0 + S.ox * dpr), Math.round(pg.Y0 + S.oy * dpr)); }
      else ctx.drawImage(base, 0, 0);
      if (S.cur) { setT(ctx); drawStroke(ctx, S.cur, tutorMode ? 'tutor' : null); }
    }
    function redraw(moved) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!cv.width) return;
      col = colors(el);
      var sig = sigNow();
      if (moved === true) {                    // only the view moved: copy the picture (made on the second such frame)
        var went = !!lastPos && (lastPos[0] !== S.sx || lastPos[1] !== S.sy);   // a real move, not a resize (review 28)
        if ((pg && sameSig(pg.sig, sig)) || (went && sameSig(lastSig, sig) && buildPage(sig))) {
          onPage = true; clearTimeout(pgDrop); pgDrop = setTimeout(dropPage, 3000); compose(); return;
        }
      } else pg = null;
      lastSig = sig; lastPos = [S.sx, S.sy]; onPage = false;
      if (base.width !== cv.width || base.height !== cv.height) { base.width = cv.width; base.height = cv.height; }
      bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, base.width, base.height); setT(bctx);
      S.under.forEach(function (s) { drawStroke(bctx, s, s.c === 'red' ? 'red' : 'ink'); });
      S.strokes.forEach(function (s) { drawStroke(bctx, s, tutorMode ? 'tutor' : s.c === 'red' ? 'red' : 'ink'); });
      if (S.showOver) S.over.forEach(function (s) { drawStroke(bctx, s, 'tutor'); });
      compose();
    }
    function soon() { if (!raf) raf = requestAnimationFrame(compose); }
    /* Strokes are kept in a space 1000 units wide, which fills the pad's width, so writing is never shrunk or grown
       when more is added. The page is wider and taller than the pad: twice its height and half again its width, and
       always past the furthest stroke, so there is room to keep writing. The scroll bars move around it. */
    function fit() {
      var r = surf.getBoundingClientRect(); if (!r.width || !r.height) return;
      var dpr = window.devicePixelRatio || 1, w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      var old = S.scale; S.k = r.width / U; S.vw = r.width; S.vh = r.height;
      pageSize(); if (old && S.scale !== old) { S.sx *= S.scale / old; S.sy *= S.scale / old; }
      scrollTo(S.sx, S.sy);
    }
    /* The page in pad units: half again the pad's width and twice its height at normal size, and always past the
       furthest stroke. Zoom (two fingers on a touch screen, or a trackpad pinch) only changes how big it is drawn on
       this screen; strokes keep the same units, so the tutor and he still see them at the same spot. */
    function pageSize() {
      var all = S.under.concat(S.strokes, S.showOver ? S.over : [], S.cur ? [S.cur] : []);
      S.scale = S.k * S.z;
      S.sw = Math.max(S.vw, Math.max(1.5 * U, maxX(all) + 250) * S.scale);
      S.sh = Math.max(S.vh, Math.max(2 * S.vh / S.k, maxY(all) + 350) * S.scale);
    }
    // Zoom to z, keeping pad point (ux, uy) under screen point (cx, cy) inside the pad
    function zoomTo(z, cx, cy, ux, uy) {
      z = Math.max(ZMIN, Math.min(ZMAX, z)); if (Math.abs(z - 1) < 0.06) z = 1;
      S.z = z; pageSize(); scrollTo(ux * S.scale - cx, uy * S.scale - cy);
      zchip.hidden = z === 1; zchip.textContent = Math.round(z * 100) + '%';
      zchip.setAttribute('aria-label', 'Zoom ' + Math.round(z * 100) + ' percent. Tap for normal size.');
    }
    function zoomAround(z, cx, cy) { zoomTo(z, cx, cy, (cx + S.sx) / S.scale, (cy + S.sy) / S.scale); }
    zchip.addEventListener('click', function (e) { e.stopPropagation(); zoomAround(1, S.vw / 2, S.vh / 2); });
    function scrollTo(x, y) {
      S.sx = Math.max(0, Math.min(x, S.sw - S.vw)); S.sy = Math.max(0, Math.min(y, S.sh - S.vh));
      S.ox = -Math.round(S.sx); S.oy = -Math.round(S.sy);
      if (lined) {   // wide ruled school paper: a line every LINE units and a margin line, in pad units like his strokes
        var L = LINE * S.scale;
        surf.style.backgroundSize = '100% ' + L + 'px, 2px 100%';
        surf.style.backgroundPosition = '0 ' + (S.oy + L - 1) + 'px, ' + Math.round(S.ox + MARGIN * S.scale) + 'px 0';
        if (ta) { ta.style.lineHeight = (LINE * S.k) + 'px'; ta.style.paddingTop = Math.round(LINE * S.k * 0.3) + 'px'; ta.style.paddingLeft = Math.round(MARGIN * S.k + 8) + 'px'; }
      } else { surf.style.backgroundPosition = (S.ox - 1) + 'px ' + (S.oy - 1) + 'px'; var g = (28 * S.z) + 'px'; surf.style.backgroundSize = g + ' ' + g; }
      var tx = 'translate(' + S.ox + 'px,' + S.oy + 'px) scale(' + S.z + ')';
      [tutorMode ? underEl : ta].forEach(function (n) { if (!n) return; n.style.width = (S.sw / S.z) + 'px'; n.style.height = (S.sh / S.z) + 'px'; n.style.transform = tx; });
      bars(); jumpCheck(); if (!S.rf) S.rf = requestAnimationFrame(function () { S.rf = 0; redraw(true); });
    }
    function bars() {
      var tv = vbar.clientHeight, th = hbar.clientWidth;
      var lv = Math.max(40, tv * S.vh / (S.sh || 1)), lh = Math.max(40, th * S.vw / (S.sw || 1));
      vthumb.style.height = lv + 'px'; hthumb.style.width = lh + 'px';
      vbar.setAttribute('aria-valuenow', S.sh > S.vh ? Math.round(100 * S.sy / (S.sh - S.vh)) : 0); hbar.setAttribute('aria-valuenow', S.sw > S.vw ? Math.round(100 * S.sx / (S.sw - S.vw)) : 0);
      vthumb.style.transform = 'translateY(' + Math.round((tv - lv) * (S.sh > S.vh ? S.sy / (S.sh - S.vh) : 0)) + 'px)';
      hthumb.style.transform = 'translateX(' + Math.round((th - lh) * (S.sw > S.vw ? S.sx / (S.sw - S.vw) : 0)) + 'px)';
    }
    // Drag a thumb to scroll; tap the bar beside it to move most of a pad's height or width that way.
    function barDrag(bar, thumb, vert) {
      var start = null;
      bar.addEventListener('pointerdown', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (S.pid != null || S.pinch || (e.pointerType === 'touch' && Date.now() - S.penAt < 1500)) return;   // a palm while writing
        var tr = thumb.getBoundingClientRect(), near = vert ? e.clientY >= tr.top - 14 && e.clientY <= tr.bottom + 14 : e.clientX >= tr.left - 14 && e.clientX <= tr.right + 14;
        if (e.target !== thumb && !near) {
          var before = vert ? e.clientY < tr.top : e.clientX < tr.left, step = (vert ? S.vh : S.vw) * 0.8;
          if (vert) scrollTo(S.sx, S.sy + (before ? -step : step)); else scrollTo(S.sx + (before ? -step : step), S.sy);
          return;
        }
        try { thumb.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
        start = { id: e.pointerId, c: vert ? e.clientY : e.clientX, s: vert ? S.sy : S.sx }; thumb.classList.add('on');
      });
      thumb.addEventListener('pointermove', function (e) {
        if (!start || e.pointerId !== start.id) return;
        var track = vert ? bar.clientHeight - thumb.offsetHeight : bar.clientWidth - thumb.offsetWidth, room = vert ? S.sh - S.vh : S.sw - S.vw;
        var v = start.s + ((vert ? e.clientY : e.clientX) - start.c) * (track > 0 ? room / track : 0);
        if (vert) scrollTo(S.sx, v); else scrollTo(v, S.sy);
      });
      function stop(e) { if (start && e.pointerId === start.id) { start = null; thumb.classList.remove('on'); } }
      thumb.addEventListener('pointerup', stop); thumb.addEventListener('pointercancel', stop);
    }
    barDrag(vbar, vthumb, true); barDrag(hbar, hthumb, false);
    surf.addEventListener('wheel', function (e) {
      if (e.ctrlKey) { e.preventDefault(); var r = surf.getBoundingClientRect(); zoomAround(S.z * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); return; }
      var x0 = S.sx, y0 = S.sy; scrollTo(S.sx + e.deltaX, S.sy + e.deltaY);
      if (S.sx === x0 && S.sy === y0) return;                                // at its end: let the page scroll
      e.preventDefault();
    }, { passive: false });
    surf.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    // Typing near the bottom can make the browser scroll the pad box itself; the pad scrolls its own way instead
    surf.addEventListener('scroll', function () { if (surf.scrollTop || surf.scrollLeft) { surf.scrollTop = 0; surf.scrollLeft = 0; } });
    // E: is his newest stroke on screen? If not, offer to go there.
    function lastBox() {
      var st = S.under[S.under.length - 1]; if (!st || !st.p || st.p.length < 2) return null;
      var b = [1e9, 1e9, -1e9, -1e9];
      for (var i = 0; i + 1 < st.p.length; i += 2) { b[0] = Math.min(b[0], st.p[i]); b[1] = Math.min(b[1], st.p[i + 1]); b[2] = Math.max(b[2], st.p[i]); b[3] = Math.max(b[3], st.p[i + 1]); }
      return b;
    }
    function jumpCheck() {
      if (!tutorMode) return;
      var b = lastBox(), off = false;
      if (b && S.vw) {
        var x0 = b[0] * S.scale - S.sx, y0 = b[1] * S.scale - S.sy, x1 = b[2] * S.scale - S.sx, y1 = b[3] * S.scale - S.sy;
        off = x1 < 0 || y1 < 0 || x0 > S.vw || y0 > S.vh;
      }
      bJump.hidden = !off;
    }
    bJump.addEventListener('click', function (e) {
      e.stopPropagation(); var b = lastBox(); if (!b) return;
      scrollTo((b[0] + b[2]) / 2 * S.scale - S.vw / 2, (b[1] + b[3]) / 2 * S.scale - S.vh / 2);
    });
    function release() { cv.width = cv.height = 0; base.width = base.height = 0; page.width = page.height = 0; pg = null; lastSig = null; lastPos = null; onPage = false; clearTimeout(pgDrop); pgDrop = null; }
    if (window.ResizeObserver) new ResizeObserver(fit).observe(surf); else window.addEventListener('resize', fit);
    // Under the question: make the writing area reach the bottom of the screen. When a tall question (one with a
    // picture) leaves less than that, the pad is as tall as the screen below the lesson's top bar, so one scroll
    // down shows the whole pad.
    function sizeIt() {
      if (tutorMode && !inline) return;
      if (inline && docked() && el.isConnected) dockTop();
      if (!stacked() || el.classList.contains('full') || !el.isConnected || (inline && docked())) { el.style.removeProperty('--spad-h'); return; }
      var top = surf.getBoundingClientRect().top + (window.scrollY || 0);
      var h = Math.round(window.innerHeight - top - foot.offsetHeight - (tnoteIn ? tnoteIn.offsetHeight + 8 : 0) - 16);
      if (h < 380) {
        var pt = document.querySelector('.ptop'), ph = pt ? pt.getBoundingClientRect().height : 0;
        h = Math.round(window.innerHeight - ph - bar.offsetHeight - (tnote.hidden ? 0 : tnote.offsetHeight) - foot.offsetHeight - 24);
      }
      el.style.setProperty('--spad-h', Math.max(300, Math.min(h, 1100)) + 'px');
    }
    var watching = null, wrapEl = null, ro = window.ResizeObserver ? new ResizeObserver(function () { sizeIt(); }) : null;
    function watch(node, wrap) { wrapEl = wrap; if (!ro || node === watching) return; if (watching) ro.unobserve(watching); watching = node; ro.observe(node); }
    function place() { sizeIt(); fit(); }

    function setTool(t) {
      S.tool = t; el.dataset.tool = t;
      [[bPen, 'pen'], [bRed, 'red'], [bEr, 'eraser'], [bType, 'type']].forEach(function (x) { x[0].setAttribute('aria-pressed', x[1] === t ? 'true' : 'false'); });
      if (t === 'type') ta.focus(); else ta.blur();      // focus inside the tap, so the iPad opens its keyboard
    }
    function textNow() { return tutorMode ? tnoteIn.value : ta.value; }
    function refreshButtons() { noteDot(); bUndo.disabled = !S.undo.length; bClear.disabled = !S.strokes.length && !textNow(); }
    function body() {
      var now = Date.now();
      return { lessonId: o.lessonId, qid: o.qid, s: S.strokes, t: textNow(), w: U, at: new Date(now).toISOString(), atMs: now };
    }
    /* Work saved from another device since this pad last read the server: keep his strokes, add the ones written
       there, and drop the ones erased there. Typed text: keep his unless only the other device changed it. */
    function mergeIn(v) {
      var theirs = {}, ours = {}, vs = (v && v.s) || [];
      vs.forEach(function (st) { theirs[sig(st)] = 1; });
      S.strokes.forEach(function (st) { ours[sig(st)] = 1; });
      var out = S.strokes.filter(function (st) { var k = sig(st); return theirs[k] || !S.baseSig[k]; });
      vs.forEach(function (st) { var k = sig(st); if (!ours[k] && !S.baseSig[k]) out.push(st); });
      S.strokes = out; S.undo = [];
      var vt = (v && v.t) || '';
      if (textNow() === S.baseT && vt !== S.baseT) { if (tutorMode) tnoteIn.value = vt; else ta.value = vt; }
      redraw(); refreshButtons();
    }
    function saveLocal() {
      clearTimeout(S.timer); S.timer = null;
      if (tutorMode) return;
      if (!S.strokes.length && !ta.value && !(sync && S.dirty)) { lsDel(key); return; }
      var v = { s: S.strokes, t: ta.value, at: Date.now(), bms: S.baseMs }; if (sync && S.dirty) v.pend = 1;
      lsSet(key, v);
    }
    function push() {
      if (S.inflight) return S.inflight.then(push);
      clearTimeout(S.rtimer); S.rtimer = null; S.dueAt = 0;
      if (!S.dirty || !path || !(sync || tutorMode)) return Promise.resolve(S.last);
      S.dirty = false;
      if (tutorMode) footR.textContent = 'Saving';
      var where = (tutorMode ? 'scratchtutor/' : 'scratch/') + path;
      S.inflight = rGet(where).then(function (v) {
        if (v === undefined) return 'fail';                                   // could not read: never write blind over it
        if (v && msOf(v) > S.baseMs) mergeIn(v);
        var b = body();
        return rSet(where, b).then(function (r) { if (r === 'ok') setBase(b); return r; });
      }).then(function (r) {
        S.inflight = null; S.last = r;
        if (r === 'fail') S.dirty = true;
        if (!tutorMode && !S.timer) saveLocal();                             // record on the device whether it was sent
        footR.textContent = r === 'ok' ? (tutorMode ? 'Saved' : seeMsg)
          : r === 'big' ? (tutorMode ? 'Too much on this pad to save. Clear some marks, then tap Done.' : 'Too much on this pad to send. It stays on this device.')
          : r === 'fail' ? (tutorMode && !inline ? 'Not saved. Check the connection and tap Done again.' : 'Not sent yet. It tries again soon.') : footR.textContent;
        if (r === 'fail') { clearTimeout(S.rtimer); S.rtimer = setTimeout(push, 20000); }
        return r;
      });
      return S.inflight;
    }
    function save() {
      if (locked) return;
      S.touched = true;
      // Sent soon after a pause, and at least every few seconds while writing, so the other person sees it live
      if (sync || tutorMode) {
        S.dirty = true; var now = Date.now(); if (!S.dueAt) S.dueAt = now + MAXWAIT;
        clearTimeout(S.rtimer); S.rtimer = setTimeout(push, Math.max(0, Math.min(SYNC_MS, S.dueAt - now)));
      }
      if (!tutorMode) { clearTimeout(S.timer); S.timer = setTimeout(saveLocal, 300); }
      refreshButtons(); sendLink(true);
    }
    function pt(e) { var r = cv.getBoundingClientRect(); return [Math.max(0, Math.round((e.clientX - r.left - S.ox) / S.scale)), Math.max(0, Math.round((e.clientY - r.top - S.oy) / S.scale))]; }
    function eraseAt(x, y) {
      var hit = false;
      for (var i = S.strokes.length - 1; i >= 0; i--) {
        var p = S.strokes[i].p, r = ERASE_R + S.strokes[i].w / 2;
        for (var j = 0; j < p.length; j += 2) { var dx = p[j] - x, dy = p[j + 1] - y; if (dx * dx + dy * dy <= r * r) { S.erasing.push([i, S.strokes[i]]); S.strokes.splice(i, 1); hit = true; break; } }
      }
      if (hit) redraw();
    }
    // A hand resting on the screen. When the Pencil comes down while a touch is drawing, the touch was the palm:
    // drop it and draw with the Pencil. Touches are ignored while the Pencil was used in the last few seconds.
    function dropTouch() {
      if (S.curType !== 'touch') return;
      if (S.erasing) { S.erasing.slice().reverse().forEach(function (x) { S.strokes.splice(x[0], 0, x[1]); }); S.erasing = null; }
      S.cur = null; S.pid = null; S.curType = ''; redraw();
    }
    /* Two fingers: spread them to zoom in, pinch them to zoom out, move them together to slide the pad. Only two
       fingers that land close together in time start it, never the Pencil, and not while the Pencil is down, so a
       hand resting on the screen does not zoom. A stroke the first finger had just started is dropped. */
    function surfXY(t) { var r = surf.getBoundingClientRect(); return [t.x - r.left, t.y - r.top]; }
    function twoTouches() {
      var ids = Object.keys(S.touches); if (ids.length !== 2) return null;
      var a = S.touches[ids[0]], b = S.touches[ids[1]], pa = surfXY(a), pb = surfXY(b);
      return { a: a, b: b, d: Math.max(1, Math.hypot(pa[0] - pb[0], pa[1] - pb[1])), cx: (pa[0] + pb[0]) / 2, cy: (pa[1] + pb[1]) / 2 };
    }
    function pinchStart() {
      var t = twoTouches(); if (!t) return false;
      if (!view && (Math.abs(t.a.t - t.b.t) > PINCH_GAP || S.curType === 'pen' || Date.now() - S.penAt < 400)) return false;
      S.pan = null;
      if (S.curType === 'touch') { if (S.cur && S.cur.p.length > 60) return false; dropTouch(); }
      S.pinch = { d: t.d, cx: t.cx, cy: t.cy, z: S.z, ux: (t.cx + S.sx) / S.scale, uy: (t.cy + S.sy) / S.scale, on: false };
      return true;
    }
    function pinchMove() {
      var P = S.pinch, t = twoTouches(); if (!P || P === 'done' || !t) return;
      if (!P.on && Math.abs(t.d - P.d) < 14 && Math.hypot(t.cx - P.cx, t.cy - P.cy) < 14) return;
      P.on = true; zoomTo(P.z * t.d / P.d, t.cx, t.cy, P.ux, P.uy);
    }
    // The parent's view has nothing to write: one finger or the mouse slides the pad, two fingers zoom it
    function viewDown(e) {
      if (e.button > 0) return;
      e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      if (e.pointerType === 'touch') {
        S.touches[e.pointerId] = { x: e.clientX, y: e.clientY, t: Date.now() };
        if (S.pinch) return;
        if (Object.keys(S.touches).length === 2 && pinchStart()) return;
      }
      if (!S.pan) S.pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: S.sx, sy: S.sy };
    }
    cv.addEventListener('pointerdown', function (e) {
      if (view || locked) { viewDown(e); return; }
      if (S.tool === 'type') return;
      if (e.pointerType === 'touch') {
        S.touches[e.pointerId] = { x: e.clientX, y: e.clientY, t: Date.now() };
        if (S.pinch) { e.preventDefault(); return; }                           // a third finger, or one still down after a pinch
        if (Object.keys(S.touches).length === 2) {
          if (pinchStart()) { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } return; }
        }
      }
      if (e.pointerType === 'pen') { S.penAt = PENAT = Date.now(); S.pinch = null; S.touches = {}; dropTouch(); }
      else if (e.pointerType === 'touch' && Date.now() - S.penAt < PEN_MS) return;
      if (e.button > 0 || S.cur || S.erasing) return;
      e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      S.pid = e.pointerId; S.curType = e.pointerType; penBusy(true); var p = pt(e);
      if (S.tool === 'eraser') { S.erasing = []; eraseAt(p[0], p[1]); return; }
      S.cur = { c: tutorMode ? 'tutor' : S.tool === 'red' ? 'red' : 'ink', w: 5, p: [p[0], p[1]] }; redraw();
    });
    cv.addEventListener('pointermove', function (e) {
      var tt = S.touches[e.pointerId];
      if (tt) { tt.x = e.clientX; tt.y = e.clientY; if (S.pinch) { e.preventDefault(); pinchMove(); return; } }
      if (S.pan && e.pointerId === S.pan.id) { scrollTo(S.pan.sx - (e.clientX - S.pan.x), S.pan.sy - (e.clientY - S.pan.y)); return; }
      if (e.pointerId !== S.pid || (!S.cur && !S.erasing)) return;
      if (e.pointerType === 'pen') S.penAt = PENAT = Date.now();
      var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; if (!evs.length) evs = [e];
      evs.forEach(function (ev) {
        var p = pt(ev);
        if (S.erasing) { eraseAt(p[0], p[1]); return; }
        var a = S.cur.p, lx = a[a.length - 2], ly = a[a.length - 1];
        if ((p[0] - lx) * (p[0] - lx) + (p[1] - ly) * (p[1] - ly) >= 4) a.push(p[0], p[1]);
      });
      if (S.cur) { soon(); sendLink(); }
    });
    function end(e) {
      if (S.pan && e.pointerId === S.pan.id) S.pan = null;
      if (S.touches[e.pointerId]) {
        delete S.touches[e.pointerId];
        if (S.pinch) { S.pinch = Object.keys(S.touches).length ? 'done' : null; return; }   // the other finger lifts without drawing
      }
      if (e.pointerId !== S.pid) return; S.pid = null; S.curType = ''; penBusy(false);
      if (e.pointerType === 'pen') S.penAt = PENAT = Date.now();
      if (S.erasing) { if (S.erasing.length) { S.undo.push({ a: 'del', items: S.erasing }); save(); } S.erasing = null; fit(); return; }
      if (!S.cur) return;
      S.strokes.push(S.cur); S.cur = null; S.undo.push({ a: 'add' }); fit(); save();
    }
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

    bPen.addEventListener('click', function () { setTool('pen'); });
    bRed.addEventListener('click', function () { setTool('red'); });
    bEr.addEventListener('click', function () { setTool('eraser'); });
    bType.addEventListener('click', function () { setTool('type'); });
    bUndo.addEventListener('click', function () {
      var u = S.undo.pop(); if (!u) return;
      if (u.a === 'add') S.strokes.pop();
      else if (u.a === 'del') u.items.slice().reverse().forEach(function (x) { S.strokes.splice(x[0], 0, x[1]); });
      else if (u.a === 'clear') { S.strokes = u.s; if (tutorMode) tnoteIn.value = u.t; else ta.value = u.t; clrSet(clrKey, null); bBack.hidden = true; }
      fit(); save();
    });
    var clearLbl = bClear.querySelector('.lbl'), clearTxt = clearLbl.textContent, clearT = null;
    function disarm() { clearTimeout(clearT); S.clearAt = 0; bClear.classList.remove('armed'); clearLbl.textContent = clearTxt; }
    bClear.addEventListener('click', function () {
      if (!S.strokes.length && !textNow()) return;
      if (Date.now() - S.clearAt > 3000) {                                    // first tap: ask for a second one
        S.clearAt = Date.now(); bClear.classList.add('armed'); clearLbl.textContent = 'Tap again to clear';
        if (!el.classList.contains('full') && el.closest('.qside') && ((tutorMode && inline && !view && root.classList.contains('spad-dock')) || (!tutorMode && stacked()))) {
          clearLbl.textContent = clearTxt;   // one row of tools: Clear keeps its size and place; the prompt is a toast (review 25)
          try { if (window.Hub && Hub.toast) Hub.toast('Tap Clear again to clear it all.'); } catch (e) { /* the red button still asks */ }
        }
        clearTimeout(clearT); clearT = setTimeout(disarm, 3000); return;
      }
      disarm();
      S.undo.push({ a: 'clear', s: S.strokes, t: textNow() });
      keepCleared(S.strokes, textNow());
      clrSet(clrKey, { s: S.strokes, t: textNow(), at: Date.now() }); S.strokes = [];
      if (tutorMode) tnoteIn.value = ''; else ta.value = '';
      fit(); save(); backCheck();
    });
    // A copy of what he cleared goes to the database too, as its own row, so the morning build and the tutor can still
    // see his working after he wipes the pad. It is never shown on his pad and nothing reads it back into a pad.
    function keepCleared(s, t) {
      if (!sync || tutorMode || !path || (!(s && s.length) && !String(t || '').trim())) return;
      var ms = Date.now();
      rSet('scratch/' + path + '.c' + ms, { lessonId: 'cleared:' + o.lessonId, qid: o.qid, of: path, s: copy(s), t: t || '', w: U, at: new Date(ms).toISOString(), atMs: ms });
    }
    function backCheck() { var c = clrGet(clrKey); bBack.hidden = !(c && ((c.s && c.s.length) || (c.t && String(c.t).trim()))); }
    bBack.addEventListener('click', function () {
      var c = clrGet(clrKey); clrSet(clrKey, null); bBack.hidden = true; if (!c) return;
      var t = textNow(), ct = c.t || '';
      S.undo.push({ a: 'clear', s: S.strokes, t: t });                      // Undo puts the pad back as it was before
      S.strokes = S.strokes.concat(c.s || []);
      var nt = t && ct ? ct + '\n' + t : ct || t; if (tutorMode) tnoteIn.value = nt; else ta.value = nt;
      fit(); save();
    });
    if (!view) backCheck();
    var mo = null;
    function full(on) {
      el.classList.toggle('full', on); document.documentElement.classList.toggle('spad-lock', on);
      if (mo) { mo.disconnect(); mo = null; }
      // if the screen changes under the big pad (a test's time runs out, he goes back), close it and unlock the page
      if (on && window.MutationObserver) { mo = new MutationObserver(function () { if (!el.isConnected) full(false); }); mo.observe(document.body, { childList: true, subtree: true }); }
      if (el.isConnected) { if (on) bDone.focus(); else bBig.focus(); }
      sizeIt();
    }
    function done() { if (tutorMode && !inline) { if (o.onDone) o.onDone(); } else { full(false); if (tutorMode && !view) push(); } }
    bBig.addEventListener('click', function () { full(true); });
    bDone.addEventListener('click', done);
    el.addEventListener('keydown', function (e) { if (e.key === 'Escape' && el.classList.contains('full')) done(); });
    ta.addEventListener('input', save);
    if (tnoteIn) tnoteIn.addEventListener('input', save);

    // The tutor's layer over his own pad. He can hide it; it is never part of his strokes.
    function setOver(v) {
      S.over = (v && v.s) || []; S.overText = (v && v.t) || '';
      var any = has(v);
      bTut.hidden = !any;
      bTut.setAttribute('aria-pressed', S.showOver ? 'true' : 'false');
      tnote.textContent = '';
      if (S.overText.trim()) { var b = document.createElement('b'); b.textContent = 'Tutor: '; tnote.append(b, document.createTextNode(S.overText)); }
      var show = !!(S.showOver && S.overText.trim());
      if (show !== !tnote.hidden && S.cur) { setTimeout(function () { setOver({ s: S.over, t: S.overText }); }, 400); redraw(); return; }   // wait for the stroke to end
      tnote.hidden = !show;
      redraw(); sizeIt();
    }
    bTut.addEventListener('click', function () { S.showOver = !S.showOver; setOver({ s: S.over, t: S.overText }); fit(); });
    // The tutor's pad beside the question reads his work and her own notes itself, and keeps her unsaved marks.
    function loadInline() {
      rGet('scratch/' + path).then(function (v) {
        if (v === undefined) return;
        hisKey = JSON.stringify(v || {}); S.under = (v && v.s) || []; underEl.textContent = (v && v.t) || ''; fit();
      });
      rGet('scratchtutor/' + path).then(function (v) {
        if (!v || msOf(v) <= S.baseMs) return;
        if (view) { S.strokes = v.s || []; setBase(v); tutKey = JSON.stringify(v); viewNote(v.t || ''); fit(); return; }
        if (!S.touched && !S.dirty) { S.strokes = v.s || []; tnoteIn.value = v.t || ''; S.undo = []; setBase(v); fit(); refreshButtons(); footR.textContent = has(v) ? 'Saved' : ''; return; }
        mergeIn(v); setBase(v); fit(); save();
      });
    }
    function loadRemote() {
      if (tutorMode && inline && path && db()) { loadInline(); return; }
      if (!path || tutorMode || !db()) return;
      rGet('scratchtutor/' + path).then(function (v) { if (v !== undefined) { overKey = JSON.stringify(v || null); setOver(v); fit(); } });
      if (sync) rGet('scratch/' + path).then(function (v) {
        if (v !== undefined) S.remoteLoaded = true;
        if (!v || msOf(v) <= S.baseMs) return;                               // nothing newer on the server
        if (!S.touched && !S.dirty && !saved.pend && msOf(v) > (saved.at || 0)) {
          S.strokes = v.s || []; ta.value = v.t || ''; S.undo = []; setBase(v);  // a newer copy from his other device
          saveLocal(); fit(); refreshButtons(); return;
        }
        mergeIn(v); setBase(v); fit(); save();                               // both changed: keep both, then send
      });
    }

    /* Live: while this pad is on screen, the other person's layer is read again every few seconds. His pad picks up
       the tutor's purple notes; the tutor's pad picks up his new strokes underneath. Neither ever writes the other's. */
    var liveOnce = false, liveBusy = false, overKey = null, hisKey = tutorMode ? JSON.stringify(o.his || {}) : null, tutKey = null;
    // The parent's view also picks up the tutor's purple notes as she writes them.
    var tutBusy = false;
    function liveTut() {
      if (tutBusy) return; tutBusy = true;
      rGet('scratchtutor/' + path).then(function (v) {
        tutBusy = false; if (v === undefined) return; var k = JSON.stringify(v || null); if (k === tutKey || msOf(v) < S.tutAt) return; tutKey = k;
        S.strokes = (v && v.s) || []; viewNote((v && v.t) || ''); if (S.cur) redraw(); else fit();
      });
    }
    function viewNote(t) {
      if (!view) return;
      tnote.textContent = '';
      if (String(t).trim()) { var b = document.createElement('b'); b.textContent = 'Tutor: '; tnote.append(b, document.createTextNode(t)); }
      tnote.hidden = !String(t).trim(); sizeIt();
    }
    function live() {
      if (S.said && (!el.isConnected || !el.getClientRects().length)) bye();
      if (liveBusy || !path || !db() || !el.isConnected || !el.getClientRects().length) return;
      if (lined && liveOnce) return;    // writing pads are not watched: the other layer is read once, when the pad opens
      if (sendTo && sendTo.up() && !locked && Date.now() - S.sentAt > LINK_PING) { S.sentAt = Date.now(); if (!tutorMode) S.said = true; sendTo.send({ qid: o.qid, ping: 1 }); }
      if (liveOnce && Date.now() - S.heard < LINK_FRESH && Date.now() - S.polled < LINK_POLL) return;   // the live link is bringing changes: read only now and then
      S.polled = Date.now();
      liveBusy = true;
      rGet((tutorMode ? 'scratch/' : 'scratchtutor/') + path).then(function (v) {
        liveBusy = false;
        if (v === undefined) return;                                          // could not read: keep what is shown
        liveOnce = true;
        if (tutorMode) {
          var k = JSON.stringify(v || {}); if (k === hisKey || msOf(v) < S.hisAt) { if (view) liveTut(); return; } hisKey = k;   // older than what the link showed: keep that
          S.under = (v && v.s) || []; underEl.textContent = (v && v.t) || '';
          if (view) liveTut();
        } else {
          var k2 = JSON.stringify(v || null); if (k2 === overKey || msOf(v) < S.tutAt) return; overKey = k2;
          setOver(v);
        }
        if (S.cur) redraw(); else fit();                                      // never rescale under a stroke in progress
      });
    }

    /* The live link (math pads only; writing pads are not watched). Each change goes straight to the other screen as it is
       written, so the person watching sees it in about a second. It only shows: the saved rows stay the record, and the
       reads above drop to one every 15 seconds while the link is bringing changes, or back to every 3 seconds if it is not. */
    S.sentAt = 0; S.ltimer = null; S.polled = 0; S.heard = 0; S.hisAt = 0; S.tutAt = 0;
    var links = [], sendTo = null;
    function sendLink(now) {
      if (!sendTo || locked || view) return;
      var t = Date.now();
      if (!now && t - S.sentAt < LINK_MS) { if (!S.ltimer) S.ltimer = setTimeout(function () { S.ltimer = null; sendLink(true); }, LINK_MS - (t - S.sentAt)); return; }
      clearTimeout(S.ltimer); S.ltimer = null; S.sentAt = t;
      var m = { qid: o.qid, s: S.strokes.concat(S.cur ? [S.cur] : []), t: textNow(), at: t };
      if (JSON.stringify(m).length < LINK_MAX) sendTo.send(m);         // a very full pad goes by the saved copy instead
    }
    function heard(layer, m) {
      if (!m || m.qid !== o.qid) return;
      S.heard = Date.now(); if (m.ping || m.bye) return;
      var at = +m.at || Date.now();
      if (layer === 'his') {
        if (!tutorMode || at <= S.hisAt) return; S.hisAt = at;
        S.under = m.s || []; underEl.textContent = m.t || ''; hisKey = null;
      } else {
        if (at <= S.tutAt) return; S.tutAt = at;
        if (view) { S.strokes = m.s || []; viewNote(m.t || ''); tutKey = null; }
        else if (!tutorMode) { overKey = null; setOver({ s: m.s || [], t: m.t || '' }); }
        else return;                                                          // her own other device: merged on the next read
      }
      if (!el.isConnected) return;
      if (S.cur) redraw(); else fit();
    }
    // Moving to another question closes this pad's link; going back to the question opens it again (linkUp in refresh).
    function linkUp() {
      if (links.length || lined || !path || !(sync || tutorMode)) return;
      var meL = tutorMode ? 'tut' : 'his';
      ['his', 'tut'].forEach(function (layer) {
        var mine = layer === meL && !view, hear = view || layer !== meL;
        var l = link('pad:' + layer + ':' + o.lessonId, hear ? function (m) { heard(layer, m); } : null);
        if (!l) return; links.push(l); if (mine) sendTo = l;
      });
    }
    linkUp();
    function unlink() { clearTimeout(S.ltimer); S.ltimer = null; links.forEach(function (l) { l.close(); }); links = []; sendTo = null; }
    // His pad tells the people watching which question he has open as soon as it opens, not only at the next ping,
    // so the parent and tutor see the question he moved to marked at once (HubScratch.where).
    function hello(n) {
      if (tutorMode || view || locked || !sendTo || !el.isConnected || !el.getClientRects().length) return;
      S.sentAt = 0;                                                           // so live() pings too if this never gets through
      if (sendTo.up()) { S.sentAt = Date.now(); S.said = true; sendTo.send({ qid: o.qid, ping: 1 }); }
      else if ((n || 0) < 20) setTimeout(function () { hello((n || 0) + 1); }, 300);   // the link is still joining
    }
    /* When his pad leaves the screen (another question, an idea card, the end of the lesson) it says so, so the people
       watching do not see him "on" a question he has left. It carries his current working like any live message, so a
       page that does not know "bye" just shows the same pad again. */
    function bye() {
      if (!S.said || tutorMode || view || !sendTo) return;
      S.said = false; if (!sendTo.up()) return;
      // Pages of the previous version read a bye as an ordinary update, so it carries his working only when this pad
      // surely has all of it (its saved copy has loaded, or he wrote on it here); otherwise it goes as a plain ping.
      var m = (S.remoteLoaded || S.touched) ? { qid: o.qid, s: S.strokes.concat(S.cur ? [S.cur] : []), t: textNow(), at: Date.now(), bye: 1 } : null;
      sendTo.send(m && JSON.stringify(m).length < LINK_MAX ? m : { qid: o.qid, ping: 1, bye: 1 });
    }

    // His final answer: once he hands in the step this pad belongs to, it is shown as it was and cannot change.
    var lockNote = div('spad-locknote', o.answer === false ? 'This question is done. Your working is kept as it is.' : 'Handed in. This is your final answer for this step.'); lockNote.hidden = true; el.insertBefore(lockNote, surf);
    var footTxt = footL.textContent, titleTxt = title.querySelector('span').textContent;
    function setLocked(on) {
      on = !!on && !tutorMode && !view;
      if (on === locked) return;
      if (on) { if (S.cur) { S.strokes.push(S.cur); S.cur = null; } S.erasing = null; disarm(); }
      locked = on; el.classList.toggle('spad-locked', on);
      tools.hidden = on; bUndo.hidden = on; bClear.hidden = on; bBack.hidden = on || bBack.hidden;
      ta.readOnly = on; lockNote.hidden = !on;
      footL.textContent = on ? (o.answer === false ? 'Kept as your working for this question.' : 'Your final answer. Your tutor and parent mark it.') : footTxt;
      title.querySelector('span').textContent = on ? (o.answer === false ? 'Your working' : 'Your final answer') : titleTxt;
      if (!on && !view) backCheck();
    }
    setTool('pen'); refreshButtons(); loadRemote();
    if (sync && saved.pend) { S.dirty = true; S.rtimer = setTimeout(push, SYNC_MS); }   // work not sent last time
    return {
      el: el,
      setQuestion: function (label, text) { q.textContent = (label ? label + '. ' : '') + (text || ''); if (dname && tutorMode && !inline && !view) dname.textContent = 'Your notes' + (label ? ' on ' + label : ' on his work'); },
      refresh: function () { liveOnce = false; linkUp(); return loadRemote.apply(null, arguments); },
      live: live,
      hello: hello,
      bye: function () { bye(); },
      size: place,
      watch: watch,
      flush: function () { if (S.timer) saveLocal(); return push(); },
      snap: function () { return { s: copy(S.strokes.concat(S.cur ? [S.cur] : [])), t: tutorMode ? '' : ta.value }; },
      setLocked: setLocked,
      isLocked: function () { return locked; },
      close: function (drop) {
        if ((!tutorMode || inline) && el.classList.contains('full')) full(false);
        if (S.timer) saveLocal(); push(); if (drop) { bye(); unlink(); release(); }
      }
    };
  }

  // ---------- his work in the answer book ----------
  function localWork(lessonId) {
    var out = {}, pre = PRE + lessonId + '.';
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(pre) === 0) { var v = JSON.parse(localStorage.getItem(k)), qid = k.slice(pre.length); if (v) out[qid] = { lessonId: lessonId, qid: qid, s: v.s || [], t: v.t || '', at: new Date(v.at || 0).toISOString() }; }
      }
    } catch (e) { /* ignore */ }
    return out;
  }
  function pathD(p) {
    if (p.length === 2) return 'M' + p[0] + ' ' + p[1] + 'l0.01 0';
    var d = 'M' + p[0] + ' ' + p[1];
    for (var i = 2; i < p.length - 2; i += 2) d += 'Q' + p[i] + ' ' + p[i + 1] + ' ' + (p[i] + p[i + 2]) / 2 + ' ' + (p[i + 1] + p[i + 3]) / 2;
    return d + 'L' + p[p.length - 2] + ' ' + p[p.length - 1];
  }
  // A read-only picture of one question's pad: his strokes, then the tutor's on top.
  function drawing(mine, tut, paper) {
    var layers = [[(mine && mine.s) || [], null], [(tut && tut.s) || [], 'tutor']], maxY = 0, n = 0;
    layers.forEach(function (L) { L[0].forEach(function (s) { n++; for (var i = 1; i < (s.p || []).length; i += 2) if (s.p[i] > maxY) maxY = s.p[i]; }); });
    if (!n) return null;
    var h = Math.max(160, Math.ceil(maxY + 24)), wid = U, parts = [];
    layers.forEach(function (L) { L[0].forEach(function (s) { for (var i = 0; i < (s.p || []).length; i += 2) if (s.p[i] + 24 > wid) wid = Math.ceil(s.p[i] + 24); }); });
    layers.forEach(function (L) {
      L[0].forEach(function (s) {
        if (!s.p || s.p.length < 2) return;
        var c = L[1] || (s.c === 'red' ? 'red' : 'ink'), v = c === 'red' ? 'var(--bad)' : c === 'tutor' ? 'var(--spad-tutor)' : 'var(--ink)';
        parts.push('<path d="' + pathD(s.p.map(Number)) + '" style="stroke:' + v + '" stroke-width="' + (Number(s.w) || 5) + '"/>');
      });
    });
    var lines = '';
    if (paper === 'lined') { for (var y = LINE; y < h; y += LINE) lines += '<path d="M0 ' + y + 'H' + wid + '" style="stroke:var(--spad-line)" stroke-width="1.5"/>'; lines += '<path d="M' + MARGIN + ' 0V' + h + '" style="stroke:var(--spad-margin)" stroke-width="1.5"/>'; }
    var wrap = div('awork-pic' + (paper === 'lined' ? ' awork-lined' : ''));
    wrap.innerHTML = '<svg viewBox="0 0 ' + wid + ' ' + h + '" role="img" aria-label="Drawing from his scratch pad" fill="none" stroke-linecap="round" stroke-linejoin="round">' + lines + parts.join('') + '</svg>';
    return wrap;
  }

  var WHERE_TOPIC = 'pad:his:@where', WHERE_PING = 10000, WHERE_FRESH = 30000, WHERE_WAIT = 22000;
  // d: this page, so two of his devices stay apart. age: how long ago he last used this page (moved to another set or
  // question, touched it, typed, or came back to it), as a duration on a clock that only counts up, so a device whose
  // clock is set wrong still ranks right on the adult's side (independent reviews 14 and 15).
  var WH = { key: '', v: null, link: null, retry: null, changed: performance.now(), d: Math.random().toString(36).slice(2, 10) };
  function whereUsed() { if (role() === 'student') WH.changed = performance.now(); }
  document.addEventListener('pointerdown', whereUsed, { passive: true, capture: true });
  document.addEventListener('keydown', whereUsed, { passive: true, capture: true });
  function whereMsg() { var age = Math.round(Math.max(0, performance.now() - WH.changed)); return WH.v ? Object.assign({ d: WH.d, age: age }, WH.v) : { idle: 1, d: WH.d, age: age }; }
  function whereSend(n) {                // his page only, and only while it is on screen
    clearTimeout(WH.retry); WH.retry = null;
    if (role() !== 'student' || !db() || document.visibilityState === 'hidden') return;
    if (!WH.link) WH.link = link(WHERE_TOPIC, null);
    if (!WH.link) return;
    if (WH.link.up()) WH.link.send(whereMsg());
    else if ((n || 0) < 20) WH.retry = setTimeout(function () { whereSend((n || 0) + 1); }, 300);   // the link is still joining
  }
  function whereBye() { if (role() === 'student' && WH.link && WH.link.up()) WH.link.send({ bye: 1, d: WH.d }); }
  var WHT = { wall: Date.now(), perf: performance.now() };
  setInterval(function () {
    var w = Date.now(), pf = performance.now(), gap = (w - WHT.wall) - (pf - WHT.perf);
    if (gap > 5000) WH.changed -= gap;    // the computer slept: that time was not use (independent review 16)
    WHT.wall = w; WHT.perf = pf;
    whereSend(0);
  }, WHERE_PING);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') whereBye(); else { WH.changed = performance.now(); whereSend(0); } });
  window.addEventListener('pagehide', whereBye);
  var TY = { topic: null, link: null, last: {}, timer: {}, tries: {} }, TO = { link: null, id: null, timer: null };
  window.HubScratch = {
    /* His typing for the parent's and tutor's Answers box (16 Dec 2026). His lesson page calls typed({ lessonId, qid,
       part, v, st, tries }) on each change to an answer and on each Check. At most one message per part every 150 ms
       goes over the live link, always the newest value; a Check goes at once. Nothing is stored. Topic
       pad:his:@type:<lessonId>, which his account may send on and the adults may hear (rules on realtime.messages). */
    typed: function (v) {
      if (!v) { if (TY.link) TY.link.close(); Object.keys(TY.timer).forEach(function (t) { clearTimeout(TY.timer[t]); }); TY = { topic: null, link: null, last: {}, timer: {}, tries: {} }; return; }
      if (role() !== 'student' || !db() || !v.lessonId) return;
      var topic = 'pad:his:@type:' + v.lessonId;
      if (TY.topic !== topic) {
        if (TY.link) TY.link.close();
        Object.keys(TY.timer).forEach(function (t) { clearTimeout(TY.timer[t]); });
        TY = { topic: topic, link: link(topic, null), last: {}, timer: {}, tries: {} };
      }
      if (!TY.link) return;
      var key = v.qid + '|' + v.part, me = TY;
      var txt = String(v.v == null ? '' : v.v);
      me.last[key] = { qid: String(v.qid), part: String(v.part), v: txt.length > 400 ? '…' + txt.slice(-400) : txt, st: v.st || null, tries: +v.tries || 0, at: +v.at || Date.now(), age: +v.age || 0 };
      me.tries[key] = 0;
      function flush() {
        me.timer[key] = null; var x = me.last[key]; if (!x || TY !== me) return;
        if (me.link.up()) me.link.send(x);
        else if (++me.tries[key] < 20) me.timer[key] = setTimeout(flush, 300);    // the link is still joining
      }
      if (v.st) { clearTimeout(me.timer[key]); flush(); }
      else if (!me.timer[key]) me.timer[key] = setTimeout(flush, 150);
    },
    typing: function (lessonId, onMsg) {   // parent and tutor: onMsg({ qid, part, v, st, tries }) for each message
      var r = role(); if ((r !== 'tutor' && r !== 'parent') || !db() || !lessonId) return null;
      var l = link('pad:his:@type:' + lessonId, function (m) { if (m && m.qid && m.part != null) onMsg(m); });
      return l ? function () { l.close(); } : null;
    },
    /* The tutor's set (17 Dec 2026): while her page shows one of his sets it says which, now and every 15 s, on
       pad:tut:@open (her account may send there and his may hear it); null once she leaves. His helper makes no offers
       for a set she has open. Nothing is stored. */
    tutorOpen: function (lessonId) {
      if (role() !== 'tutor' || !db()) return;
      clearInterval(TO.timer); TO.timer = null; TO.id = lessonId || null;
      if (!TO.link) TO.link = link('pad:tut:@open', null);
      if (!TO.link) return;
      function send(n) { var l = TO.link; if (!l) return; if (l.up()) l.send({ lessonId: TO.id }); else if (n < 20) setTimeout(function () { send(n + 1); }, 300); }
      send(0);
      if (TO.id) TO.timer = setInterval(function () { if (document.visibilityState !== 'hidden') send(0); }, 15000);
    },
    tutorSeen: function (onMsg) {      // his page: onMsg(lessonId) when her page says which set it shows, onMsg(null) when it leaves
      if (role() !== 'student' || !db()) return null;
      var l = link('pad:tut:@open', function (m) { if (m && typeof m === 'object' && (m.lessonId === null || (typeof m.lessonId === 'string' && m.lessonId.length <= 80))) onMsg(m.lessonId); });
      return l ? function () { l.close(); } : null;
    },
    layout: function (card, o) {
      Object.keys(cache).forEach(function (k) { if (k !== o.key) cache[k].close(true); });
      var r0 = role();
      if ((r0 === 'tutor' || r0 === 'parent') && db() && o.paper === 'lined') {
        // writing: adults see his pad only once he hands it in, on the Marks page; nothing is watched while he writes
        var nt = div('spad-adultnote small muted', 'You see his writing once he hands it in. It is on the Marks page then.');
        card.append(nt);
        return card;
      }
      var pad = cache[o.key];
      if (pad) { delete cache[o.key]; cache[o.key] = pad; pad.refresh(); }    // most recently used last
      else {
        var r = role(), adult = (r === 'tutor' || r === 'parent') && !!db();
        // the tutor and the parent see his pad for this question, live; the tutor writes on it in purple
        pad = cache[o.key] = adult ? makePad('adult:' + o.key, { mode: 'tutor', inline: true, view: r !== 'tutor', lessonId: o.lessonId, qid: o.qid, paper: o.paper })
          : makePad(o.key, { mode: r === 'student' ? 'student' : 'local', lessonId: o.lessonId, qid: o.qid, paper: o.paper, answer: o.answer });
      }
      // keep only a few pads in memory; each one's work is already on the device and sent or queued to send
      var keys = Object.keys(cache); while (keys.length > CACHE_MAX) delete cache[keys.shift()];
      pad.setQuestion(o.label, o.text);
      if (pad.setLocked) pad.setLocked(!!o.locked);
      var main = div('qmain'); main.append(card);
      var side = div('qside'); side.append(pad.el);
      var wrap = div('qlayout'); wrap.append(main, side);
      dockCheck();
      pad.watch(card, wrap);
      requestAnimationFrame(function () { pad.size(); if (pad.hello) pad.hello(); });
      return wrap;
    },
    closeAll: function () { Object.keys(cache).forEach(function (k) { cache[k].close(true); }); },
    flush: function (key) { var p = cache[key]; return p && p.flush ? Promise.resolve(p.flush()).then(null, function () { return null; }) : Promise.resolve(null); },
    // His work and the tutor's notes for one lesson, keyed by question id.
    lesson: function (lessonId) {
      if (!db()) return Promise.resolve({ mine: localWork(lessonId), tutor: {} });
      return Promise.all([rList('scratch', lessonId), rList('scratchtutor', lessonId)]).then(function (r) { return { mine: r[0], tutor: r[1] }; });
    },
    /* The answer book while it is open: reads his working and the tutor's notes every few seconds and calls onChange
       with the new set when it differs from what now() says is shown. onChange returns false when it could not show
       it yet (for example, someone is typing a remark), so the next read tries again. Returns a stop function. */
    live: function (lessonId, now, onChange) {
      var stop = false, t = null, heard = 0, polled = 0, at = { his: {}, tut: {} }, links = [];
      // The live link brings each change as he (or the tutor) writes it; the reads below then only check now and then.
      function hear(layer) {
        return function (m) {
          if (stop || !m || !m.qid) return; heard = Date.now(); if (m.ping || m.bye) return;
          var ms = +m.at || Date.now(); if (ms <= (at[layer][m.qid] || 0)) return; at[layer][m.qid] = ms;
          var cur = now(); if (!cur || tutorPad) return;                     // not showing yet: the next read brings it
          var k = layer === 'his' ? 'mine' : 'tutor', d = { mine: cur.mine, tutor: cur.tutor };
          d[k] = Object.assign({}, cur[k]);
          d[k][m.qid] = Object.assign({}, cur[k][m.qid] || { lessonId: lessonId, qid: m.qid }, { s: m.s || [], t: m.t || '', at: new Date(ms).toISOString(), atMs: ms });
          onChange(d);
        };
      }
      ['his', 'tut'].forEach(function (layer) { var l = link('pad:' + layer + ':' + lessonId, hear(layer)); if (l) links.push(l); });
      function next() { if (!stop) t = setTimeout(tick, LIVE_MS); }
      function tick() {
        if (stop) return;
        if (!db() || document.visibilityState === 'hidden' || tutorPad) { next(); return; }
        if (Date.now() - heard < LINK_FRESH && Date.now() - polled < LINK_POLL) { next(); return; }
        polled = Date.now();
        Promise.all([rList('scratch', lessonId, true), rList('scratchtutor', lessonId, true)]).then(function (r) {
          if (stop) return;
          if (r[0] && r[1]) {
            var cur = now() || {};
            [['mine', 'his', r[0]], ['tutor', 'tut', r[1]]].forEach(function (x) {      // a saved copy older than what the link showed: keep the newer
              Object.keys(at[x[1]]).forEach(function (qid) { if (msOf(x[2][qid]) < at[x[1]][qid] && cur[x[0]] && cur[x[0]][qid]) x[2][qid] = cur[x[0]][qid]; });
            });
            var d = { mine: r[0], tutor: r[1] }; if (JSON.stringify(d) !== JSON.stringify(now())) onChange(d);
          }
          next();
        }, next);
      }
      next();
      return function () { stop = true; clearTimeout(t); links.forEach(function (l) { l.close(); }); };
    },
    canTutor: function () { return role() === 'tutor' && !!db(); },
    /* Where he is in a lesson, for a parent or tutor watching it (Taimoor, 4 Dec 2026: "whenever he moves to the next
       question and starts working on it, that question should immediately get highlighted"). His pad tells the lesson's
       live link which question it is on the moment it opens and every 20 seconds while it stays open, and sends each
       stroke as he writes. While the link is quiet, his newest saved pad for the lesson is read every 15 seconds instead.
       onChange gets { qid, fresh, writing, moved, show, ago, agoText } when any of it changes: fresh means heard from in
       the last 50 seconds, writing a stroke in the last 6, moved a new question in the last 8, show anything in the last
       30 minutes. Returns a stop function. Nothing is written: this only listens and reads. */
    /* Which set he has open, across the whole hub (11 Dec 2026). His lesson page calls say({ lessonId, qid, n, of,
       mode }) whenever it paints and say(null) when the set closes. While his page is on screen it reports every 10 s,
       in a set or not ("idle"), so the parent's and tutor's pages only ever show something he said in the last 30 s;
       when his page is hidden or closed it says "bye" and goes quiet. Nothing is stored. */
    say: function (v) {
      if (role() !== 'student' || !db()) return;
      var k = v ? [v.lessonId, v.qid, v.n, v.of, v.mode].join('|') : '';
      if (k === WH.key) return;
      WH.key = k; WH.changed = performance.now();
      WH.v = v ? { lessonId: String(v.lessonId), qid: v.qid == null ? null : String(v.qid), n: v.n || null, of: v.of || null, mode: v.mode || 'q' } : null;
      whereSend(0);
    },
    /* For the parent and tutor: onChange(v) whenever what they should show changes. Each of his devices heard in the
       last 10 minutes is ranked by when he last used it (receive time minus the age it reports; a page without age
       keeps its place until its report changes). The device he used last decides: in a set and heard in the last
       30 s: v.live; not in a set and heard in the last 30 s, or its screen went off less than 30 s ago: v.off;
       anything older: v.lost, with v.since. Nothing heard at all while this page's link has been up and on screen
       for 22 s: v.none. Otherwise v.checking. Returns null if this page cannot listen. */
    whereAny: function (onChange) {
      var r = role(); if ((r !== 'tutor' && r !== 'parent') || !db()) return null;
      var stop = false, devs = {}, heardAt = 0, upSince = 0, visSince = document.visibilityState === 'hidden' ? 0 : Date.now(), hidAt = 0, wokeAt = 0, last = '', t = null;
      function emit() {
        if (stop) return;
        var now = Date.now(), top = null, up = !!(l && l.up());
        if (!up) upSince = 0; else if (!upSince) upSince = now;
        Object.keys(devs).forEach(function (k) {
          var x = devs[k]; if (now - x.at > 600000) { delete devs[k]; return; }
          if (!top || x.moved > top.moved || (x.moved === top.moved && k > top.d)) top = x;
        });
        var fresh = !!top && now - top.at < WHERE_FRESH;
        // asleep: the screen of the device he used last went off while a set was open (it may only have locked
        // while he works on paper), so say that, never "not in a set" (independent review 16)
        var st = !top ? (heardAt ? 'lost' : up && !!visSince && now - Math.max(upSince, visSince) >= WHERE_WAIT ? 'none' : 'checking')
          : !fresh ? 'lost' : top.hidden ? (top.lessonId ? 'asleep' : 'off') : top.lessonId ? 'live' : 'off';
        var best = st === 'live' || st === 'asleep' ? top : null;
        var v = { live: st === 'live', asleep: st === 'asleep', off: st === 'off', lost: st === 'lost', none: st === 'none', checking: st === 'checking',
          since: st === 'lost' ? (top ? top.at : heardAt) : null,
          lessonId: best ? best.lessonId : null, qid: best ? best.qid : null, n: best ? best.n : null, of: best ? best.of : null, mode: best ? best.mode : null };
        var k = JSON.stringify(v); if (k === last) return; last = k;
        try { onChange(v); } catch (e) { /* the page's own error stays there */ }
      }
      function num(x) { return typeof x === 'number' && isFinite(x) && x > 0 && x < 1000 ? Math.round(x) : null; }
      var l = link(WHERE_TOPIC, function (m) {
        if (stop || !m || typeof m !== 'object') return;
        var d = typeof m.d === 'string' && m.d.length <= 20 ? m.d : '?', now = Date.now(), was = devs[d];
        if (wokeAt && now - wokeAt < 1500) return;    // held while this page slept: not current; his next report comes within 10 s
        heardAt = now;
        var hasAge = typeof m.age === 'number' && isFinite(m.age) && m.age >= 0, age = hasAge ? Math.min(m.age, 7 * 864e5) : 0;
        if (m.bye) {                    // keeps its place, and the set it had open
          devs[d] = { d: d, hidden: true, at: now, moved: was ? was.moved : now, lessonId: was && !was.hidden ? was.lessonId : was ? was.lessonId : null,
            qid: was ? was.qid : null, n: was ? was.n : null, of: was ? was.of : null, mode: was ? was.mode : null };
          emit(); return;
        }
        var x;
        if (m.idle) x = { d: d, at: now };
        else {
          if (typeof m.lessonId !== 'string' || !m.lessonId || m.lessonId.length > 80) return;
          x = { d: d, lessonId: m.lessonId, qid: typeof m.qid === 'string' ? m.qid : null, n: num(m.n), of: num(m.of), mode: ['q', 'learn', 'intro', 'end'].indexOf(m.mode) >= 0 ? m.mode : 'q', at: now };
        }
        var same = was && !was.hidden && was.lessonId === x.lessonId && was.qid === x.qid && was.mode === x.mode;
        x.moved = hasAge ? now - age : same ? was.moved : now;       // an older page sends no age: it keeps its place until it changes
        devs[d] = x;
        emit();
      });
      if (!l) return null;
      function vis() {
        var now = Date.now(), hidden = document.visibilityState === 'hidden';
        if (hidden) hidAt = now; else wokeAt = hidAt && now - hidAt >= WHERE_FRESH ? now : 0;
        visSince = hidden ? 0 : now; emit();
      }
      document.addEventListener('visibilitychange', vis);
      t = setInterval(emit, 2000);
      setTimeout(emit, 0);
      return function () { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', vis); l.close(); };
    },
    where: function (lessonId, onChange) {
      var r = role(); if ((r !== 'tutor' && r !== 'parent') || !db() || !lessonId) return function () {};
      var stop = false, cur = { qid: null, at: 0, src: '', left: false }, wrote = 0, movedAt = 0, heardAt = 0, polledAt = 0, busy = false, last = '', t = null, started = Date.now();
      function emit() {
        if (stop) return;
        var now = Date.now(), q = cur.qid, ago = q ? Math.max(0, Math.round((now - cur.at) / 1000)) : 0;
        var live = cur.src === 'link' && !cur.left && now - cur.at < HERE_FRESH;
        var v = { qid: q, fresh: live, writing: live && now - wrote < HERE_WRITE, moved: live && now - movedAt < HERE_MOVED,
          left: cur.src === 'link' && cur.left && ago < 60, saved: cur.src === 'saved', ago: ago };
        v.show = !!q && (live || ago * 1000 < HERE_KEEP);
        v.ready = !!q || now - started > LINK_PING + 5000;                  // his pad pings every 20 s: wait that long before saying he is not here
        v.agoText = ago < 60 ? 'less than a minute ago' : Math.round(ago / 60) + ' min ago';
        var k = [v.qid, v.fresh, v.writing, v.moved, v.left, v.saved, v.show, v.ready, v.fresh ? '' : v.agoText].join('|');
        if (k === last) return; last = k;
        try { onChange(v); } catch (e) { /* the page's own error stays there */ }
      }
      // From his pad, as it happens: the question he opened (ping), his strokes, or that he left it (bye)
      function fromLink(m) {
        var now = Date.now(), q = String(m.qid);
        heardAt = now;
        if (m.bye) { if (cur.src === 'link' && q === cur.qid) { cur.left = true; cur.at = now; } emit(); return; }
        if (cur.src === 'link' && cur.qid && q !== cur.qid && now - cur.at < HERE_FRESH) movedAt = now;
        if (q !== cur.qid) wrote = 0;
        cur = { qid: q, at: now, src: 'link', left: false };
        if (!m.ping) wrote = now;
        emit();
      }
      var l = link('pad:his:' + lessonId, function (m) { if (!stop && m && m.qid) fromLink(m); });
      /* While the link is quiet: the question of his newest saved pad, by the database's own clock (updated_at), so the
         time on his iPad does not matter. This says only where he last wrote, never that he is there now. */
      function newest() {
        var A = window.HUB_AUTH;
        if (A && A.rest) return A.rest('GET', 'docs?select=id,qid:data->>qid,updated_at&col=eq.scratch&' + encodeURIComponent('data->>lessonId') + '=eq.' + encodeURIComponent(lessonId) + '&order=updated_at.desc&limit=1')
          .then(function (rows) { var x = rows && rows[0]; return x ? { qid: x.qid || (x.data && x.data.qid), ms: Date.parse(x.updated_at) || 0 } : null; });
        var d = db();
        return d.collection('scratch').where('lessonId', '==', lessonId).orderBy('updatedAt', 'desc').limit(1).get()
          .then(function (snap) { var x = snap.docs[0], v = x && x.data(); return v ? { qid: v.qid, ms: msOf(v) } : null; });
      }
      function poll() {
        if (stop) return;
        var now = Date.now();
        if (!busy && document.visibilityState !== 'hidden' && now - heardAt >= LINK_FRESH && now - polledAt >= HERE_POLL) {
          busy = true; polledAt = now;
          newest().then(function (row) {
            busy = false; if (stop || !row || !row.qid) return;
            var ms = Math.min(row.ms, Date.now());
            if (ms > cur.at + (cur.src === 'link' ? HERE_GRACE : 0)) { cur = { qid: String(row.qid), at: ms, src: 'saved', left: false }; wrote = 0; }
            emit();
          }, function () { busy = false; });
        }
        emit();
      }
      poll(); t = setInterval(poll, 2000);
      return function () { stop = true; clearInterval(t); if (l) l.close(); };
    },
    // What is on his pad for this key now (the pad on screen, or what this device kept), or null.
    mine: function (key) {
      var p = cache[key]; if (p && p.snap) { var v = p.snap(); return has(v) ? v : null; }
      var l = lsGet(key); return l && has(l) ? { s: l.s || [], t: l.t || '' } : null;
    },
    hasWork: function (key) { return !!HubScratch.mine(key); },
    /* He handed in the step this pad belongs to: lock the pad and keep his final answer as its own row,
       scratch/<lessonId>.<qid>.f<n> with lessonId 'final:<lessonId>'. n counts hand-ins of the same step (1 the first
       time). The copy is taken now, before anything is sent, so what he handed in is exactly what he saw.
       Returns { has, n, at, done } where done is a promise of 'ok', 'fail' or 'local' (not signed in). */
    finalize: function (o) {
      var key = o.lessonId + '.' + o.qid, p = cache[key], v = HubScratch.mine(key), n = o.n || 1, ms = Date.now();
      if (p && p.setLocked) p.setLocked(true);
      var res = { has: !!v, n: n, at: new Date(ms).toISOString() };
      if (!v || role() !== 'student' || !db()) { res.done = Promise.resolve(v ? 'local' : 'empty'); return res; }
      var body = { lessonId: 'final:' + o.lessonId, qid: o.qid, of: key, n: n, s: v.s, t: v.t || '', w: U, at: res.at, atMs: ms };
      res.done = (p ? p.flush() : Promise.resolve()).then(function () { return rSet('scratch/' + key + '.f' + n, body); })
        .then(function (r) { if (r === 'fail') { var t = setInterval(function () { rSet('scratch/' + key + '.f' + n, body).then(function (r2) { if (r2 === 'ok') clearInterval(t); }); }, 20000); } return r; });
      return res;
    },
    // His handed-in answers for one lesson, keyed by qid (the newest hand-in of each step).
    finals: function (lessonId) {
      if (!db()) return Promise.resolve({});
      var d = db();
      return d.collection('scratch').where('lessonId', '==', 'final:' + lessonId).get().then(function (snap) {
        var out = {}; snap.docs.forEach(function (x) { var v = x.data(); if (v && v.qid && (!out[v.qid] || (v.n || 1) > (out[v.qid].n || 1))) out[v.qid] = copy(v); }); return out;
      }, function () { return {}; });
    },
    drawing: function (v, paper) { return drawing(v, null, paper); },
    /* A card for a marking screen outside math (Read and write, Research): his pad for each step that has work on it,
       with the tutor's way to write on it. items: [{qid, label, text}]. Hidden while nothing is on any pad. */
    workCard: function (lessonId, items, when, paper) {
      var card = div('card spad-workcard'); card.hidden = true;
      var h = document.createElement('h2'); h.textContent = 'His pad'; card.append(h);
      var body = div('spad-workbody'); card.append(body);
      function fill() {
        Promise.all([HubScratch.lesson(lessonId), HubScratch.finals(lessonId)]).then(function (r) {
          var d = r[0], fin = r[1];
          body.replaceChildren(); var any = false;
          items.forEach(function (it) {
            var f = fin[it.qid], wm = f || d.mine[it.qid], wt = d.tutor[it.qid], v = HubScratch.view(wm, wt, when, f ? 'His final answer' : null, paper);
            if (!v) return;
            any = true;
            var row = div('spad-workrow'), lb = document.createElement('p'); lb.className = 'spad-worklbl'; lb.textContent = it.label;
            row.append(lb, v);
            if (HubScratch.canTutor()) {
              var b = document.createElement('button'); b.className = 'linkbtn noprint'; b.type = 'button';
              b.textContent = wt ? 'Change your notes on his pad' : 'Write on his pad to explain';
              b.addEventListener('click', function () { HubScratch.openTutor({ lessonId: lessonId, qid: it.qid, label: it.label, text: it.text || '', paper: paper }, function () { if (window.Hub && window.Hub.toast) window.Hub.toast('Saved. He sees it on his pad.'); fill(); }); });
              row.append(b);
            }
            body.append(row);
          });
          card.hidden = !any;
        });
      }
      fill();
      return card;
    },
    // The answer-book block for one question, or null when there is nothing to show.
    view: function (mine, tut, when, label, paper) {
      if (!has(mine) && !has(tut)) return null;
      var box = div('awork' + (label ? ' awork-final' : '')), head = div('awork-head');
      var lbl = document.createElement('span'); lbl.className = 'label'; lbl.textContent = label || 'His working';
      var stamp = document.createElement('span'); stamp.className = 'small muted';
      stamp.textContent = [has(mine) ? (label ? 'Handed in ' : 'Saved ') + when(mine.at) : 'Nothing on his pad', has(tut) ? 'tutor notes ' + when(tut.at) : ''].filter(Boolean).join(', ');
      head.append(lbl, stamp); box.append(head);
      var pic = drawing(mine, tut, paper); if (pic) box.append(pic);
      if (mine && mine.t && String(mine.t).trim()) box.append(div('awork-text', mine.t));
      if (tut && tut.t && String(tut.t).trim()) { var t = div('awork-text tut'), b = document.createElement('b'); b.textContent = 'Tutor: '; t.append(b, document.createTextNode(tut.t)); box.append(t); }
      if (has(tut)) box.append(div('awork-key small muted', 'Purple is the tutor’s writing. He can hide it on his pad.'));
      return box;
    },
    // The tutor's pad over his work, full screen. Calls back after the last save when the tutor taps Done.
    openTutor: function (o, onClose) {
      var path = o.lessonId + '.' + o.qid;
      if (tutorPad) {
        // on a phone the book stays usable under her pad: another question's button saves this pad, closes it and opens that one
        if (tutorPad.el && tutorShut && tutorPath !== path && docked()) return new Promise(function (res) { tutorShut(function () { res(HubScratch.openTutor(o, onClose)); }); });
        return Promise.resolve(tutorPad);                             // already open
      }
      var pad, opening = { el: null }, watcher = null, shutting = false, want, startView = window.Hub && window.Hub.views ? window.Hub.views.current : null;
      var tapped = lastTap && Date.now() - lastTap.at < 3000 ? lastTap.el : null;
      tutorPad = opening; tutorPath = path;
      return Promise.all([rGet('scratch/' + path), rGet('scratchtutor/' + path)]).then(function (r) {
        if (r[0] === undefined || r[1] === undefined) {                // a failed read is not an empty pad: do not open over it
          tutorPad = null; tutorPath = null;
          if (window.Hub && window.Hub.toast) window.Hub.toast('Could not load his pad. Check the connection and try again.');
          return null;
        }
        if (window.Hub && window.Hub.views && window.Hub.views.current !== startView) { tutorPad = null; tutorPath = null; return null; }   // she left before it opened
        // Done, leaving the page it was opened from, or another question's button: save, then close. A failed save keeps
        // the pad open (its footer says what to do), and when she was leaving or switching a toast says so too.
        // A leave or another question asked for while a save is under way is kept: the newest request runs once it is saved.
        function shut(after) {
          if (after !== undefined) want = after;
          if (shutting) return; shutting = true;
          pad.flush().then(function (res) {
            shutting = false; var a = want; want = undefined;
            if (res === 'fail' || res === 'big') { if (a !== undefined && window.Hub && window.Hub.toast) window.Hub.toast('Your notes on his pad are not saved yet. Tap Done on your pad.'); return; }
            if (watcher) { watcher.disconnect(); watcher = null; }
            document.documentElement.classList.remove('spad-lock', 'spad-booking'); pad.el.remove(); tutorPad = null; tutorShut = null; tutorPath = null;
            if (onClose) onClose();
            if (typeof a === 'function') a();
          });
        }
        pad = makePad('tutor:' + path, { mode: 'tutor', lessonId: o.lessonId, qid: o.qid, paper: o.paper, his: r[0] || {}, mine: r[1] || {}, onDone: function () { want = undefined; shut(); } });
        tutorPad = pad; tutorShut = shut;
        pad.setQuestion(o.label, o.text);
        if (!tapped || !tapped.isConnected) tapped = document.querySelector('[data-explain="' + o.qid + '"]') || document.activeElement;
        document.body.append(pad.el);
        // leaving the page she opened it from (Back, a tab) saves and closes it while it is docked (the phone can be
        // turned upright after it opened full screen)
        var from = window.Hub && window.Hub.views ? document.getElementById('v-' + window.Hub.views.current) : null;
        if (from && window.MutationObserver) { watcher = new MutationObserver(function () { if (from.hidden && tutorPad === pad && docked()) shut(null); }); watcher.observe(from, { attributes: true, attributeFilter: ['hidden'] }); }
        if (dockCheck()) {
          document.documentElement.classList.add('spad-booking'); dockTop();
          // keep the question she tapped in view above her pad
          if (tapped && tapped !== document.body && tapped.scrollIntoView) setTimeout(function () { try { tapped.scrollIntoView({ block: 'nearest' }); } catch (e) { /* old browser */ } }, 60);
        } else document.documentElement.classList.add('spad-lock');
        setTimeout(function () { var b = pad.el.querySelector('.spad-done'); if (b) b.focus({ preventScroll: true }); }, 0);
        return pad;
      });
    }
  };
  function sizeAll() { Object.keys(cache).forEach(function (k) { cache[k].size(); }); }
  // Safari's bars shrinking and growing while he scrolls also fire resize; only a real change resizes the pad
  var lastW = window.innerWidth, lastH = window.innerHeight;
  window.addEventListener('resize', function () {
    var w = window.innerWidth, h = window.innerHeight;
    if (w === lastW && Math.abs(h - lastH) < 100) return;
    lastW = w; lastH = h; dockCheck(); sizeAll();
  });
  window.addEventListener('orientationchange', function () { setTimeout(function () { lastW = window.innerWidth; lastH = window.innerHeight; dockCheck(); sizeAll(); }, 250); });
  /* Work saved on this iPad that did not reach the server (the page closed while offline) is sent when the hub next
     opens, and again when the connection comes back, not only when that question is opened again. */
  var swept = false;
  function sweep() {
    if (role() !== 'student' || !db()) return;
    var keys = [];
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(PRE) === 0) keys.push(k.slice(PRE.length)); } } catch (e) { return; }
    keys.forEach(function (k) {
      var v = lsGet(k), dot = k.indexOf('.');
      if (!v || !v.pend || cache[k] || dot < 1) return;
      var pad = makePad(k, { mode: 'student', lessonId: k.slice(0, dot), qid: k.slice(dot + 1) });
      setTimeout(function () { pad.flush().then(function () { pad.close(true); }); }, 1500);
    });
  }
  setInterval(function () {
    if (document.visibilityState === 'hidden') return;
    if (!swept && db() && role()) { swept = true; sweep(); }
    Object.keys(cache).forEach(function (k) { cache[k].live(); });
    if (tutorPad && tutorPad.live) tutorPad.live();
  }, LIVE_MS);
  function flushAll() { Object.keys(cache).forEach(function (k) { cache[k].flush(); }); if (tutorPad && tutorPad.flush) tutorPad.flush(); }
  // His page hidden (another app, the iPad asleep) or closed: tell the people watching he left; back again: say where he is
  function byeAll() { Object.keys(cache).forEach(function (k) { if (cache[k].bye) cache[k].bye(); }); }
  function helloAll() { Object.keys(cache).forEach(function (k) { if (cache[k].hello) cache[k].hello(); }); }
  window.addEventListener('online', function () { flushAll(); sweep(); });
  window.addEventListener('pagehide', function () { flushAll(); byeAll(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { flushAll(); byeAll(); } else helloAll(); });
})();
