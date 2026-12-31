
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
   same icon to read his chat and to try the helper on his pad. Every helper reply counts against independence.
   27 Dec 2026 (he understood his tutor better than the helper): where 32-walks.js has a walkthrough for the
   question's skill the sheet opens on it: a problem like his in other numbers, one small question at a time with a
   picture, then one new question alone. It starts by asking him to recall the idea if he has met it before. Talking is
   one tap away and stays the way in for every other skill; a reply can end in one question with answers to tap.
   Offers no longer wait for his tutor to be away: the helper comes first, then his tutor.
   30 Dec 2026 (from every chat of 28 to 30 Dec; Taimoor said yes to these four): the same wrong answer uses no try and
   the helper offers there (HubNudge.same, called by checkQuestion); after two wrong tries "Show me why" starts from the
   number he typed on his own question, now closed, and ends in one new question (HubNudge.why); after an example "Match
   it to my question" puts it beside his own, with his own numbers to tap; a talk keeps one story, and a tap for help
   with a question still open asks the same thing one size smaller. Both new parts are written by the server function
   hub-why, solved a second time there without the answers in view, and checked here; no answer to an open question. */
(function () {
  'use strict';
  var PER_Q = 8, state = {}, panel = null, live = null, cur = null, mini = false;
  var STUCK_MS = 180000, QUIET_MS = 60000, TUTOR_FRESH = 45000, TUTOR_QUIET = false;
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
  function call(body, fn) {
    var c = client(); if (!c) return Promise.resolve({ ok: false, error: 'Sign in first.' });
    body.v = 10;                        // this page shows the example, the question and its answers apart from the reply text
    return c.functions.invoke(fn || 'pad-nudge', { body: body }).then(function (r) {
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

  // the connection dropped while the hub was still writing his reply: keep looking until it is there (the hub gives up after 4 minutes)
  function waitOn(s, j, grew) {
    if (adult() || s.why) return;
    var more = j && j.ok ? !!j.busy : !!(s.late || s.lost);      // lost: he asked, and neither the reply nor the list has come back yet
    if (j && j.ok) s.lost = false;
    if (more && (s.late || !s.busy) && (!s.late || Date.now() - s.since < 250000)) {
      if (!s.late) { s.late = 0; s.msg = ''; s.offer = null; if (!s.mode) s.mode = 'talk'; waiting(s); }
      s.late++; s.busy = true; setTimeout(function () { load(s); }, 4000);
    } else if (s.late) { s.late = 0; s.busy = s.lost = false; if (!grew) { s.missed = true; s.msg = 'That one did not come through. Tap ' + (s.draft && !voiceMode() ? 'Send' : helpWord(s)) + ' once more.'; } }
  }
  function load(s) {
    if (s.loading) return;
    s.loading = true; s.loadFail = false;
    Promise.race([call({ action: 'list', lessonId: s.o.lessonId, qid: s.o.qid }), later(15000).then(function () { return { ok: false, error: NET }; })]).then(function (j) {
      s.loading = false; var grew = false, was = s.late;
      if (j && j.ok) {
        grew = !!s.list && (j.list || []).length > s.list.length;
        s.list = j.list || []; s.left = j.left; s.walks = j.walks || []; s.here = j.here || []; s.loadedAt = Date.now();
        if (grew) { s.msg = ''; if (s.draft && s.pendingMsg && s.draft === s.pendingMsg.his) s.draft = ''; }      // the reply that did not come back is here now
        if (s.late && grew && !(cur === s && panel && !panel.hidden)) s.unread = true;
      } else { s.loadFail = true; if (!s.late) s.msg = (j && j.error) || OOPS; }
      waitOn(s, j, grew);
      if (was && s.late && !grew) return;                      // still waiting: nothing on the sheet has changed, so it is not drawn again under his finger
      if (cur === s && !adult() && !s.mode && !s.offer && !s.busy) begin(s);     // he tapped the icon before this came back
      refresh(s);
    });
  }
  function st(o) {
    var s = state[o.key] = state[o.key] || { list: null, left: PER_Q, busy: false, loading: false, msg: '', tries: [], firstSeen: Date.now(), unread: false,
      draft: '', offer: null, offered: {}, heard: '', talk: false, listening: false, walks: [], here: [], walk: null, mode: '' };
    s.o = o;
    if (!s.list) load(s);
    return s;
  }
  function refresh(s) { if (s.btn) paintBtn(s); if (cur === s) paintPanel(); }
  function paintBtn(s) {
    if (s.why) return;                       // its button is the one with the words "Show me why"
    var b = s.btn; b.innerHTML = ICON;
    var n = (s.list || []).length + (s.here || []).length, label;
    if (adult()) { if (n) b.append(mk('span', 'dot', String(n))); label = 'His chat with the math helper' + (n ? ', ' + n + (n === 1 ? ' time' : ' times') : ''); }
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
    if (!adult() && o.done) { if (cur && cur.o.key === o.key && !cur.why) close(); var d = state[o.key]; if (d) { d.o = o; d.offer = null; } return right; }
    watchTutor();
    var s = st(o);
    if (cur && cur !== s) close();
    if (s.walk && cur !== s && s.walk.now !== o.now) { dropOld(s); s.offered = {}; s.firstSeen = Date.now(); }     // on to the next part: it may offer once more
    if (s.br && s.br.now !== o.now) { s.br = null; if (s.mode === 'bridge') { s.mode = 'talk'; if (cur === s) setTimeout(function () { if (cur === s) paintPanel(); }, 0); } }     // the match was made for the part before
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
      && document.visibilityState !== 'hidden' && !(cur === s && !mini) && !(TUTOR_QUIET && tutorHere(s.o.lessonId));
  }
  function offer(s, why, part) {
    if (s.offered[why] || !canOffer(s)) return;
    var asked = why !== 'same' && (s.list || []).length && Date.now() - Date.parse(s.list[s.list.length - 1].at || 0) < STUCK_MS;
    if (asked) return;                       // he used the helper on this question in the last 3 minutes
    s.offered[why] = true;
    var what = part && part !== '_' ? 'part ' + part : 'this one';
    var going = under(s), wk = going || (!s.walk && walkFor(s));
    if (going && cur === s) return;         // its step is in the bar already
    s.offer = wk ? { why: why, walk: true, text: (why === 'wrong' ? '' : why === 'same' ? 'That is the same answer as before. ' : 'Stuck? ') + (going ? 'Let\u2019s go on with the one we started.' : 'Let\u2019s work out a smaller one together, one step at a time.') }
      : { why: why, text: why === 'same' ? 'That is the same answer as before. Want some help with ' + what + '? I will ask you one small question at a time.' : why === 'wrong' ? 'Want some help with ' + what + '? I will ask you one small question at a time.'
      : 'Stuck on this one? I will ask you one small question at a time.' };
    mini = true; open(s, true);
    if (live) live.textContent = s.offer.text;
    speak(s.offer.text);
  }
  function under(s) { return !!(s.walk && s.walk.asked && s.walk.phase !== 'end' && s.walk.now === s.o.now); }
  function goWalk(s) { if (under(s)) { s.mode = 'walk'; s.walk.since0 = Date.now(); } else startWalk(s); }
  // the same wrong answer again: offer once for that, also after he said he would keep trying
  function same(key, part) { var s = state[key]; if (s && role() === 'student' && key === lastKey) offer(s, 'same', part); }
  setInterval(function () {                 // about 3 minutes on a question with no Check and no writing for a minute
    var s = null; Object.keys(state).forEach(function (k) { var x = state[k]; if (onScreen(x.btn)) s = x; });
    if (!s || adult() || s.offered.stuck || !s.list || s.list.length || s.walk) return;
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
    if (!adult()) { dropOld(s); if (!s.mode && !byOffer && (s.list || s.loadFail)) begin(s); }
    paintPanel(!byOffer); if (panel._fit) panel._fit();
  }
  function begin(s) { if (!(s.list || []).length && walkFor(s)) startWalk(s); else s.mode = 'talk'; }
  // a walkthrough he finished, or one for a part he has since got right, must not be what he finds when he asks again
  function dropOld(s) { if (s.walk && (s.walk.phase === 'end' || s.walk.now !== s.o.now)) { saveWalk(s); s.walk = null; if (s.mode === 'walk') s.mode = 'talk'; }
    if (s.br && (s.br.end || s.br.now !== s.o.now)) { if (s.mode === 'bridge') s.mode = 'talk'; if (s.br.now !== s.o.now) s.br = null; } }
  function close() {
    var s = cur; cur = null; mini = false;
    stopTalk(s);
    if (s) { s.offer = null; saveWalk(s); }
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
  function shrink(on) { mini = on; if (!on && cur) [cur.walk, cur.br].forEach(function (k) { if (k) k.since0 = Date.now(); }); paintPanel(!on); if (panel._fit) panel._fit(); room(); }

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
    if (n.question) m.append(mk('div', 'wk-ask', n.question));
    if (adult() && n.options && n.options.length) m.append(mk('div', 'ch-meta', 'Answers he can tap: ' + n.options.join(' | ')));
    if (n.say || n.nudge) {
      var h = btn('linkbtn', 'Hear it', function () { unlockVoice(); if (cur) { stopTalk(cur); paintPanel(); } speak(n.say || n.nudge); });
      h.setAttribute('aria-label', hearLabel + (i + 1)); m.append(h);
    }
    return m;
  }
  function hisMsg(n) {
    var m = mk('div', 'ch-msg me');
    if (n.via === 'voice') m.append(mk('span', 'ch-tag', adult() ? 'By voice' : 'You said'));
    if (n.via === 'tap' && adult()) m.append(mk('span', 'ch-tag', 'He tapped'));
    m.append(mk('div', '', n.intent === 'explain' ? (adult() ? 'He tapped Yes, help me' : 'Yes, help me') : n.intent === 'easier' ? (adult() ? 'He tapped Make it easier' : 'Make it easier') : (n.his || 'Help me.')));
    return m;
  }

  function paintPanel(focus) {
    var s = cur; if (!s || !panel) return;
    var micHad = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('ch-bigmic'));
    panel.classList.toggle('mini', mini);
    panel.replaceChildren();
    if (mini) { paintMini(s); return; }
    room();
    if (s.why && !s.walk) { paintWait(s, focus); return; }
    if (!adult() && s.mode === 'walk' && s.walk) { paintWalk(s, focus); return; }
    if (!adult() && s.mode === 'bridge' && s.br) { paintBridge(s, focus); return; }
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
    else if (s.list && !s.list.length && !A && !s.offer) body.append(mk('div', 'ch-msg bot', 'Hi! Try the question on your pad first. When you are stuck, tap the mic and tell me, or tap Help me. I will ask you one small question at a time. I never give the answer: Check does that.'));
    else if (s.list && !s.list.length && A) body.append(mk('p', 'ch-meta', 'He has not asked the helper on this question.'));
    if (A) (s.here || []).forEach(function (w) { body.append(mk('div', 'ch-msg bot', walkLine(w))); });
    (s.list || []).forEach(function (n, i) { body.append(hisMsg(n), botMsg(n, i, 'Hear reply ')); });
    var lastN = (s.list || [])[(s.list || []).length - 1], opts = lastN && lastN.options;
    if (!A && !s.busy && !s.offer && opts && opts.length && s.left > 0 && openAsk(s)) {
      var oc = mk('div', 'ch-chips');
      opts.forEach(function (t) { oc.append(btn('ch-chip', t, function () { unlockVoice(); stopTalk(s); ask(s, t, { via: 'tap' }); })); });
      body.append(oc);
    }
    if (!A && !s.busy && !s.offer && canMatch(s)) {
      var mc = mk('div', 'ch-chips'); mc.append(btn('ch-chip', 'Match it to my question', function () { unlockVoice(); stopTalk(s); toBridge(s, talkStory(s)); })); body.append(mc);
    }
    if (s.offer && !A) {
      body.append(botMsg({ tag: s.offer.why === 'wrong' ? 'Helper, on its own after your first try' : 'Helper, on its own', nudge: s.offer.text, say: s.offer.text }, 0, 'Hear the offer '));
      body.append(offerChips(s));
    }
    if (s.busy) { body.append(hisMsg(s.pendingMsg || { his: 'Help me.' })); body.append(mk('div', 'ch-msg bot ch-wait', A ? 'Looking at his pad...' : waitLine(s))); }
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
    var say = s.offer && s.offer.why;
    chips.append(s.offer && s.offer.walk ? btn('ch-chip on', 'Start', function () { unlockVoice(); hush(); s.offer = null; mini = false; goWalk(s); paintPanel(true); if (panel._fit) panel._fit(); })
      : btn('ch-chip on', 'Yes, help me', function () { unlockVoice(); s.offer = null; mini = false; s.mode = 'talk'; ask(s, '', { intent: 'explain' }); }),
      btn('ch-chip', say === 'same' ? 'I\u2019ll change my answer' : 'I\u2019ll keep trying', function () { s.offer = null; s.offered.wrong = s.offered.stuck = true; hush(); close(); }));
    return chips;
  }
  function paintMini(s) {
    var bar = mk('div', 'ch-mini');
    var onPage = (s.mode === 'walk' && s.walk) || (s.mode === 'bridge' && s.br), last = s.mode === 'walk' && s.walk ? walkAsk(s.walk) : onPage ? (s.br.pairs[s.br.i] || { ask: s.br.state === 'load' ? 'Putting the two side by side\u2026' : 'Write your first line on your pad.' }).ask : s.list && s.list.length ? s.list[s.list.length - 1].nudge : '';
    var line = s.busy ? waitLine(s) : s.listening ? 'Listening. Talk when you are ready.' : s.offer ? s.offer.text : s.msg || last;
    bar.append(mk('strong', '', s.listening ? 'Math helper is listening' : 'Math helper'), mk('span', 'ch-mline' + (s.busy ? ' ch-wait' : '') + ((s.offer || onPage) && !s.listening ? ' full' : ''), line || ''));
    if (s.listening) bar.append(btn('ch-hb', 'Stop', function () { stopTalk(s); paintPanel(); }));
    else if (voiceMode() && s.left > 0 && !s.busy && s.list && !onPage) {
      var bm = mk('button', 'ch-mic'); bm.type = 'button'; bm.innerHTML = MIC; bm.setAttribute('aria-label', 'Talk to the helper');
      bm.onclick = function () { unlockVoice(); s.talk = true; hush(); listen(s, true); };
      bar.append(bm);
    }
    bar.append(btn('ch-hb', 'Open', function () { shrink(false); }));
    panel.append(bar);
    if (s.offer && !s.busy) { var row = mk('div', 'ch-mini ch-offer'); row.append(offerChips(s)); panel.append(row); }
    requestAnimationFrame(clearFeedback);
  }

  // ---- working one out together: 32-walks.js holds the problems and checks the steps; this draws them
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var mine = [];                            // walkthroughs since this page opened: a question loaded before one of them does not know it yet
  function before(s) {                      // the times he has worked through this kind before, newest first
    var k = window.HubWalks && s.o.item ? HubWalks.kindOf(s.o.item, s.o.now) : null;
    return k ? mine.filter(function (w) { return w.id === k && w.t > (s.loadedAt || 0); }).concat((s.walks || []).filter(function (w) { return w.id === k; })) : [];
  }
  function met(s) { return before(s).filter(function (w) { return w.phase === 'end' || w.phase === 'proof'; }); }   // a walkthrough he left after a step or two is not one to recall
  function walkFor(s) { try { return window.HubWalks && s.o.item ? HubWalks.pick(s.o.item, before(s).map(function (w) { return w.n; }), s.o.now) : null; } catch (e) { return null; } }
  function startWalk(s) {
    var was = met(s), w = walkFor(s); if (!w) return;
    s.offered.wrong = s.offered.stuck = true; s.mode = 'walk';
    s.walk = { w: w, phase: was.length ? 'recall' : 'steps', since: was[0] && was[0].at, now: s.o.now, list: w.steps, i: 0, tries: 0, no: [], again: null, prev: null, val: '', first: 0, asked: 0, proof: null, t0: Date.now(), key: Date.now().toString(36).slice(-10), saved: '', since0: Date.now() };
    s.story = w.problem || ''; s.br = null; getBridge(s, s.story);
  }
  function whenSaid(at) {
    var d = Date.parse(at || ''); if (!d) return 'before';
    var n = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    return n <= 0 ? 'earlier today' : n === 1 ? 'yesterday' : n < 7 ? 'on ' + DAYS[new Date(d).getDay()] : 'before';
  }
  function walkStep(k) { return k.phase === 'recall' ? Object.assign({ type: 'tap', say: '' }, k.w.recall) : k.phase === 'steps' ? k.list[k.i] : null; }
  function sayOf(k, x) { return (k.quick ? x.shortSay : x.say) || ''; }
  function walkAsk(k) {
    if (k.phase === 'proof') return 'On your own: ' + k.w.proof.q;
    if (k.phase === 'end' && k.why) return k.proof ? 'You did a new one on your own.' : 'You went through it.';
    if (k.phase === 'end') return k.proof ? 'You did a new one on your own. ' + (k.w.back || 'Now go back to your question. What will you do first?') : 'Now try your question.';
    var x = walkStep(k); return k.quick && x.short ? x.short : x.ask;
  }
  function walkNext(s, line, missed) {
    var k = s.walk; k.prev = line ? { t: line, miss: missed } : null; k.since0 = Date.now(); k.tries = 0; k.no = []; k.again = null; k.val = '';
    if (k.phase === 'recall') { k.phase = 'steps'; k.i = 0; if (!missed) { k.quick = true; k.list = k.w.steps.filter(function (x) { return x.short; }); } }
    else { k.i++; if (k.i >= k.list.length) { k.phase = k.w.proof ? 'proof' : 'end'; if (k.phase === 'end') saveWalk(s); } }
    paintPanel(true);
  }
  function tooSoon(k) { return Math.abs(Date.now() - (k.since0 || 0)) < 350; }     // the second half of a double tap must not answer the next question
  function walkTry(s, v) {                  // v: the option he tapped, or his number as text
    if (tooSoon(s.walk)) return;
    var k = s.walk, x = walkStep(k), right = x.type === 'tap' ? v === x.correct : Number(String(v).replace(/\u2212/g, '-')) === x.value;
    if (x.type === 'num' && !/^[-\u2212]?\d+$/.test(String(v).trim())) { k.again = { say: 'Type one whole number.' }; paintPanel(); return; }
    k.tries++;
    if (k.tries === 1 && k.phase === 'steps') { k.asked++; if (k.asked === 1) saveWalk(s); }     // from his first answer on it counts as help
    if (right) { if (k.tries === 1 && k.phase === 'steps') k.first++; walkNext(s, x.done, false); return; }
    if (k.phase === 'recall') { walkNext(s, 'Not that one. Let\u2019s go through it together again.', true); return; }
    if (x.type === 'tap') { k.no.push(v); if (k.no.length >= x.options.length - 1) { walkNext(s, 'It is \u201c' + x.options[x.correct] + '\u201d. ' + x.done.replace(/^Yes[.,:]? ?/, '').replace(/^./, function (c) { return c.toUpperCase(); }), true); return; } }
    else if (k.tries >= 2) { walkNext(s, 'It is ' + (x.value < 0 ? '\u2212' + Math.abs(x.value) : x.value) + '. ' + x.done.replace(/^Yes[^.:]*[.:] ?/, '').replace(/^./, function (c) { return c.toUpperCase(); }), true); return; }
    k.again = x.again; k.val = '';
    paintPanel();
  }
  function walkProof(s, v) {
    if (tooSoon(s.walk)) return;
    var k = s.walk, c = window.NLHCheck.check(k.w.proof.ans, String(v).replace(/\u2212/g, '-'));
    if (c.status === 'empty' || c.status === 'bad') { k.again = { say: c.msg || 'Type your answer first.' }; paintPanel(); return; }
    if (c.status === 'nudge') { k.again = { say: c.msg || 'Right amount. Now write it the way the question asks.' }; paintPanel(); return; }
    k.proof = c.status === 'ok'; k.typed = String(v); k.phase = 'end'; k.again = null; k.prev = null;
    saveWalk(s); paintPanel(true);
  }
  // one row a walkthrough, written when he finishes it or leaves it (the server that keeps these comes with this page)
  function saveWalk(s) {
    var k = s && s.walk; if (!k || adult() || (!k.asked && !k.tries && k.phase !== 'end')) return;
    var row = { id: k.w.id, at: k.w.at, phase: k.phase, step: k.i, of: k.list.length, first: k.first, asked: k.asked, recall: k.since ? !!k.quick : null, proof: k.proof, sec: Math.round((Date.now() - k.t0) / 1000), typed: k.typed || '' }, sig = JSON.stringify([row.phase, row.step, row.proof]);
    if (sig === k.saved) return;
    k.saved = sig;
    if (!k.mine) mine.unshift(k.mine = { id: k.w.id, n: k.w.at }); k.mine.t = Date.now(); k.mine.at = new Date().toISOString(); k.mine.phase = k.phase; k.mine.proof = k.proof;
    var body = { action: 'walk', lessonId: s.o.lessonId, qid: s.o.qid, key: k.key, walk: row };
    // one after the other, so a slow first save cannot land on top of the finished one; a failed save gets one more try
    k.chain = (k.chain || Promise.resolve()).then(function () { return call(body); }).then(function (j) {
      if (!j || !j.ok) return new Promise(function (go) { setTimeout(go, 4000); }).then(function () { return call(body); });
    }).then(null, function () { /* only a note for the adults is missing */ });
  }
  function walkLine(w) {
    var K = window.HubWalks && HubWalks.kinds[w.id], ok1 = w.asked ? w.first + ' of ' + w.asked + ' right the first time' : '';
    if (w.id === 'bridge') return 'He matched the example to his own question' + (ok1 ? ', ' + ok1 : '') + (w.phase === 'end' ? '.' : ', and stopped on the way.');
    if (w.id === 'why') return 'After two wrong tries he tapped Show me why' + (ok1 ? ', ' + ok1 : '') + '. ' + (w.proof === true ? 'Then he did a new one alone, right.' : w.proof === false ? 'He missed the new one he did alone (he typed ' + w.typed + ').' : w.phase === 'end' ? '' : 'He stopped on the way.');
    return 'He worked one out with the helper: ' + (K ? K.title : w.id) + '. ' + (w.asked ? w.first + ' of ' + w.asked + ' steps right the first time. ' : '') + (w.proof === true ? 'Then he did a new one alone, right.' : w.proof === false ? 'He missed the new one he did alone (he typed ' + w.typed + ').' : 'He stopped before the new one.');
  }
  function numBox(s, keys, go, label) {
    var k = s.walk, wrap = mk('div', 'wk-side'), row = mk('div', 'wk-num'), inp = mk('input');
    inp.type = 'text'; inp.setAttribute('inputmode', 'none'); inp.autocomplete = 'off'; inp.value = k.val || ''; inp.setAttribute('aria-label', label || 'Your answer');
    inp.oninput = function () { k.val = inp.value; };
    inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(inp.value); } };
    row.append(inp, btn('btn', 'Check', function () { go(inp.value); }));
    var pad = mk('div', 'wk-keys');
    keys.forEach(function (c) {
      var b = btn('', c === ' ' ? 'space' : c === '<' ? '\u232b' : c, function () { inp.value = c === '<' ? inp.value.slice(0, -1) : (inp.value + c).slice(0, 12); k.val = inp.value; });
      if (c === '<') b.setAttribute('aria-label', 'Delete'); if (c === '\u2212') b.setAttribute('aria-label', 'Minus'); if (c === ' ') b.style.fontSize = '.85rem';
      pad.append(b);
    });
    wrap.append(row, pad);
    return wrap;
  }
  function paintWalk(s, focus) {
    var k = s.walk, x = walkStep(k), quick = !!k.quick;
    var head = mk('div', 'ch-head'), title = mk('strong', '', k.phase === 'proof' ? 'Now one on your own' : k.phase === 'end' ? 'Math helper' : quick ? 'Quick one: ' + k.w.title : k.w.title); title.tabIndex = -1;
    head.append(title);
    if (k.phase === 'steps') {
      var dots = mk('span', 'wk-bar'); dots.setAttribute('role', 'img'); dots.setAttribute('aria-label', 'Step ' + (k.i + 1) + ' of ' + k.list.length);
      k.list.forEach(function (_, i) { dots.append(mk('i', i < k.i ? 'on' : i === k.i ? 'now' : '')); }); head.append(dots);
    }
    head.append(btn('ch-hb', 'Shrink', function () { shrink(true); }));
    var c = btn('ch-hb', 'Close', close); c.setAttribute('aria-label', 'Close the helper'); head.append(c);
    var body = mk('div', 'ch-body'), g = mk('div', 'wk'), side = mk('div', 'wk-side'), pic = '';
    if (k.prev) g.append(mk('div', 'wk-prev' + (k.prev.miss ? ' miss' : ''), (k.prev.miss ? '' : '\u2713 ') + k.prev.t));
    if (x) {
      pic = (k.again && k.again.svg) || (quick && !x.shortSvg ? '' : x.svg) || '';
      if (k.phase === 'recall') side.append(mk('div', 'wk-say', 'You worked on this ' + whenSaid(k.since) + '. See what you remember.'));
      else if (k.phase === 'steps' && k.i === 0 && !quick && !k.why) side.append(mk('div', 'wk-say', 'Let\u2019s do another problem first, with other numbers.'));
      if (sayOf(k, x)) side.append(mk('div', 'wk-say', sayOf(k, x)));
      side.append(mk('div', 'wk-ask', quick && x.short ? x.short : x.ask));
      if (k.again) { var ag = mk('div', 'wk-again', k.again.say); ag.setAttribute('role', 'status'); side.append(ag); }
      if (x.type === 'tap') {
        var box = mk('div', 'wk-opts');
        x.options.forEach(function (o, i) { var b = btn('wk-opt' + (k.no.indexOf(i) >= 0 ? ' no' : ''), o, function () { walkTry(s, i); }); b.disabled = k.no.indexOf(i) >= 0; box.append(b); });
        side.append(box);
      } else side.append(numBox(s, '1234567890'.split('').concat(['\u2212', '<']), function (v) { walkTry(s, v); }));
    } else if (k.phase === 'proof') {
      pic = k.w.proof.svg || '';
      side.append(mk('div', 'wk-say', 'No help on this one. Work it out on paper, then type your answer.'), mk('div', 'wk-ask', k.w.proof.q));
      if (k.again) side.append(mk('div', 'wk-again', k.again.say));
      side.append(numBox(s, '1234567890'.split('').concat(k.w.proof.keys || (k.w.proof.ans.form === 'integer' ? ['\u2212', '<'] : ['/', '<', ' '])), function (v) { walkProof(s, v); }, 'Your answer to the new question'));
    } else {
      if (k.proof) side.append(mk('div', 'wk-ask', 'Right. You did that one on your own.'), mk('div', 'wk-say', k.w.back || 'Now go back to your question. What will you do first?'));
      else if (k.why && k.proof == null) side.append(mk('div', 'wk-ask', 'That is how it goes.'), mk('div', 'wk-say', k.w.bare));
      else {
        side.append(mk('div', 'wk-ask', 'Not this time. Here is how that one goes:'));
        var wl = mk('div', 'wk-work'); k.w.proof.work.forEach(function (l) { wl.append(mk('div', '', l)); }); side.append(wl);
        side.append(mk('div', 'wk-say', 'Find the line where yours went another way.' + (k.w.back ? ' ' + k.w.back : '')));
      }
      var row = mk('div', 'ch-chips');
      var br = !k.why && s.br && s.br.state === 'ready' && !s.br.end;
      if (br) row.append(btn('ch-chip on', 'Match it to my question', function () { hush(); toBridge(s, s.story); }));
      row.append(btn('ch-chip' + (br ? '' : ' on'), k.why ? 'Done' : 'Back to my question', close));
      if (!k.why && !k.proof && walkFor(s)) row.append(btn('ch-chip', 'Work out one more', function () { startWalk(s); s.walk.phase = 'steps'; paintPanel(true); }));
      side.append(row);
    }
    if (pic) { g.classList.add('two'); var p = mk('div', 'wk-pic'); p.innerHTML = pic; g.append(p); }     // our own drawing, never his text
    g.append(side); body.append(g);
    var foot = mk('div', 'ch-foot wk-foot');
    foot.append(btn('ch-hb', 'Hear it', function () { unlockVoice(); speak(HubWalks.spoken([k.again ? k.again.say : x ? sayOf(k, x) : '', walkAsk(k)].join(' '))); }), mk('span', 'sp'));
    if (k.phase !== 'proof' && !k.why) foot.append(btn('ch-hb', 'Ask me something else', function () { hush(); s.mode = 'talk'; paintPanel(true); }));
    panel.append(head, body, foot);
    if (focus) { var f = touch ? title : panel.querySelector('.wk-num input, .wk-opt:not([disabled]), .ch-chip'); if (f) f.focus({ preventScroll: true }); }
  }

  // ---- "Show me why" (30 Dec 2026): his question is closed after two wrong tries and the page shows the method. This starts
  // from the number he typed: two or three small questions on his own question, then one new question. The server refuses while
  // the saved question is still open, and writes it once; it is asked for as soon as the question closes, so it is ready early.
  var whys = {};
  function later(ms) { return new Promise(function (go) { setTimeout(go, ms); }); }
  function patient(body, n) {        // not saved yet, or being written: ask again
    return call(body, 'hub-why').then(function (j) { return j && !j.ok && (j.notyet || j.wait) && n < 24 ? later(2500).then(function () { return patient(body, n + 1); }) : j; });
  }
  function getWhy(w) {
    if (w.p) return w.p;
    w.fail = false;
    return (w.p = patient({ action: 'why', lessonId: w.o.lessonId, qid: w.o.qid }, 0).then(function (j) {
      if (j && j.ok && j.steps && j.steps.length) w.res = j; else { w.fail = true; w.cap = !!(j && j.cap); w.p = null; }
      if (w.s && cur === w.s && !w.s.walk) { if (w.res) whyWalk(w); paintPanel(true); if (panel._fit) panel._fit(); }
    }));
  }
  function why(o) {                  // the button, for the feedback under a closed question
    if (role() !== 'student') return null;
    var w = whys[o.key]; if (!w || w.typed !== o.typed) w = whys[o.key] = { typed: o.typed };      // his record was reset: start from the number that is there now
    w.o = o;
    if (!w.fail && Date.now() - (Date.parse(o.at) || 0) < 90000) getWhy(w);
    var box = mk('div', 'whybox'), b = btn('btn', w.seen ? 'Show me why again' : 'Show me why', function () { unlockVoice(); openWhy(w); });
    b.id = 'qWhy'; w.btn = b; if (w.s) w.s.btn = b;
    box.append(b, mk('span', 'small muted', 'Starts from your answer' + (o.typed && o.typed.length <= 24 ? ', ' + o.typed : '') + '. A few small questions, then a new one to try.'));
    return box;
  }
  function whyWalk(w) {
    var r = w.res, o = w.o, wk = null, proof = null, s = w.s;
    try { wk = window.HubWalks && o.item ? HubWalks.pick(o.item, [], o.now) : null; } catch (e) { wk = null; }
    if (r.fresh) proof = { q: r.fresh.q, ans: { type: 'num', value: String(r.fresh.answer).replace(/\u2212/g, '-'), simplest: false }, work: r.fresh.work || [], keys: ['/', ' ', '.', '\u2212', '<'] };
    else if (wk) proof = wk.proof;
    var W = { id: 'why', at: 0, title: r.title || 'Why it was not that', recall: null, proof: proof, back: 'That was the same kind of question as the one you missed. On to the next one.', bare: 'On to the next one.',
      steps: r.steps.map(function (x, i) { return { type: 'tap', say: [i ? '' : r.start, x.say].filter(Boolean).join(' '), ask: x.ask, options: x.options, correct: x.correct, again: { say: x.again }, done: x.done }; }) };
    s.mode = 'walk';
    s.walk = { w: W, why: true, phase: 'steps', since: null, now: o.now, list: W.steps, i: 0, tries: 0, no: [], again: null, prev: null, val: '', first: 0, asked: 0, proof: null, t0: Date.now(), since0: Date.now(), key: Date.now().toString(36).slice(-10), saved: '' };
  }
  function openWhy(w) {
    var s = w.s = w.s || { why: true, list: [], left: 0, offered: {}, tries: [], walks: [], here: [], mode: 'why' };
    s.o = w.o; s.btn = w.btn; w.seen = true;
    if (cur && cur !== s) close();
    if (s.walk && s.walk.phase === 'end') { saveWalk(s); s.walk = null; }
    if (w.res && !s.walk) whyWalk(w); else if (!w.res) getWhy(w); else s.walk.since0 = Date.now();
    cur = s; mini = false; ensurePanel().hidden = false;
    paintPanel(true); if (panel._fit) panel._fit();
  }
  function paintWait(s, focus) {
    var w = whys[s.o.key] || {}, head = mk('div', 'ch-head'), title = mk('strong', '', 'Show me why'), body = mk('div', 'ch-body'); title.tabIndex = -1;
    var x = btn('ch-hb', 'Close', close); x.setAttribute('aria-label', 'Close the helper'); head.append(title, x);
    if (w.fail && w.cap) body.append(mk('div', 'wk-ask', 'That is all of these for today.'), mk('div', 'wk-say', 'Read the method on the page and go through it with your tutor.'));
    else if (w.fail) body.append(mk('div', 'wk-ask', 'I could not work this one out well enough to show you.'), mk('div', 'wk-say', 'Read the method on the page and go through it with your tutor.'), btn('btn ghost', 'Try once more', function () { getWhy(w); paintPanel(); }));
    else body.append(mk('div', 'wk-ask', 'Looking at your answer' + (s.o.typed && s.o.typed.length <= 24 ? ', ' + s.o.typed : '') + '\u2026'), mk('div', 'wk-say', 'This can take up to half a minute. Read the method on the page while you wait.'));
    panel.append(head, body);
    if (focus && touch) title.focus({ preventScroll: true }); else if (focus) x.focus({ preventScroll: true });
  }

  // ---- "Match it to my question": the example beside his own question, one number at a time, his tap checked here. The
  // options are numbers copied from his question; nothing names what to do with them.
  function getBridge(s, about) {
    if (!about || adult() || !storyPart(s) || (s.br && s.br.about === about)) return;
    var b = s.br = { about: about, now: s.o.now, state: 'load', pairs: [], i: 0, no: [], tries: 0, first: 0, asked: 0, again: '', prev: null, end: false, t0: 0, key: Date.now().toString(36).slice(-9) + 'b', saved: '' };
    b.p = patient({ action: 'bridge', lessonId: s.o.lessonId, qid: s.o.qid, part: s.o.now || '', about: about }, 0).then(function (j) {
      b.pairs = (j && j.ok && j.pairs) || []; b.state = b.pairs.length ? 'ready' : j && (j.ok || j.cap) ? 'none' : 'fail'; b.since0 = Date.now();
      if (s.br === b && cur === s && ((!mini && s.mode === 'walk' && s.walk && s.walk.phase === 'end') || s.mode === 'bridge')) paintPanel();
    });
  }
  function talkStory(s) { var n = (s.list || []).filter(function (x) { return x.example && x.example.length; })[0]; return s.story || (n ? n.example.join(' ').slice(0, 230) : ''); }
  // only a part he works out, in a question told in words: in bare arithmetic there is nothing to match (the server says the same)
  function storyPart(s) {
    var it = s.o.item || {}, p = (it.parts || []).filter(function (x) { return (x.label || '') === (s.o.now || ''); })[0], t;
    if (!p || !p.ans || /^(choice|multi|self)$/.test(p.ans.type)) return false;
    t = (it.q || '') + ' ' + (p.prompt || '');
    return !/[\u00d7\u00f7+=]|\d\s*\u2212\s*[(\u2212\d]|\dx\b/.test(t) && (t.match(/\d+(?: \d+)?(?:\/\d+)?/g) || []).length > 1;
  }
  function canMatch(s) { return storyPart(s) && s.left < PER_Q && (s.list || []).length > 1 && !!talkStory(s) && !(s.br && (s.br.state === 'none' || s.br.end)); }
  function toBridge(s, about) { if (s.br && (s.br.now !== s.o.now || s.br.state === 'fail')) s.br = null; getBridge(s, about); if (s.br) s.br.since0 = Date.now(); s.mode = 'bridge'; paintPanel(true); if (panel._fit) panel._fit(); }
  function bridgeTry(s, i) {
    var b = s.br, x = b.pairs[b.i]; if (!x || tooSoon(b)) return;
    b.tries++; if (b.tries === 1) { b.asked++; if (!b.t0) b.t0 = Date.now(); }
    var right = i === x.correct;
    if (!right) b.no.push(i);
    if (right || b.no.length >= x.options.length - 1) {
      if (right && b.tries === 1) b.first++;
      b.prev = { t: right ? 'Yes. ' + x.role + ': ' + x.options[x.correct] + '.' : 'It is ' + x.options[x.correct] + '. ' + x.role + ' in your question.', miss: !right };
      b.i++; b.no = []; b.tries = 0; b.again = ''; b.since0 = Date.now();
      if (b.i >= b.pairs.length) b.end = true;
      saveBridge(s); paintPanel(true); return;
    }
    b.again = x.again; if (b.asked === 1) saveBridge(s); paintPanel();
  }
  function saveBridge(s) {
    var b = s.br, sig = b.i + '|' + b.end; if (!b.asked || sig === b.saved) return; b.saved = sig;
    var body = { action: 'walk', lessonId: s.o.lessonId, qid: s.o.qid, key: b.key, walk: { id: 'bridge', at: 0, phase: b.end ? 'end' : 'steps', step: b.i, of: b.pairs.length, first: b.first, asked: b.asked, recall: null, proof: null, sec: Math.round((Date.now() - b.t0) / 1000), typed: '' } };
    b.chain = (b.chain || Promise.resolve()).then(function () { return call(body); }).then(function (j) { if (!j || !j.ok) return later(4000).then(function () { return call(body); }); }).then(null, function () { /* only a note for the adults is missing */ });
  }
  function hisQuestion(s) {
    var it = s.o.item || {}, p = (it.parts || []).filter(function (x) { return (x.label || '') === (s.o.now || ''); })[0] || {}, d = mk('div', 'wk-his');
    d.append(mk('span', 'ch-tag', 'Your question'), mk('div', '', it.q || '')); if (p.prompt) d.append(mk('div', '', (p.label ? p.label + ') ' : '') + p.prompt));
    return d;
  }
  function paintBridge(s, focus) {
    var b = s.br, head = mk('div', 'ch-head'), title = mk('strong', '', 'Match it to your question'); title.tabIndex = -1;
    head.append(title, btn('ch-hb', 'Shrink', function () { shrink(true); }));
    var c = btn('ch-hb', 'Close', close); c.setAttribute('aria-label', 'Close the helper'); head.append(c);
    var body = mk('div', 'ch-body'), say = '';
    if (b.state === 'load') body.append(mk('div', 'wk-ask', 'Putting the two side by side\u2026'));
    else if (b.state === 'fail') { say = 'I could not reach the hub for this one.'; body.append(mk('div', 'wk-ask', say)); var rf = mk('div', 'ch-chips'); rf.append(btn('ch-chip on', 'Try again', function () { toBridge(s, b.about); }), btn('ch-chip', 'Back to my question', function () { s.mode = 'talk'; close(); })); body.append(rf); }
    else if (b.state === 'none') { say = 'These two do not line up number by number. Go back to your question and write your first step on your pad.'; body.append(mk('div', 'wk-say', say)); var r0 = mk('div', 'ch-chips'); r0.append(btn('ch-chip on', 'Back to my question', function () { s.mode = 'talk'; close(); })); body.append(r0); }
    else {
      var x = b.pairs[b.i], t = mk('table', 'wk-match'), hr = mk('tr'), i;
      ['', 'The one we did', 'Yours'].forEach(function (h) { hr.append(mk('th', '', h)); }); t.append(hr);
      for (i = 0; i < b.pairs.length; i++) { var row = mk('tr', i === b.i ? 'now' : ''); row.append(mk('td', '', b.pairs[i].role), mk('td', 'num', b.pairs[i].example), mk('td', 'num mine', i < b.i ? b.pairs[i].options[b.pairs[i].correct] : i === b.i ? '?' : '')); t.append(row); }
      if (!b.end) body.append(hisQuestion(s));
      if (b.prev) body.append(mk('div', 'wk-prev' + (b.prev.miss ? ' miss' : ''), (b.prev.miss ? '' : '\u2713 ') + b.prev.t));
      body.append(t);
      if (x) {
        say = x.ask; body.append(mk('div', 'wk-ask', x.ask));
        if (b.again) { var ag = mk('div', 'wk-again', b.again); ag.setAttribute('role', 'status'); body.append(ag); }
        var box = mk('div', 'wk-opts row'); x.options.forEach(function (o, j) { var q = btn('wk-opt' + (b.no.indexOf(j) >= 0 ? ' no' : ''), o, function () { bridgeTry(s, j); }); q.disabled = b.no.indexOf(j) >= 0; box.append(q); }); body.append(box);
      } else {
        say = 'Your numbers do the same jobs. Write your first line on your pad, the way we started the other one.';
        body.append(mk('div', 'wk-ask', say)); var r1 = mk('div', 'ch-chips'); r1.append(btn('ch-chip on', 'Back to my question', function () { s.mode = 'talk'; close(); })); body.append(r1);
      }
    }
    var foot = mk('div', 'ch-foot wk-foot');
    foot.append(btn('ch-hb', 'Hear it', function () { unlockVoice(); speak(window.HubWalks ? HubWalks.spoken([b.again, say].join(' ')) : say); }), mk('span', 'sp'), btn('ch-hb', 'Ask me something else', function () { hush(); s.mode = 'talk'; paintPanel(true); }));
    panel.append(head, body, foot);
    if (focus) { var f = touch ? title : panel.querySelector('.wk-opt:not([disabled]), .ch-chip'); if (f) f.focus({ preventScroll: true }); }
  }

  // with a question of the helper still open, the button for help asks the same thing one size smaller
  function openAsk(s) { var n = (s.list || [])[(s.list || []).length - 1]; return !!(n && n.question && !adult() && (n.part || '') === (s.o.now || '') && n.part != null); }
  function helpWord(s) { return openAsk(s) ? 'Make it easier' : 'Help me'; }
  function voiceFoot(s) {
    var foot = mk('div', 'ch-foot ch-voice'), room = s.left > 0 && !!s.list;
    var big = mk('button', 'ch-bigmic' + (s.listening ? ' on' : '')); big.type = 'button'; big.innerHTML = MIC;
    big.setAttribute('aria-label', s.listening ? 'Stop listening' : 'Talk to the helper'); big.setAttribute('aria-pressed', s.listening ? 'true' : 'false');
    big.disabled = s.busy || !room;
    big.onclick = function () { unlockVoice(); if (s.listening || s.talk) { stopTalk(s); paintPanel(); } else { s.talk = true; hush(); listen(s, true); } };
    var words = mk('div', 'ch-vtext');
    var line = !room ? (s.list ? 'That is all the help for this question.' : '') : s.busy ? waitLine(s) : s.listening ? 'Listening\u2026' : s.talk ? 'Reading it out\u2026' : 'Tap the mic and talk to me';
    words.append(mk('div', 'ch-vst' + (s.listening ? ' on' : '') + (s.busy ? ' ch-wait' : ''), line));
    words.append(mk('div', 'ch-meta', s.listening ? 'Talk to me, or tap Stop. I read every reply out loud.' : 'Or tap ' + helpWord(s) + '. I read every reply out loud.'));
    var help = btn('btn ghost ch-help', helpWord(s), function () { unlockVoice(); stopTalk(s); ask(s, ''); });
    help.disabled = s.busy || !room;
    var type = btn('ch-hb', 'Type instead', function () { stopTalk(s); pref('mode', 'type'); paintPanel(true); });
    foot.append(big, words, help, type);
    walkChip(s, foot);
    return foot;
  }
  function walkChip(s, to) {
    if (s.busy || !(s.walk || walkFor(s))) return;
    to.append(btn('ch-hb', 'Work one out with me', function () { stopTalk(s); if (!s.walk || s.walk.phase === 'end') startWalk(s); else { s.mode = 'walk'; s.walk.since0 = Date.now(); } paintPanel(true); }));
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
    var send = btn('btn', helpWord(s)); send.disabled = s.busy || !room;
    function label() { send.textContent = ta.value.trim() ? 'Send' : helpWord(s); }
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
    if (!A) walkChip(s, opts);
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
      if (s.talk && text && s.offer && s.offer.walk && YES.test(text)) { s.talk = false; hush(); s.offer = null; mini = false; goWalk(s); paintPanel(true); if (panel._fit) panel._fit(); }
      else if (s.talk && text && s.offer && YES.test(text)) ask(s, '', { intent: 'explain', via: 'voice' });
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

  // a reply takes about 10 seconds, sometimes 25 (it is checked before he sees it): the line changes, so it does not look stuck
  function waitLine(s) {
    var t = s.since ? Date.now() - s.since : 0;
    return t < 6900 ? 'Looking at your pad...' : t < 15900 ? 'Making a small question for you...' : 'Checking it before you see it...';
  }
  function waiting(s) {
    var at = s.since = Date.now();
    [7000, 16000].forEach(function (ms) { setTimeout(function () { if (s.busy && s.since === at && cur === s && panel) panel.querySelectorAll('.ch-wait').forEach(function (e) { e.textContent = waitLine(s); }); }, ms); });
  }
  function ask(s, text, o) {
    o = o || {};
    if (s.busy || s.left <= 0) return;
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    var via = o.via === 'voice' || o.via === 'tap' ? o.via : '', on = s.o.now || '';
    if (!text && !o.intent && openAsk(s)) o.intent = 'easier';
    s.busy = true; s.msg = ''; s.draft = ''; s.dictated = false; s.offer = null; s.mode = 'talk';
    s.pendingMsg = { his: text, intent: o.intent || '', via: via };
    waiting(s);
    refresh(s);
    var flush = window.HubScratch && HubScratch.flush ? HubScratch.flush(s.o.key) : Promise.resolve(null);
    Promise.race([flush, later(25000).then(function () { return 'fail'; })]).then(function (fr) {
      if (fr === 'fail' || fr === 'big') return { ok: false, error: 'Your pad has not reached the hub yet. Check the connection, then try again.' };
      var body = { action: 'chat', lessonId: s.o.lessonId, qid: s.o.qid, text: text, part: on };
      if (o.intent) body.intent = o.intent;
      if (s.story) body.about = s.story.slice(0, 230);      // the walkthrough he did here: the talk stays in its story
      if (via) body.via = via;
      return Promise.race([call(body), later(130000).then(function () { return { ok: false, error: NET }; })]);      // a call that never answers: look in the list instead
    }).then(function (j) {
      s.busy = false;
      var here = cur === s && panel && !panel.hidden;
      if (j && j.ok) {
        var said;
        if (j.free) { s.msg = j.nudge; s.draft = text; said = j.nudge; }
        else {
          s.list.push({ his: text, intent: o.intent || '', via: via, nudge: j.nudge, example: j.example || [], question: j.question || '', options: j.options || [], part: on, say: j.say, at: new Date().toISOString() });
          s.left = j.left; said = j.say || j.nudge;
          if (s.missed) { s.missed = false; load(s); }             // an earlier reply was given up on: if the hub has it, it is shown too
          if (mini && cur === s && (o.intent === 'explain' || (j.example && j.example.length))) { mini = false; if (panel._fit) panel._fit(); }
        }
        if (here) {
          if (live) live.textContent = j.nudge;
          speak(said, function () { if (s.talk && cur === s && !j.free) whenQuiet(function () { listen(s, false); }); else if (s.talk) { s.talk = false; if (cur === s) paintPanel(); } });
        } else { s.unread = true; s.talk = false; }
      } else {
        s.msg = (j && j.error) || OOPS; s.draft = text; s.talk = false; s.lost = !!j && j.error === NET;
        if (j && typeof j.left === 'number') s.left = j.left;
        if (!j || typeof j.left !== 'number' || j.busy) load(s);                       // the reply may be saved although it never came back: show it, and count it
        if (here && live) live.textContent = s.msg;
      }
      refresh(s);
    });
  }
  function tryIt(s, model, text) {
    if (s.busy) return;
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    var hist = s.tries.slice(-4).map(function (t) { return { his: t.his || '', nudge: t.nudge, example: t.example || [], question: t.question || '', options: t.options || [] }; });
    var t0 = panel && panel.querySelector('textarea'); if (t0) t0.value = '';
    s.busy = true; s.msg = ''; s.draft = ''; s.pendingMsg = { his: text }; refresh(s);
    call({ action: 'try', scratchId: s.o.key, model: model, text: text, history: hist }).then(function (j) {
      s.busy = false;
      if (j && j.ok) {
        s.tries.push({ his: text, nudge: j.nudge, example: j.example || [], question: j.question || '', options: j.options || [], say: j.say, kind: j.kind, read: j.read, slip: j.slip, guarded: j.guarded, retried: j.retried, why: j.why, ms: j.ms, model: model });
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
  window.HubNudge = { same: same, why: why, withButton: withButton, close: close, left: function () { if (cur) close(); if (role() === 'tutor') tutorTell(null); } };
})();
