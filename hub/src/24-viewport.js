
/* 17 Dec 2026: keep pinned items on the screen when iPhone Safari leaves visualViewport.offsetTop at the keyboard's
   height after the keyboard closes (see the stylesheet's html.vv-shift rules). Also saves the screen numbers on a
   parent's or tutor's device, so the cause can be confirmed from the database. */
(function () {
  var vv = window.visualViewport, root = document.documentElement, cur = 0, raf = 0, nudged = 0, poll = null;
  var TRIG = 60, REC = 24, held = 0, holdT = null;   // 17 Dec evening: the phones reported 10 to 21 px during ordinary scrolling; from REC the numbers are saved, from TRIG the bars are moved
  function isText(a) {
    return !!a && !!a.tagName && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' ||
      (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color|image|hidden)$/i.test(a.type || '')));
  }
  function typing() { return isText(document.activeElement); }
  function adult() { var m = window.HUB_ME || {}; return m.role === 'parent' || m.role === 'tutor'; }
  function phone() {                     // the dock's own test: a touch screen whose short side is 600 px or less
    var sc = window.screen || {}, side = Math.min(sc.width || 9999, sc.height || 9999);
    return side <= 600 && !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  }
  function cfg() { try { return (window.Hub && Hub.store && Hub.store.col('config').get('hub')) || {}; } catch (e) { return {}; } }
  function offset() {
    // adults' touch screens only (review 29): his iPad keeps today's placement; config/hub.vvShift = false turns it off
    if (!vv || !adult() || !phone() || cfg().vvShift === false) return 0;
    if (typing() || Math.abs((vv.scale || 1) - 1) > 0.001) return 0;
    var o = Math.round(vv.offsetTop || 0);
    return o >= TRIG ? o : 0;
  }
  function apply(why) {
    raf = 0;
    var o = offset();
    if (!o) held = 0;
    else if (!cur) {                     // not moved yet: the offset must hold for half a second (a scroll bounce does not)
      if (!held) held = Date.now();
      var left = 500 - (Date.now() - held);
      if (left > 0) { clearTimeout(holdT); holdT = setTimeout(soon, left + 10); return; }
    }
    if (o === cur) return;
    var was = cur; cur = o;
    if (o) root.style.setProperty('--vvo', o + 'px'); else root.style.removeProperty('--vvo');
    root.classList.toggle('vv-shift', o > 0);
    if (!was !== !o) {                   // the move turned on or off (not each small change while it is on)
      note(o ? 'shift' : 'clear');
      clearInterval(poll); poll = o ? setInterval(soon, 1000) : null;   // iOS reports offsetTop late: look again while moved
    }
  }
  function soon() { if (!raf) raf = (window.requestAnimationFrame || setTimeout)(function () { apply(); }); }
  // the keyboard closed: if the offset is still there, nudge the scroll by 1 px and back, then measure again
  function closed() {
    soon(); note('kbclose');
    if (offset() && Date.now() - nudged > 2000) {
      nudged = Date.now(); var x = window.scrollX, y = window.scrollY;
      try { window.scrollTo(x, y > 0 ? y - 1 : y + 1); window.scrollTo(x, y); } catch (e) { /* ignore */ }   // up first: moves at the end of the page
      setTimeout(soon, 200); setTimeout(function () { note('nudged'); }, 250);
    }
  }
  // ---- screen numbers for the parent's and tutor's devices ----
  var samples = [], probe = null, dev = '', visit = '', lastScrollNote = 0, scrollT = null, seen = false, writes = 0, scrollNotes = 0;
  var DIAG_END = Date.parse('2027-02-01T05:00:00Z');
  function who() { var m = window.HUB_ME || {}; return m.role === 'parent' || m.role === 'tutor' ? m.role : ''; }
  function note(why) {
    var r = who(), d0 = window.Hub && Hub.store && Hub.store._db;
    if (!r || !vv || !d0 || !window.HUB_CFG || Date.now() > DIAG_END || cfg().vvDiag === false) return false;
    try {
      if (!probe) { probe = document.createElement('div'); probe.className = 'vv-probe'; probe.setAttribute('aria-hidden', 'true'); document.body.appendChild(probe); }
      if (!dev) { try { dev = localStorage.getItem('hub.vvdev') || ''; if (!dev) { dev = Math.random().toString(36).slice(2, 6); localStorage.setItem('hub.vvdev', dev); } } catch (e) { dev = 'x'; } }
      var ua = String(navigator.userAgent || ''), bits = ua.match(/iPhone OS [\d_]+|iPad|CPU OS [\d_]+|Android [\d.]+|Chrome\/\d+|CriOS\/\d+|Version\/[\d.]+|Mobile/g) || [];
      samples.push({ at: new Date().toISOString(), why: why, ih: window.innerHeight, shh: root.scrollHeight, iw: window.innerWidth, vh: Math.round(vv.height), vt: Math.round(vv.offsetTop),
        pt: Math.round(vv.pageTop || 0), sy: Math.round(window.scrollY), sc: Math.round((vv.scale || 1) * 1000) / 1000, ch: root.clientHeight,
        dvh: probe.offsetHeight, sh: screen.height, app: !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone),
        typing: typing(), shift: cur, dock: root.classList.contains('spad-dock') ? (root.getAttribute('data-dock') || 'half') : '' });
      if (samples.length > 12) samples.splice(1, samples.length - 12);   // the visit's first sample and the latest 11
      var last = samples[samples.length - 1];
      if (!last.typing && last.sc === 1 && (last.vt >= REC || last.ih - last.vh >= REC)) seen = true;
      if (!seen) return true;                // nothing has looked wrong this visit: keep the samples, write nothing
      if (writes >= 12) return true;         // at most 12 writes a visit (review 30)
      writes++;
      var d = new Date(), two = function (n) { return ('0' + n).slice(-2); }, day = d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate());
      if (!visit) visit = two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) + Math.random().toString(36).slice(2, 4);   // one row per visit
      // straight to the database, not through Hub.store, so saving never repaints the page
      Promise.resolve(d0.doc('diag/vv-' + r + '-' + day + '-' + dev + '-' + visit).set({ kind: 'viewport', role: r, dev: dev, ua: bits.join(' ').slice(0, 120), samples: samples.slice() }))
        .catch(function () { /* screen numbers only: nothing to keep */ });
      return true;
    } catch (e) { return false; }
  }
  // the end of a scroll with the numbers looking wrong and nothing typed: save them (at most one every 5 s)
  function scrolled() {
    soon(); clearTimeout(scrollT);
    scrollT = setTimeout(function () {
      if (typing() || Date.now() - lastScrollNote < 5000 || scrollNotes >= 3 || Math.abs((vv.scale || 1) - 1) > 0.001) return;
      var off = function () { return Math.round(vv.offsetTop || 0) >= REC || window.innerHeight - vv.height >= REC; };
      if (off()) setTimeout(function () { if (!typing() && off() && Date.now() - lastScrollNote >= 5000) { lastScrollNote = Date.now(); scrollNotes++; note('scroll'); } }, 500);   // still off half a second later
    }, 400);
  }
  if (vv) {
    vv.addEventListener('resize', soon); vv.addEventListener('scroll', soon);
    window.addEventListener('scroll', scrolled, { passive: true });
    window.addEventListener('pageshow', soon);
    document.addEventListener('visibilitychange', function () { soon(); setTimeout(soon, 500); });
    document.addEventListener('focusin', function () { setTimeout(soon, 60); });
    document.addEventListener('focusout', function (e) {     // a text box lost the focus: the keyboard is closing
      if (!isText(e.target)) return;
      setTimeout(function () { if (!typing()) closed(); else soon(); }, 450);
    });
    var hello = setInterval(function () { soon(); if (who() && note('load')) clearInterval(hello); }, 1500);   // also looks once signed in
    setTimeout(function () { clearInterval(hello); }, 60000);
    soon();
  }
  window.HubViewport = { typing: typing, offset: function () { return cur; }, refresh: soon };
})();
