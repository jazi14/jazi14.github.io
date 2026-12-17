
/* Learning time: how long Nahyan actually learns in the hub each day, shown in the bottom corner for him, the tutor
   and the parent. Only his own account counts (the name in config/hub.student); adults and test accounts see his time.
   What counts: time while the hub is open on screen and he is using it (a tap, a key, writing on the pad, scrolling).
   Each gap between two of those counts in full when it is IDLE_SEC or shorter. A longer gap counts nothing: the clock
   stops after IDLE_SEC without activity and that idle stretch is dropped, then it starts again at his next tap.
   Storage: learntime/<YYYY-MM-DD> (New York date), data.dev.<device id>.iv = [[start, end], ...] in epoch seconds.
   The day's total is the union of every device's stretches, so two devices open at once never count the same second
   twice. data.sec is the total as last written, for quick reading; the page recomputes it from dev.
   Saved every FLUSH_MS while counting, and when the hub is hidden or closed. Kept on the device until saved.
   Database rule: the student may insert and update learntime; adults keep their usual rights to fix it. */
(function () {
  'use strict';
  var H = window.Hub; if (!H) return;
  var IDLE_SEC = 90;                   // 90 seconds with no activity: the clock stops and that time is not counted
  var FLUSH_MS = 30000, TZ = 'America/New_York', COL = 'learntime', LS = 'hub-lt.v1', LIVE_SEC = 75;
  var el = H.el;

  // ---------- New York dates as YYYY-MM-DD keys ----------
  var fmtDay = null;
  try { fmtDay = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch (e) { fmtDay = null; }
  function dayOf(sec) {
    var d = new Date(sec * 1000);
    if (!fmtDay) return H.iso(d);
    var p = {}; fmtDay.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function keyUTC(k) { var p = k.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }
  function keyOf(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
  function addDays(k, n) { return keyOf(keyUTC(k) + n * 864e5); }
  function dow(k) { return new Date(keyUTC(k)).getUTCDay(); }                 // 0 Sunday
  function monday(k) { return addDays(k, -((dow(k) + 6) % 7)); }
  function monthStart(k) { return k.slice(0, 8) + '01'; }
  function monthAdd(k, n) { var p = k.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1 + n, 1)); return keyOf(d.getTime()); }
  function monthDays(k) { var s = monthStart(k), e = monthAdd(s, 1), out = []; for (var d = s; d < e; d = addDays(d, 1)) out.push(d); return out; }
  var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DOW1 = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  function short(k) { var p = k.split('-').map(Number); return MON[p[1] - 1].slice(0, 3) + ' ' + p[2]; }
  function nextMidnight(sec) {                // first second that falls on the next New York day
    var d0 = dayOf(sec), lo = sec, hi = sec + 26 * 3600;
    while (hi - lo > 1) { var mid = Math.floor((lo + hi) / 2); if (dayOf(mid) === d0) lo = mid; else hi = mid; }
    return hi;
  }

  // ---------- stretches ----------
  function union(lists) {
    var all = [];
    lists.forEach(function (l) { (l || []).forEach(function (r) { if (Array.isArray(r) && r[1] > r[0]) all.push([r[0], r[1]]); }); });
    all.sort(function (a, b) { return a[0] - b[0]; });
    var out = [];
    all.forEach(function (r) { var last = out[out.length - 1]; if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push(r); });
    return out;
  }
  function total(l) { return (l || []).reduce(function (s, r) { return s + (r[1] - r[0]); }, 0); }
  function rowLists(row) { var out = []; if (row && row.dev) Object.keys(row.dev).forEach(function (k) { out.push((row.dev[k] || {}).iv); }); return out; }
  function rowSec(row) { if (!row) return 0; var u = union(rowLists(row)); return u.length ? total(u) : (+row.sec || 0); }
  function rowLive(row, nowSec) {
    if (!row || !row.dev) return false;
    return Object.keys(row.dev).some(function (k) { var a = Date.parse((row.dev[k] || {}).at || ''); return a && nowSec - a / 1000 < LIVE_SEC; });
  }

  // ---------- who ----------
  function me() { var m = window.HUB_CFG ? (window.HUB_ME || {}) : (window.HUB_ME || {}); var p = window.HUB_PREVIEW || {}; return { role: m.role || p.as || '', name: m.name || '' }; }
  function studentName() { var c = H.store.col('config').get('hub'); return (c && c.student) || 'Nahyan'; }
  function counting() { var m = me(); return m.role === 'student' && m.name === studentName(); }
  function db() { return H.store && H.store._db ? H.store._db : null; }
  function nowSec() { return H.now().getTime() / 1000; }

  // ---------- this device ----------
  /* Each open tab is its own device slice (id kept in sessionStorage, so a reload keeps it). The device copy lives in
     localStorage under LS, one entry per slice; a slice left behind by a closed tab is sent on by the next tab. */
  var dev = null, local = { days: {} }, dirty = {}, lastAct = null, visible = document.visibilityState !== 'hidden';
  function rid() { return Array.from(crypto.getRandomValues(new Uint8Array(5)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function readAll() { try { return JSON.parse(localStorage.getItem(LS) || 'null') || {}; } catch (e) { return {}; } }
  function loadLocal() {
    try { dev = sessionStorage.getItem(LS + '.dev'); } catch (e) { dev = null; }
    if (!dev) { dev = rid(); try { sessionStorage.setItem(LS + '.dev', dev); } catch (e) { /* new slice per page load */ } }
    local = readAll()[dev] || { days: {} };
    if (!local.days) local.days = {};
    (local.dirty || []).forEach(function (k) { dirty[k] = true; });
  }
  function saveLocal() {
    var keep = addDays(dayOf(nowSec()), -3);
    Object.keys(local.days).forEach(function (k) { if (k < keep && !dirty[k]) delete local.days[k]; });
    local.dirty = Object.keys(dirty); local.at = Date.now();
    var all = readAll();
    Object.keys(all).forEach(function (k) { if (k !== dev && !(all[k].dirty || []).length && Date.now() - (all[k].at || 0) > 4 * 864e5) delete all[k]; });
    if (Object.keys(local.days).length || local.dirty.length) all[dev] = local; else delete all[dev];
    try { localStorage.setItem(LS, JSON.stringify(all)); } catch (e) { /* full or blocked: the database copy still goes out */ }
  }
  function orphans() {                     // slices of tabs closed before they could save: send them, then drop them
    var d = db(), all = readAll(), t = Date.now(); if (!d) return;
    Object.keys(all).forEach(function (id) {
      var o = all[id]; if (id === dev || !(o.dirty || []).length || t - (o.at || 0) < 120000) return;
      var at = new Date(t).toISOString();
      Promise.all(o.dirty.map(function (k) {
        var iv = (o.days || {})[k] || [], mine = {}; mine[id] = { iv: iv, sec: total(iv), at: at };
        return d.doc(COL + '/' + k).update({ day: k, dev: mine }).catch(function (e) {
          if (e && e.code === 'invalid_argument') return d.doc(COL + '/' + k).set({ day: k, at: at, sec: total(iv), dev: mine });
          throw e;
        });
      })).then(function () { var a = readAll(); delete a[id]; try { localStorage.setItem(LS, JSON.stringify(a)); } catch (e) { /* ignore */ } }, function () { /* next time */ });
    });
  }
  function addStretch(a, b) {
    a = Math.floor(a); b = Math.floor(b);
    while (b > a) {
      var k = dayOf(a), cut = dayOf(b - 1) === k ? b : nextMidnight(a), end = Math.min(b, cut);
      local.days[k] = union([local.days[k] || [], [[a, end]]]);
      dirty[k] = true; a = end;
    }
  }
  function activity() {
    if (!dev || !counting()) return;
    var t = nowSec();
    if (!visible) return;
    if (lastAct != null && t - lastAct <= IDLE_SEC && t > lastAct) addStretch(lastAct, t);
    lastAct = t;
  }
  function pause() {                       // the hub went off screen: count up to now, then wait for the next tap
    if (lastAct != null) { var t = nowSec(); if (t - lastAct <= IDLE_SEC && t > lastAct) addStretch(lastAct, t); }
    lastAct = null;
  }
  function pending() { if (lastAct == null || !visible) return 0; var g = nowSec() - lastAct; return g <= IDLE_SEC && g > 0 ? g : 0; }

  // ---------- rows from the database ----------
  var rows = {}, old = {}, sub = null, subFrom = null;
  function row(k) { return rows[k] || old[k] || null; }
  function subscribe() {
    var d = db();
    if (!d) {                               // the local version of the hub, or a preview: rows come with the page
      var seed = (window.__HUB_SEED__ || {})[COL] || {};
      Object.keys(seed).forEach(function (k) { rows[k] = seed[k]; });
      return;
    }
    if (sub) return;
    subFrom = monthAdd(monthStart(dayOf(nowSec())), -1);
    sub = d.collection(COL).where('day', '>=', subFrom).onSnapshot(function (snap) {
      var m = {}; snap.docs.forEach(function (x) { m[x.id] = x.data(); }); rows = m; paint(); if (panel) drawPanel();
    }, function () { /* the badge keeps the device's own count */ });
  }
  function fetchRange(a, b) {               // weeks and months older than the live window, read once when asked for
    var d = db(); if (!d || !subFrom || a >= subFrom) return;
    var key = a + '_' + b; if (old['_' + key]) return; old['_' + key] = true;
    d.collection(COL).where('day', '>=', a).where('day', '<=', b).get().then(function (snap) {
      snap.docs.forEach(function (x) { old[x.id] = x.data(); }); if (panel) drawPanel();
    }, function () { delete old['_' + key]; });
  }
  function daySec(k) {
    var r = row(k), lists = rowLists(r);
    if (counting() && local.days[k]) lists.push(local.days[k]);
    if (counting() && pending() > 0 && k === dayOf(nowSec())) lists.push([[Math.max(lastAct, nowSec() - pending()), nowSec()]]);   // the stretch since his last tap, shown live
    var u = union(lists);
    return u.length ? total(u) : (r ? +r.sec || 0 : 0);
  }

  // ---------- saving ----------
  var flushing = false;
  function flush() {
    var d = db(); if (!d || !counting() || flushing) return;
    var keys = Object.keys(dirty); if (!keys.length) return;
    flushing = true;
    var at = new Date(nowSec() * 1000).toISOString();
    var jobs = keys.map(function (k) {
      var iv = local.days[k] || [], mine = {}; mine[dev] = { iv: iv, sec: total(iv), at: at };
      var r = row(k), others = rowLists(r);
      var patch = { day: k, at: at, sec: total(union(others.concat([iv]))), dev: mine };
      delete dirty[k];
      return d.doc(COL + '/' + k).update(patch).catch(function (e) {
        if (e && e.code === 'invalid_argument') {         // no row for this day yet
          var full = { day: k, at: at, sec: patch.sec, dev: Object.assign({}, (r && r.dev) || {}, mine) };
          return d.doc(COL + '/' + k).set(full);
        }
        throw e;
      }).catch(function () { dirty[k] = true; });
    });
    Promise.all(jobs).then(function () { flushing = false; saveLocal(); });
  }

  // ---------- the badge ----------
  var badge = null, panel = null, view = { week: null, month: null };
  function fmtMin(sec) { var m = Math.floor(sec / 60); if (m < 60) return m + ' min'; return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'; }
  function stateNow() {
    var k = dayOf(nowSec());
    if (counting()) return pending() > 0 ? 'on' : (daySec(k) > 0 ? 'paused' : 'idle');
    return rowLive(row(k), nowSec()) ? 'on' : (daySec(k) > 0 ? 'paused' : 'idle');
  }
  var WORD = { on: 'Learning now', paused: 'Paused', idle: 'Not started' };
  function ensureBadge() {
    if (badge || !me().role) return;
    badge = el('button', { type: 'button', class: 'lt-badge', 'aria-haspopup': 'dialog', onclick: function () { if (panel) closePanel(); else openPanel(); } },
      el('span', { class: 'lt-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'lt-txt' }, el('span', { class: 'lt-lbl' }), el('span', { class: 'lt-val num' })));
    document.body.append(badge);
  }
  function paint() {
    ensureBadge(); if (!badge) return;
    var k = dayOf(nowSec()), s = stateNow();
    badge.dataset.state = s;
    badge.querySelector('.lt-lbl').textContent = counting() ? 'Learning today' : studentName() + ' today';
    badge.querySelector('.lt-val').textContent = fmtMin(daySec(k));
    badge.setAttribute('aria-label', (counting() ? 'Your learning time today: ' : studentName() + '’s learning time today: ') + fmtMin(daySec(k)) + '. ' + WORD[s] + '. Tap for this week and month.');
  }

  // ---------- the panel: today, a week, a month ----------
  function bars(keys, labels, today) {
    var secs = keys.map(daySec), max = Math.max(3600, Math.max.apply(null, secs));
    return el('div', { class: 'lt-bars', role: 'img', 'aria-label': keys.map(function (k, i) { return short(k) + ' ' + fmtMin(secs[i]); }).join(', ') },
      keys.map(function (k, i) {
        var h = secs[i] ? Math.max(4, Math.round(secs[i] / max * 100)) : 0, fut = k > today;
        return el('div', { class: 'lt-bar' + (k === today ? ' now' : '') + (fut ? ' fut' : '') },
          el('span', { class: 'lt-bv num', text: fut ? '' : secs[i] ? String(Math.round(secs[i] / 60)) : '0' }),
          el('i', { style: 'height:' + h + '%' }),
          el('span', { class: 'lt-bl', text: labels[i] }));
      }));
  }
  function stepper(label, back, fwd, canFwd) {
    return el('div', { class: 'lt-step' },
      el('button', { type: 'button', class: 'lt-arrow', 'aria-label': 'Earlier', onclick: back, text: '‹' }),
      el('b', { text: label }),
      el('button', { type: 'button', class: 'lt-arrow', 'aria-label': 'Later', onclick: fwd, disabled: !canFwd, text: '›' }));
  }
  function drawPanel() {
    if (!panel) return;
    var today = dayOf(nowSec()), wk = view.week || monday(today), mo = view.month || monthStart(today);
    var wkKeys = []; for (var i = 0; i < 7; i++) wkKeys.push(addDays(wk, i));
    var moKeys = monthDays(mo);
    fetchRange(wk, wkKeys[6]); fetchRange(mo, moKeys[moKeys.length - 1]);
    var wkSum = wkKeys.reduce(function (s, k) { return s + (k <= today ? daySec(k) : 0); }, 0);
    var moSecs = moKeys.map(function (k) { return k <= today ? daySec(k) : 0; }), moSum = moSecs.reduce(function (a, b) { return a + b; }, 0);
    var learnDays = moSecs.filter(function (s) { return s >= 60; }).length;
    // the month's weeks, Monday to Sunday, each cut to the month
    var weeks = [], seen = {};
    moKeys.forEach(function (k, i) { var m = monday(k); if (!seen[m]) { seen[m] = { from: k, to: k, sec: 0 }; weeks.push(seen[m]); } seen[m].to = k; seen[m].sec += moSecs[i]; });
    var s = stateNow(), who = counting() ? 'You' : studentName();
    var body = el('div', { class: 'lt-body' },
      el('div', { class: 'lt-head' },
        el('h2', { text: 'Learning time' }),
        el('button', { type: 'button', class: 'lt-x', 'aria-label': 'Close', onclick: closePanel, text: '×' })),
      el('div', { class: 'lt-today' },
        el('div', {}, el('div', { class: 'small muted', text: 'Today, ' + short(today) }), el('div', { class: 'lt-big num', text: fmtMin(daySec(today)) })),
        el('span', { class: 'lt-state', 'data-state': s }, el('span', { class: 'lt-dot', 'aria-hidden': 'true' }), WORD[s])),
      el('section', { class: 'lt-sec' },
        stepper(wk === monday(today) ? 'This week' : 'Week of ' + short(wk),
          function () { view.week = addDays(wk, -7); drawPanel(); },
          function () { view.week = addDays(wk, 7) >= monday(today) ? null : addDays(wk, 7); drawPanel(); }, wk < monday(today)),
        el('div', { class: 'lt-sum' }, el('span', { class: 'lt-mid num', text: fmtMin(wkSum) }), el('span', { class: 'small muted', text: short(wk) + ' to ' + short(wkKeys[6]) + ', minutes each day' })),
        bars(wkKeys, wkKeys.map(function (k) { return DOW1[dow(k)]; }), today)),
      el('section', { class: 'lt-sec' },
        stepper(mo === monthStart(today) ? 'This month' : MON[+mo.slice(5, 7) - 1] + ' ' + mo.slice(0, 4),
          function () { view.month = monthAdd(mo, -1); drawPanel(); },
          function () { var n = monthAdd(mo, 1); view.month = n >= monthStart(today) ? null : n; drawPanel(); }, mo < monthStart(today)),
        el('div', { class: 'lt-sum' }, el('span', { class: 'lt-mid num', text: fmtMin(moSum) }),
          el('span', { class: 'small muted', text: MON[+mo.slice(5, 7) - 1] + ': ' + learnDays + (learnDays === 1 ? ' day' : ' days') + ' with learning' + (learnDays ? ', ' + fmtMin(moSum / learnDays) + ' a day on those days' : '') })),
        el('div', { class: 'lt-weeks' }, weeks.map(function (w) {
          var fut = w.from > today;
          return el('div', { class: 'lt-wrow' + (fut ? ' fut' : '') },
            el('span', { text: short(w.from) + (w.to !== w.from ? ' to ' + +w.to.slice(8) : '') }),
            el('span', { class: 'num', text: fut ? '' : fmtMin(w.sec) }));
        }))),
      el('p', { class: 'lt-rule small muted', text: (counting() ? 'Counts' : 'Counts ' + who + '’s') + ' time while the hub is open and in use: taps, typing, writing on the pad, scrolling. After 90 seconds with nothing, the clock stops and those 90 seconds are not counted. It starts again at the next tap. A new day starts at midnight.' }));
    panel.replaceChildren(body);
  }
  function openPanel() {
    if (panel) return;
    view = { week: null, month: null };
    panel = el('div', { class: 'lt-panel', role: 'dialog', 'aria-label': 'Learning time' });
    var shade = el('div', { class: 'lt-shade', onclick: closePanel });
    panel._shade = shade;
    document.body.append(shade, panel);
    if (badge) badge.setAttribute('aria-expanded', 'true');
    drawPanel();
  }
  function closePanel() {
    if (!panel) return;
    panel._shade.remove(); panel.remove(); panel = null;
    if (badge) { badge.setAttribute('aria-expanded', 'false'); badge.focus(); }
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && panel) closePanel(); });

  // ---------- wiring ----------
  var lastMove = 0;
  function onAct(e) {
    if (e.type === 'pointermove') { if (!e.buttons) return; var t = Date.now(); if (t - lastMove < 1000) return; lastMove = t; }
    activity();
  }
  ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel', 'scroll', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, onAct, { capture: true, passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    visible = document.visibilityState !== 'hidden';
    if (!visible) { pause(); saveLocal(); flush(); }
    else { lastAct = null; activity(); }
    paint();
  });
  window.addEventListener('pagehide', function () { pause(); saveLocal(); flush(); });

  var started = false;
  function start() {
    if (started) return; started = true;
    loadLocal(); subscribe();
    if (visible) activity();
    paint();
    setInterval(function () { paint(); if (panel && panel.querySelector('.lt-big')) { var k = dayOf(nowSec()); panel.querySelector('.lt-big').textContent = fmtMin(daySec(k)); var st = panel.querySelector('.lt-state'); var s = stateNow(); st.dataset.state = s; st.lastChild.textContent = WORD[s]; } }, 1000);
    setInterval(function () { saveLocal(); flush(); if (counting()) orphans(); }, FLUSH_MS);
    if (counting()) setTimeout(orphans, 5000);
  }
  H.store.ready.then(function () {
    (function wait() { if (me().role) start(); else setTimeout(wait, 1000); })();
  });
  H.learntime = { IDLE_SEC: IDLE_SEC, union: union, dayOf: dayOf, daySec: daySec, open: openPanel, close: closePanel, _act: activity, _flush: flush, _local: function () { return local; } };
})();
