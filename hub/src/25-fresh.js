
/* 17 Dec 2026: an open page moves to the new version by itself. An old open page was the cause of the 4 Dec
   overwrite, and nothing made one reload. The stamp below is this page's build; hub/version.json holds the newest. */
(function () {
  var BUILD = '20261217f', next = null, lastCheck = 0, lastTouch = Date.now(), timer = null;
  window.HUB_BUILD = BUILD;
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (t) { document.addEventListener(t, function () { lastTouch = Date.now(); }, { capture: true, passive: true }); });
  var lastInput = 0;                       // when someone last typed in a box
  document.addEventListener('input', function (e) { var t = e.target; if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName || '')) lastInput = Date.now(); }, { capture: true, passive: true });
  function typed() {                       // someone typed in the last 30 minutes and a text box still holds text (a note, a score not saved yet): never reload over it.
    if (!lastInput || Date.now() - lastInput > 30 * 60000) return false;   // It goes by the text, not the box: a screen that is drawn again puts the text in a new box.
    var b = document.querySelectorAll('textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=hidden]):not([type=range]):not([type=file]):not([type=color])');
    for (var i = 0; i < b.length; i++) if (String(b[i].value || '') !== '') return true;
    return false;
  }
  function busy() {
    var H = window.Hub, a = document.activeElement, tabs = document.getElementById('hubTabs');
    if (!H || !H.store || H.store.pending > 0 || H.store.failed > 0 || H.store.owed) return true;       // something is not saved yet
    if (H.ls && H.ls.keys && H.ls.keys('attq.').length) return true;
    if (!tabs || tabs.hidden) return true;                                                              // inside a lesson, test, reading activity or writing step
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || ''))) return true;   // a text box is in use
    if (typed()) return true;                                                                           // typed text still on the page (review 32)
    if (document.querySelector('.spad.full') || document.querySelector('.chatp:not([hidden])')) return true;   // the big pad or the helper is open
    return Date.now() - lastTouch < 20000;                                                              // touched in the last 20 s
  }
  function tryReload() {
    if (!next || busy()) return;
    try { if (sessionStorage.getItem('hub.reloadFor') === next) { clearInterval(timer); timer = null; return; } sessionStorage.setItem('hub.reloadFor', next); } catch (e) { return; }   // once per new build; timer = null so a later build starts the watch again
    location.replace(location.pathname + '?b=' + encodeURIComponent(next) + location.hash);
  }
  function check() {
    lastCheck = Date.now();
    if (!window.fetch || !window.HUB_CFG) return;
    fetch('version.json?t=' + lastCheck, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var b = j && typeof j.build === 'string' ? j.build : '';
      if (!/^[0-9a-z.]{6,24}$/.test(b) || b === BUILD) return;
      next = b; if (!timer) timer = setInterval(tryReload, 5000); tryReload();
    }).then(null, function () { /* offline or no file: stay on this version */ });
  }
  setTimeout(check, 60000); setInterval(check, 15 * 60000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 5 * 60000) check(); });
  window.HubFresh = { build: BUILD, check: check, next: function () { return next; } };
})();
