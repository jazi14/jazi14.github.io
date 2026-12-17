
/* Design refresh (Nov 2026): section colors, role on the page, hero cards and folded cards.
   Visual only: it hides or shows cards the views already built and never changes what they save. */
(function () {
  'use strict';
  var H = window.Hub, KEY = 'hub-folds', open = {};
  try { open = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { open = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(open)); } catch (e) { /* private window: folds just reset */ } }
  // Per view: hero = the one next step; fold = cards shown as a title until tapped; more = folded cards moved under a label.
  var CFG = {
    math: { hero: ['Now', 'Do this now'], fold: ['Finished', 'Coming next'] },
    reading: { hero: ['Next up'], fold: ['Where he stands', 'What to work on', 'Timed read', 'Maze score', 'School scores', 'All sessions'], label: ['Where he stands', 'Scores and history'], group: 'Plan and coaching' },
    progress: { fold: ['Why he missed', 'Books and reading log'] },
    parent: { fold: ['Answer book', 'Practice list', 'Tell Claude', 'People', 'Check setup', 'Parent PIN'], more: 'More (tap to open)' },
    today: { fold: ['Today\'s list', 'This week\'s plan', 'Weekly numbers', 'See his card'], more: 'More (tap to open)' },
    tutor: { hero: ['Today\'s session'], fold: ['This week\'s plan', 'Answer book', 'Weekly brief', 'How the hub works'], more: 'More (tap to open)' }
  };
  function title(c) { var h = c.querySelector('h2,h3'); return h ? h.textContent.replace(/\s+/g, ' ').trim() : ''; }
  function hit(list, t) { return (list || []).some(function (n) { return t.indexOf(n) === 0; }); }
  function makeFold(view, c, t) {
    var key = view + ':' + t.replace(/\s*\d.*$/, '');
    c.classList.add('fold'); c.dataset.fold = key;
    if (open[key]) c.classList.add('open');
    var head = c.firstElementChild; if (!head) return;
    head.setAttribute('role', 'button'); head.setAttribute('tabindex', '0');
    head.setAttribute('aria-expanded', open[key] ? 'true' : 'false');
  }
  function pass(view) {
    var root = document.getElementById('v-' + view), cfg = CFG[view];
    if (!root || !cfg) return;
    var cards = Array.prototype.filter.call(root.children, function (c) { return c.classList.contains('card') && !c.dataset.fold; }), moved = [];
    cards.forEach(function (c) {
      var t = title(c);
      if (hit(cfg.hero, t)) c.classList.add('hero');
      if (hit(cfg.fold, t)) { makeFold(view, c, t); if (cfg.more) moved.push(c); }
      if (cfg.label && t.indexOf(cfg.label[0]) === 0 && !root.querySelector('.foldgroup-label')) root.insertBefore(H.el('p', { class: 'foldgroup-label', text: cfg.label[1] }), c);
    });
    if (cfg.group) {
      var h = Array.prototype.find.call(root.children, function (n) { return n.tagName === 'H2' && n.textContent.trim() === cfg.group; });
      if (h) {
        var box = H.el('div', { class: 'card' }), n = h.nextElementSibling, list = [];
        while (n && n.tagName === 'DETAILS') { list.push(n); n = n.nextElementSibling; }
        root.insertBefore(box, h); box.append(h); list.forEach(function (d) { box.append(d); });
        makeFold(view, box, cfg.group);
      }
    }
    if (moved.length) {
      var lab = root.querySelector('.foldgroup-label[data-more]') || H.el('p', { class: 'foldgroup-label', 'data-more': '1', text: cfg.more });
      var tail = Array.prototype.filter.call(root.children, function (n) { return n.tagName === 'DETAILS'; });
      root.append(lab); moved.forEach(function (c) { root.append(c); }); tail.forEach(function (d) { root.append(d); });
    }
  }
  var obs = {};
  function watch(view) {
    var root = document.getElementById('v-' + view); if (!root || obs[view]) return;
    obs[view] = new MutationObserver(function () { obs[view].disconnect(); try { pass(view); } catch (e) { console.error(e); } obs[view].observe(root, { childList: true }); });
    obs[view].observe(root, { childList: true });
  }
  function toggle(head) {
    var c = head.parentElement, key = c.dataset.fold, on = !c.classList.contains('open');
    c.classList.toggle('open', on); head.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) open[key] = 1; else delete open[key];
    save();
  }
  document.addEventListener('click', function (e) {
    var head = e.target.closest('.card.fold > :first-child');
    if (head && !e.target.closest('button,a,input,select,textarea')) toggle(head);
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.card.fold > :first-child')) { e.preventDefault(); toggle(e.target); }
  });
  // Section color and role. The student never needs the Parent tab, so it is hidden for that role.
  H.design = {
    view: function (id) { document.documentElement.setAttribute('data-view', id); },
    role: function () {
      var r = window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as;
      if (r) document.documentElement.setAttribute('data-role', r); else document.documentElement.removeAttribute('data-role');
    }
  };
  Object.keys(CFG).forEach(watch);
  Object.keys(CFG).forEach(function (v) { try { pass(v); } catch (e) { console.error(e); } });
})();
