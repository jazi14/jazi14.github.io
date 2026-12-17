
/* Hosted-only parts of the page: the student's name in the header (read from the database, never written
   into the page), the People card and the Check setup card on the Parent tab. Loaded after parent.js. */
(function () {
  'use strict';
  if (!window.HUB_CFG || !window.HUB_AUTH) return;
  var H = window.Hub, A = window.HUB_AUTH, el = A.el;
  function me() { return window.HUB_ME || {}; }

  function brand() {
    var c = H.store.col('config').get('hub') || {}, name = c.student ? c.student + ' Learning Hub' : 'Learning Hub';
    var h = document.querySelector('#hubTop h1');
    if (h && h.textContent !== name) h.textContent = name;
    if (document.title !== name) document.title = name;
  }
  H.store.on('config', brand);

  // ---------- People (parent only) ----------
  var people = { rows: null, loading: false, msg: '', pw: '', form: {} };
  function keep(input, key) { if (people.form[key] !== undefined) input.value = people.form[key]; input.addEventListener('input', function () { people.form[key] = input.value; }); input.addEventListener('change', function () { people.form[key] = input.value; }); return input; }
  function loadPeople(repaint) {
    if (people.loading) return;
    people.loading = true;
    A.rest('GET', 'members?select=user_id,name,role,email&order=created_at.asc').then(function (rows) { people.rows = rows || []; }, function () { people.rows = people.rows || []; people.msg = 'Could not load the list.'; })
      .then(function () { people.loading = false; repaint(); });
  }
  function act(repaint, action, payload, okMsg) {
    people.msg = 'Working.'; repaint();
    return A.admin(action, payload).then(function (r) {
      people.msg = r && r.ok ? okMsg : ((r && r.error) || 'That did not work.');
      if (r && r.ok) { people.pw = ''; people.form = {}; loadPeople(repaint); } else repaint();
      return r && r.ok;
    });
  }
  function peopleCard(repaint) {
    if (me().role !== 'parent') return null;
    var card = el('div', { 'class': 'card people', id: 'peopleCard' }, el('h2', { text: 'People' }),
      el('p', { 'class': 'hint', text: 'Each person signs in with their own email and password. A student sees the work. A tutor or parent also sees this tab.' }));
    if (!people.rows) { card.appendChild(el('p', { 'class': 'small muted', text: 'Loading.' })); loadPeople(repaint); return card; }
    people.rows.forEach(function (p) {
      var self = p.user_id === me().user_id;
      var row = el('div', { 'class': 'people-row' },
        el('div', { 'class': 'grow' }, el('b', { text: p.name }), el('span', { 'class': 'small muted', text: ' · ' + (A.roles[p.role] || p.role) + (self ? ' (you)' : '') }), el('div', { 'class': 'small muted', text: p.email })));
      if (!self) {
        row.appendChild(el('button', { 'class': 'btn quiet', type: 'button', text: 'New password', onclick: function () { people.pw = people.pw === p.user_id ? '' : p.user_id; people.msg = ''; repaint(); } }));
        row.appendChild(el('button', { 'class': 'btn quiet', type: 'button', text: 'Remove', onclick: function () {
          if (people.rm !== p.user_id) { people.rm = p.user_id; people.msg = 'Press Remove again to take ' + p.name + ' out of the hub. Saved work stays.'; repaint(); return; }
          people.rm = ''; act(repaint, 'remove', { user_id: p.user_id }, p.name + ' was removed.');
        } }));
      }
      card.appendChild(row);
      if (people.pw === p.user_id) {
        var np = el('input', { type: 'text', autocomplete: 'off', placeholder: 'New password for ' + p.name, 'aria-label': 'New password for ' + p.name });
        card.appendChild(el('form', { 'class': 'people-row', onsubmit: function (e) { e.preventDefault(); act(repaint, 'set_password', { user_id: p.user_id, password: np.value }, 'Password changed for ' + p.name + '.'); } },
          el('div', { 'class': 'grow' }, np), el('button', { 'class': 'btn', type: 'submit', text: 'Save' })));
      }
    });
    var name = el('input', { type: 'text', id: 'pplName', autocomplete: 'off', placeholder: 'Name', 'aria-label': 'Name' });
    var role = el('select', { id: 'pplRole', 'aria-label': 'Role' }, el('option', { value: 'student', text: 'Student' }), el('option', { value: 'tutor', text: 'Tutor' }), el('option', { value: 'parent', text: 'Parent' }));
    var email = el('input', { type: 'email', id: 'pplEmail', autocomplete: 'off', autocapitalize: 'none', placeholder: 'Sign-in email', 'aria-label': 'Sign-in email' });
    var pass = el('input', { type: 'text', id: 'pplPass', autocomplete: 'off', placeholder: 'Starting password', 'aria-label': 'Starting password' });
    keep(name, 'name'); keep(role, 'role'); keep(email, 'email'); keep(pass, 'pass');
    card.appendChild(el('form', { 'class': 'people-form', id: 'pplForm', onsubmit: function (e) {
      e.preventDefault();
      act(repaint, 'add', { name: name.value, role: role.value, email: email.value, password: pass.value }, name.value.trim() + ' was added. Give them the email and password you entered.');
    } }, name, role, email, pass, el('button', { 'class': 'btn', type: 'submit', id: 'pplAdd', text: 'Add person' })));
    card.appendChild(el('p', { 'class': 'small muted', text: 'A child does not need a mailbox. Use your own address with +name before the @ sign. Passwords need 6 characters for a student and 8 for an adult.' }));
    if (people.msg) card.appendChild(el('p', { 'class': 'small', id: 'pplMsg', role: 'status', text: people.msg }));
    return card;
  }

  // ---------- Check setup (parent or tutor) ----------
  var chk = { msg: '', ok: null, busy: false };
  function runCheck(repaint) {
    var db = H.store._db, t0 = Date.now(), body = { at: new Date().toISOString(), by: me().name, role: me().role, n: Math.floor(Math.random() * 1e9) };
    chk.busy = true; chk.msg = 'Checking.'; repaint();
    db.doc('state/selftest').set(body).then(function () { return db.doc('state/selftest').get(); }).then(function (s) {
      if (!s.exists || s.data().n !== body.n) throw { message: 'the saved entry did not read back' };
      return db.doc('state/selftest')['delete']();
    }).then(function () {
      return db.doc('state/lastcheck').set({ at: body.at, by: body.by, role: body.role, ok: true, ms: Date.now() - t0, ua: String(navigator.userAgent).slice(0, 140) });
    }).then(function () { chk.ok = true; chk.msg = 'Passed. A test entry was saved, read back and removed in ' + (Date.now() - t0) + ' ms.'; },
      function (e) { chk.ok = false; chk.msg = 'Failed: ' + ((e && e.message) || 'unknown error') + '.'; })
      .then(function () { chk.busy = false; repaint(); });
  }
  function checkCard(repaint) {
    var btn = el('button', { 'class': 'btn ghost', type: 'button', id: 'chkRun', text: 'Check setup', onclick: function () { if (!chk.busy) runCheck(repaint); } });
    return el('div', { 'class': 'card', id: 'checkCard' }, el('h2', { text: 'Check setup' }),
      el('p', { 'class': 'hint', text: 'Signed in as ' + me().name + ' (' + (A.roles[me().role] || me().role) + '). This saves one test entry to the database and reads it back.' }),
      el('div', {}, btn),
      chk.msg ? el('p', { 'class': 'small', id: 'chkMsg', role: 'status', style: chk.ok === false ? 'color:var(--bad)' : (chk.ok ? 'color:var(--good)' : ''), text: chk.msg }) : null);
  }

  H.parent.cards = [peopleCard, checkCard];
})();

