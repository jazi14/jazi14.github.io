
/* Progress cards (Dec 2026). On Today: "How we're doing" for the tutor and the parent (state/progress from the weekly
   hub-stats run, state/weekly-focus from the weekly review), and the student's mission card (streak, points, a weekly race
   with the pace runner, trophies), worked out from his attempts on this device. Winning moments: short toasts on his
   device when he reaches a milestone while answering. Writes only general remarks (notes) and, for the parent,
   state/kidcard (show or hide his card). His card never shows red, never compares him with other children, and on his
   device it never shows a lower number than it showed before (points and trophies he earned stay his). */
(function () {
  'use strict';
  var H = window.Hub, el = H.el, NS = 'http://www.w3.org/2000/svg';
  var RATE = 2.4, LESSON_Q = 16.5;              // pace for June 2029 when the weekly numbers are missing: 2.4 core lessons of about 16.5 questions
  var STREAK_MIN = 45;                          // a day counts for the streak when he finishes a set or works this many minutes in his sets (21 Dec 2026)
  var PTS = { first: 10, fixed: 3, fact: 2, perfectFacts: 20, minSec: 5 };
  var GOAL_POINTS = 500, PLAN_CHANGE = '2026-11-30', GOAL_FROM_PLAN_CHANGE = 60;   // daily math minutes set on 30 Nov 2026
  var FACTS_FROM = '2026-11-30';                // warm-up sets built from this day may hold a facts section

  // ---------- who and what ----------
  function role() { return (window.HUB_CFG ? (window.HUB_ME || {}).role : (window.HUB_PREVIEW || {}).as) || ''; }
  function isKid() { return role() === 'student'; }
  function isAdult() { var r = role(); return r === 'parent' || r === 'tutor'; }
  function studentName() { var c = H.store.col('config').get('hub'); return (c && c.student) || 'the student'; }
  function dayOf(iso) { try { return iso ? H.iso(new Date(iso)) : null; } catch (e) { return null; } }
  function kindOf(id, A, M) {
    if (/^FX-/.test(id)) return 'facts';
    if (/^TH-/.test(id)) return 'thinking';
    return (A && A.kind) || (M && M.kind) || 'lesson';
  }
  function cardHidden() { return !!(H.store.col('state').get('kidcard') || {}).hidden; }
  function thisMonday(today) { return H.weekOf(today || H.today())[0]; }
  function focusRow(today) {                      // the weekly review's row, only when it was written for this week
    var f = H.store.col('state').get('weekly-focus');
    return f && f.forWeek === thisMonday(today) ? f : null;
  }
  function pointsGoal(today) { var f = focusRow(today), g = f && f.kid && Number(f.kid.pointsGoal); return g > 0 ? g : GOAL_POINTS; }
  function lessonSize() {                       // today's core lesson size from the weekly numbers (16.5 on 21 Dec 2026)
    var p = H.store.col('state').get('progress'), n = p && p.pace && Number(p.pace.coreLessonSize);
    return n >= 8 && n <= 40 ? n : LESSON_Q;
  }
  function paceRate() {                         // lessons a week June 2029 needs now, from the weekly numbers
    var p = H.store.col('state').get('progress'), r = p && p.pace && Number(p.pace.requiredRate);
    if (!(r > 0)) r = p && p.ghost && Number(p.ghost.rate);
    return r > 0 ? r : RATE;
  }

  // Facts questions inside a warm-up set are known only from the set's content: load it once per set and keep the list
  // on this device. Until a set's list is known, its questions score nothing, so numbers only ever go up as lists arrive.
  var factQ = H.ls.get('pg.facts') || {}, factAsked = {}, factTries = {};
  function setDay(id, A) { var m = /^CU-(\d{4}-\d{2}-\d{2})/.exec(id); return m ? m[1] : (dayOf(A.startedAt) || dayOf(A.updatedAt) || ''); }
  function loadFacts(ids) {
    ids.forEach(function (id) {
      if (factAsked[id] || (factTries[id] || 0) >= 3) return; factAsked[id] = true; factTries[id] = (factTries[id] || 0) + 1;
      H.store.get('content/' + id).then(function (L) {
        if (!L || !L.sections) { factAsked[id] = false; return; }
        var s = {};
        L.sections.forEach(function (sec) { (sec.items || []).forEach(function (it) { if (it && it.id && (/\bfacts?\b/i.test(it.skill || '') || (!it.skill && /\bfacts?\b/i.test(sec.name || '')))) s[it.id] = true; }); });
        factQ[id] = s;
        var keys = Object.keys(factQ); if (keys.length > 300) keys.sort().slice(0, keys.length - 300).forEach(function (k) { delete factQ[k]; });
        H.ls.set('pg.facts', factQ); H.refresh();
      }, function () { factAsked[id] = false; });
    });
  }

  // ---------- the numbers ----------
  function planInfo(today) {
    var plan = H.plan(), known = !!H.store.col('config').get('plan'), doc = H.store.col('config').get('plan') || {}, from = doc.mathMinutesFrom || {}, mathDow = {};
    var keys = Object.keys(from).filter(function (k) { return k >= PLAN_CHANGE && Number(from[k]) > 0; }).sort();
    Object.keys(plan.days || {}).forEach(function (k) { mathDow[k] = (plan.days[k] || []).some(function (id) { return plan.tasks[id] && plan.tasks[id].kind === 'math'; }); });
    return {
      goal: function (d) {                      // the minutes in force that day; today also never below the plan as set now (the Today list's number)
        var g = 35;
        if (d >= PLAN_CHANGE) { g = GOAL_FROM_PLAN_CHANGE; keys.forEach(function (k) { if (d >= k) g = Number(from[k]); }); }
        return d === today ? Math.max(g, plan.mathMinutes || 35) : g;
      },
      math: function (d) { var k = H.dowKey(d); return !(d < PLAN_CHANGE && k === 'sat') && (known ? !!mathDow[k] : k !== 'sun'); },   // before the plan row arrives: Monday to Saturday
      known: known
    };
  }
  H.mathGoal = function (d) { return planInfo(H.today()).goal(d); };   // the Today list's math row uses the same daily goal
  function lastDay(A) {                          // the day of his last answer in a set
    var m = ''; Object.keys(A.q || {}).forEach(function (k) { var Q = A.q[k]; if (Q && Q.at && String(Q.at) > m) m = String(Q.at); });
    return dayOf(m || A.updatedAt);
  }
  function fixedOnRetry(Q) { return Object.keys(Q.p || {}).some(function (k) { var p = Q.p[k]; return p && p.st === 'ok' && (p.tries || 0) >= 2; }); }

  function compute(today) {
    today = today || H.today();
    var P = planInfo(today), metas = {}, atts = [], wkMemo = {}, mathMemo = {}, goalMemo = {};
    function wkOf(d) { return wkMemo[d] || (wkMemo[d] = H.weekOf(d)[0]); }
    function isMath(d) { return d in mathMemo ? mathMemo[d] : (mathMemo[d] = P.math(d)); }
    function goalOf(d) { return d in goalMemo ? goalMemo[d] : (goalMemo[d] = P.goal(d)); }
    H.store.col('lessons').forEach(function (m, id) { metas[id] = m || {}; });
    H.store.col('attempts').forEach(function (A, id) { if (A && A.q) atts.push({ id: id, A: A, kind: kindOf(id, A, metas[id]) }); });
    var weekStart = wkOf(today), minByDay = {}, finDay = {}, byWeek = {}, todayPts = 0, weekPts = 0, youWeek = 0, youToday = 0, recent = [], pending = false;
    var tro = { run5: [], lessons: [], warmups: [], perfectFacts: [] }, todayWin = { first: 0, run: 0, sets: [] };   // ids of what was earned
    function addPts(day, n) {
      if (!day || !n) return;
      var w = wkOf(day); byWeek[w] = (byWeek[w] || 0) + n;
      if (w === weekStart) weekPts += n;
      if (day === today) todayPts += n;
    }
    atts.forEach(function (x) {
      var A = x.A, s = A.summary || {};
      Object.keys(A.days || {}).forEach(function (d) { minByDay[d] = (minByDay[d] || 0) + ((A.days[d] && A.days[d].sec) || 0) / 60; });
      if (x.kind !== 'facts' && (A.finishedAt || (s.total > 0 && s.done === s.total))) {   // a finished set or test day counts for the streak on the day he finished it; a facts round alone does not
        var fd = dayOf(A.finishedAt) || lastDay(A); if (fd) finDay[fd] = true;
      }
      if (x.kind === 'test') return;                         // tests give no feedback, so they give no points either
      if (x.kind === 'catchup' && setDay(x.id, A) >= FACTS_FROM && !factQ[x.id]) { recent.push(x.id); pending = true; return; }   // facts list not known yet
      var fq = x.kind === 'facts' ? null : factQ[x.id];
      var qs = Object.keys(A.q).map(function (k) { return { id: k, Q: A.q[k] }; }).filter(function (o) { return o.Q && o.Q.done && o.Q.at; })
        .sort(function (a, b) { return String(a.Q.at).localeCompare(String(b.Q.at)); });
      var run = 0, last = null, factDone = 0, factFirst = 0, factLast = null;
      qs.forEach(function (o) {
        var Q = o.Q, d = dayOf(Q.at), fact = x.kind === 'facts' || !!(fq && fq[o.id]);
        if (fact) { factDone++; factLast = d; if (Q.first) { factFirst++; addPts(d, PTS.fact); } }
        else {
          if (Q.first && Q.sec >= PTS.minSec) addPts(d, PTS.first);
          else if (!Q.first && !Q.shown && fixedOnRetry(Q)) addPts(d, PTS.fixed);
          run = Q.first ? run + 1 : 0;
          if (run && run % 5 === 0) tro.run5.push(x.id + ':' + o.id);
          if (x.kind === 'lesson') { if (wkOf(d) === weekStart) youWeek++; if (d === today) youToday++; }
          if (d === today) { if (Q.first) todayWin.first++; if (run > todayWin.run) todayWin.run = run; }
        }
        last = d;
      });
      var factTotal = x.kind === 'facts' ? (s.total || 0) : (fq ? Object.keys(fq).length : 0);
      if (factTotal && factDone === factTotal) {
        if (factFirst === factTotal) { tro.perfectFacts.push(x.id); addPts(factLast, PTS.perfectFacts); if (factLast === today) todayWin.sets.push('a perfect facts round'); }
        else if (factLast === today) todayWin.sets.push('the facts round');
      }
      var all = s.total > 0 && s.done === s.total;
      if (x.kind === 'catchup' && all) { tro.warmups.push(x.id); if (last === today) todayWin.sets.push('the warm-up'); }
      if (x.kind === 'lesson' && (A.finishedAt || all)) { tro.lessons.push(x.id); if ((dayOf(A.finishedAt) || last) === today) todayWin.sets.push(A.n ? 'Lesson ' + A.n : (A.title || 'a lesson')); }
    });
    loadFacts(recent);
    // streak (21 Dec 2026): a day counts when he finishes a set or a test day (a facts round alone does not) or works
    // STREAK_MIN minutes in his sets. A day without math on the plan (Sunday) never breaks it, and counts when he did one
    // of those. One saver a week (Monday to Sunday) covers one missed math day. Today counts once it is met.
    function met(x) { return !!finDay[x] || (minByDay[x] || 0) >= STREAK_MIN; }
    var first = H.startDate(), d, wk, n = 0, best = 0, runS = 0, saved = {}, savedAt = {}, runAt = {};
    Object.keys(minByDay).forEach(function (k) { if (k < first) first = k; });
    // now: back from today. In each week the latest missed math day takes the saver and an earlier one ends the streak.
    for (d = today; d >= first; d = H.addDays(d, -1)) {
      if (met(d)) { n++; continue; }
      if (d === today || !isMath(d)) continue;
      wk = wkOf(d);
      if (!saved[wk]) { saved[wk] = d; savedAt[wk] = n; continue; }
      break;
    }
    Object.keys(saved).forEach(function (w) { if (savedAt[w] === n) delete saved[w]; });   // a saver on a miss before the streak's first day protected nothing
    // best: the same rule run forward. A second miss in a week restarts the run just after that week's earlier miss,
    // which is where the streak counted back from that day starts, so on any day the run equals the streak "now" would show.
    for (d = first; d <= today; d = H.addDays(d, 1)) {
      if (met(d)) { runS++; if (runS > best) best = runS; continue; }
      if (d === today || !isMath(d)) continue;
      wk = wkOf(d);
      if (runAt[wk] == null) { runAt[wk] = runS; continue; }
      runS -= runAt[wk]; runAt[wk] = runS;
    }
    // this week's race: lesson questions done against the pace runner, who covers the week's share by the end of each math day
    var week = H.weekOf(today), mathDays = week.filter(isMath), nMath = mathDays.length || 6;
    var target = Math.round(paceRate() * lessonSize()), daysIn = mathDays.filter(function (x) { return x <= today; }).length;
    var bestWeek = 0; Object.keys(byWeek).forEach(function (w) { if (byWeek[w] > bestWeek) bestWeek = byWeek[w]; });
    var goalPts = pointsGoal(today);
    return {
      today: today, weekStart: weekStart,
      points: { week: weekPts, today: todayPts, goal: goalPts, best: bestWeek, goalWeekIds: Object.keys(byWeek).filter(function (w) { return byWeek[w] >= (w === weekStart ? goalPts : GOAL_POINTS); }) },
      streak: { ready: P.known, now: n, best: Math.max(best, n), todayMin: minByDay[today] || 0, goalMin: goalOf(today), mathToday: isMath(today), metToday: met(today), needMin: STREAK_MIN, saver: n > 0 ? (saved[weekStart] ? 'used' : 'ready') : null },
      unlock: unlockInfo(),
      race: { you: youWeek, youToday: youToday, runner: Math.round(target * daysIn / nMath), target: target, perDay: Math.round(target / nMath), mathToday: isMath(today), lastMathDay: mathDays[mathDays.length - 1] || null, anyMath: mathDays.length > 0 },
      earned: tro, todayWin: todayWin, pending: pending
    };
  }

  function counted(c) {                          // trophy counts from the earned ids
    c.trophies = {}; Object.keys(c.earned).forEach(function (k) { c.trophies[k] = c.earned[k].length; });
    c.points.goalWeeks = c.points.goalWeekIds.length;
    return c;
  }
  // On his device the card never shows less than it showed before. Points are kept per week and per day as the highest
  // seen; trophies are kept as the list of what was earned (each lesson, warm-up, run, facts round, goal week), so a
  // parent's re-mark, a failed save, or old work leaving the newest-120 window cannot take one away, and new ones still add.
  function hold(c) {
    var hw = H.ls.get('pg.high') || {}, got = H.ls.get('pg.earned') || {}, changed = false, more = false;
    function up(k, v) { v = Number(v) || 0; if (!(hw[k] >= v)) { hw[k] = v; changed = true; } return hw[k]; }
    c.points.week = up('week:' + c.weekStart, c.points.week);
    c.points.today = up('day:' + c.today, c.points.today);
    c.race.you = up('race:' + c.weekStart, c.race.you);
    if (c.points.week >= c.points.goal && c.points.goalWeekIds.indexOf(c.weekStart) < 0) c.points.goalWeekIds.push(c.weekStart);
    c.points.best = up('bestWeek', Math.max(c.points.best, c.points.week));
    if (c.streak.ready) c.streak.best = up('bestStreak', c.streak.best);   // saved only once the plan row is known, so a half-loaded page cannot save a wrong best
    else c.streak.best = Math.max(Number(hw.bestStreak) || 0, c.streak.best);   // until then shown, never lower than before
    c.earned.goalWeeks = c.points.goalWeekIds;
    Object.keys(c.earned).forEach(function (k) {
      var list = got[k] || [];
      c.earned[k].forEach(function (id) { if (list.indexOf(id) < 0) { list.push(id); more = true; } });
      if (list.length > 600) list = list.slice(-600);
      got[k] = list; c.earned[k] = list.slice();
    });
    c.points.goalWeekIds = c.earned.goalWeeks; delete c.earned.goalWeeks;
    if (changed) {
      var old = H.addDays(c.today, -21);        // keep three weeks of week and day keys
      Object.keys(hw).forEach(function (k) { var m = /^(week|day|race):(\d{4}-\d{2}-\d{2})$/.exec(k); if (m && m[2] < old) delete hw[k]; });
      H.ls.set('pg.high', hw);
    }
    if (more) H.ls.set('pg.earned', got);
    return c;
  }
  // While the mastery gate is closed (rule 26), his card shows what stands between him and the next lesson in place of the
  // race, from the builder's morning numbers (state/builder.mastery): questions to master (core misses still open, and
  // those waiting for their check) and the skill checks left. Stretch misses never hold the gate and are not counted.
  function unlockInfo() {
    var b = H.store.col('state').get('builder') || {}, M = b.mastery || {};
    if (M.gate !== 'closed') return null;
    var C = M.counts || {}, mis = M.misses || {}, sk = M.skills || {};
    var list = Array.isArray(M.checkList) ? M.checkList.filter(function (k) { return (typeof k === 'string' && k !== '') || (typeof k === 'number' && isFinite(k)); })
      .map(String).filter(function (k, i, a) { return a.indexOf(k) === i; }) : null;
    var id = M.heldLesson ? String(M.heldLesson) : null, meta = id ? H.store.col('lessons').get(id) : null, mm = id ? /(\d+)$/.exec(id) : null;
    var u = { since: String(M.since || ''), lessonN: (meta && meta.n) || (mm ? String(Number(mm[1])) : null), lessonTitle: (meta && meta.title) || null, lights: false, fresh: 0 };
    var open = C.openCore, wait = C.waitingCheck == null ? 0 : C.waitingCheck;
    if (!list || !Number.isInteger(open) || !Number.isInteger(wait) || open < 0 || wait < 0) return u;
    u.qIds = Object.keys(mis).filter(function (k) { var v = mis[k]; return v && v.mastered === true && !v.stretch; });
    u.qDone = u.qIds.length; u.qLeft = open + wait;
    u.passed = Object.keys(sk).filter(function (k) { return sk[k] && sk[k].passed === true && list.indexOf(k) < 0; });
    u.left = list; u.again = []; u.valid = true;
    u.lights = u.qDone + u.qLeft + u.passed.length + u.left.length > 0;
    return u;
  }
  // The lights change once a morning, when the builder checks his work. On his device a light he has earned stays lit for
  // as long as the gate stays closed (the card never shows him less than before): a question or skill that slips comes
  // back as one more to light, and the count still to go stays true. The first look on a new day is compared with the
  // number lit on the day before, so he sees what lit up overnight.
  function newLights(c) {
    var u = c.unlock; if (!u || !u.valid || !u.since) return;   // 2: no gate date, nothing held (a new period could not be told apart)
    var s = H.ls.get('pg.unlock') || {}, was = JSON.stringify(s);
    if (!s || typeof s !== 'object' || s.since !== u.since) s = { since: u.since };
    var q = Array.isArray(s.q) ? s.q.filter(function (x) { return typeof x === 'string'; }) : [], k = Array.isArray(s.s) ? s.s.filter(function (x) { return typeof x === 'string'; }) : [];
    u.qIds.forEach(function (id) { if (q.indexOf(id) < 0) q.push(id); });
    u.passed.forEach(function (id) { if (k.indexOf(id) < 0) k.push(id); });
    s.q = q.slice(-300); s.s = k.slice(-300);
    u.qDone = s.q.length; u.passed = s.s.slice();
    u.again = u.left.filter(function (id) { return s.s.indexOf(id) >= 0; });
    var tot = u.qDone + u.passed.length;
    u.lights = tot + u.qLeft + u.left.length > 0;
    if (s.day !== c.today) { s.base = typeof s.last === 'number' ? s.last : null; s.day = c.today; }
    s.last = tot;
    if (JSON.stringify(s) !== was) H.ls.set('pg.unlock', s);
    u.fresh = typeof s.base === 'number' ? Math.max(0, tot - s.base) : 0;
  }
  function forKid(today) { var c = compute(today); if (isKid()) { hold(c); newLights(c); } return counted(c); }

  // ---------- small drawing helpers ----------
  function S(tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  var ICON = {
    flame: 'M12 2.2c.9 3.3 4.8 5.3 4.8 10.1a4.8 4.8 0 0 1-9.6 0c0-2.2 1-3.8 2.3-4.9.2 1.6 1 2.7 2.1 3.2C10.9 8 11.1 4.9 12 2.2z',
    star: 'M12 2.6l2.8 5.9 6.5.8-4.8 4.4 1.3 6.4L12 16.9l-5.8 3.2 1.3-6.4-4.8-4.4 6.5-.8z',
    bolt: 'M13.2 2 4.5 13.6h6.3L9.9 22l8.8-11.6h-6.3z',
    check: 'M4.5 12.5 9.5 17.5 19.5 6.5',
    flag: 'M6 21V3.5M6 4h11l-2.2 4L17 12H6'
  };
  function icon(name, cls) {
    var stroke = name === 'check' || name === 'flag';
    var svg = S('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'pg-ic ' + (cls || '') });
    svg.appendChild(S('path', stroke ? { d: ICON[name], fill: 'none', stroke: 'currentColor', 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : { d: ICON[name], fill: 'currentColor' }));
    return svg;
  }
  function meter(frac, cls) { return el('div', { class: 'meter ' + (cls || ''), 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.round(Math.max(0, Math.min(1, frac || 0)) * 100) + '%' })); }
  function monthYear(iso) { try { return H.parseISO(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); } catch (e) { return String(iso).slice(0, 7); } }
  function pct(x) { return x == null ? 'no data' : Math.round(x * 100) + '%'; }
  function n1(x) { return x == null ? 'no data' : (Math.round(x * 10) / 10).toFixed(1); }
  function safe(fn) { try { return fn(); } catch (e) { console.error(e); return null; } }

  // A small bar chart of the last weeks with a dashed goal line. lower: lower is better.
  function barChart(o) {
    var W = 220, Ht = 142, top = 20, base = 112, left = 6, right = 6;
    var have = o.rows.map(function (r) { return r.v; }).filter(function (v) { return v != null; });
    var max = Math.max(o.goal * 1.3, have.length ? Math.max.apply(null, have) * 1.15 : 0, o.min || 0) || 1;
    function y(v) { return base - (v / max) * (base - top); }
    var gy = y(o.goal);
    var svg = S('svg', { viewBox: '0 0 ' + W + ' ' + Ht, class: 'pg-chart', role: 'img', 'aria-label': o.title + '. ' + o.rows.map(function (r) { return r.label + ': ' + o.fmt(r.v); }).join('; ') + '. Goal ' + o.fmt(o.goal) + (o.lower ? ' or less.' : ' or more.') });
    svg.appendChild(S('line', { x1: left, x2: W - right, y1: base, y2: base, class: 'pg-axis' }));
    var slot = (W - left - right) / Math.max(1, o.rows.length), bw = Math.min(38, slot * 0.58);
    o.rows.forEach(function (r, i) {
      var cx = left + slot * i + slot / 2;
      if (r.v == null) svg.appendChild(S('text', { x: cx, y: base - 6, class: 'pg-val muted', 'text-anchor': 'middle' }, 'none'));
      else {
        var met = o.lower ? r.v <= o.goal : r.v >= o.goal, h = Math.max(2, base - y(r.v)), ly = base - h - 6, inside = false;
        if (ly > gy - 13 && ly < gy + 15 && h >= 22) { ly = base - h + 16; inside = true; }   // near the goal line: write the number inside the bar
        svg.appendChild(S('rect', { x: cx - bw / 2, y: base - h, width: bw, height: h, rx: 5, class: 'pg-bar ' + (met ? 'met' : 'not') }));
        svg.appendChild(S('text', { x: cx, y: ly, class: 'pg-val' + (inside ? ' in' : ''), 'text-anchor': 'middle' }, o.fmt(r.v)));
      }
      svg.appendChild(S('text', { x: cx, y: base + 18, class: 'pg-lab', 'text-anchor': 'middle' }, r.label));
    });
    svg.appendChild(S('line', { x1: left, x2: W - right, y1: gy, y2: gy, class: 'pg-goal' }));
    return el('figure', { class: 'pg-fig' }, el('figcaption', {}, el('b', { text: o.title }), el('span', { class: 'small muted', text: o.sub || ('Goal ' + o.fmt(o.goal) + (o.lower ? ' or less' : ' or more')) })), svg);
  }

  // ---------- his mission card ----------
  var TROPHIES = [
    { k: 'lessons', icon: 'flag', label: 'Lessons finished', how: 'Finish a lesson' },
    { k: 'run5', icon: 'bolt', label: '5 in a row', how: 'Get 5 in a row right on the first try' },
    { k: 'warmups', icon: 'check', label: 'Warm-ups done', how: 'Finish a warm-up' },
    { k: 'perfectFacts', icon: 'star', label: 'Perfect facts rounds', how: 'Get every fact right in a facts round' },
    { k: 'goalWeeks', icon: 'star', label: 'Goal weeks', how: 'Reach the weekly points goal' },
    { k: 'bestStreak', icon: 'flame', label: 'Best streak', how: 'Keep your streak going two days in a row', min: 2 }
  ];
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function unlockBlock(u) {
    var name = u.lessonN ? 'Lesson ' + u.lessonN : 'the next lesson', Name = u.lessonN ? 'Lesson ' + u.lessonN : 'The next lesson';
    var head = el('div', { class: 'pg-racehead' }, el('b', { text: 'Unlock ' + name }), u.lessonTitle ? el('span', { class: 'small muted', text: u.lessonTitle }) : null);
    if (!u.lights) return el('div', { class: 'pg-race pg-unlock' }, head, el('p', { text: Name + ' opens when you have mastered your practice questions and passed your skill checks.' }));
    var sDone = u.passed.length, qAll = u.qDone + u.qLeft, done = u.qDone + sDone, all = qAll + sDone + u.left.length, i;
    var dots = qAll <= 40 ? el('div', { class: 'pg-lights', role: 'img', 'aria-label': u.qDone + ' of ' + qAll + ' questions mastered' }) : null;   // more than 40: the count alone
    for (i = 0; dots && i < qAll; i++) dots.append(el('span', { class: 'pg-light' + (i < u.qDone ? ' on' : '') }, i < u.qDone ? icon('check') : null));
    var chips = el('div', { class: 'pg-skills' });
    var again = u.again || [];
    u.passed.forEach(function (k) { if (again.indexOf(k) < 0) chips.append(el('span', { class: 'pg-skill on' }, icon('check'), el('span', { text: skillName(k) }))); });
    u.left.forEach(function (k) { chips.append(again.indexOf(k) >= 0 ? el('span', { class: 'pg-skill on again' }, icon('check'), el('span', { text: skillName(k) + ': one more check' })) : el('span', { class: 'pg-skill' }, el('span', { text: skillName(k) }))); });
    var line = done >= all ? 'Everything is lit! ' + Name + ' opens after the next morning check.' : (all - done) + ' to go. Light them all up and ' + name + ' opens.';
    return el('div', { class: 'pg-race pg-unlock' }, head,
      el('div', { class: 'pg-ubig' }, el('span', { class: 'bignum', text: String(done) }), el('span', { class: 'pg-unit', text: 'of ' + all + ' done' }), u.fresh ? el('span', { class: 'chip pg-new', text: '+' + u.fresh + ' new this morning' }) : null),
      meter(all ? done / all : 0, 'pg-umeter'),
      el('p', { text: line }),
      el('div', { class: 'pg-ugroup' }, el('div', { class: 'pg-ulab' }, el('b', { text: 'Questions to master' }), el('span', { class: 'small muted', text: u.qDone + ' of ' + qAll })), dots),
      el('div', { class: 'pg-ugroup' }, el('div', { class: 'pg-ulab' }, el('b', { text: 'Skill checks' }), el('span', { class: 'small muted', text: sDone + ' passed, ' + u.left.length + ' to go' })), chips),
      el('p', { class: 'small muted', text: 'Each morning the hub checks your work and lights up what you have mastered.' }));
  }
  function raceBlock(rc, today) {
    if (!rc.anyMath) return null;
    var top = Math.max(rc.target, rc.you, 1), at = function (v) { return (Math.max(0, Math.min(v, top)) / top * 100).toFixed(1) + '%'; };
    var gap = rc.runner - rc.you, close = gap <= rc.perDay, weekOver = !rc.mathToday && rc.lastMathDay && rc.lastMathDay < today;
    var showRunner = close && !weekOver && rc.mathToday, dayGoalAt = rc.you - rc.youToday + rc.perDay;   // today's target is fixed for the day
    var track = el('div', { class: 'pg-track', role: 'img', 'aria-label': 'This week: you ' + plural(rc.you, 'lesson question', 'lesson questions') + (showRunner ? ', pace runner ' + rc.runner : '') + ', ' + top + ' for the whole week' });
    track.append(el('span', { class: 'pg-fill', style: 'width:' + at(rc.you) }),
      el('span', { class: 'pg-end', style: 'left:100%' }, el('i', { text: String(top) })), el('span', { class: 'pg-end', style: 'left:0' }, el('i', { text: '0' })));
    if (showRunner) track.append(el('span', { class: 'pg-dot ghost', style: 'left:' + at(rc.runner) }, el('b', { text: 'Pace' })));       // the runner shows only when the race is close
    else if (rc.mathToday && rc.youToday < rc.perDay) track.append(el('span', { class: 'pg-dot ghost', style: 'left:' + at(dayGoalAt) }, el('b', { text: 'Today\'s target' })));
    track.append(el('span', { class: 'pg-dot you', style: 'left:' + at(rc.you) }, el('b', { text: 'You ' + rc.you })));
    var line, left = rc.perDay - rc.youToday;
    if (weekOver) line = 'This week you finished ' + plural(rc.you, 'lesson question', 'lesson questions') + '. A new race starts Monday!';
    else if (!rc.mathToday) line = 'Rest day. The race picks up on the next math day.';
    else if (gap < 0) line = 'You are ' + plural(-gap, 'lesson question', 'lesson questions') + ' ahead of the pace runner. Nice work!';
    else if (gap === 0) line = 'You and the pace runner are side by side. One more lesson question puts you ahead!';
    else if (close) line = 'Finish ' + plural(gap, 'lesson question', 'lesson questions') + ' today to catch the pace runner!';
    else if (left > 0) line = 'Today\'s target: ' + plural(rc.perDay, 'lesson question', 'lesson questions') + (rc.youToday ? '. You have done ' + rc.youToday + ', so ' + left + ' to go!' : '. Every one moves you up the track, and a new race starts every Monday.');
    else line = 'Today\'s target done! Every extra lesson question moves you up the track.';
    return el('div', { class: 'pg-race' },
      el('div', { class: 'pg-racehead' }, el('b', { text: 'This week\'s race' }), el('span', { class: 'small muted', text: 'The pace runner does about ' + rc.perDay + ' lesson questions each math day' })),
      track, el('p', { text: line }));
  }
  function missionCard(c, preview) {
    var st = c.streak, pt = c.points, kids = [];
    kids.push(el('div', { class: 'pg-head' }, el('h2', { text: 'Mission: Algebra 1' }), el('span', { class: 'small muted', text: 'Week of ' + H.fmt.date(c.weekStart) })));
    var leftMin = Math.max(0, Math.ceil(st.goalMin - st.todayMin)), need = Math.max(0, Math.ceil(st.needMin - st.todayMin));
    var doIt = 'Finish a set or do ' + (st.todayMin >= 1 && need > 0 ? plural(need, 'more minute', 'more minutes') : st.needMin + ' minutes of math');
    var streakSub = st.metToday ? (st.now > 1 ? 'Today counts! Keep it going on your next math day.' : 'Today counts! Your streak has started.')
      : (!st.mathToday ? 'Rest day. Math today still counts.' : doIt + ' today to ' + (st.now ? 'make it ' + (st.now + 1) : 'start one') + '.');
    kids.push(el('div', { class: 'pg-tiles' },
      el('div', { class: 'pg-tile' }, el('div', { class: 'pg-tnum' }, icon('flame', 'big'), el('span', { class: 'bignum', text: String(st.now) }), el('span', { class: 'pg-unit', text: 'day streak' })), el('p', { class: 'small', text: streakSub }), st.saver ? el('p', { class: 'small muted', text: st.saver === 'ready' ? 'Streak saver ready this week.' : 'Streak saver used this week.' }) : null, st.best > st.now ? el('p', { class: 'small muted', text: 'Best: ' + st.best + ' days' }) : null),
      el('div', { class: 'pg-tile' }, el('div', { class: 'pg-tnum' }, icon('star', 'big'), el('span', { class: 'bignum', text: String(pt.week) }), el('span', { class: 'pg-unit', text: 'points this week' })), meter(pt.week / pt.goal),
        el('p', { class: 'small', text: pt.week >= pt.goal ? 'Weekly goal reached! Every point now is extra.' : (pt.goal - pt.week) + ' to your goal of ' + pt.goal + '.' }),
        pt.today ? el('p', { class: 'small muted', text: '+' + pt.today + ' today' }) : null),
      st.mathToday ? el('div', { class: 'pg-tile' }, el('div', { class: 'pg-tnum' }, icon('bolt', 'big'), el('span', { class: 'bignum', text: String(Math.min(Math.floor(st.todayMin), 999)) }), el('span', { class: 'pg-unit', text: 'of ' + st.goalMin + ' math minutes today' })), meter(st.todayMin / st.goalMin),
        el('p', { class: 'small', text: leftMin > 0 ? plural(leftMin, 'minute', 'minutes') + ' to go.' : 'Full math time done today!' })) : null));
    kids.push(c.unlock ? unlockBlock(c.unlock) : raceBlock(c.race, c.today));
    var tro = Object.assign({}, c.trophies, { goalWeeks: pt.goalWeeks, bestStreak: st.best });
    var shelf = el('div', { class: 'pg-shelf' }), next = null;
    TROPHIES.forEach(function (t) {
      var v = tro[t.k] || 0;
      if (v >= (t.min || 1)) shelf.append(el('div', { class: 'pg-trophy' }, icon(t.icon), el('b', { text: t.k === 'bestStreak' ? v + ' days' : '×' + v }), el('span', { text: t.label })));
      else if (!next) next = t;
    });
    if (!shelf.childNodes.length) shelf.append(el('p', { class: 'small muted', text: 'Your trophies will show up here.' }));
    kids.push(el('div', { class: 'pg-shelfwrap' }, el('b', { text: 'Trophy shelf' }), shelf, next ? el('p', { class: 'small muted', text: 'Next trophy: ' + next.how + '.' }) : null));
    if (pt.best > pt.week) kids.push(el('p', { class: 'small muted', text: 'Your best week so far: ' + pt.best + ' points.' }));
    kids.push(el('details', { class: 'pg-how' }, el('summary', { text: 'How points and streaks work' }),
      el('p', { class: 'small', text: 'Streak: a day counts when you finish a set or a test, or do ' + STREAK_MIN + ' minutes of math. The facts round alone does not count. Sunday is a rest day, so it never breaks your streak, and math on Sunday still counts. Every week you get one streak saver: it covers one missed math day.' }),
      el('p', { class: 'small', text: PTS.first + ' points for a question right on the first try, when you take at least ' + PTS.minSec + ' seconds on it. ' + PTS.fixed + ' points for fixing it on your second try. Facts round: ' + PTS.fact + ' points a fact and ' + PTS.perfectFacts + ' extra when you get every fact right. Points you earn stay yours. The weekly count starts fresh every Monday.' })));
    return el('div', { class: 'card pg-mission' + (preview ? ' preview' : ''), id: preview ? 'pgMissionPreview' : 'pgMission' }, kids);
  }

  // ---------- the adults' card ----------
  var draft = { session: '', idea: '' }, saving = {}, showKid = false;
  function skillName(k) {
    var cfg = H.store.col('config').get('skills'), nm = cfg && cfg.map && cfg.map[k] ? (cfg.map[k].name || cfg.map[k]) : null;
    if (!nm) H.store.col('lessons').forEach(function (m) { if (!nm && m && m.skills && m.skills[k]) nm = m.skills[k]; });
    return typeof nm === 'string' ? nm : String(k);
  }
  // Going well: met the goal, or within 10% of it and better than the week before. Everything else is below the goal.
  function readWeeks(P, need) {
    var w = (P.weeks || []).slice(-2), a = w[w.length - 1] || {}, b = w.length > 1 ? w[0] : null, good = [], hold = [];
    function judge(name, v, prev, goal, lower, fmt, step) {
      if (v == null) return;
      var met = lower ? v <= goal : v >= goal, better = prev != null && (lower ? prev - v >= step : v - prev >= step), worse = prev != null && (lower ? v - prev >= step : prev - v >= step);
      var close = lower ? v <= goal * 1.1 : v >= goal * 0.9;
      var txt = name + ': ' + fmt(v) + ' (goal ' + (lower ? fmt(goal) + ' or less' : fmt(goal)) + ')' + (better || worse ? ', ' + (better ? 'better than' : 'down from') + ' ' + fmt(prev) + ' the week before' : '') + '.';
      (met || (better && close) ? good : hold).push(txt);
    }
    var G = P.goal || {};
    judge('Right on the first try', a.lessonFirstTry, b && b.lessonFirstTry, G.firstTry || 0.8, false, pct, 0.1);
    judge('Lessons a week', a.lessons, b && b.lessons, need, false, n1, 0.25);
    judge('Warm-up share of math time', a.catchupShare, b && b.catchupShare, G.catchupShare || 0.2, true, pct, 0.1);
    judge('Math days', a.mathDays, b && b.mathDays, 6, false, String, 1);
    judge('Solved alone (no hint, no helper)', a.independence, b && b.independence, 0.7, false, pct, 0.1);
    return { good: good, hold: hold };
  }
  function paceSection(P) {
    var on = P.status === 'on the goal', pace = P.pace || {}, G = P.goal || {}, need = pace.requiredRate || G.lessonsPerWeek || RATE, now = pace.rolling4;
    var top = Math.max(need, now || 0) * 1.05, nW = pace.rollingWeeks || Math.min(4, (P.weeks || []).length) || 4;
    return [
      el('div', { class: 'pg-head' }, el('h2', { text: 'How we\'re doing' }), el('span', { class: 'chip ' + (on ? 'above' : 'pg-warn'), text: on ? 'On the goal' : 'Behind the goal' })),
      el('p', { class: 'pg-goalline small muted', text: 'Goal: Algebra 1 finished by June 2029 (lesson ' + (G.lastLesson || 356) + ').' + (P.throughWeek ? ' Numbers through the week of ' + H.fmt.date(P.throughWeek) + '.' : '') }),
      el('p', { class: 'pg-status', text: P.statusLine || '' }),
      el('div', { class: 'pg-pace', role: 'img', 'aria-label': 'Lessons a week: needed ' + n1(need) + ', now ' + n1(now) },
        el('div', { class: 'pg-prow' }, el('span', { text: 'Needed' }), el('div', { class: 'pg-pbar need' }, el('i', { style: 'width:' + (need / top * 100).toFixed(1) + '%' })), el('b', { text: n1(need) + ' a week' })),
        el('div', { class: 'pg-prow' }, el('span', { text: 'Now' }), el('div', { class: 'pg-pbar now' + (now >= need ? ' met' : '') }, el('i', { style: 'width:' + ((now || 0) / top * 100).toFixed(1) + '%' })), el('b', { text: now == null ? 'no data' : n1(now) + ' a week' })),
        el('p', { class: 'small muted', text: 'Lessons a week, the average of the last ' + (nW === 1 ? 'week' : nW + ' weeks') + ', weeks without math included.' + (pace.projected ? ' At this pace: ' + monthYear(pace.projected) + '. Goal: June 2029.' : '') }))
    ];
  }
  function chartsSection(P) {
    var wk = (P.weeks || []).slice(-4); if (!wk.length) return null;
    var pace = P.pace || {}, G = P.goal || {}, need = pace.requiredRate || G.lessonsPerWeek || RATE, lab = function (w) { return H.fmt.date(w.start); };
    var rw = readWeeks(P, need);
    return [
      el('h3', { text: 'The last ' + (wk.length === 1 ? 'week' : wk.length + ' weeks') }),
      el('div', { class: 'pg-charts' },
        barChart({ title: 'Lessons a week', sub: 'Lesson questions done, counted in lessons. Needed: ' + n1(need), rows: wk.map(function (w) { return { label: lab(w), v: w.lessons }; }), goal: need, fmt: n1 }),
        barChart({ title: 'Right on the first try', rows: wk.map(function (w) { return { label: lab(w), v: w.lessonFirstTry }; }), goal: G.firstTry || 0.8, fmt: pct, min: 1 }),
        barChart({ title: 'Warm-up share of math time', rows: wk.map(function (w) { return { label: lab(w), v: w.catchupShare }; }), goal: G.catchupShare || 0.2, fmt: pct, lower: true })),
      el('p', { class: 'small muted pg-legend' }, el('i', { class: 'pg-key met' }), document.createTextNode(' met the goal '), el('i', { class: 'pg-key not' }), document.createTextNode(' not yet '), el('i', { class: 'pg-key line' }), document.createTextNode(' goal')),
      el('div', { class: 'pg-two' },
        el('div', { class: 'note good' }, el('h3', { text: 'Going well' }), rw.good.length ? el('ul', {}, rw.good.map(function (t) { return el('li', { text: t }); })) : el('p', { class: 'small muted', text: 'Nothing here last week.' })),
        el('div', { class: 'note warn' }, el('h3', { text: 'Below the goal' }), rw.hold.length ? el('ul', {}, rw.hold.map(function (t) { return el('li', { text: t }); })) : el('p', { class: 'small muted', text: 'Nothing here last week.' })))
    ];
  }
  function focusSection(today) {
    var any = H.store.col('state').get('weekly-focus'), F = focusRow(today);
    var T = (any && any.tutor) || {}, focus = Array.isArray(T.focusSkills) ? T.focusSkills.filter(function (k) { return k != null && k !== ''; }).map(skillName) : [], tasks = Array.isArray(T.sessionTasks) ? T.sessionTasks.filter(function (k) { return k != null && k !== ''; }).map(String) : [];
    if (!focus.length && !tasks.length) return null;
    var wkSet = any.forWeek || any.week || '';
    var box = el('div', { class: 'pg-focus' }, el('h3', { text: F ? 'This week, together' : (wkSet ? 'Last set for the week of ' + H.fmt.date(wkSet) : 'The last focus set') }));
    if (!F) box.append(el('p', { class: 'small muted', text: 'Monday\'s weekly review sets the next focus.' }));
    if (focus.length) box.append(el('p', {}, 'Skills to work on: ' + focus.join(', ') + '.'));
    if (tasks.length) box.append(el('ol', { class: 'pg-tasks' }, tasks.map(function (t) { return el('li', { text: t }); })));
    return box;
  }
  function todaySection(c) {
    var tw = c.todayWin, bits = [];
    if (c.streak.todayMin >= 1) bits.push(Math.floor(c.streak.todayMin) + ' of ' + c.streak.goalMin + ' math minutes');
    if (tw.first) bits.push(tw.first + ' right on the first try');
    if (tw.run >= 3) bits.push('best run ' + tw.run + ' in a row');
    tw.sets.forEach(function (s) { bits.push('finished ' + s); });
    return el('div', { class: 'pg-today' }, el('h3', { text: 'Today so far' }), el('p', { text: bits.length ? bits.join(' · ') + '.' : 'No math yet today.' }));
  }
  function notesSection() {
    var me = role();
    function noteBox(key, label, ph, kind) {
      var ta = el('textarea', { id: 'pg-' + key, rows: '2', placeholder: ph }); ta.value = draft[key];
      ta.addEventListener('input', function () { draft[key] = ta.value; });
      var btn = el('button', { class: 'btn ghost', type: 'button', id: 'pgSave-' + key, text: saving[key] ? 'Saving' : 'Save', disabled: !!saving[key], onclick: function () {
        var t = String(ta.value || '').trim(); if (!t) { H.toast('Write it first.'); return; }
        if (saving[key]) return;
        var m = window.HUB_ME || {}; saving[key] = true; btn.disabled = true; btn.textContent = 'Saving';
        H.store.add('notes', { lessonId: null, qid: null, kind: kind, text: t, by: m.name || (me === 'tutor' ? 'Tutor' : 'Parent'), role: m.role || me || 'parent', at: new Date().toISOString() })
          .then(function () { saving[key] = false; draft[key] = ''; H.toast('Saved. The next morning\'s lesson build and the weekly review both read it.'); H.refresh(); },
            function () { saving[key] = false; H.refresh(); });
      } });
      return el('div', { class: 'pg-note' }, el('label', { for: 'pg-' + key }, el('b', { text: label })), ta, el('div', { class: 'row' }, btn));
    }
    var recent = []; H.store.col('notes').forEach(function (v) { if (v && !v.lessonId && v.text) recent.push(v); });
    recent.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return el('div', { class: 'pg-notes' }, el('h3', { text: 'Your notes shape what he gets the next morning' }),
      noteBox('session', 'After a session (your 1-minute log)', 'What we worked on, where he got stuck, what to try next.', 'session'),
      noteBox('idea', 'An idea for the plan', 'Anything you think should change: pace, a skill, how a question is asked.', 'idea'),
      recent.length ? el('div', { class: 'pg-recent' }, recent.slice(0, 3).map(function (v) { return el('div', { class: 'anote' }, el('div', { class: 'small muted', text: (v.by || '') + (v.role ? ' (' + v.role + ')' : '') + ', ' + H.fmt.date(dayOf(v.at)) }), el('p', { text: v.text })); })) : null);
  }
  function footSection() {
    var me = role(), name = studentName(), kc = H.store.col('state').get('kidcard') || {}, foot = el('div', { class: 'row pg-foot' }), any = H.store.col('state').get('weekly-focus') || {};
    foot.append(el('button', { class: 'btn quiet', type: 'button', id: 'pgShowKid', 'aria-expanded': showKid ? 'true' : 'false', text: (showKid ? 'Hide ' : 'See ') + name + '\'s card', onclick: function () { showKid = !showKid; H.refresh(); } }));
    if (me === 'parent') foot.append(el('button', { class: 'btn quiet', type: 'button', id: 'pgKidToggle', text: kc.hidden ? 'Show his card to him' : 'Hide his card from him', onclick: function () {
      H.store.put('state/kidcard', { hidden: !kc.hidden, by: (window.HUB_ME || {}).name || 'Parent', at: new Date().toISOString() }).then(function () { H.toast(kc.hidden ? 'He sees his card again.' : 'Done. He no longer sees his card or pop-ups.'); });
    } }));
    if (me === 'parent' && any.doc) foot.append(el('a', { class: 'linkbtn', href: any.doc, target: '_blank', rel: 'noopener', text: 'Full weekly report' }));
    return [foot, kc.hidden ? el('p', { class: 'small muted', text: 'He does not see his mission card or pop-ups right now.' }) : null];
  }
  function adultCards(c) {
    var X = H.nx || {}, P = H.store.col('state').get('progress'), out = [];
    function push(fn) { var x = safe(fn); if (x) out.push(x); }
    push(function () { return X.rightNow ? X.rightNow('today') : null; });
    push(function () { return H.pace ? H.pace.card('today') : null; });   // his math pace, a fair measure (33-pace.js)
    push(function () { return X.listCard ? X.listCard() : null; });
    push(function () { return X.needsCard ? X.needsCard() : null; });
    push(function () { return X.notesCard ? X.notesCard('today') : null; });
    push(function () { return X.masteryCard ? X.masteryCard() : null; });
    push(function () { return H.alerts ? H.alerts.card() : null; });       // study alerts on this phone, parent only (34-alerts.js)
    push(function () { var box = focusSection(c.today); if (!box) return null; var h = box.querySelector('h3'); if (h) h.remove();
      return el('div', { class: 'card', id: 'pgFocus' }, el('h2', { text: 'This week\'s plan' }), box); });
    push(function () {
      var card = el('div', { class: 'card pg-adult', id: 'pgAdult' }, el('h2', { text: 'Weekly numbers' }));
      function add(x) { if (x == null) return; (Array.isArray(x) ? x : [x]).forEach(function (n) { if (n) card.append(n); }); }
      if (P) { add(safe(function () { return paceSection(P); })); add(safe(function () { return chartsSection(P); })); }
      else add(el('p', { class: 'small muted', text: 'The weekly numbers will show here after the first weekly run.' }));
      return card;
    });
    push(function () { var card = el('div', { class: 'card', id: 'pgKid' }, el('h2', { text: 'See his card' })); (footSection() || []).forEach(function (n) { if (n) card.append(n); }); return card; });
    return out;
  }
  function adultCard(c) {
    var P = H.store.col('state').get('progress'), card = el('div', { class: 'card pg-adult', id: 'pgAdult' });
    function add(x) { if (x == null) return; (Array.isArray(x) ? x : [x]).forEach(function (n) { if (n) card.append(n); }); }
    if (P) { add(safe(function () { return paceSection(P); })); add(safe(function () { return chartsSection(P); })); }
    else add([el('h2', { text: 'How we\'re doing' }), el('p', { class: 'small muted', text: 'The weekly numbers will show here after the first weekly run.' })]);
    add(safe(function () { return focusSection(c.today); }));
    add(safe(function () { return todaySection(c); }));
    add(safe(notesSection));
    add(safe(footSection));
    return card;
  }

  // ---------- on Today ----------
  (H.todayCards = H.todayCards || []).push(function (kids, ctx) {
    var at = 0;
    while (at < kids.length && kids[at].classList && kids[at].classList.contains('banner')) at++;
    if (isAdult()) {
      var c = counted(compute(ctx.today)), cards = adultCards(c);
      if (showKid) cards.push(el('p', { class: 'foldgroup-label', text: 'What ' + studentName() + ' sees on his Today page (his own device also keeps every point he has earned)' }), missionCard(c, true), H.pace ? safe(function () { return H.pace.race(true); }) : null);
      kids.splice.apply(kids, [at, 0].concat(cards.filter(Boolean)));
      return;
    }
    if (!isKid() || cardHidden()) return;
    var hero = kids.findIndex(function (k) { return k.id === 'upNext'; });
    var mine = [missionCard(forKid(ctx.today), false)], race = H.pace ? safe(function () { return H.pace.race(false); }) : null;   // a race finished today goes on top, yesterday's under his mission
    if (race) { if (race.getAttribute('data-day') === 'today') mine.unshift(race); else mine.push(race); }
    kids.splice.apply(kids, [hero >= 0 ? hero + 1 : at, 0].concat(mine));
  });

  // ---------- winning moments (his device, while he answers) ----------
  var seen = null, parts = {}, sets = {}, queue = [], showing = false;
  function once(key) {                             // each milestone celebrates once on this device, even after a reload or a resync
    var a = H.ls.get('pg.cheered') || [];
    if (a.indexOf(key) >= 0) return false;
    a.push(key); if (a.length > 400) a = a.slice(-400);
    H.ls.set('pg.cheered', a); return true;
  }
  function nextToast() {
    while (queue.length && (H.views.current !== 'lesson' || H.openSet !== queue[0].set || cardHidden())) queue.shift();   // he left that set: its toasts are not shown
    var m = queue.shift(); if (!m) { showing = false; return; }
    showing = true; H.toast(m.text);
    var t = H.$('#hubToast'); if (t) t.classList.add('win');
    setTimeout(nextToast, 2900);
  }
  function cheer(list) { queue = queue.concat(list).slice(0, 5); if (!showing) nextToast(); }
  function snap() {
    var s = new Set(), p = {}, d = {};
    H.store.col('attempts').forEach(function (A, id) {
      if (!A || !A.q || kindOf(id, A, H.store.col('lessons').get(id)) === 'test') return;
      Object.keys(A.q).forEach(function (q) { if (A.q[q] && A.q[q].done) s.add(id + '|' + q); });
      p[id] = ((A.summary && A.summary.byPart) || []).map(function (b) { return b[1]; });
      d[id] = !!(A.summary && A.summary.total > 0 && A.summary.done === A.summary.total);
    });
    return { s: s, p: p, d: d };
  }
  function onAttempts() {
    if (!seen || !isKid()) return;
    var now = snap(), fresh = [], ids = {}, msgs = [];
    now.s.forEach(function (k) { if (!seen.has(k)) { fresh.push(k); seen.add(k); ids[k.split('|')[0]] = true; } });   // once seen done, always seen
    var ls = H.lastSave || {};                   // set by the lesson player each time it saves on this device
    var live = fresh.length > 0 && Date.now() - (ls.t || 0) < 1500 && fresh.every(function (k) { return k.split('|')[0] === ls.id && (ls.q || []).indexOf(k.split('|')[1]) >= 0; }) && H.views.current === 'lesson' && !cardHidden();
    Object.keys(now.p).forEach(function (id) {
      var was = parts[id] || [], is = now.p[id], wasDone = !!sets[id], A = H.store.col('attempts').get(id) || {}, s = A.summary || {}, k = kindOf(id, A, H.store.col('lessons').get(id));
      if (live && ids[id]) {
        if (now.d[id] && !wasDone && once('set:' + id)) {
          if (k === 'facts') msgs.push([4, s.first === s.total ? 'Perfect facts round! +' + PTS.perfectFacts + ' extra points.' : 'Facts round done!']);
          else if (k === 'catchup') msgs.push([4, 'Warm-up finished! Nice work.']);
          else if (k === 'lesson') msgs.push([4, (A.n ? 'Lesson ' + A.n : 'The lesson') + ' is finished! A new trophy is on your shelf.']);
          else msgs.push([3, 'Set finished!']);
        } else if (k === 'lesson' && is.length > 1) is.forEach(function (n, i) {
          var b = (s.byPart || [])[i] || [0, 0, 0];
          if (b[2] && n === b[2] && (was[i] || 0) < b[2] && once('part:' + id + ':' + i)) msgs.push([2, b[0] === b[2] ? 'Part ' + String.fromCharCode(65 + i) + ' finished, every question right on the first try!' : 'Part ' + String.fromCharCode(65 + i) + ' finished!' + (b[0] ? ' ' + b[0] + ' right on the first try.' : '')]);
        });
      }
      parts[id] = is.map(function (v, i) { return Math.max(v, was[i] || 0); });
      sets[id] = wasDone || now.d[id];
    });
    if (!live) return;
    Object.keys(ids).forEach(function (id) {       // a facts section inside a warm-up
      var fq = factQ[id], A = H.store.col('attempts').get(id) || {}, keys = fq ? Object.keys(fq) : [];
      if (!keys.length || !A.q || !keys.every(function (q) { return A.q[q] && A.q[q].done; })) return;
      if (fresh.some(function (k) { return fq[k.split('|')[1]]; }) && once('facts:' + id)) msgs.push([4, keys.every(function (q) { return A.q[q].first; }) ? 'Perfect facts round! +' + PTS.perfectFacts + ' extra points.' : 'Facts round done!']);
    });
    fresh.forEach(function (key) {
      var id = key.split('|')[0], qid = key.split('|')[1], A = H.store.col('attempts').get(id) || {}, Q = A.q && A.q[qid];
      var kk = kindOf(id, A, H.store.col('lessons').get(id));
      if (!Q || !Q.first || kk === 'facts' || (factQ[id] && factQ[id][qid]) || (kk === 'catchup' && setDay(id, A) >= FACTS_FROM && !factQ[id])) return;   // facts and not-yet-known warm-ups make no runs
      var qs = Object.keys(A.q).filter(function (x) { return A.q[x] && A.q[x].done && A.q[x].at && !(factQ[id] && factQ[id][x]); }).map(function (x) { return A.q[x]; })
        .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
      var run = 0; qs.forEach(function (x) { run = x.first ? run + 1 : 0; });
      if (qs[qs.length - 1] === Q && run >= 5 && run % 5 === 0 && once('run:' + id + ':' + qid)) msgs.push([1, run + ' in a row, right on the first try!']);
    });
    var c = forKid();
    if (c.points.week >= c.points.goal && once('goal:' + c.weekStart)) msgs.push([3, 'You reached ' + c.points.goal + ' points this week!']);
    if (c.streak.metToday && once('streak:' + c.today)) msgs.push([2, c.streak.now > 1 ? 'Today counts! Your streak is ' + c.streak.now + ' days.' : 'Today counts for your streak!']);
    if (!msgs.length) return;
    msgs.sort(function (a, b) { return b[0] - a[0]; });
    cheer(msgs.map(function (m) { return { text: m[1], set: ls.id }; }));
  }
  H.store.ready.then(function () { var s0 = snap(); seen = s0.s; parts = s0.p; sets = s0.d; });
  H.store.on('attempts', onAttempts);

  // ---------- look ----------
  var css = [
    '.pg-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px 12px;flex-wrap:wrap}',
    '.pg-ic{width:20px;height:20px;flex:none}.pg-ic.big{width:30px;height:30px;color:var(--c-today)}',
    '.pg-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}',
    '.pg-tile{display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:14px;background:color-mix(in srgb,var(--c-today-soft) 55%,var(--card));min-width:0}',
    '.pg-tnum{display:flex;align-items:center;flex-wrap:wrap;gap:2px 8px}.pg-tnum .bignum{line-height:1}.pg-unit{font-weight:700;color:var(--ink-2);line-height:1.25}',
    '@media (max-width:600px){.pg-tiles{gap:8px}.pg-tile{padding:10px 12px;gap:4px}.pg-tile .bignum{font-size:1.6rem}.pg-ic.big{width:24px;height:24px}}',
    '.pg-race{display:flex;flex-direction:column;gap:8px}.pg-racehead{display:flex;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;align-items:baseline}',
    '.pg-track{position:relative;height:64px;margin:6px 24px 22px;border-bottom:10px solid var(--shade);border-radius:0 0 6px 6px}',
    '.pg-fill{position:absolute;left:0;bottom:-10px;height:10px;border-radius:6px;background:linear-gradient(90deg,var(--c-today),var(--c-today-hi))}',
    '.pg-end{position:absolute;bottom:-30px;transform:translateX(-50%);font-size:.75rem;color:var(--muted)}.pg-end i{font-style:normal}',
    '.pg-dot{position:absolute;bottom:4px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:2px}',
    '.pg-dot b{font-size:.75rem;padding:2px 8px;border-radius:999px;white-space:nowrap}',
    '.pg-dot::after{content:"";width:14px;height:14px;border-radius:50%}',
    '.pg-dot.you b{background:var(--c-today);color:#fff}.pg-dot.you::after{background:var(--c-today)}.pg-dot.you{z-index:2}',
    '.pg-dot.ghost{bottom:30px}.pg-dot.ghost b{background:var(--card);color:var(--ink-2);border:1.5px dashed var(--muted)}.pg-dot.ghost::after{background:transparent;border:2px dashed var(--muted);width:10px;height:10px}',
    '.pg-ubig{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px}.pg-ubig .bignum{line-height:1}',
    '.pg-ugroup{display:flex;flex-direction:column;gap:6px;margin-top:4px}.pg-ulab{display:flex;align-items:baseline;justify-content:space-between;gap:6px 12px;flex-wrap:wrap}',
    '.pg-lights{display:flex;flex-wrap:wrap;gap:8px}',
    '.pg-light{width:26px;height:26px;border-radius:50%;border:2px dashed var(--muted);display:flex;align-items:center;justify-content:center;box-sizing:border-box}',
    '.pg-light.on{border:0;background:var(--c-today);color:#fff}.pg-light .pg-ic{width:16px;height:16px}',
    '.pg-skills{display:flex;flex-wrap:wrap;gap:8px}',
    '.pg-skill{display:flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;border:1.5px dashed var(--muted);color:var(--ink-2);font-size:.88rem}',
    '.pg-skill.on{border:1.5px solid transparent;background:var(--c-today-soft);color:var(--ink);padding-left:8px}.pg-skill.on .pg-ic{color:var(--c-today);width:16px;height:16px}',
    '.pg-skill.on.again{border:1.5px dashed var(--c-today)}',
    '.chip.pg-new{background:var(--c-today);color:#fff}',
    '.pg-shelfwrap{display:flex;flex-direction:column;gap:8px}.pg-shelf{display:flex;flex-wrap:wrap;gap:8px}',
    '.pg-trophy{display:flex;align-items:center;gap:6px;padding:6px 12px 6px 8px;border-radius:999px;background:var(--c-today-soft);color:var(--ink);font-size:.9rem}',
    '.pg-trophy .pg-ic{color:var(--c-today)}.pg-trophy b{font-variant-numeric:tabular-nums}',
    '.pg-how summary{cursor:pointer;color:var(--ink-2);font-weight:700;font-size:.9rem}.pg-how{box-shadow:none;border:0;padding:0}',
    '.pg-mission.preview{border:2px dashed var(--rule)}',
    '.chip.pg-warn{background:var(--warn-soft);color:var(--warn)}',
    '.pg-status{font-family:var(--f-read);font-size:1.08rem;line-height:1.45}',
    '.pg-pace{display:flex;flex-direction:column;gap:6px}.pg-prow{display:grid;grid-template-columns:64px 1fr auto;gap:10px;align-items:center}',
    '.pg-pbar{height:16px;border-radius:99px;background:var(--shade);overflow:hidden}.pg-pbar i{display:block;height:100%;border-radius:99px}',
    '.pg-pbar.need i{background:var(--c-math)}.pg-pbar.now i{background:var(--warn)}.pg-pbar.now.met i{background:var(--good)}',
    '.pg-charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}',
    '.pg-fig{margin:0;display:flex;flex-direction:column;gap:2px;min-width:0}.pg-fig figcaption{display:flex;flex-direction:column}',
    '.pg-chart{width:100%;height:auto;display:block;overflow:visible}',
    '.pg-chart .pg-axis{stroke:var(--rule);stroke-width:1.5}.pg-chart .pg-goal{stroke:var(--ink-2);stroke-width:1.5;stroke-dasharray:5 4}',
    '.pg-chart .pg-bar.met{fill:var(--good)}.pg-chart .pg-bar.not{fill:var(--warn)}',
    '.pg-chart text{font-family:var(--f-ui);fill:var(--ink)}.pg-chart .pg-val{font-size:14px;font-weight:700}.pg-chart .pg-val.in{fill:#fff}.pg-chart .pg-val.muted,.pg-chart .pg-lab{fill:var(--muted);font-size:13px;font-weight:400}',
    '.pg-legend{display:flex;align-items:center;flex-wrap:wrap;gap:4px}.pg-key{display:inline-block;width:12px;height:12px;border-radius:3px;margin-left:6px}',
    '.pg-key.met{background:var(--good)}.pg-key.not{background:var(--warn)}.pg-key.line{height:0;border-top:2px dashed var(--ink-2);border-radius:0;width:16px}',
    '.pg-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.pg-two ul,.pg-tasks{margin:4px 0 0;padding-left:20px}.pg-two li,.pg-tasks li{margin:3px 0}',
    '.pg-focus,.pg-today,.pg-notes{display:flex;flex-direction:column;gap:6px}',
    '.pg-note{display:flex;flex-direction:column;gap:6px}.pg-note textarea{width:100%}',
    '.pg-recent{display:flex;flex-direction:column;gap:8px;margin-top:4px}',
    '.pg-foot{border-top:1px solid var(--rule);padding-top:12px}',
    '.toast.win{background:linear-gradient(135deg,var(--c-today),var(--c-today-hi));color:#fff;font-size:1rem;padding:12px 20px;animation:pgpop .35s ease-out}',
    '.toast.win::before{content:"\\2605  "}',
    '@keyframes pgpop{0%{transform:translateX(-50%) scale(.8);opacity:0}100%{transform:translateX(-50%) scale(1);opacity:1}}',
    '@media (prefers-reduced-motion:reduce){.toast.win{animation:none}}'
  ].join('\n');
  document.head.appendChild(el('style', { id: 'pgStyle', text: css }));

  H.progress = { compute: function (d) { return counted(compute(d)); }, forKid: forKid, missionCard: missionCard, adultCard: adultCard, readWeeks: readWeeks, PTS: PTS };
})();
