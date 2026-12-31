/* Study alerts (30 Dec 2026). Taimoor: "whenever he goes online to start study, I should get a notification; whenever he goes
   offline, I should get a notification." The database looks at his saved work once a minute (function hub-live) and sends a
   push message to the phones that asked for it. This file is only the switch: a small card on the parent's Today page.
   Nothing is registered and no permission is asked for until he taps Turn on; the tutor and Nahyan never see it.
   hub/sw.js shows the message; it has no part in loading the page. On an iPhone this works only from the Home Screen icon. */
(function () {
  'use strict';
  var H = window.Hub; if (!H) return;
  var el = H.el, st = { state: 'look', msg: '', busy: false }, looked = false;
  function client() { return window.HUB_AUTH && window.HUB_AUTH.client; }
  function call(body) {
    var c = client(); if (!c) return Promise.resolve({ ok: false });
    return c.functions.invoke('hub-live', { body: body }).then(function (r) { return (r && r.data) || { ok: false }; }, function () { return { ok: false }; });
  }
  function ios() { return /iPhone|iPad|iPod/.test(navigator.userAgent || ''); }
  function fromIcon() { return navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches); }
  function can() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function raw(b64) { var s = atob(String(b64).replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function url(buf) { var a = new Uint8Array(buf), s = '', i; for (i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function sub() { return navigator.serviceWorker.getRegistration('./').then(function (r) { return r ? r.pushManager.getSubscription() : null; }); }
  function set(state, msg) { st.state = state; st.msg = msg || ''; st.busy = false; paint(); }

  function look(note) {                       // is this phone on the list? asked once a visit, and only with the server when it once said yes
    looked = true;
    if (!can()) return set(ios() && !fromIcon() ? 'icon' : 'cannot');
    if (Notification.permission === 'denied') return set('blocked');
    sub().then(function (s) {
      if (!s) return set('off', note);
      return call({ action: 'have', endpoint: s.endpoint }).then(function (j) { var is = j && j.ok ? (j.on ? 'on' : 'off') : note ? 'off' : 'on'; set(is, note ? (is === 'on' ? 'It is on, but the test alert did not arrive. If nothing comes when he starts, turn it off and on again.' : note) : j && j.ok ? '' : 'Could not check with the hub just now.'); });
    }).then(null, function () { set('off', note); });
  }
  function on() {
    if (st.busy) return;
    st.busy = true; st.msg = '';
    var ask = Notification.requestPermission();      // first thing after the tap: an iPhone allows the question only then
    paint();
    Promise.resolve(ask).then(function (p) {
      if (p !== 'granted') { set(p === 'denied' ? 'blocked' : 'off', p === 'denied' ? '' : 'Nothing was turned on. Tap the button again and choose Allow.'); return; }
      var reg;
      return navigator.serviceWorker.register('sw.js', { scope: './' }).then(function () { return navigator.serviceWorker.ready; }).then(function (r) { reg = r; return call({ action: 'key' }); }).then(function (k) {
        if (!k || !k.ok || !k.key) throw new Error('key');
        return reg.pushManager.getSubscription().then(function (old) { return old ? old.unsubscribe().then(null, function () {}) : null; }).then(function () { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw(k.key) }); });
      }).then(function (s) {
        return call({ action: 'on', sub: { endpoint: s.endpoint, p256dh: url(s.getKey('p256dh')), auth: url(s.getKey('auth')) } });
      }).then(function (j) { if (!j || !j.ok) throw new Error('on'); set('on', 'A test alert is on its way to this phone.'); });
    }).then(null, function () { look('That did not work. Check the connection and tap again.'); });     // the hub may have kept the phone although the test did not arrive
  }
  function off() {
    if (st.busy) return;
    st.busy = true; paint();
    sub().then(function (s) {
      if (!s) return set('off');
      return call({ action: 'off', endpoint: s.endpoint }).then(function () { return s.unsubscribe(); }).then(function () { set('off', 'Turned off for this phone.'); });
    }).then(null, function () { set('on', 'That did not work. Try again.'); });
  }
  function fill(card) {
    var hub = H.store.col('config').get('hub'), name = (hub && hub.student) || 'he', kids = [el('h2', { text: 'Study alerts' })];
    var on1 = st.state === 'on';
    kids.push(el('div', { class: 'al-line' }, el('span', { class: 'al-dot' + (on1 ? ' on' : ''), 'aria-hidden': 'true' }),
      el('span', { text: on1 ? 'On for this phone.' : st.state === 'look' ? 'Checking this phone\u2026' : st.state === 'blocked' ? 'Blocked on this phone.' : st.state === 'icon' ? 'Open the hub from its icon on your Home Screen to turn these on.' : st.state === 'cannot' ? 'This browser cannot show alerts.' : 'Off for this phone.' }),
      st.state === 'off' ? el('button', { class: 'btn', type: 'button', id: 'alOn', text: st.busy ? 'Turning on\u2026' : 'Turn on', disabled: st.busy, onclick: on }) : null,
      on1 ? el('button', { class: 'linkbtn', type: 'button', id: 'alOff', text: 'Turn off', disabled: st.busy, onclick: off }) : null));
    kids.push(el('p', { class: 'small muted', text: st.msg || (st.state === 'blocked' ? 'In your phone\u2019s Settings open Notifications, then Learning Hub, and allow them. Then come back here.' : 'One message when ' + name + ' starts studying, one when he has stopped for 10 minutes, with his time, his score and his pace.') }));
    card.replaceChildren.apply(card, kids.filter(Boolean));
  }
  function paint() { var c = document.getElementById('alertCard'); if (c) fill(c); }
  H.alerts = { card: function () {
    if (!(window.HUB_ME && window.HUB_ME.role === 'parent')) return null;
    var card = el('div', { class: 'card alertcard', id: 'alertCard' });
    if (!looked) setTimeout(function () { look(); }, 0);
    fill(card); return card;
  } };
})();
