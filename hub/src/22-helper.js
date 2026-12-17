
/* Math helper (live since 30 Nov 2026; rebuilt 17 Dec 2026 after Taimoor said it could not explain and needed a
   serious overhaul). A round chat icon sits next to the question count in lessons and catch-up sets, never in a test.
   The helper is a sheet along the bottom of the screen; Shrink turns it into one bar so he can write on his pad.
   He talks to it: one tap on the big mic, and after each reply it listens again by itself (where the browser allows;
   otherwise one tap per turn). He can also type. It explains the idea with a worked example in other numbers, checks
   the steps he says or writes, never gives or confirms a final answer, and reads every reply aloud.
   It speaks up on its own, at most once per reason on a question: after a wrong first try ("Want me to explain part
   a?"), and after about 3 minutes on a question with no Check and no writing on his pad for a minute. Nothing is sent
   until he taps Yes. It stays quiet while his tutor has the same set open on her device (her page says so every 15 s).
   Up to 8 helper replies per question, saved as nudges/<lessonId>.<qid>.n1 to n8. A parent or the tutor opens the
   same icon to read his chat and to try the helper on his pad. Every helper reply counts against independence. */
(function () {
  'use strict';
  var PER_Q = 8, state = {}, panel = null, live = null, cur = null, mini = false;
  var STUCK_MS = 180000, QUIET_MS = 60000, TUTOR_FRESH = 45000;
  var OOPS = 'The helper could not answer just now. Try the hint, or ask your tutor.';
  var NET = 'Cannot reach the hub. Check the connection and try again.';
  var MICTIP = 'To talk, tap in the box and use the mic on the keyboard.';
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>';
  var MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  var touch = window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;
  function client() { return window.HUB_AUTH && window.HUB_AUTH.client; }
  function role() { return window.HUB_ME && window.HUB_ME.role; }
  function adult() { var r = role(); return r === 'parent' || r === 'tutor'; }
  function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { var b = mk('button', cls, text); b.type = 'button'; if (fn) b.onclick = fn; return b; }
  function pref(k, v) { try { if (v === undefined) return localStorage.getItem('nlh.chat.' + k); localStorage.setItem('nlh.chat.' + k, v); } catch (e) { return null; } }
  function call(body) {
    var c = client(); if (!c) return Promise.resolve({ ok: false, error: 'Sign in first.' });
    body.v = 8;                         // this page shows worked examples apart from the reply text
    return c.functions.invoke('pad-nudge', { body: body }).then(function (r) {
      if (r && r.error) {
        if (r.error.name === 'FunctionsFetchError') return { ok: false, error: NET };
        var res = r.error.context;
        return res && res.json ? res.json().then(function (j) { return j && j.error ? j : { ok: false, error: OOPS }; }, function () { return { ok: false, error: OOPS }; }) : { ok: false, error: OOPS };
      }
      return (r && r.data) || { ok: false, error: OOPS };
    }, function () { return { ok: false, error: NET }; });
  }

  // ---- voice out. iPad Safari speaks only after a tap: a silent utterance on the first tap keeps the voice open.
  function unlockVoice() { try { if (window.speechSynthesis) { var u = new SpeechSynthesisUtterance('.'); u.volume = 0; speechSynthesis.speak(u); } } catch (e) { /* no voice */ } }
  var voiceOpen = false;
  document.addEventListener('pointerdown', function () { if (!voiceOpen && role() === 'student') { voiceOpen = true; unlockVoice(); } }, { capture: true, passive: true });
  var talkGen = 0;
  // done() runs once when the reply has been read (or at once when there is no voice), so the mic can open after it
  // and never hears the helper's own voice. Some browsers never fire onend: a timer from the length covers that.
  function speak(t, done) {
    var gen = ++talkGen, fired = false;
    function end() { if (fired || gen !== talkGen) return; fired = true; if (done) done(); }
    try {
      if (!window.speechSynthesis || !t || pref('voice') === 'off') { setTimeout(end, 0); return; }
      speechSynthesis.cancel();
      setTimeout(function () {
        if (gen !== talkGen) return;
        var u = new SpeechSynthesisUtterance(t); u.rate = 0.92; u.onend = end; u.onerror = end;
        speechSynthesis.speak(u);
        setTimeout(end, 2500 + String(t).split(/\s+/).length * 500);
      }, 60);
    } catch (e) { setTimeout(end, 0); }
  }
  function whenQuiet(fn, n) {
    var g = talkGen;
    try { if (window.speechSynthesis && speechSynthesis.speaking && (n || 0) < 40) { setTimeout(function () { if (g === talkGen) whenQuiet(fn, (n || 0) + 1); }, 300); return; } } catch (e) { /* no voice */ }
    fn();
  }
  function hush() { talkGen++; try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* no voice */ } }

  // ---- voice in
  var Rec = window.SpeechRecognition || window.webkitSpeechRecognition, rec = null, micOff = false;
  function voiceMode() { return !adult() && !!Rec && !micOff && pref('mode') !== 'type'; }

  // ---- his tutor: while her page has a set open it says so every 15 s; offers stay quiet for that set
  var tutorAt = {}, tutorWatching = false;
  function watchTutor() {
    if (tutorWatching || role() !== 'student' || !window.HubScratch || !HubScratch.tutorSeen) return;
    tutorWatching = !!HubScratch.tutorSeen(function (id) { if (id) tutorAt[id] = Date.now(); else tutorAt = {}; });
  }
  function tutorHere(lessonId) { return Date.now() - (tutorAt[lessonId] || 0) < TUTOR_FRESH; }
  var tutorSays = null;
  function tutorTell(lessonId) {      // her page: the set she has open, or null once she leaves it
    if (role() !== 'tutor' || !window.HubScratch || !HubScratch.tutorOpen) return;
    if (tutorSays === lessonId) return;
    tutorSays = lessonId; HubScratch.tutorOpen(lessonId);
  }

  // ---- his work on the question: any Check or any writing on his pad counts as progress
  var workedAt = Date.now();
  document.addEventListener('pointerdown', function (e) { var t = e.target; if (t && t.closest && t.closest('.spad-surf, .parts')) workedAt = Date.now(); }, { capture: true, passive: true });
  ['input', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { var t = e.target; if (t && t.closest && t.closest('.parts, .spad')) workedAt = Date.now(); }, { capture: true, passive: true });
  });

  function load(s) {
    if (s.loading) return;
    s.loading = true; s.loadFail = false;
    call({ action: 'list', lessonId: s.o.lessonId, qid: s.o.qid }).then(function (j) {
      s.loading = false;
      if (j && j.ok) { s.list = j.list || []; s.left = j.left; }
      else { s.loadFail = true; s.msg = (j && j.error) || OOPS; }
      refresh(s);
    });
  }
  function st(o) {
    var s = state[o.key] = state[o.key] || { list: null, left: PER_Q, busy: false, loading: false, msg: '', tries: [], firstSeen: Date.now(), unread: false,
      draft: '', offer: null, offered: {}, heard: '', talk: false, listening: false };
    s.o = o;
    if (!s.list) load(s);
    return s;
  }
  function refresh(s) { if (s.btn) paintBtn(s); if (cur === s) paintPanel(); }
  function paintBtn(s) {
    var b = s.btn; b.innerHTML = ICON;
    var n = (s.list || []).length, label;
    if (adult()) { if (n) b.append(mk('span', 'dot', String(n))); label = 'His chat with the math helper' + (n ? ', ' + n + ' replies' : ''); }
    else {
      if (s.unread || (s.offer && cur !== s)) b.append(mk('span', 'dot'));
      label = s.unread ? 'Math helper: a new reply is waiting' : 'Math helper: ask for help';
    }
    b.setAttribute('aria-label', label); b.title = label;
  }

  function withButton(right, o) {
    if (!role()) return right;
    if (role() === 'tutor') tutorTell(o.lessonId);
    var fresh = o.key !== lastKey;
    if (fresh) { lastKey = o.key; workedAt = Date.now(); if (state[o.key]) state[o.key].firstSeen = Date.now(); }
    if (!adult() && o.done) { if (cur && cur.o.key === o.key) close(); var d = state[o.key]; if (d) { d.o = o; d.offer = null; } return right; }
    watchTutor();
    var s = st(o);
    if (cur && cur !== s) close();
    var b = mk('button', 'chat-btn'); b.type = 'button';
    b.onclick = function () { unlockVoice(); open(s); };
    s.btn = b; paintBtn(s);
    if (!adult()) {
      var w0 = (o.wrong || [])[0];      // a part he got wrong on his first try, just now: offer once for that question
      if (w0 != null && !s.offered.wrong && Date.now() - (Date.parse(o.wrongAt || '') || 0) < 60000) setTimeout(function () { offer(s, 'wrong', w0); }, 400);
    }
    var w = mk('span', 'chat-wrap'); w.append(right, b);
    return w;
  }
  var lastKey = null;

  // An offer opens the sheet with one question and two answers. Nothing goes to the helper until he taps Yes.
  function onScreen(b) { return !!b && document.body.contains(b) && b.getClientRects().length > 0; }   // a view he left is hidden, not removed
  function canOffer(s) {
    return !adult() && !!s.list && s.left > 0 && !s.busy && !s.o.done && onScreen(s.btn)
      && document.visibilityState !== 'hidden' && !(cur === s && !mini) && !tutorHere(s.o.lessonId);
  }
  function offer(s, why, part) {
    if (s.offered[why] || !canOffer(s)) return;
    var asked = (s.list || []).length && Date.now() - Date.parse(s.list[s.list.length - 1].at || 0) < STUCK_MS;
    if (asked) return;                       // he used the helper on this question in the last 3 minutes
    s.offered[why] = true;
    var what = part && part !== '_' ? 'part ' + part : 'this one';
    s.offer = { why: why, text: why === 'wrong' ? 'Want me to explain ' + what + '? I can show you the idea with a different example.'
      : 'Stuck on this one? Want me to explain it? I can show you the idea with a different example.' };
    mini = true; open(s, true);
    if (live) live.textContent = s.offer.text;
    speak(s.offer.text);
  }
  setInterval(function () {                 // about 3 minutes on a question with no Check and no writing for a minute
    var s = null; Object.keys(state).forEach(function (k) { var x = state[k]; if (onScreen(x.btn)) s = x; });
    if (!s || adult() || s.offered.stuck || !s.list || s.list.length) return;
    if (Date.now() - s.firstSeen >= STUCK_MS && Date.now() - workedAt >= QUIET_MS) offer(s, 'stuck');
  }, 15000);

  function ensurePanel() {
    if (panel) return panel;
    panel = mk('div', 'chatp'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Math helper');
    live = mk('div', 'sr-only'); live.setAttribute('aria-live', 'polite'); live.setAttribute('role', 'status');
    document.body.append(panel, live);
    // iPad: keep the sheet above the on-screen keyboard
    var vv = window.visualViewport;
    if (vv) {
      var fit = function () {
        if (!panel || panel.hidden) return;
        // only while a text box has the focus: iPhone Safari can keep the keyboard's height after it closes (17 Dec)
        var typing = window.HubViewport ? HubViewport.typing() : true;
        var gap = typing ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
        panel.style.bottom = gap ? Math.round(gap) + 'px' : '';
        var room0 = typing ? vv.height : window.innerHeight;   // a stuck keyboard height does not shrink the sheet
        panel.style.maxHeight = mini ? '' : Math.max(220, Math.min(720, Math.round(room0 * 0.66))) + 'px';
      };
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); panel._fit = fit;
      document.addEventListener('focusout', function () { setTimeout(fit, 60); });
      document.addEventListener('focusin', function () { setTimeout(fit, 60); });
    }
    return panel;
  }
  function open(s, byOffer) {
    if (cur && cur !== s) { var keep = mini; close(); mini = keep; }
    cur = s; ensurePanel().hidden = false; s.unread = false;
    if (!byOffer) mini = false;
    if (!byOffer && s.offer) s.offer.seen = true;
    paintBtn(s);
    if (adult()) { s.list = s.list || null; load(s); }
    paintPanel(!byOffer); if (panel._fit) panel._fit();
  }
  function close() {
    var s = cur; cur = null; mini = false;
    stopTalk(s);
    if (s) s.offer = null;
    if (panel) { panel.hidden = true; panel.classList.remove('mini'); }
    room();
    if (s && s.btn && document.body.contains(s.btn)) { paintBtn(s); s.btn.focus({ preventScroll: true }); }
  }
  // While the bar is up, the page gets room under it, and his feedback is scrolled clear of it.
  function room() {
    var h = panel && !panel.hidden && mini ? Math.round(panel.getBoundingClientRect().height) : 0;
    document.body.style.paddingBottom = h ? h + 'px' : '';
    return h;
  }
  function clearFeedback() {
    if (!room() || adult()) return;
    var top = panel.getBoundingClientRect().top, worst = 0;
    ['#qfb', '#qcard .parts'].forEach(function (q) { var e = document.querySelector(q); if (!e) return; var r = e.getBoundingClientRect(); if (r.height && r.top < top && r.bottom > top - 8) worst = Math.max(worst, r.bottom - top + 12); });
    if (worst) window.scrollBy(0, worst);
  }
  function shrink(on) { mini = on; paintPanel(!on); if (panel._fit) panel._fit(); room(); }

  function exampleBox(lines) {
    if (!lines || !lines.length) return null;
    var b = mk('div', 'ch-ex'); b.append(mk('span', 'ch-tag', 'Example'));
    lines.forEach(function (l) { b.append(mk('div', '', String(l))); });
    return b;
  }
  function botMsg(n, i, hearLabel) {
    var m = mk('div', 'ch-msg bot');
    if (n.tag) m.append(mk('span', 'ch-tag', n.tag));
    m.append(mk('div', '', n.nudge));
    var ex = exampleBox(n.example); if (ex) m.append(ex);
    if (n.say || n.nudge) {
      var h = btn('linkbtn', 'Hear it', function () { unlockVoice(); if (cur) { stopTalk(cur); paintPanel(); } speak(n.say || n.nudge); });
      h.setAttribute('aria-label', hearLabel + (i + 1)); m.append(h);
    }
    return m;
  }
  function hisMsg(n) {
    var m = mk('div', 'ch-msg me');
    if (n.via === 'voice') m.append(mk('span', 'ch-tag', adult() ? 'By voice' : 'You said'));
    m.append(mk('div', '', n.intent === 'explain' ? (adult() ? 'He tapped Yes, explain' : 'Yes, explain') : (n.his || 'Help me.')));
    return m;
  }

  function paintPanel(focus) {
    var s = cur; if (!s || !panel) return;
    var micHad = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('ch-bigmic'));
    panel.classList.toggle('mini', mini);
    panel.replaceChildren();
    if (mini) { paintMini(s); return; }
    room();
    var A = adult(), left = A ? 0 : s.left;
    var head = mk('div', 'ch-head');
    var title = mk('strong', '', A ? 'His chat with the helper, ' + s.o.label : 'Math helper'); title.tabIndex = -1;
    head.append(title);
    if (!A) head.append(mk('span', 'ch-left', (s.talk ? 'talking · ' : '') + (s.list ? (PER_Q - left) + ' of ' + PER_Q + ' for this question' : '')));
    if (!A) head.append(btn('ch-hb', 'Shrink', function () { shrink(true); }));
    var x = btn('ch-hb', 'Close', close); x.setAttribute('aria-label', 'Close the helper'); head.append(x);
    panel.append(head);
    var body = mk('div', 'ch-body');
    if (!s.list && s.loading) body.append(mk('p', 'ch-meta', 'Loading...'));
    else if (s.loadFail && !s.list) body.append(btn('btn ghost', 'Try again', function () { s.msg = ''; load(s); paintPanel(); }));
    else if (s.list && !s.list.length && !A && !s.offer) body.append(mk('div', 'ch-msg bot', 'Hi! Try the question on your pad first. When you are stuck, tap the mic and tell me, or tap Help me. I can explain the idea with an example and check your steps. I never give the answer: Check does that.'));
    else if (s.list && !s.list.length && A) body.append(mk('p', 'ch-meta', 'He has not asked the helper on this question.'));
    (s.list || []).forEach(function (n, i) { body.append(hisMsg(n), botMsg(n, i, 'Hear reply ')); });
    if (s.offer && !A) {
      body.append(botMsg({ tag: s.offer.why === 'wrong' ? 'Helper, on its own after your first try' : 'Helper, on its own', nudge: s.offer.text, say: s.offer.text }, 0, 'Hear the offer '));
      body.append(offerChips(s));
    }
    if (s.busy) { body.append(hisMsg(s.pendingMsg || { his: 'Help me.' })); body.append(mk('div', 'ch-msg bot', A ? 'Looking at his pad...' : 'Looking at your pad...')); }
    else if (s.listening && s.heard) body.append(mk('div', 'ch-msg me ch-live', s.heard));
    if (A) {
      body.append(mk('p', 'ch-meta', 'Test chat below: it uses his pad and does not count for him.'));
      s.tries.forEach(function (t, i) {
        body.append(hisMsg(t));
        var m = botMsg(t, i, 'Hear test reply ');
        m.append(mk('div', 'ch-meta', (t.model === 'haiku' ? 'Smaller model' : 'Sonnet') + ' test | ' + (t.kind ? t.kind + ' | ' : '') + 'it read: ' + (t.read || 'nothing') + ' | slip: ' + (t.slip || 'none') + (t.guarded ? ' | broke a rule twice (' + (t.why || '') + '), safe fallback shown' : t.retried ? ' | first reply broke a rule (' + t.why + ')' : '') + (t.ms ? ' | ' + Math.round(t.ms / 1000) + ' s' : '')));
        body.append(m);
      });
    }
    if (s.msg) body.append(mk('p', 'ch-meta', s.msg));
    panel.append(body);
    panel.append(A || !voiceMode() ? typeFoot(s) : voiceFoot(s));
    body.scrollTop = body.scrollHeight;
    if (micHad && !focus) { var bm = panel.querySelector('.ch-bigmic'); if (bm) bm.focus({ preventScroll: true }); }
    if (focus) {
      var f = touch ? title : (panel.querySelector('.ch-bigmic:not([disabled])') || panel.querySelector('textarea:not([disabled])') || x);
      if (f && f.focus) f.focus({ preventScroll: true });
    }
  }
  function offerChips(s) {
    var chips = mk('div', 'ch-chips');
    chips.append(btn('ch-chip on', 'Yes, explain', function () { unlockVoice(); s.offer = null; mini = false; ask(s, '', { intent: 'explain' }); }),
      btn('ch-chip', 'I\u2019ll keep trying', function () { s.offer = null; s.offered.wrong = s.offered.stuck = true; hush(); close(); }));
    return chips;
  }
  function paintMini(s) {
    var bar = mk('div', 'ch-mini');
    var last = s.list && s.list.length ? s.list[s.list.length - 1].nudge : '';
    var line = s.busy ? 'Looking at your pad...' : s.listening ? 'Listening. Talk when you are ready.' : s.offer ? s.offer.text : s.msg || last;
    bar.append(mk('strong', '', s.listening ? 'Math helper is listening' : 'Math helper'), mk('span', 'ch-mline' + (s.offer && !s.listening ? ' full' : ''), line || ''));
    if (s.listening) bar.append(btn('ch-hb', 'Stop', function () { stopTalk(s); paintPanel(); }));
    else if (voiceMode() && s.left > 0 && !s.busy && s.list) {
      var bm = mk('button', 'ch-mic'); bm.type = 'button'; bm.innerHTML = MIC; bm.setAttribute('aria-label', 'Talk to the helper');
      bm.onclick = function () { unlockVoice(); s.talk = true; hush(); listen(s, true); };
      bar.append(bm);
    }
    bar.append(btn('ch-hb', 'Open', function () { shrink(false); }));
    panel.append(bar);
    if (s.offer && !s.busy) { var row = mk('div', 'ch-mini ch-offer'); row.append(offerChips(s)); panel.append(row); }
    requestAnimationFrame(clearFeedback);
  }

  function voiceFoot(s) {
    var foot = mk('div', 'ch-foot ch-voice'), room = s.left > 0 && !!s.list;
    var big = mk('button', 'ch-bigmic' + (s.listening ? ' on' : '')); big.type = 'button'; big.innerHTML = MIC;
    big.setAttribute('aria-label', s.listening ? 'Stop listening' : 'Talk to the helper'); big.setAttribute('aria-pressed', s.listening ? 'true' : 'false');
    big.disabled = s.busy || !room;
    big.onclick = function () { unlockVoice(); if (s.listening || s.talk) { stopTalk(s); paintPanel(); } else { s.talk = true; hush(); listen(s, true); } };
    var words = mk('div', 'ch-vtext');
    var line = !room ? (s.list ? 'That is all the help for this question.' : '') : s.busy ? 'Looking at your pad...' : s.listening ? 'Listening\u2026' : s.talk ? 'Reading it out\u2026' : 'Tap the mic and talk to me';
    words.append(mk('div', 'ch-vst' + (s.listening ? ' on' : ''), line));
    words.append(mk('div', 'ch-meta', s.listening ? 'Talk to me, or tap Stop. I read every reply out loud.' : 'Or tap Help me. I read every reply out loud.'));
    var help = btn('btn ghost ch-help', 'Help me', function () { unlockVoice(); stopTalk(s); ask(s, ''); });
    help.disabled = s.busy || !room;
    var type = btn('ch-hb', 'Type instead', function () { stopTalk(s); pref('mode', 'type'); paintPanel(true); });
    foot.append(big, words, help, type);
    return foot;
  }
  function typeFoot(s) {
    var foot = mk('div', 'ch-foot'), A = adult(), room = A ? true : s.left > 0;
    if (!s.list && !A) return foot;
    var r2 = mk('div', 'ch-row');
    var ta = mk('textarea'); ta.rows = 2; ta.maxLength = 300; ta.value = s.draft || '';
    ta.placeholder = room ? (A ? 'Test it: type or talk as he would. Then Send.' : 'Type, or tap the mic and talk. Then Send.') : 'That is all the help for this question.';
    ta.setAttribute('aria-label', 'Your message to the helper');
    ta.disabled = s.busy || !room;
    r2.append(ta);
    var send = btn('btn', 'Help me'); send.disabled = s.busy || !room;
    function label() { send.textContent = ta.value.trim() ? 'Send' : 'Help me'; }
    ta.oninput = function () { s.draft = ta.value; label(); };
    if (Rec && !micOff) {
      var mic = mk('button', 'ch-mic' + (rec ? ' on' : '')); mic.type = 'button'; mic.innerHTML = MIC;
      mic.setAttribute('aria-label', rec ? 'Stop listening' : 'Talk to the helper'); mic.setAttribute('aria-pressed', rec ? 'true' : 'false');
      mic.disabled = s.busy || !room;
      mic.onclick = function () { unlockVoice(); if (rec) stopMic(); else dictate(s, mic, label); };
      r2.append(mic);
    }
    label();
    send.onclick = function () { unlockVoice(); abortMic(); if (A) tryIt(s, 'sonnet', ta.value); else ask(s, ta.value, { via: s.dictated ? 'voice' : '' }); };
    r2.append(send); foot.append(r2);
    var opts = mk('div', 'ch-opts');
    var lab = mk('label', ''); var cb = mk('input'); cb.type = 'checkbox'; cb.checked = pref('voice') !== 'off';
    cb.onchange = function () { pref('voice', cb.checked ? 'on' : 'off'); if (!cb.checked) hush(); };
    lab.append(cb, document.createTextNode(' Read replies aloud'));
    opts.append(lab);
    if (!A && Rec && !micOff) opts.append(btn('ch-hb', 'Talk instead', function () { pref('mode', 'talk'); paintPanel(true); }));
    opts.append(mk('span', '', A ? 'Test turns: ' + s.tries.length : s.left + ' left on this question'));
    foot.append(opts);
    if (!Rec || micOff) foot.append(mk('p', 'ch-meta', MICTIP));
    return foot;
  }

  // Talking: listen once; what he says goes to the helper as soon as he stops; the reply is read; then listen again.
  // A browser that will not open the mic without a tap ends the loop: he taps the mic for his next turn. After
  // two turns without a tap it waits for one, so a TV or talk in the room cannot use up his replies on its own.
  function listen(s, tapped) {
    var me;
    if (!s.talk || cur !== s || s.busy || s.left <= 0) return;
    s.auto = tapped ? 0 : (s.auto || 0) + 1;
    if (s.auto > 2) { s.talk = false; s.msg = 'Tap the mic to keep talking.'; paintPanel(); return; }
    try { me = rec = new Rec(); } catch (e) { rec = null; micOff = true; s.talk = false; s.msg = MICTIP; paintPanel(); return; }
    me.lang = 'en-US'; me.interimResults = true; me.continuous = false;
    var said = '';
    s.listening = true; s.heard = ''; s.msg = '';
    me.onresult = function (e) {
      if (rec !== me) return;
      var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      said = t; s.heard = t.slice(0, 300); if (cur === s) paintPanel();
    };
    me.onerror = function (e) {
      if (rec !== me) return;
      var code = e && e.error;
      if (code === 'aborted') return;
      if (code === 'not-allowed' || code === 'service-not-allowed') { if (tapped) { micOff = true; s.msg = 'The mic is turned off for this page. ' + MICTIP; } else s.msg = 'Tap the mic to answer.'; }
      else if (code === 'no-speech') s.msg = 'I did not hear anything. Tap the mic and talk.';
      else s.msg = 'The mic did not work. Tap it to try again, or tap Type instead.';
      s.talk = false;
    };
    me.onend = function () {
      if (rec !== me) return;
      rec = null; s.listening = false; s.heard = '';
      var text = said.replace(/\s+/g, ' ').trim();
      if (s.talk && text && s.offer && YES.test(text)) ask(s, '', { intent: 'explain', via: 'voice' });
      else if (s.talk && text && s.offer && NO.test(text)) { s.offer = null; s.offered.wrong = s.offered.stuck = true; s.talk = false; hush(); close(); }
      else if (s.talk && text && FILLER.test(text)) { s.talk = false; s.msg = 'Tap the mic when you want to talk to me.'; if (cur === s) paintPanel(); }
      else if (s.talk && text) ask(s, text, { via: 'voice' });
      else { if (s.talk && !s.msg) s.msg = 'I did not hear anything. Tap the mic and talk.'; s.talk = false; if (cur === s) paintPanel(); }
    };
    paintPanel();
    try { me.start(); } catch (e) { rec = null; s.listening = false; s.talk = false; s.msg = tapped ? 'The mic did not work. ' + MICTIP : 'Tap the mic to answer.'; paintPanel(); }
  }
  var FILLER = /^(?:(?:ok|okay|um+|uh+|hmm+|mm+|mm-?hmm|uh-?huh|ah+|oh|alright|all right|cool|thanks|thank you|wait|hold on|one sec(?:ond)?|let me think|nothing|nevermind|never mind|got it|i see|i get it|i understand|oh i see)[\s.,!]*)+$/i;
  var NO = /^(?:no|nope|no thanks|no thank you|not now|not yet|i'?ll keep trying|keep trying|let me try|i want to try)(?:\s+(?:thanks|thank you|please))?[\s.!]*$/i;
  var YES = /^(?:yes|yeah|yep|sure|ok|okay|please)(?:\s+(?:please|explain|explain it|yes|okay))*[\s.!]*$/i;
  function stopTalk(s) { if (s) { s.talk = false; s.listening = false; s.heard = ''; } abortMic(); hush(); }

  // Typing mode: the keyboard's mic or this mic writes into the box; he sends it.
  function dictate(s, micBtn, label) {
    var me;
    try { me = rec = new Rec(); } catch (e) { rec = null; micOff = true; s.msg = MICTIP; paintPanel(); return; }
    me.lang = 'en-US'; me.interimResults = true; me.continuous = false;
    var ta = panel.querySelector('textarea'), base = ta && ta.value ? ta.value.replace(/\s*$/, ' ') : '';
    me.onresult = function (e) {
      if (rec !== me || cur !== s) return;
      var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      var box = panel.querySelector('textarea'); s.draft = (base + t).slice(0, 300); s.dictated = true;
      if (box) { box.value = s.draft; label(); }
    };
    me.onerror = function (e) {
      if (rec !== me) return;
      var code = e && e.error;
      if (code === 'aborted') return;
      if (code === 'not-allowed' || code === 'service-not-allowed') { micOff = true; s.msg = 'The mic is turned off for this page. ' + MICTIP; }
      else if (code === 'no-speech') s.msg = 'I did not hear anything. Tap the mic and try again.';
      else s.msg = 'The mic did not work. ' + MICTIP;
    };
    me.onend = function () { if (rec === me) { rec = null; if (cur === s) paintPanel(); } };
    s.msg = '';
    micBtn.classList.add('on'); micBtn.setAttribute('aria-pressed', 'true'); micBtn.setAttribute('aria-label', 'Stop listening');
    try { me.start(); } catch (e) { rec = null; s.msg = 'The mic did not work. ' + MICTIP; paintPanel(); }
  }
  function stopMic() { if (rec) { try { rec.stop(); } catch (e) { /* already stopped */ } } }
  function abortMic() { var r = rec; rec = null; if (r) { try { r.abort(); } catch (e) { /* already stopped */ } } }

  function ask(s, text, o) {
    o = o || {};
    if (s.busy || s.left <= 0) return;
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    var via = o.via === 'voice' ? 'voice' : '';
    s.busy = true; s.msg = ''; s.draft = ''; s.dictated = false; s.offer = null;
    s.pendingMsg = { his: text, intent: o.intent || '', via: via };
    refresh(s);
    var flush = window.HubScratch && HubScratch.flush ? HubScratch.flush(s.o.key) : Promise.resolve(null);
    flush.then(function (fr) {
      if (fr === 'fail' || fr === 'big') return { ok: false, error: 'Your pad has not reached the hub yet. Check the connection, then try again.' };
      var body = { action: 'chat', lessonId: s.o.lessonId, qid: s.o.qid, text: text };
      if (o.intent) body.intent = o.intent;
      if (via) body.via = via;
      return call(body);
    }).then(function (j) {
      s.busy = false;
      var here = cur === s && panel && !panel.hidden;
      if (j && j.ok) {
        var said;
        if (j.free) { s.msg = j.nudge; s.draft = text; said = j.nudge; }
        else {
          s.list.push({ his: text, intent: o.intent || '', via: via, nudge: j.nudge, example: j.example || [], say: j.say, at: new Date().toISOString() });
          s.left = j.left; said = j.say || j.nudge;
          if (mini && cur === s && (o.intent === 'explain' || (j.example && j.example.length))) { mini = false; if (panel._fit) panel._fit(); }
        }
        if (here) {
          if (live) live.textContent = j.nudge;
          speak(said, function () { if (s.talk && cur === s && !j.free) whenQuiet(function () { listen(s, false); }); else if (s.talk) { s.talk = false; if (cur === s) paintPanel(); } });
        } else { s.unread = true; s.talk = false; }
      } else {
        s.msg = (j && j.error) || OOPS; s.draft = text; s.talk = false;
        if (j && typeof j.left === 'number') s.left = j.left;
        if (here && live) live.textContent = s.msg;
      }
      refresh(s);
    });
  }
  function tryIt(s, model, text) {
    if (s.busy) return;
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    var hist = s.tries.slice(-4).map(function (t) { return { his: t.his || '', nudge: t.nudge, example: t.example || [] }; });
    var t0 = panel && panel.querySelector('textarea'); if (t0) t0.value = '';
    s.busy = true; s.msg = ''; s.draft = ''; s.pendingMsg = { his: text }; refresh(s);
    call({ action: 'try', scratchId: s.o.key, model: model, text: text, history: hist }).then(function (j) {
      s.busy = false;
      if (j && j.ok) {
        s.tries.push({ his: text, nudge: j.nudge, example: j.example || [], say: j.say, kind: j.kind, read: j.read, slip: j.slip, guarded: j.guarded, retried: j.retried, why: j.why, ms: j.ms, model: model });
        if (live) live.textContent = j.nudge;
        if (cur === s) speak(j.say || j.nudge);
      } else { s.msg = (j && j.error) || OOPS; s.draft = text; }
      refresh(s);
    });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && cur) close(); });
  window.addEventListener('hashchange', function () { if (cur) close(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && cur) stopTalk(cur); });
  setInterval(function () {
    if (cur && !onScreen(cur.btn)) close();                                  // left the question: its view is hidden, not removed
    if (role() === 'tutor' && tutorSays) {
      var v = document.getElementById('v-lesson');
      if (!v || v.hidden || !v.getClientRects().length) tutorTell(null);
    }
  }, 1000);
  window.HubNudge = { withButton: withButton, close: close, left: function () { if (cur) close(); if (role() === 'tutor') tutorTell(null); } };
})();
