
/* Hub core: helpers, store (artifact database), router, Today task registry. See ARCHITECTURE.md. */
(function () {
  'use strict';
  var Hub = window.Hub = {};

  // ---------- helpers ----------
  Hub.$ = function (s, r) { return (r || document).querySelector(s); };
  Hub.$$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  Hub.el = function (tag, attrs) {
    var e = document.createElement(tag), k, i, kid;
    attrs = attrs || {};
    for (k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (typeof v === 'function') e.addEventListener(k.replace(/^on/, ''), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (i = 2; i < arguments.length; i++) {
      kid = arguments[i];
      if (kid == null || kid === false) continue;
      if (Array.isArray(kid)) kid.forEach(function (x) { if (x != null && x !== false) e.append(x); });
      else e.append(kid);
    }
    return e;
  };
  function pad(n) { return String(n).padStart(2, '0'); }
  Hub.iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  Hub.today = function () { return Hub.iso(Hub.now()); };
  // Clocks. Tests can pin the start time (window.__HUB_NOW__) and speed time up (window.__HUB_SPEED__).
  var realStart = Date.now(), perfStart = (window.performance && performance.now) ? performance.now() : 0;
  Hub.now = function () {
    var sp = window.__HUB_SPEED__ || 1;
    if (!window.__HUB_NOW__ && sp === 1) return new Date();
    var base = window.__HUB_NOW__ ? new Date(window.__HUB_NOW__).getTime() : realStart;
    return new Date(base + (Date.now() - realStart) * sp);
  };
  Hub.ms = function () {                      // monotonic milliseconds for stopwatches
    var t = (window.performance && performance.now) ? performance.now() - perfStart : Date.now() - realStart;
    return t * (window.__HUB_SPEED__ || 1);
  };
  Hub.parseISO = function (s) { var p = String(s).slice(0, 10).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  Hub.addDays = function (isoDate, n) { var d = Hub.parseISO(isoDate); d.setDate(d.getDate() + n); return Hub.iso(d); };
  Hub.dowKey = function (isoDate) { return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][Hub.parseISO(isoDate).getDay()]; };
  Hub.weekOf = function (isoDate) {            // Monday to Sunday containing the date
    var d = Hub.parseISO(isoDate), back = (d.getDay() + 6) % 7, out = [];
    for (var i = 0; i < 7; i++) out.push(Hub.addDays(Hub.iso(d), i - back));
    return out;
  };
  Hub.fmt = {
    date: function (s) { return s ? Hub.parseISO(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; },
    dow: function (s) { return Hub.parseISO(s).toLocaleDateString('en-US', { weekday: 'long' }); },
    long: function (s) { return Hub.parseISO(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); },
    mmss: function (sec) { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 60) + ':' + pad(sec % 60); },
    mins: function (sec) { var m = Math.round(sec / 60); return m + ' min'; },
    n1: function (x) { return (Math.round(x * 10) / 10).toString(); },
    pct: function (a, b) { return b ? Math.round(a / b * 100) + '%' : ''; }
  };
  Hub.clone = function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); };
  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  Hub.merge = function (base, patch) {         // same rule as the database update: objects merge, everything else replaces
    for (var k in patch) {
      if (isObj(patch[k]) && isObj(base[k])) Hub.merge(base[k], patch[k]);
      else base[k] = isObj(patch[k]) ? Hub.merge({}, patch[k]) : patch[k];
    }
    return base;
  };

  var toastTimer = null;
  Hub.toast = function (msg, kind) {
    var t = Hub.$('#hubToast'); if (!t) return;
    t.textContent = msg; t.className = 'toast' + (kind === 'warn' ? ' warn' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, kind === 'warn' ? 5000 : 2600);
  };
  var audio = null;
  Hub.sound = function () { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.resume) audio.resume(); } catch (e) { audio = null; } };
  Hub.beep = function () {
    try {
      if (!audio) return;
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880; g.gain.setValueAtTime(0.0001, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35);
      o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.4);
    } catch (e) { /* no sound */ }
  };
  var lock = null, wantLock = false;
  Hub.wake = {
    hold: function () { wantLock = true; try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }, function () { lock = null; }); } catch (e) { lock = null; } },
    release: function () { wantLock = false; try { if (lock) lock.release(); } catch (e) { /* ignore */ } lock = null; }
  };
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && wantLock) Hub.wake.hold(); });
  // 17 Dec 2026: the device's first student account keeps the plain keys; any other student account gets keys of its
  // own, so two children sharing one iPad never see each other's unsent work. Adults keep the plain keys.
  function lsKey(k) {
    try {
      var me = window.HUB_ME, id = me && me.role === 'student' ? String(me.user_id || me.id || me.email || '') : '';
      if (!id) return 'nlh.' + k;
      var own = localStorage.getItem('nlh.owner'); if (!own) { localStorage.setItem('nlh.owner', id); own = id; }
      if (own === id) return 'nlh.' + k;
      for (var h = 5381, i = 0; i < id.length; i++) h = ((h * 33) ^ id.charCodeAt(i)) >>> 0;
      return 'nlh.u' + h.toString(36) + '.' + k;
    } catch (e) { return 'nlh.' + k; }
  }
  Hub.ls = {
    get: function (k) { try { var v = localStorage.getItem(lsKey(k)); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(lsKey(k), JSON.stringify(v)); } catch (e) { /* ignore */ } },
    del: function (k) { try { localStorage.removeItem(lsKey(k)); } catch (e) { /* ignore */ } },
    keys: function (prefix) {              // the rest of every key that starts with this prefix, for this account
      var out = [], base = lsKey(prefix);
      try { for (var i = 0; i < localStorage.length; i++) { var n = localStorage.key(i); if (n && n.indexOf(base) === 0) out.push(n.slice(base.length)); } } catch (e) { /* ignore */ }
      return out;
    }
  };

  // ---------- store ----------
  var SUBS = ['lessons', 'attempts', 'days', 'reading', 'scores', 'requests', 'config', 'state', 'passages', 'notes', 'decisions'];
  var store = Hub.store = { mode: 'connecting', pending: 0, failed: 0, _db: null, _maps: {}, _fns: {}, _chains: {}, _first: {} };
  var readyResolve; store.ready = new Promise(function (r) { readyResolve = r; });
  store.col = function (n) { return store._maps[n] || (store._maps[n] = new Map()); };
  store.on = function (n, fn) { (store._fns[n] = store._fns[n] || []).push(fn); };
  function emit(n) { (store._fns[n] || []).forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } }); scheduleRefresh(); }
  function split(path) { var i = path.lastIndexOf('/'); return { col: path.slice(0, i), id: path.slice(i + 1) }; }
  function chain(path, job) {
    var p = (store._chains[path] || Promise.resolve()).then(job, job);
    store._chains[path] = p.catch(function () { /* keep the chain alive */ });
    return p;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function withRetry(fn) {
    return fn().catch(function (e) {
      if (e && e.code === 'unavailable') return wait(400 + Math.random() * 600).then(fn);
      throw e;
    });
  }
  function track(p) {
    store.pending++; paintSync();
    return p.then(function (v) { store.pending--; store.failed = 0; paintSync(); return v; },
      function (e) { store.pending--; store.failed++; paintSync(); if (store.failed === 1) Hub.toast('Could not save. Check the connection, then keep going.', 'warn'); throw e; });
  }
  store.put = function (path, data) {
    var p = split(path); store.col(p.col).set(p.id, Hub.clone(data)); emit(p.col);
    if (!store._db) return Promise.resolve();
    var body = Hub.clone(data);
    return track(chain(path, function () { return withRetry(function () { return store._db.doc(path).set(body); }); }));
  };
  store.patch = function (path, data, opt) {      // opt.noCreate: never fall back to writing the whole record
    var p = split(path), m = store.col(p.col), cur = m.get(p.id);
    var merged = Hub.merge(Hub.clone(cur || {}), Hub.clone(data)); m.set(p.id, merged); emit(p.col);
    if (!store._db) return Promise.resolve();
    var body = Hub.clone(data);
    return track(chain(path, function () {
      return withRetry(function () { return store._db.doc(path).update(body); }).catch(function (e) {
        if (e && e.code === 'invalid_argument' && e.message === 'no such document' && !(opt && opt.noCreate)) return store._db.doc(path).set(Hub.clone(store.col(p.col).get(p.id) || body));   // document did not exist yet (17 Dec: only that; a passing error no longer writes the whole record)
        throw e;
      });
    }));
  };
  store.add = function (col, data) {
    var id, body = Hub.clone(data);
    if (!store._db) { id = 'loc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); store.col(col).set(id, body); emit(col); return Promise.resolve(id); }
    var ref = store._db.collection(col).doc(); id = ref.id;
    store.col(col).set(id, Hub.clone(body)); emit(col);
    return track(chain(col + '/' + id, function () { return withRetry(function () { return ref.set(body); }); })).then(function () { return id; });
  };
  store.del = function (path) {
    var p = split(path); store.col(p.col).delete(p.id); emit(p.col);
    if (!store._db) return Promise.resolve();
    return track(chain(path, function () { return withRetry(function () { return store._db.doc(path).delete(); }); }));
  };
  store.get = function (path) {
    var p = split(path);
    if (!store._db) { var v = store.col(p.col).get(p.id); return Promise.resolve(v ? Hub.clone(v) : null); }
    return withRetry(function () { return store._db.doc(path).get(); }).then(function (s) { return s.exists ? Hub.clone(s.data()) : null; });
  };
  function paintSync() {
    var s = Hub.$('#hubSync'); if (!s) return;
    var cls = 'sync', txt = 'Connecting';
    if (store.mode === 'db') {
      if (store.failed || store.owed) { cls += ' err'; txt = 'Not saved'; }   // owed: an answer the database has not confirmed yet
      else if (store.pending) { cls += ' busy'; txt = 'Saving'; }
      else { cls += ' ok'; txt = 'Saved'; }
    } else if (store.mode === 'local') { cls += ' busy'; txt = 'Not connected'; }
    else if (store.mode === 'error') { cls += ' err'; txt = 'Connection lost'; }
    s.className = cls; s.textContent = txt;
  }
  store.repaint = paintSync;
  function query(db, name) {
    var c = db.collection(name);
    if (name === 'attempts') return c.orderBy('updatedAt', 'desc').limit(1000);   // was 120; sets in order need every one (16 Dec 2026)
    if (name === 'days') return c.where('date', '>=', Hub.addDays(Hub.today(), -120));
    return c;
  }
  function connect() {
    var seed = window.__HUB_SEED__;
    var getDb = (window.claude && window.claude.use) ? window.claude.use('db') : Promise.resolve(null);
    return Promise.resolve(getDb).catch(function () { return null; }).then(function (db) {
      if (!db) {
        store.mode = 'local';
        if (seed) Object.keys(seed).forEach(function (c) { Object.keys(seed[c]).forEach(function (id) { store.col(c).set(id, Hub.clone(seed[c][id])); }); });
        paintSync(); readyResolve(); SUBS.forEach(emit); return;
      }
      store._db = db; store.mode = 'db'; paintSync();
      var left = SUBS.length;
      SUBS.forEach(function (name) {
        query(db, name).onSnapshot(function (snap) {
          var m = new Map();
          snap.docs.forEach(function (d) { m.set(d.id, d.data()); });
          store._maps[name] = m;
          if (!store._first[name]) { store._first[name] = true; if (--left === 0) readyResolve(); }
          emit(name);
        }, function (err) {
          console.error('subscription ' + name, err);
          if (!store._first[name]) { store._first[name] = true; if (--left === 0) readyResolve(); }
          store.mode = 'error'; paintSync();
        });
      });
    });
  }

  // ---------- plan ----------
  var DEFAULT_PLAN = {
    label: 'Q1', start: '2026-09-21', end: '2026-11-27', mathMinutes: 35,
    days: {
      mon: ['math', 'fluency', 'maze', 'wordly', 'typing', 'speed', 'indep'],
      tue: ['math', 'fluency', 'maze', 'comp', 'indep'],
      wed: ['math', 'fluency', 'maze', 'wordly', 'typing', 'indep'],
      thu: ['math', 'fluency', 'maze', 'comp', 'research', 'indep'],
      fri: ['math', 'fluency', 'wordly', 'spelling', 'typing', 'indep'],
      sat: ['seerah', 'roots', 'indep'],
      sun: ['lab']
    },
    tasks: {
      math: { kind: 'math', label: 'Math', short: 'Math' },
      fluency: { kind: 'fluency', label: 'Read aloud', short: 'Read aloud' },
      maze: { kind: 'maze', label: 'Maze', short: 'Maze' },
      wordly: { kind: 'book', label: 'Wordly Wise', short: 'Wordly Wise', hint: 'About 15 minutes from the book', ask: ['detail', 'score'], detailLabel: 'Lesson and exercises' },
      spelling: { kind: 'book', label: 'Spelling Workout', short: 'Spelling', hint: 'One lesson and the spelling check', ask: ['detail', 'score'], detailLabel: 'Lesson' },
      readpkg: { kind: 'book', label: 'Reading package', short: 'Reading pkg', hint: 'Part 1 on Tuesday, part 2 on Thursday', ask: ['detail', 'score'], detailLabel: 'Title and part' },
      comp: { kind: 'comp', label: 'Read and write', short: 'Read + write' },
      research: { kind: 'research', label: 'Research', short: 'Research' },
      lab: { kind: 'lab', label: 'Science lab', short: 'Lab', from: '2026-12-06' },
      typing: { kind: 'book', label: 'Typing practice', short: 'Typing', hint: '10 minutes of touch-typing practice', ask: ['minutes'], minutes: 10 },
      speed: { kind: 'speed', label: 'Speed check', short: 'Speed check' },
      roots: { kind: 'book', label: 'Roots packet', short: 'Roots', hint: 'One page', ask: ['detail'], detailLabel: 'Page' },
      seerah: { kind: 'book', label: 'Seerah', short: 'Seerah', hint: 'One package, full sheet', ask: ['detail', 'score'], detailLabel: 'Package title' },
      indep: { kind: 'book', label: 'Independent reading', short: 'Own reading', hint: '20 minutes from his own book', ask: ['detail', 'minutes'], detailLabel: 'Book', minutes: 20 }
    }
  };
  Hub.plan = function () {
    var doc = store.col('config').get('plan');
    var p = Hub.clone(DEFAULT_PLAN);
    if (doc) { if (doc.days) p.days = Hub.clone(doc.days); if (doc.tasks) Hub.merge(p.tasks, Hub.clone(doc.tasks)); ['label', 'start', 'end', 'mathMinutes'].forEach(function (k) { if (doc[k] != null) p[k] = doc[k]; }); }
    return p;
  };
  Hub.startDate = function () { var c = store.col('config').get('hub'); return (c && c.startedOn) || Hub.today(); };   // first day the hub was in use
  Hub.planFor = function (isoDate) {            // [{id, kind, label, ...}] for that date
    var p = Hub.plan(), ids = p.days[Hub.dowKey(isoDate)] || [];
    return ids.filter(function (id) { return p.tasks[id] && !(p.tasks[id].from && isoDate < p.tasks[id].from); }).map(function (id) { return Object.assign({ id: id }, p.tasks[id]); });
  };

  // ---------- task registry ----------
  var providers = {};
  Hub.tasks = {
    register: function (kind, provider) { providers[kind] = provider; },
    status: function (task, isoDate) {
      var p = providers[task.kind];
      if (!p) return { state: 'none', title: task.label, line: '' };
      try { return p.status(task, isoDate) || { state: 'none', title: task.label, line: '' }; }
      catch (e) { console.error(e); return { state: 'none', title: task.label, line: '' }; }
    }
  };

  // ---------- views and routing ----------
  var views = {}, TOP = ['today', 'math', 'reading', 'writing', 'science', 'progress', 'parent', 'tutor'], lastArg = {};
  Hub.views = {
    current: 'today',
    register: function (id, v) { views[id] = v; },
    get: function (id) { return views[id]; }
  };
  Hub.parent = { unlocked: false };
  function routeFor(id) {   // the tutor's Parent tab is her Tutor tab; nobody else has a Tutor tab
    var rr = window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as;
    if (id === 'parent' && rr === 'tutor') return 'tutor';
    if (id === 'tutor' && rr && rr !== 'tutor') return rr === 'parent' ? 'parent' : 'today';
    return id;
  }
  function showView(id, arg) {
    id = routeFor(id);
    if (TOP.indexOf(id) >= 0 && location.hash && location.hash.slice(1) !== id && TOP.indexOf(location.hash.slice(1)) >= 0) { try { history.replaceState(null, '', '#' + id); } catch (e) { /* keep going */ } }
    if (!views[id]) id = 'today';
    if (!views[id]) return;
    var prev = views[Hub.views.current];
    if (prev && Hub.views.current !== id && prev.hide) { try { prev.hide(); } catch (e) { console.error(e); } }
    Hub.views.current = id; lastArg[id] = arg;
    if (Hub.design) { Hub.design.view(id); Hub.design.role(); }
    var focus = TOP.indexOf(id) < 0;
    Hub.$('#hubTop').hidden = focus; Hub.$('#hubTabs').hidden = focus;
    Object.keys(views).forEach(function (k) { var r = Hub.$('#v-' + k); if (r) r.hidden = k !== id; });
    Hub.$$('#hubTabs button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false'); });
    var tst = Hub.$('#hubToast'); if (tst) tst.hidden = true;
    try { if (views[id].show) views[id].show(arg); } catch (e) { console.error(e); }
    window.scrollTo(0, 0);
  }
  Hub.go = function (id, arg) {
    id = routeFor(id);
    if (TOP.indexOf(id) >= 0 && location.hash.slice(1) !== id) {
      lastArg[id] = arg;
      try { history.replaceState(null, '', '#' + id); } catch (e) { location.hash = id; }
    }
    showView(id, arg);
  };
  var refreshQueued = false;
  function scheduleRefresh() {
    if (refreshQueued) return; refreshQueued = true;
    (window.requestAnimationFrame || setTimeout)(function () { refreshQueued = false; Hub.refresh(); });
  }
  Hub.refresh = function () {
    var r2 = window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as;
    if (r2 && routeFor(Hub.views.current) !== Hub.views.current) { showView(Hub.views.current); return; }
    var v = views[Hub.views.current];
    paintDate();
    if (Hub.design) Hub.design.role();
    if (v && v.refresh) { try { v.refresh(); } catch (e) { console.error(e); } }
  };
  function paintDate() { var d = Hub.$('#hubDate'); if (d) d.textContent = Hub.fmt.long(Hub.today()); }

  Hub.boot = function () {
    Object.keys(views).forEach(function (id) { var r = Hub.$('#v-' + id); if (r && views[id].render) { try { views[id].render(r); } catch (e) { console.error(e); } } });
    Hub.$('#hubTabs').addEventListener('click', function (e) { var b = e.target.closest('button[data-tab]'); if (b) Hub.go(b.dataset.tab); });
    window.addEventListener('hashchange', function () { var h = location.hash.slice(1); if (TOP.indexOf(h) >= 0 && h !== Hub.views.current) showView(h); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') Hub.refresh(); });
    paintDate(); paintSync();
    var h = location.hash.slice(1);
    showView(TOP.indexOf(h) >= 0 ? h : 'today');
    connect();
  };
})();

