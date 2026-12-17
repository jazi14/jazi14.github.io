
/* Hosted backend for the Learning Hub.
   Gives the page (1) sign-in through Supabase Auth and (2) a database object with the same interface the page
   used inside Claude: doc/collection refs, get/set/update/delete/add, where/orderBy/limit, onSnapshot.
   Loaded before core.js. core.js asks for the database with window.claude.use('db'); that promise resolves
   once someone who has a role in the hub has signed in. Storage is one Postgres table, docs(col, id, data).
   Live updates are a poll: one small call (hub_stamp) every few seconds, then only the changed rows.
   Limits: where() compares text (used for ISO dates), orderBy('updatedAt') uses the row's server time. */
(function () {
  'use strict';
  var CFG = window.HUB_CFG;
  if (!CFG || !CFG.url || !window.supabase) return;
  var REST = CFG.url + '/rest/v1/', FN = CFG.url + '/functions/v1/' + (CFG.fn || 'hub-admin'), POLL = CFG.poll || 15000;
  var sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'hub-auth' } });
  var OPMAP = { '==': 'eq', '!=': 'neq', '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte' };
  var OPS = {
    '==': function (a, b) { return a === b; }, '!=': function (a, b) { return a !== b; }, '<': function (a, b) { return a < b; },
    '<=': function (a, b) { return a <= b; }, '>': function (a, b) { return a > b; }, '>=': function (a, b) { return a >= b; }
  };
  var ROLE = { parent: 'Parent', tutor: 'Tutor', student: 'Student' };
  var OFFLINE = 'Cannot reach the hub. Check the connection and try again.';
  var subs = [], busy = {}, ver = {}, gate = null, signedIn = false, lostShown = false, dbPromise = null;

  function err(code, message) { return { code: code, message: message || code }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function freeze(o) { if (o && typeof o === 'object') { Object.freeze(o); Object.keys(o).forEach(function (k) { freeze(o[k]); }); } return o; }
  function merge(base, patch) {
    Object.keys(patch).forEach(function (k) {
      var v = patch[k];
      if (v === undefined) return;
      if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], v);
      else base[k] = clone(v);
    });
    return base;
  }
  function isNet(e) { return !e || e.name === 'AuthRetryableFetchError' || !e.status; }
  function reload() { location.reload(); }

  // ---------- requests ----------
  function token() {
    return sb.auth.getSession().then(function (r) {
      var s = r && r.data && r.data.session;
      if (s) return s.access_token;
      throw err(r && r.error && isNet(r.error) ? 'unavailable' : 'unauthenticated');
    }, function () { throw err('unavailable'); });
  }
  function rest(method, path, body, prefer, retried) {
    return token().then(function (t) {
      var h = { apikey: CFG.key, Authorization: 'Bearer ' + t };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (prefer) h.Prefer = prefer;
      return fetch(REST + path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
        .then(null, function () { throw err('unavailable'); });
    }, function (e) { if (e.code === 'unauthenticated') lost(); throw e; }).then(function (res) {
      if (res.status === 401) {
        if (retried) { lost(); throw err('unauthenticated'); }
        return sb.auth.refreshSession().then(function (r) {
          if (!r || r.error || !r.data || !r.data.session) {
            if (r && r.error && isNet(r.error)) throw err('unavailable');
            lost(); throw err('unauthenticated');
          }
          return rest(method, path, body, prefer, true);
        });
      }
      if (res.status >= 500 || res.status === 429 || res.status === 408) throw err('unavailable', 'HTTP ' + res.status);
      return res.text().then(function (txt) {
        var data = null;
        if (txt) { try { data = JSON.parse(txt); } catch (e) { data = null; } }
        if (res.ok) return data;
        if (res.status === 403 || (data && data.code === '42501')) throw err('permission_denied', 'This account is not allowed to change that.');
        throw err('invalid_argument', (data && data.message) || ('HTTP ' + res.status));
      });
    });
  }
  function admin(action, payload) {
    return sb.auth.getSession().then(function (r) { return (r && r.data && r.data.session) || null; }, function () { return null; }).then(function (s) {
      var h = { apikey: CFG.key, 'Content-Type': 'application/json' };
      if (s) h.Authorization = 'Bearer ' + s.access_token;
      var body = { action: action }, k;
      for (k in (payload || {})) body[k] = payload[k];
      return fetch(FN, { method: 'POST', headers: h, body: JSON.stringify(body) });
    }).then(function (res) {
      return res.json().then(null, function () { return { ok: false, error: 'The hub did not answer properly (' + res.status + ').' }; });
    }, function () { return { ok: false, error: OFFLINE }; });
  }

  // ---------- collections with snapshots ----------
  function matches(q, data) { return q.where.every(function (w) { var v = data[w[0]]; return v !== undefined && v !== null && OPS[w[1]](v, w[2]); }); }
  function plain(s) { return !s.q.where.length && !s.q.limit; }
  function orderCol(o) {
    if (!o) return 'id.asc';
    return (o[0] === 'updatedAt' ? 'updated_at' : 'data->>' + o[0]) + (o[1] === 'desc' ? '.desc' : '.asc');
  }
  function urlFor(s, since) {
    var p = 'docs?select=id,data,updated_at&col=eq.' + encodeURIComponent(s.col);
    s.q.where.forEach(function (w) { p += '&' + encodeURIComponent('data->>' + w[0]) + '=' + OPMAP[w[1]] + '.' + encodeURIComponent(String(w[2])); });
    if (since) p += '&updated_at=gte.' + encodeURIComponent(since);
    else if (s.q.limit) p += '&order=' + encodeURIComponent(orderCol(s.q.order)) + '&limit=' + s.q.limit;
    return p;
  }
  function snapOf(s) {
    var ids = Array.from(s.rows.keys()).sort();
    if (s.q.order) {
      var f = s.q.order[0], dir = s.q.order[1] === 'desc' ? -1 : 1;
      ids.sort(function (a, b) {
        var x = s.rows.get(a)[f], y = s.rows.get(b)[f];
        if (x === undefined && y === undefined) return 0;
        if (x === undefined) return 1;
        if (y === undefined) return -1;
        return x < y ? -dir : x > y ? dir : 0;
      });
    }
    var docs = ids.map(function (id) { var d = s.rows.get(id); return { id: id, exists: true, data: function () { return freeze(clone(d)); } }; });
    return { docs: docs, size: docs.length, empty: !docs.length, docChanges: function () { return []; }, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function fire(s) { if (s.dead || !s.next) return; try { s.next(snapOf(s)); } catch (e) { console.error(e); } }
  function later(s, ms) { clearTimeout(s.t); s.t = setTimeout(function () { load(s); }, ms); }
  function countOf(stamp) { var n = parseInt(String(stamp || '').split(':')[0], 10); return isNaN(n) ? 0 : n; }
  function load(s, stamp) {
    if (s.dead) return;
    if (s.loading) { s.again = true; return; }
    s.loading = true; s.again = false;
    var v0 = ver[s.col] || 0, full = !s.loaded || s.reset;
    rest('GET', urlFor(s, full ? '' : new Date(s.seen - 2000).toISOString())).then(function (rows) {
      s.loading = false;
      if (s.dead) return;
      // A local write overlapped this read, so the rows may be older than what the page already shows. Read again.
      if ((busy[s.col] || 0) > 0 || (ver[s.col] || 0) !== v0) { later(s, 500); return; }
      rows = rows || [];
      var changed = false;
      if (full) {
        var m = new Map();
        rows.forEach(function (r) { m.set(r.id, r.data); });
        changed = !s.loaded || m.size !== s.rows.size || rows.some(function (r) { return JSON.stringify(s.rows.get(r.id)) !== JSON.stringify(r.data); });
        s.rows = m; s.reset = false;
      } else {
        rows.forEach(function (r) {
          if (JSON.stringify(s.rows.get(r.id)) !== JSON.stringify(r.data)) { s.rows.set(r.id, r.data); changed = true; }
        });
      }
      rows.forEach(function (r) { var t = Date.parse(r.updated_at); if (t > s.seen) s.seen = t; });
      s.wait = 0;
      if (stamp !== undefined) s.stamp = stamp;
      // Plain collections: fewer rows on the server than here means something was deleted on another device.
      if (!full && plain(s) && stamp !== undefined && countOf(stamp) !== s.rows.size) { s.reset = true; s.loaded = true; load(s, stamp); return; }
      var first = !s.loaded;
      s.loaded = true;
      if (changed || first) fire(s);
      if (s.again) load(s);
    }, function (e) {
      s.loading = false;
      if (s.dead) return;
      if (e && (e.code === 'unavailable' || e.code === 'unauthenticated')) { s.wait = Math.min(15000, (s.wait || 1000) * 2); later(s, s.loaded ? POLL : s.wait); return; }
      if (!s.loaded && s.fail) s.fail(e); else console.error('hub read failed', s.col, e);
    });
  }
  function poll() {
    if (!signedIn || !subs.length || document.visibilityState === 'hidden') return;
    rest('POST', 'rpc/hub_stamp', {}).then(function (st) {
      st = st || {};
      subs.forEach(function (s) { var cur = st[s.col] || ''; if (s.loaded && cur !== s.stamp) load(s, cur); });
    }, function () { /* offline or signed out: the next tick tries again */ });
  }
  setInterval(poll, POLL);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') poll(); });
  window.addEventListener('online', poll);

  function write(col, send, local) {
    busy[col] = (busy[col] || 0) + 1; ver[col] = (ver[col] || 0) + 1;
    function done() { busy[col]--; ver[col]++; }
    return send().then(function (v) {
      done();
      subs.forEach(function (s) { if (s.col === col && s.loaded && !s.dead) local(s); });
      // Tell the page on the next tick, and only if no other write to this collection has started by then.
      // The page queues writes to one document one after another, so the next one starts right after this one
      // ends. A snapshot sent in between would hide what that next write is about to save.
      setTimeout(function () { if (!busy[col]) subs.forEach(function (s) { if (s.col === col && s.loaded) fire(s); }); }, 0);
      return v;
    }, function (e) { done(); throw e; });
  }
  function newId() {
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    return Array.from(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function docRef(path) {
    var i = path.lastIndexOf('/');
    if (i < 1 || i === path.length - 1) throw new TypeError('bad document path ' + path);
    var col = path.slice(0, i), id = path.slice(i + 1), where = 'col=eq.' + encodeURIComponent(col) + '&id=eq.' + encodeURIComponent(id);
    function snap(d) { return { id: id, exists: !!d, data: function () { return d ? freeze(clone(d)) : undefined; }, metadata: { fromCache: false, hasPendingWrites: false } }; }
    function fromDb() { return rest('GET', 'docs?select=data&' + where).then(function (rows) { return snap(rows && rows[0] ? rows[0].data : null); }); }
    return {
      id: id, path: path,
      get: function () {
        // Lesson content is a static file next to the page. A row in the database is the fallback.
        if (col !== 'content' || CFG.content === false) return fromDb();
        return fetch((CFG.content || 'content/') + encodeURIComponent(id) + '.json', { cache: 'no-cache' })
          .then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(snap, fromDb);
      },
      set: function (data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) return Promise.reject(err('invalid_argument'));
        var body = clone(data);
        return write(col, function () { return rest('POST', 'docs?on_conflict=col,id', { col: col, id: id, data: body }, 'resolution=merge-duplicates,return=minimal'); },
          function (s) { if (matches(s.q, body)) s.rows.set(id, clone(body)); else s.rows.delete(id); });
      },
      update: function (data) {
        var body = clone(data);
        return write(col, function () {
          return rest('POST', 'rpc/hub_update', { p_col: col, p_id: id, p_patch: body }).then(function (ok) { if (ok !== true) throw err('invalid_argument', 'no such document'); });
        }, function (s) { if (s.rows.has(id)) s.rows.set(id, merge(clone(s.rows.get(id)), body)); });
      },
      'delete': function () { return write(col, function () { return rest('DELETE', 'docs?' + where); }, function (s) { s.rows.delete(id); }); },
      onSnapshot: function (next) {
        var stop = false;
        (function tick() { if (stop) return; fromDb().then(next, function () { /* try again */ }).then(function () { if (!stop) setTimeout(tick, POLL); }); })();
        return function () { stop = true; };
      },
      collection: function (sub) { return colRef(path + '/' + sub); }
    };
  }
  function colRef(path, q) {
    q = q || { where: [], order: null, limit: null };
    return {
      path: path,
      where: function (f, op, v) {
        if (!OPMAP[op]) throw err('invalid_argument', 'unsupported filter ' + op);
        return colRef(path, { where: q.where.concat([[f, op, v]]), order: q.order, limit: q.limit });
      },
      orderBy: function (f, dir) { return colRef(path, { where: q.where, order: [f, dir || 'asc'], limit: q.limit }); },
      limit: function (n) { return colRef(path, { where: q.where, order: q.order, limit: n }); },
      get: function () {
        var s = { col: path, q: q, rows: new Map() };
        return rest('GET', urlFor(s, '')).then(function (rows) { (rows || []).forEach(function (r) { s.rows.set(r.id, r.data); }); return snapOf(s); });
      },
      onSnapshot: function (next, fail) {
        var s = { col: path, q: q, next: next, fail: fail, rows: new Map(), seen: 0, stamp: null, loaded: false };
        subs.push(s); load(s);
        return function () { var i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); s.dead = true; clearTimeout(s.t); };
      },
      doc: function (id) { return docRef(path + '/' + (id || newId())); },
      add: function (data) { var r = this.doc(); return r.set(data).then(function () { return r; }); }
    };
  }
  /* Live link for the scratch pads: one private broadcast channel per topic, shared by every pad on the page that
     uses it. Strokes go across as they are written; nothing is stored by it, the saved rows stay the record. Who may
     send or listen on which topic is set by the rules on realtime.messages. A channel nobody uses is closed after a
     short wait, so moving to the next question keeps the same connection. */
  var liveCh = {};
  function liveLink(topic, onMsg) {
    var c = liveCh[topic];
    if (c) { clearTimeout(c.drop); c.drop = null; }
    else {
      c = liveCh[topic] = { subs: [], up: false, ch: null, drop: null };
      Promise.resolve().then(function () { return sb.realtime.setAuth(); }).catch(function () { /* the channel says if it cannot join */ }).then(function () {
        if (liveCh[topic] !== c) return;
        try {
          c.ch = sb.channel(topic, { config: { private: true, broadcast: { self: false } } });
          c.ch.on('broadcast', { event: 'pad' }, function (m) { c.subs.forEach(function (s) { if (s.onMsg) try { s.onMsg(m.payload); } catch (e) { /* one pad's error stays there */ } }); });
          c.ch.subscribe(function (status) { c.up = status === 'SUBSCRIBED'; });
        } catch (e) { c.up = false; }
      });
    }
    var me = { onMsg: onMsg };
    c.subs.push(me);
    return {
      up: function () { return c.up; },
      send: function (payload) { if (!c.up || !c.ch) return false; c.ch.send({ type: 'broadcast', event: 'pad', payload: payload }); return true; },
      close: function () {
        var i = c.subs.indexOf(me); if (i < 0) return; c.subs.splice(i, 1);
        if (!c.subs.length && !c.drop) c.drop = setTimeout(function () {
          if (c.subs.length || liveCh[topic] !== c) return;
          delete liveCh[topic]; c.up = false; if (c.ch) sb.removeChannel(c.ch);
        }, 30000);
      }
    };
  }
  var db = { doc: docRef, collection: function (p) { return colRef(p); }, live: liveLink };

  // ---------- sign-in screens ----------
  function el(tag, attrs) {
    var n = document.createElement(tag), k, i, c;
    for (k in (attrs || {})) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (i = 2; i < arguments.length; i++) {
      c = arguments[i];
      if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return n;
  }
  function field(label, input) { return el('label', { 'class': 'gate-field' }, el('span', { text: label }), input); }
  function show() {
    var kids = Array.prototype.slice.call(arguments), card = el('div', { 'class': 'card gate-card' });
    if (!gate) { gate = el('div', { 'class': 'gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Account' }); document.body.appendChild(gate); }
    kids.forEach(function (k) { if (k) card.appendChild(k); });
    gate.replaceChildren(card); gate.hidden = false;
    document.documentElement.classList.add('gated');
    var inputs = card.querySelectorAll('input'), j;
    for (j = 0; j < inputs.length; j++) { if (!inputs[j].value) { try { inputs[j].focus(); } catch (e) { /* ignore */ } break; } }
  }
  function hide() { if (gate) { gate.hidden = true; gate.replaceChildren(); } document.documentElement.classList.remove('gated'); }
  function signIn(email, password) {
    email = String(email || '').trim().toLowerCase();
    return sb.auth.signInWithPassword({ email: email, password: password }).then(function (r) {
      if (r.error || !r.data || !r.data.session) {
        if (r.error && !isNet(r.error)) throw (r.error.status === 400 ? 'That email and password do not match.' : (r.error.message || OFFLINE));
        throw OFFLINE;
      }
      try { localStorage.setItem('hub-email', email); } catch (e) { /* ignore */ }
      return r.data.session;
    }, function () { throw OFFLINE; });
  }
  function askSignIn(message) {
    return new Promise(function (resolve) {
      var email = el('input', { type: 'email', name: 'email', id: 'gateEmail', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
      var pass = el('input', { type: 'password', name: 'password', id: 'gatePass', autocomplete: 'current-password', required: true });
      var note = el('p', { 'class': 'small gate-msg', role: 'alert', text: message || '' });
      var go = el('button', { 'class': 'btn big', type: 'submit', id: 'gateGo', text: 'Sign in' });
      var setup = el('button', { 'class': 'gate-link', type: 'button', id: 'gateSetup', text: 'First time here? Set up the hub', hidden: true, onclick: function () { askSetup().then(resolve); } });
      try { email.value = localStorage.getItem('hub-email') || ''; } catch (e) { /* ignore */ }
      var form = el('form', { 'class': 'gate-form', onsubmit: function (e) {
        e.preventDefault(); go.disabled = true; note.textContent = 'Signing in.';
        signIn(email.value, pass.value).then(resolve, function (m) { go.disabled = false; note.textContent = String(m); });
      } }, field('Email', email), field('Password', pass), go);
      show(el('h2', { text: 'Learning Hub' }), el('p', { 'class': 'hint', text: 'Sign in to open your work.' }), form, note, setup);
      admin('status').then(function (r) { if (r && r.ok && r.setup_open) setup.hidden = false; });
    });
  }
  function askSetup() {
    return new Promise(function (resolve) {
      var code = el('input', { type: 'text', name: 'code', id: 'setupCode', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'HUB-XXXX-XXXX-XXXX', required: true });
      var name = el('input', { type: 'text', name: 'name', id: 'setupName', autocomplete: 'name', required: true });
      var email = el('input', { type: 'email', name: 'email', id: 'setupEmail', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
      var pass = el('input', { type: 'password', name: 'new-password', id: 'setupPass', autocomplete: 'new-password', minlength: '8', required: true });
      var note = el('p', { 'class': 'small gate-msg', role: 'alert' });
      var go = el('button', { 'class': 'btn big', type: 'submit', id: 'setupGo', text: 'Create the parent account' });
      function no(m) { go.disabled = false; note.textContent = String(m); }
      var form = el('form', { 'class': 'gate-form', onsubmit: function (e) {
        e.preventDefault(); go.disabled = true; note.textContent = 'Setting up.';
        admin('bootstrap', { code: code.value, name: name.value, email: email.value, password: pass.value }).then(function (r) {
          if (!r || !r.ok) { no((r && r.error) || OFFLINE); return; }
          signIn(email.value, pass.value).then(resolve, no);
        });
      } }, field('Setup code', code), field('Your name', name), field('Your email', email), field('Choose a password (8 or more characters)', pass), go);
      show(el('h2', { text: 'Set up the hub' }),
        el('p', { 'class': 'hint', text: 'One time only. This creates the parent account. You add everyone else from the Parent tab.' }), form, note,
        el('button', { 'class': 'gate-link', type: 'button', text: 'Back to sign in', onclick: function () { askSignIn().then(resolve); } }));
    });
  }
  function noAccess(session) {
    return new Promise(function (resolve) {
      show(el('h2', { text: 'Not added yet' }),
        el('p', { text: 'This account has not been added to the hub. Ask a parent to add ' + ((session.user && session.user.email) || 'you') + ' on the Parent tab.' }),
        el('button', { 'class': 'btn', type: 'button', text: 'Sign out', onclick: function () { sb.auth.signOut().then(function () { resolve(null); }, function () { resolve(null); }); } }));
    });
  }
  function retryScreen() {
    return new Promise(function (resolve) {
      show(el('h2', { text: 'Learning Hub' }), el('p', { text: OFFLINE }), el('button', { 'class': 'btn', type: 'button', id: 'gateRetry', text: 'Try again', onclick: resolve }));
    });
  }
  function open() {
    function step(session) {
      if (!session) return askSignIn().then(step);
      return rest('POST', 'rpc/hub_me', {}).then(function (me) {
        if (!me || !me.role) return noAccess(session).then(step);
        window.HUB_ME = me; signedIn = true; hide(); account(); poll();
        return db;
      }, function (e) {
        if (e && e.code === 'unauthenticated') return askSignIn('Please sign in again.').then(step);
        return retryScreen().then(function () { return step(session); });
      });
    }
    return sb.auth.getSession().then(function (r) { return (r && r.data && r.data.session) || null; }, function () { return null; }).then(step);
  }
  function lost() {
    if (!signedIn || lostShown) return;
    lostShown = true;
    askSignIn('Your sign-in ended. Sign in again to keep saving.').then(reload);
  }
  function signOut() { signedIn = false; return sb.auth.signOut().then(reload, reload); }
  function account() {
    var top = document.getElementById('hubTop');
    if (!top || document.getElementById('hubAcct')) return;
    // Saved indicator and account button share one column on the right, so the header stays two lines on a phone.
    var box = el('div', { 'class': 'top-right' }), sync = document.getElementById('hubSync');
    top.appendChild(box);
    if (sync) box.appendChild(sync);
    box.appendChild(el('button', { 'class': 'acct', id: 'hubAcct', type: 'button', title: 'Account', text: window.HUB_ME.name, onclick: accountCard }));
  }
  function accountCard() {
    var me = window.HUB_ME, min = me.role === 'student' ? 6 : 8;
    var pass = el('input', { type: 'password', name: 'new-password', id: 'acctPass', autocomplete: 'new-password' });
    var note = el('p', { 'class': 'small gate-msg', role: 'alert' });
    var form = el('form', { 'class': 'gate-form', onsubmit: function (e) {
      e.preventDefault();
      if (pass.value.length < min) { note.textContent = 'Use at least ' + min + ' characters.'; return; }
      sb.auth.updateUser({ password: pass.value }).then(function (r) {
        if (r.error) { note.textContent = isNet(r.error) ? OFFLINE : r.error.message; return; }
        pass.value = ''; note.textContent = 'Password changed.';
      }, function () { note.textContent = OFFLINE; });
    } }, field('New password', pass), el('button', { 'class': 'btn ghost', type: 'submit', text: 'Change password' }));
    show(el('h2', { text: me.name }), el('p', { 'class': 'hint', text: (ROLE[me.role] || me.role) + ' · ' + me.email }), form, note,
      el('div', { 'class': 'gate-row' },
        el('button', { 'class': 'btn quiet', type: 'button', id: 'acctOut', text: 'Sign out', onclick: signOut }),
        el('button', { 'class': 'btn', type: 'button', id: 'acctClose', text: 'Close', onclick: hide })));
  }
  sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT' && signedIn) reload(); });

  window.claude = { use: function (name) { if (name !== 'db') return Promise.resolve(null); return dbPromise || (dbPromise = open()); } };
  window.HUB_AUTH = { rest: rest, admin: admin, signOut: signOut, el: el, roles: ROLE, client: sb };
})();

