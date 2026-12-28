
/* Helper walkthroughs (27 Dec 2026, after his father asked why he understands his tutor better than the helper).
   His saved chats showed why: the helper gave him 3 to 5 steps in one go, asked nothing back, and explained the same
   idea five times in a week. A walkthrough is the opposite: one small question at a time on a problem LIKE his, with a
   picture, his tap or number checked by this file (never by the model), then one new question he does alone.
   Nothing here can show the answer to his own question or do a step of it: every problem uses other numbers, and pick()
   skips a problem whose numbers, answers or steps appear in his question or its key (review 44: a cancelling step can
   pair a top with a bottom of his even when the fractions differ). A part he picks from choices or writes a reason for
   gets no walkthrough: its picture could settle the choice.
   Pure functions, no page access. Browser: HubWalks. Node: module.exports.
     HubWalks.pick(item, past, now)  -> a walkthrough for this question, or null (then the helper talks instead)
       item: the lesson item {skill, q, parts}; past: which problems of this kind he has had (their `at`), newest first, so
       that a new one comes before an old one, and the oldest before a fresh memory; now: the label of
       the part he is on (a part about what is left, or about comparing, needs another idea, so the helper talks)
     walkthrough: { id, title, problem, recall, steps, proof, back }     back: the line that sends him to his question
     step: { say, ask, type: 'tap' | 'num', options, correct, value, svg, again, done, short, shortSay, shortSvg }
       short: the question in the quick version (he met the kind before); it must make sense with shortSay and shortSvg alone */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HubWalks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var M = '\u2212', X = '\u00d7', DEG = '\u00b0';
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a; }
  function fr(n, d) { return d === 1 ? String(n) : n + '/' + d; }
  function low(n, d) { var g = gcd(n, d) || 1; return [n / g, d / g]; }
  function mixed(n, d) { var l = low(n, d); n = l[0]; d = l[1]; var w = Math.floor(n / d), r = n - w * d; return r ? (w ? w + ' ' : '') + r + '/' + d : String(w); }
  function int(n) { return n < 0 ? M + Math.abs(n) : String(n); }
  function neg(n) { return n < 0 ? '(' + int(n) + ')' : String(n); }
  function two(a, b) { return ':' + Math.min(a, b) + ',' + Math.max(a, b); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  var ONE = { 2: 'half', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth' };
  function name(d, n) { return n === 1 ? ONE[d] : d === 2 ? 'halves' : ONE[d] + 's'; }

  // ---------- pictures: plain SVG in the page's own colours, so they follow light and dark ----------
  function svg(w, h, body, alt) { return '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + alt + '" class="wk-svg" style="max-width:' + w + 'px">' + body + '</svg>'; }
  function rect(x, y, w, h, fill, extra) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '" stroke="var(--ink-2)" stroke-width="1.5"' + (extra || '') + '/>'; }
  function txt(x, y, s, o) { o = o || {}; return '<text x="' + x + '" y="' + y + '" text-anchor="' + (o.a || 'middle') + '" font-size="' + (o.s || 16) + '" font-weight="' + (o.w || 700) + '" fill="' + (o.f || 'var(--ink)') + '">' + s + '</text>'; }
  var ON = 'var(--hl)', OFF = 'var(--card)', BLUE = 'var(--action-soft)';
  // whole bars cut into d pieces, then the extra pieces
  function bars(w, n, d) {
    var W = 150, H = 34, gap = 12, total = w + (n ? 1 : 0), per = 2, out = '', i, k;
    for (i = 0; i < total; i++) {
      var x = 4 + (i % per) * (W + gap), y = 4 + Math.floor(i / per) * (H + gap), on = i < w ? d : n;
      for (k = 0; k < d; k++) out += rect((x + k * W / d).toFixed(2), y, (W / d).toFixed(2), H, k < on ? ON : OFF);
    }
    var rows = Math.ceil(total / per);
    return svg(4 + per * W + gap + 4, rows * (H + gap), out, (w ? w + ' whole bar' + (w > 1 ? 's' : '') + (n ? ' and ' : '') : '') + (n ? n + ' of ' + d + ' pieces of another bar' : '') + ', every bar cut into ' + d + ' equal pieces');
  }
  // a rectangle w1 n1/d1 long and w2 n2/d2 wide, cut where the whole numbers end
  function fourParts(a, b, showAll) {
    var S = 68, L = a.w * S, l = a.n / a.d * S, T = b.w * S, t = b.n / b.d * S, x0 = 56, y0 = 30, o = '';     // true to size
    o += rect(x0, y0, L, T, ON) + rect(x0 + L, y0 + T, l, t, ON) + rect(x0 + L, y0, l, T, showAll ? BLUE : OFF) + rect(x0, y0 + T, L, t, showAll ? BLUE : OFF);
    o += txt(x0 + L / 2, 20, a.w) + txt(x0 + L + l / 2, 20, a.n + '/' + a.d, { s: 14 }) + txt(30, y0 + T / 2 + 5, b.w) + txt(30, y0 + T + t / 2 + 5, b.n + '/' + b.d, { s: 14 });
    o += txt(x0 + L / 2, y0 + T / 2 + 5, a.w + ' ' + X + ' ' + b.w, { s: 14, f: 'var(--hl-ink)' });
    if (!showAll) { var q1 = Math.min(18, l * 1.1), q2 = Math.min(18, t * 0.95); o += txt(x0 + L + l / 2, y0 + T / 2 + q1 * 0.36, '?', { s: q1.toFixed(1) }) + txt(x0 + L / 2, y0 + T + t / 2 + q2 * 0.36, '?', { s: q2.toFixed(1) }); }
    return svg(Math.ceil(x0 + L + l + 18), Math.ceil(y0 + T + t + 8), o, 'A rectangle cut into four pieces. Two pieces are coloured, two are not.');
  }
  // two fractions being multiplied; cut = numbers already divided, as {top: [..], bottom: [..]} with null for not yet
  function product(t, b, nt, nb, mark) {
    var o = '', xs = [60, 170], i;
    function one(x, y, v, nv, k) {
      var hot = mark && mark.indexOf(k) >= 0, s = '';
      if (hot) s += '<circle cx="' + x + '" cy="' + (y - 7) + '" r="19" fill="' + ON + '"/>';
      s += txt(x, y, v, { s: 24, f: hot ? 'var(--hl-ink)' : nv != null ? 'var(--ink-2)' : 'var(--ink)' });
      if (nv != null) s += '<line x1="' + (x - 15) + '" y1="' + (y + 3) + '" x2="' + (x + 15) + '" y2="' + (y - 20) + '" stroke="var(--bad)" stroke-width="2.5"/>' + txt(x + 28, y - 8, nv, { s: 17, f: 'var(--good)' });
      return s;
    }
    for (i = 0; i < 2; i++) o += one(xs[i], 40, t[i], nt && nt[i], 't' + i) + '<line x1="' + (xs[i] - 24) + '" y1="54" x2="' + (xs[i] + 24) + '" y2="54" stroke="var(--ink)" stroke-width="2.5"/>' + one(xs[i], 86, b[i], nb && nb[i], 'b' + i);
    o += txt(115, 62, X, { s: 22 });
    return svg(230, 104, o, t[0] + ' over ' + b[0] + ' times ' + t[1] + ' over ' + b[1]);
  }
  // one whole cut into dc columns and (when dr is given) dr rows
  function grid(nc, dc, nr, dr) {
    var W = 240, H = 132, o = '', c, r, rows = dr || 1;
    for (r = 0; r < rows; r++) for (c = 0; c < dc; c++) {
      var inC = c < nc, inR = dr ? r < nr : false;
      o += rect((4 + c * W / dc).toFixed(2), (4 + r * H / rows).toFixed(2), (W / dc).toFixed(2), (H / rows).toFixed(2), inC && inR ? ON : inC ? BLUE : OFF);
    }
    return svg(W + 8, H + 8, o, dr ? 'One whole cut into ' + dc + ' columns and ' + dr + ' rows; ' + nc * nr + ' boxes are yellow' : 'One whole cut into ' + dc + ' equal columns; ' + nc + ' are blue');
  }
  function line(lo, hi, from, to) {
    var W = 330, st = (W - 30) / (hi - lo), o = '<line x1="8" y1="58" x2="' + (W - 8) + '" y2="58" stroke="var(--ink)" stroke-width="2"/>', v;
    function px(n) { return 15 + (n - lo) * st; }
    for (v = lo; v <= hi; v++) o += '<line x1="' + px(v) + '" y1="52" x2="' + px(v) + '" y2="64" stroke="var(--ink)" stroke-width="1.5"/>' + (hi - lo <= 13 || v % 2 === 0 ? txt(px(v), 82, int(v), { s: 13, w: v === from ? 800 : 500 }) : '');
    o += '<circle cx="' + px(from) + '" cy="58" r="7" fill="var(--action)"/>';
    if (to != null) { var d = to > from ? 1 : -1; o += '<path d="M' + px(from) + ' 44 Q' + (px(from) + px(to)) / 2 + ' 8 ' + (px(to) - 3 * d) + ' 42" fill="none" stroke="var(--action)" stroke-width="2.5"/><path d="M' + px(to) + ' 48 l' + (-10 * d) + ' -5 l' + (6 * d) + ' -7 z" fill="var(--action)"/>'; }
    return svg(W, 92, o, 'A number line from ' + int(lo) + ' to ' + int(hi) + ', starting at ' + int(from) + (to != null ? ', with an arrow to the ' + (to > from ? 'right' : 'left') : ''));
  }
  // two parallel lines and a slanted line; kind 'same': alternate interior angles; kind 'sum': same-side interior angles
  function lines(kind, th, l1, l2) {
    var W = 320, H = 172, y1 = 48, y2 = 126, r = 27, t = th * Math.PI / 180, cx = 160, dx = (y2 - y1) / Math.tan(t) / 2, P = [cx + dx, y1], Q = [cx - dx, y2], e = 40, l2x = Math.max(r + 10, 30 / Math.tan(t) + 8);
    if (l1 && kind !== 'same') W = Math.max(W, Math.ceil(P[0] + r + 6 + l1.length * 8.8 + 6));     // a long label stays inside the picture
    function ray(p, a, len) { return [p[0] + len * Math.cos(a), p[1] - len * Math.sin(a)]; }
    function arc(p, a0, a1) { var s = ray(p, a0, r), f = ray(p, a1, r); return '<path d="M' + p[0] + ' ' + p[1] + ' L' + s[0].toFixed(1) + ' ' + s[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 0 0 ' + f[0].toFixed(1) + ' ' + f[1].toFixed(1) + ' Z" fill="' + ON + '" stroke="var(--ink-2)" stroke-width="1.5"/>'; }
    var top = ray(P, t, e / Math.sin(t) * 0.9), bot = ray(Q, t + Math.PI, e / Math.sin(t) * 0.9);
    var a = kind === 'same' ? [Math.PI, Math.PI + t] : [t + Math.PI, 2 * Math.PI], o = arc(P, a[0], a[1]) + arc(Q, 0, t);
    o += '<line x1="14" y1="' + y1 + '" x2="' + (W - 30) + '" y2="' + y1 + '" stroke="var(--ink)" stroke-width="2.5"/><line x1="14" y1="' + y2 + '" x2="' + (W - 30) + '" y2="' + y2 + '" stroke="var(--ink)" stroke-width="2.5"/><line x1="' + top[0].toFixed(1) + '" y1="' + top[1].toFixed(1) + '" x2="' + bot[0].toFixed(1) + '" y2="' + bot[1].toFixed(1) + '" stroke="var(--ink)" stroke-width="2.5"/>';
    o += txt(W - 18, y1 + 5, 'm', { s: 15 }) + txt(W - 18, y2 + 5, 'n', { s: 15 });
    if (l1) o += kind === 'same' ? txt(P[0] - r - 6, y1 + 27, l1, { a: 'end', s: 15 }) : txt(P[0] + r + 6, y1 + 27, l1, { a: 'start', s: 15 });
    if (l2) o += txt(Q[0] + l2x, y2 - 14, l2, { a: 'start', s: 15 });
    return svg(W, H, o, 'Two parallel lines m and n crossed by a slanted line, with one angle marked at each crossing, both between the parallel lines');
  }

  function tap(say, ask, options, correct, o) { return Object.assign({ say: say, ask: ask, type: 'tap', options: options, correct: correct }, o || {}); }
  function num(say, ask, value, o) { return Object.assign({ say: say, ask: ask, type: 'num', value: value }, o || {}); }

  // ---------- 1. multiplying mixed numbers ----------
  function mixedWalk(v) {
    var a = { w: v[0], n: v[1], d: v[2] }, b = { w: v[3], n: v[4], d: v[5] }, A = a.w * a.d + a.n, B = b.w * b.d + b.n, T = A * B, D = a.d * b.d, w = Math.floor(T / D), r = T - w * D;
    var sa = a.w + ' ' + a.n + '/' + a.d, sb = b.w + ' ' + b.n + '/' + b.d, steps = [];
    steps.push(tap('This rectangle shows ' + sa + ' ' + X + ' ' + sb + '. Someone did only ' + a.w + ' ' + X + ' ' + b.w + ' and ' + a.n + '/' + a.d + ' ' + X + ' ' + b.n + '/' + b.d + ', the yellow pieces.', 'How many pieces of the rectangle did they miss?', ['None', '1', '2'], 2,
      { svg: fourParts(a, b), again: { say: 'Count the pieces with a question mark in them.' }, done: 'Yes, 2 pieces are missing. So we need a way that gets all of it.' }));
    steps.push(num('Cut every bar into ' + name(a.d, 2) + ', so all the pieces match. This is ' + sa + '.', 'How many ' + name(a.d, 2) + ' are yellow?', A,
      { svg: bars(a.w, a.n, a.d), short: 'How many ' + name(a.d, 2) + ' are in ' + sa + '?', again: { say: 'Each whole bar has ' + a.d + ' pieces. Count the whole bars first, then the extra ' + (a.n === 1 ? 'piece' : 'pieces') + '.' }, done: 'Yes. ' + sa + ' is ' + A + '/' + a.d + '.' }));
    steps.push(num('Now do the same with ' + sb + '.', 'How many ' + name(b.d, 2) + ' are in ' + sb + '?', B,
      { short: 'How many ' + name(b.d, 2) + ' are in ' + sb + '?', again: { say: 'Here is ' + sb + '. Count the yellow ' + name(b.d, 2) + '.', svg: bars(b.w, b.n, b.d) }, done: 'Yes. ' + sb + ' is ' + B + '/' + b.d + '.' }));
    steps.push(num('Now it is ' + A + '/' + a.d + ' ' + X + ' ' + B + '/' + b.d + '. Tops first.', 'What is ' + A + ' ' + X + ' ' + B + '?', T, { short: A + '/' + a.d + ' ' + X + ' ' + B + '/' + b.d + ': what do the tops make?', again: { say: 'Multiply the two top numbers: ' + A + ' and ' + B + '.' }, done: 'Yes, ' + T + ' on top.' }));
    steps.push(num('', 'And the bottoms: what is ' + a.d + ' ' + X + ' ' + b.d + '?', D, { short: 'And the bottoms: what is ' + a.d + ' ' + X + ' ' + b.d + '?', again: { say: 'Multiply the two bottom numbers: ' + a.d + ' and ' + b.d + '.' }, done: 'Yes. That is ' + T + '/' + D + '.' }));
    steps.push(num('Turn ' + T + '/' + D + ' back into a mixed number.', 'How many whole ' + D + 's fit in ' + T + '?', w, { short: 'How many wholes are in ' + T + '/' + D + '?', again: { say: 'Count up by ' + D + 's and stop before you pass ' + T + '.' }, done: 'Yes, ' + w + (w === 1 ? ' whole' : ' wholes') + (r ? ', with ' + r + '/' + D + ' left over' + (gcd(r, D) > 1 ? ', which is ' + fr.apply(null, low(r, D)) : '') : '') + '. So ' + sa + ' ' + X + ' ' + sb + ' = ' + mixed(T, D) + '.' }));
    var p = v[6], pt = (p[0] * p[2] + p[1]) * (p[3] * p[5] + p[4]), pd = p[2] * p[5], pa = p[0] + ' ' + p[1] + '/' + p[2], pb = p[3] + ' ' + p[4] + '/' + p[5];
    return { id: 'mixed', title: 'Multiplying mixed numbers', problem: sa + ' ' + X + ' ' + sb,
      recall: { ask: 'To multiply ' + sa + ' ' + X + ' ' + sb + ', what comes first?', options: ['Multiply the whole numbers together', 'Turn each mixed number into one fraction', 'Make the bottom numbers the same'], correct: 1, done: 'Yes. Then tops, then bottoms.' },
      steps: steps, proof: { q: 'Find ' + pa + ' ' + X + ' ' + pb + '. Write a whole number or a mixed number in simplest form.', ans: { type: 'num', value: mixed(pt, pd), form: 'mixed' },
        work: [pa + ' = ' + (p[0] * p[2] + p[1]) + '/' + p[2] + ' and ' + pb + ' = ' + (p[3] * p[5] + p[4]) + '/' + p[5], 'Tops: ' + pt + '. Bottoms: ' + pd + '.', pt + '/' + pd + ' = ' + mixed(pt, pd)] },
      shows: [sa, sb, mixed(T, D), pa, pb, mixed(pt, pd)], asks: ['t' + two(A, B), 't' + two(p[0] * p[2] + p[1], p[3] * p[5] + p[4])] };
  }
  var MIXED = [[2, 1, 3, 1, 1, 2, [1, 1, 4, 2, 2, 5]], [1, 1, 3, 2, 3, 4, [1, 1, 5, 1, 2, 3]], [1, 2, 3, 2, 1, 5, [2, 1, 2, 1, 3, 5]], [2, 1, 2, 1, 2, 5, [1, 1, 3, 1, 4, 5]], [1, 1, 6, 1, 1, 2, [2, 2, 3, 1, 1, 4]], [1, 3, 5, 1, 2, 3, [2, 1, 3, 1, 1, 5]], [1, 1, 4, 1, 4, 5, [2, 1, 6, 1, 1, 2]], [2, 1, 5, 1, 1, 4, [2, 2, 5, 1, 1, 3]]];

  // ---------- 2. dividing a top and a bottom by the same number before multiplying ----------
  function cancelWalk(v) {
    // v: [t0, b0, t1, b1]: t0 shares g1 with b1, and t1 shares g2 with b0
    var t = [v[0], v[2]], b = [v[1], v[3]], g1 = gcd(t[0], b[1]), g2 = gcd(t[1], b[0]), nt = [t[0] / g1, t[1] / g2], nb = [b[0] / g2, b[1] / g1], T = nt[0] * nt[1], D = nb[0] * nb[1];
    var s = fr(t[0], b[0]) + ' ' + X + ' ' + fr(t[1], b[1]), p = v[4], steps = [];
    steps.push(tap('Some number bigger than 1 goes into ' + t[0] + ' and also into one of the bottom numbers.', 'Which bottom number is it?', [String(b[0]), String(b[1])], 1,
      { svg: product(t, b, null, null, ['t0']), shortSvg: true, short: s + ': which bottom number shares a factor with ' + t[0] + '?', again: { say: 'Say the numbers that go into ' + t[0] + '. Do any of them go into ' + b[0] + '? Into ' + b[1] + '?' }, done: 'Yes, ' + t[0] + ' and ' + b[1] + ' go together.' }));
    steps.push(num('', 'What is the biggest number that divides both ' + t[0] + ' and ' + b[1] + '?', g1,
      { svg: product(t, b, null, null, ['t0', 'b1']), shortSvg: true, short: 'What is the biggest number that divides both ' + t[0] + ' and ' + b[1] + '?', again: { say: 'Try numbers that go into ' + t[0] + ', starting with ' + t[0] + ' itself. Does it go into ' + b[1] + ' with nothing left over?' }, done: 'Yes, ' + g1 + '. ' + t[0] + ' becomes ' + nt[0] + ' and ' + b[1] + ' becomes ' + nb[1] + '.' }));
    steps.push(num('A top and a bottom made smaller by the same number keep the same value. Now the other pair.', 'What is the biggest number that divides both ' + t[1] + ' and ' + b[0] + '?', g2,
      { svg: product(t, b, [nt[0], null], [null, nb[1]], ['t1', 'b0']), shortSvg: true, short: 'And the biggest number that divides both ' + t[1] + ' and ' + b[0] + '?', again: { say: 'Try numbers that go into ' + t[1] + '. Which is the biggest one that also goes into ' + b[0] + '?' }, done: 'Yes, ' + g2 + '. ' + t[1] + ' becomes ' + nt[1] + ' and ' + b[0] + ' becomes ' + nb[0] + '.' }));
    steps.push(num('Only the small green numbers are left.', 'Tops: what is ' + nt[0] + ' ' + X + ' ' + nt[1] + '?', T, { svg: product(t, b, nt, nb), shortSvg: true, short: 'What do the new tops make?', again: { say: 'Use the green numbers on top: ' + nt[0] + ' and ' + nt[1] + '.' }, done: 'Yes, ' + T + '.' }));
    steps.push(num('', 'Bottoms: what is ' + nb[0] + ' ' + X + ' ' + nb[1] + '?', D, { svg: product(t, b, nt, nb), shortSvg: true, short: 'What do the new bottoms make?', again: { say: 'Use the green numbers on the bottom: ' + nb[0] + ' and ' + nb[1] + '.' }, done: 'Yes. ' + s + ' = ' + fr(T, D) + ', and it is already in simplest form.' }));
    var pl = low(p[0] * p[2], p[1] * p[3]), g3 = gcd(p[0], p[3]), g4 = gcd(p[2], p[1]);
    return { id: 'cancel', title: 'Making the numbers smaller first', problem: s,
      recall: { ask: 'Before you multiply ' + s + ', what do you look for?', options: ['A top and a bottom that share a factor', 'Two tops that share a factor', 'The same bottom numbers'], correct: 0, done: 'Yes, one from the top and one from the bottom.' },
      steps: steps, proof: { q: 'Find ' + fr(p[0], p[1]) + ' ' + X + ' ' + fr(p[2], p[3]) + '. Write your answer in simplest form.', ans: { type: 'num', value: fr(pl[0], pl[1]), form: 'fraction', simplest: true },
        work: [p[0] + ' and ' + p[3] + ' both divide by ' + g3 + '.', p[2] + ' and ' + p[1] + ' both divide by ' + g4 + '.', 'That leaves ' + fr(p[0] / g3, p[1] / g4) + ' ' + X + ' ' + fr(p[2] / g4, p[3] / g3) + ' = ' + fr(pl[0], pl[1])] },
      shows: [], pairs: [[fr(t[0], b[0]), fr(t[1], b[1])], [fr(p[0], p[1]), fr(p[2], p[3])]],
      asks: ['c' + two(t[0], b[1]), 'c' + two(t[1], b[0]), 'c' + two(p[0], p[3]), 'c' + two(p[2], p[1])] };
  }
  var CANCEL = [[4, 15, 3, 8, [5, 9, 3, 20]], [7, 10, 5, 21, [3, 14, 7, 9]], [6, 25, 5, 9, [8, 15, 3, 20]], [5, 6, 8, 15, [9, 10, 5, 27]], [9, 16, 4, 21, [10, 27, 3, 5]], [9, 14, 7, 12, [4, 25, 5, 6]]];

  // ---------- 3. a fraction of a fraction, in a story ----------
  function ofWalk(v) {
    var n1 = v.a[0], d1 = v.a[1], n2 = v.b[0], d2 = v.b[1], N = n1 * n2, D = d1 * d2, L = low(N, D), s1 = fr(n1, d1), s2 = fr(n2, d2), p = v.p, PN = p.a[0] * p.b[0], PD = p.a[1] * p.b[1], PL = low(PN, PD), steps = [];
    steps.push(tap(v.story, 'The ' + s2 + ' is taken from what?', [cap(v.whole), cap(v.part)], 1,
      { svg: grid(n1, d1), again: { say: 'Read the last sentence again: ' + s2 + ' of ' + v.part + '. The blue columns are ' + v.part + '.' }, done: 'Yes, only from the blue part.' }));
    steps.push(num('Cut the picture into ' + d2 + ' rows. The yellow boxes are ' + s2 + ' of ' + v.part + '.', 'How many boxes are yellow?', N, { svg: grid(n1, d1, n2, d2), again: { say: 'Count the yellow boxes one row at a time.' }, done: 'Yes, ' + N + ' yellow boxes.' }));
    steps.push(num('', 'How many boxes are there in ' + v.whole + '?', D, { svg: grid(n1, d1, n2, d2), again: { say: 'Count every box, white ones too: ' + d2 + ' rows with ' + d1 + ' in each row.' }, done: 'Yes. ' + cap(v.thing) + ' is ' + N + '/' + D + ' of ' + v.whole + (L[1] !== D ? ', which is ' + fr(L[0], L[1]) : '') + '.' }));
    steps.push(tap('The picture gave ' + N + ' on top and ' + D + ' on the bottom.', 'Which gives the same numbers without a picture?', [s1 + ' ' + M + ' ' + s2, s2 + ' ' + X + ' ' + s1, s1 + ' + ' + s2], 1, { short: 'What do you do to find ' + s2 + ' of ' + s1 + '?', again: { say: 'Try each one: which has ' + n2 + ' ' + X + ' ' + n1 + ' on top and ' + d2 + ' ' + X + ' ' + d1 + ' on the bottom?' }, done: 'Yes. A fraction of a fraction means multiply.' }));
    if (v.left) {
      var RN = n1 * D / d1 - N, RL = low(RN, D);
      steps.push(tap(v.left, 'Which one tells how much is left?', [s1 + ' ' + M + ' ' + fr(L[0], L[1]), '1 ' + M + ' ' + fr(L[0], L[1]), s1 + ' ' + M + ' ' + s2], 0, { short: 'Which one tells how much is left?', shortSay: v.story + ' ' + v.left, shortSvg: true, svg: grid(n1, d1, n2, d2), again: { say: 'Start with what there was, the blue and yellow boxes together. Then take away the yellow boxes.' }, done: 'Yes. That leaves ' + fr(RL[0], RL[1]) + '.' }));
    }
    return { id: 'of', title: 'A fraction of a part', problem: v.story,
      recall: { ask: 'A story says ' + s2 + ' of ' + v.part + '. What do you do with ' + s2 + ' and ' + s1 + '?', options: ['Add them', 'Take one away from the other', 'Multiply them'], correct: 2, done: 'Yes, multiply.' },
      steps: steps, proof: { q: p.q, ans: { type: 'num', value: fr(PL[0], PL[1]), form: 'fraction', simplest: true }, work: [fr(p.b[0], p.b[1]) + ' of ' + fr(p.a[0], p.a[1]) + ' means ' + fr(p.b[0], p.b[1]) + ' ' + X + ' ' + fr(p.a[0], p.a[1]) + '.', PN + '/' + PD + ' = ' + fr(PL[0], PL[1])] },
      shows: [], pairs: [[s1, s2], [fr(p.a[0], p.a[1]), fr(p.b[0], p.b[1])]] };
  }
  var OF = [
    { a: [5, 6], b: [2, 3], whole: 'the whole garden', part: 'the vegetable part', thing: 'the bean patch', story: '5/6 of a garden is for vegetables. Beans grow on 2/3 of the vegetable part.', p: { a: [5, 7], b: [2, 5], q: '5/7 of the books on a shelf are stories. 2/5 of the stories are about space. What fraction of all the books on the shelf are space stories? Write a fraction in simplest form.' } },
    { a: [4, 5], b: [1, 2], whole: 'a full pan', part: 'the brownies in the pan', thing: 'what Lina eats', story: 'A pan is 4/5 full of brownies. Lina eats 1/2 of the brownies in the pan.', left: 'Now the story asks how full the pan is after that.', p: { a: [2, 3], b: [6, 7], q: 'A bottle is 2/3 full of juice. Omar drinks 6/7 of the juice in it. What fraction of a full bottle does he drink? Write a fraction in simplest form.' } },
    { a: [3, 7], b: [2, 3], whole: 'the whole wall', part: 'the painted part', thing: 'the red paint', story: '3/7 of a wall is painted. 2/3 of the painted part is red.', p: { a: [4, 5], b: [5, 8], q: '4/5 of the beads in a box are glass. 5/8 of the glass beads are red. What fraction of all the beads in the box are red glass beads? Write a fraction in simplest form.' } },
    { a: [5, 6], b: [1, 5], whole: 'a full tank', part: 'the water in the tank', thing: 'the water used', story: 'A tank is 5/6 full of water. A farmer uses 1/5 of the water in the tank.', left: 'Now the story asks how full the tank is after that.', p: { a: [5, 8], b: [3, 5], q: 'A jar is 5/8 full of sand. Mia uses 3/5 of the sand in the jar. What fraction of a full jar does she use? Write a fraction in simplest form.' } },
    { a: [6, 7], b: [1, 2], whole: 'the whole park', part: 'the grass', thing: 'the picnic field', story: '6/7 of a park is grass. 1/2 of the grass is a picnic field.', p: { a: [4, 7], b: [3, 4], q: '4/7 of the shells in a bag are white. 3/4 of the white shells are tiny. What fraction of all the shells in the bag are tiny white shells? Write a fraction in simplest form.' } },
    { a: [3, 4], b: [5, 9], whole: 'a full tank', part: 'the fuel in the tank', thing: 'the fuel used', story: 'A tank is 3/4 full of fuel. A truck uses 5/9 of the fuel in the tank.', left: 'Now the story asks how full the tank is after that.', p: { a: [2, 5], b: [5, 9], q: '2/5 of the pages in a book are picture pages. 5/9 of the picture pages are in color. What fraction of all the pages are picture pages in color? Write a fraction in simplest form.' } }
  ];

  // ---------- 4. taking away a negative number ----------
  function takeNegWalk(v) {
    var a = v[0], k = v[1], r = a + k, s = int(a) + ' ' + M + ' (' + M + k + ')', q = v[2], w = v[3], steps = [];
    steps.push(tap('Your game score is ' + int(a) + '. The referee takes away a ' + k + ' point penalty.', 'What happens to your score?', ['It goes up', 'It goes down'], 0,
      { again: { say: 'A penalty pulled your score down. Now that penalty is gone.' }, done: 'Yes, up. Taking away something bad helps you.' }));
    steps.push(num('Start at ' + int(a) + ' and go ' + k + ' up. On this line, up is to the right.', 'Where do you land?', r, { svg: line(Math.min(a, 0) - 2, Math.max(r, 0) + 2, a, r), again: { say: 'Put your finger on ' + int(a) + '. Count ' + k + ' jumps to the right.' }, done: 'Yes, your score is ' + int(r) + '.' }));
    steps.push(tap('Here is that story in numbers: ' + s + '.', 'Which one is the same?', [int(a) + ' + ' + k, int(a) + ' ' + M + ' ' + k, Math.abs(a) + ' + ' + k], 0, { again: { say: 'The score started at ' + int(a) + ' and went up ' + k + '. Keep the first number just as it is.' }, done: 'Yes. ' + int(a) + ' stays the same, and taking away ' + M + k + ' turns into adding ' + k + '.' }));
    steps.push(tap('Now look at ' + int(q[0]) + ' ' + M + ' (' + M + q[1] + ').', 'Which one is the same?', [int(q[0]) + ' ' + M + ' ' + q[1], Math.abs(q[0]) + ' + ' + q[1], int(q[0]) + ' + ' + q[1]], 2, { short: 'Which one is the same as ' + int(q[0]) + ' ' + M + ' (' + M + q[1] + ')?', again: { say: 'Keep ' + int(q[0]) + '. Taking away ' + M + q[1] + ' is adding ' + q[1] + '.' }, done: 'Yes.' }));
    steps.push(num('', 'So what is ' + int(q[0]) + ' + ' + q[1] + '?', q[0] + q[1], { short: 'So what is ' + int(q[0]) + ' + ' + q[1] + '?', again: { say: 'Start at ' + int(q[0]) + ' and go ' + q[1] + ' to the right.', svg: line(Math.min(q[0], 0) - 1, Math.max(q[0] + q[1], 0) + 2, q[0], q[0] + q[1]) }, done: 'Yes, ' + int(q[0]) + ' ' + M + ' (' + M + q[1] + ') = ' + int(q[0] + q[1]) + '.' }));
    return { id: 'takeneg', title: 'Taking away a negative number', problem: s,
      recall: { ask: 'What is the same as ' + s + '?', options: [int(a) + ' ' + M + ' ' + k, Math.abs(a) + ' + ' + k, int(a) + ' + ' + k], correct: 2, done: 'Yes. The first number stays, and taking away a negative is adding.' },
      steps: steps, proof: { q: 'Find ' + int(w[0]) + ' ' + M + ' (' + M + w[1] + ').', ans: { type: 'num', value: String(w[0] + w[1]), form: 'integer' }, work: [int(w[0]) + ' ' + M + ' (' + M + w[1] + ') is the same as ' + int(w[0]) + ' + ' + w[1] + '.', 'Start at ' + int(w[0]) + ' and go ' + w[1] + ' to the right: ' + int(w[0] + w[1]) + '.'] },
      shows: [s, int(q[0]) + ' ' + M + ' (' + M + q[1] + ')', int(w[0]) + ' ' + M + ' (' + M + w[1] + ')', String(w[0] + w[1])] };
  }
  var TAKENEG = [[-2, 6, [-7, 4], [-4, 10]], [-3, 5, [-9, 2], [-5, 13]], [-4, 7, [-8, 6], [-10, 3]], [-1, 5, [-6, 5], [-2, 14]], [-5, 8, [-9, 7], [-11, 4]]];

  // ---------- 5. angles on parallel lines that need an equation ----------
  function parWalk(v) {
    // two same-side interior angles: (a x)° and (b x + c)°, adding to 180
    var a = v[0], b = v[1], c = v[2], x = (180 - c) / (a + b), A1 = a * x, A2 = b * x + c, big = Math.max(A1, A2), small = Math.min(A1, A2), e1 = a + 'x', e2 = b + 'x + ' + c, p = v[3], steps = [];
    // the marked angle at the lower crossing equals the slant, so the smaller one goes there
    var lowE = A1 < A2 ? e1 : e2, topE = A1 < A2 ? e2 : e1, fig = lines('sum', small, '(' + topE + ')' + DEG, '(' + lowE + ')' + DEG);
    steps.push(tap('Lines m and n are parallel. Look only at the two yellow angles.', 'Are they the same size?', ['Yes, the same', 'No, one is bigger'], 0, { svg: lines('same', 62), again: { say: 'Look at how wide each yellow angle opens. Turn your head upside down and compare.' }, done: 'Yes, these two are equal. That is one kind.' }));
    steps.push(tap('Now these two.', 'Are they the same size?', ['Yes, the same', 'No, one is bigger'], 1, { svg: fig, short: 'Look at the yellow angles. Are they the same size?', shortSvg: true, again: { say: 'One opens wide and one is narrow. Which is it?' }, done: 'Yes. One wide and one narrow: together they make 180' + DEG + '.' }));
    steps.push(tap('So we know they add to 180' + DEG + '.', 'Which line says that?', [topE + ' = ' + lowE, topE + ' + ' + lowE + ' = 180', topE + ' + ' + lowE + ' = 90'], 1, { svg: fig, short: 'Which line fits the picture?', shortSvg: true, again: { say: 'Add the two angles, and put 180 after the equals sign.' }, done: 'Yes. Two angles of the same size would be ' + topE + ' = ' + lowE + '. So look first, then write the equation.' }));
    steps.push(num('Put the x parts together.', a + 'x + ' + b + 'x is how many x?', a + b, { short: a + 'x + ' + b + 'x is how many x?', again: { say: a + ' of them and ' + b + ' more of them.' }, done: 'Yes: ' + (a + b) + 'x + ' + c + ' = 180.' }));
    steps.push(num('Take ' + c + ' away from both sides.', (a + b) + 'x equals what number?', 180 - c, { short: (a + b) + 'x equals what number?', again: { say: 'Work out 180 ' + M + ' ' + c + '.' }, done: 'Yes: ' + (a + b) + 'x = ' + (180 - c) + '.' }));
    steps.push(num('', 'So what is x?', x, { short: 'So what is x?', again: { say: 'Share ' + (180 - c) + ' into ' + (a + b) + ' equal parts.' }, done: 'Yes, x = ' + x + '. But x is not the angle yet.' }));
    steps.push(num('Put ' + x + ' in place of x in ' + (A1 > A2 ? e1 : e2) + '.', 'How big is the larger angle?', big, { short: 'Put ' + x + ' in place of x in ' + (A1 > A2 ? e1 : e2) + '. How many degrees is the larger angle?', again: { say: A1 > A2 ? 'Work out ' + a + ' ' + X + ' ' + x + '.' : 'Work out ' + b + ' ' + X + ' ' + x + ' first, then add ' + c + '.' }, done: 'Yes, ' + big + DEG + '. The other is ' + small + DEG + ', and together they make 180' + DEG + '.' }));
    var X2 = (180 - p[2]) / (p[0] + p[1]), P1 = p[0] * X2, P2 = p[1] * X2 + p[2], PB = Math.max(P1, P2), PS = Math.min(P1, P2), pl1 = '(' + p[0] + 'x)' + DEG, pl2 = '(' + p[1] + 'x + ' + p[2] + ')' + DEG;
    return { id: 'pareq', title: 'Two angles on parallel lines', problem: 'Angles (' + e1 + ')' + DEG + ' and (' + e2 + ')' + DEG,
      recall: { ask: 'Two marked angles on parallel lines: one is wide and one is narrow. What do you know?', options: ['They are equal', 'They add to 180' + DEG, 'They add to 90' + DEG], correct: 1, done: 'Yes. And two that look the same size are equal.' },
      steps: steps, proof: { q: 'Lines m and n are parallel. How many degrees is the larger yellow angle?', svg: lines('sum', PS, P1 < P2 ? pl2 : pl1, P1 < P2 ? pl1 : pl2), ans: { type: 'num', value: String(PB), form: 'integer' },
        work: [p[0] + 'x + ' + p[1] + 'x + ' + p[2] + ' = 180, so ' + (p[0] + p[1]) + 'x = ' + (180 - p[2]) + ' and x = ' + X2 + '.', 'The angles are ' + P1 + DEG + ' and ' + P2 + DEG + '. The larger is ' + PB + DEG + '.'] },
      back: 'Now look at the two angles in your question. No picture? Draw one first. Are they the same size, or is one wide and one narrow? That tells you which equation to write.',
      shows: [e1, e2, 'x=' + x, String(big), String(small), p[0] + 'x', p[1] + 'x + ' + p[2], 'x=' + X2, String(PB), String(PS)], asks: ['x' + two(a, b), 'k' + c, 'x' + two(p[0], p[1]), 'k' + p[2]] };
  }
  var PAR = [[2, 3, 30, [2, 5, 26]], [2, 4, 36, [3, 4, 33]], [3, 5, 20, [2, 7, 9]], [3, 7, 10, [2, 6, 20]], [2, 8, 30, [3, 6, 9]]];   // the two angles of a pair must look clearly different

  var KINDS = {
    mixed: { list: MIXED, make: mixedWalk, title: 'Multiplying mixed numbers' }, cancel: { list: CANCEL, make: cancelWalk, title: 'Making the numbers smaller first' },
    of: { list: OF, make: ofWalk, title: 'A fraction of a part' }, takeneg: { list: TAKENEG, make: takeNegWalk, title: 'Taking away a negative number' }, pareq: { list: PAR, make: parWalk, title: 'Two angles on parallel lines' }
  };
  function wordsOf(it) { return [it.q || ''].concat((it.parts || []).map(function (p) { return p.prompt || ''; })).join(' ').replace(/-/g, M); }
  // the words that say what this part asks for: its own prompt, or the last question (or order) of the story
  function askOf(it, part) {
    var own = String(part.prompt || '').trim(); if (own) return own.replace(/-/g, M);
    var all = String(it.q || '').replace(/-/g, M).match(/[^.?!]+[.?!]*/g) || [''];
    var q = all.filter(function (x) { return /\?/.test(x) || /^\s*(find|write|work out|give|how|what)\b/i.test(x); });
    return (q.length ? q : all.slice(-1)).join(' ');
  }
  var OTHER = /\b(left|leave|leaves|remain|remains|remaining|enough|rule|reason|longer|shorter|less|more|taller|tall|need|needs|cheaper|difference|compare|total|altogether|rest|else|now|still|lower|higher|second|third|price|cost|pay)\b/i;
  // which kind of walkthrough fits the part he is on, or null (then the helper talks)
  function kindOf(it, now) {
    var part = (it.parts || []).filter(function (p) { return (p.label || '') === (now || ''); })[0], s = it.skill || '', t, ask;
    if (!part || !part.ans || /^(choice|multi|self)$/.test(part.ans.type)) return null;
    t = wordsOf(it); ask = askOf(it, part);
    if (s === 'frac-mult-mixed') return /\d \d+\/\d+/.test(t) ? 'mixed' : null;
    if (s === 'frac-mult-simplify') return 'cancel';
    if (s === 'par-eq') return /\dx|\bx\b/.test(t) ? 'pareq' : null;
    if (s === 'int-sign' || s === 'int-addsub') return new RegExp(M + '\\s*\\(' + M).test(/\d/.test(ask) ? ask : it.q || '') ? 'takeneg' : null;
    if (s === 'frac-mult-apply' || s === 'frac-of-frac') {
      // only the first number he works out: later parts of a story nearly always need another idea
      if (/\bcompare\b/i.test(it.q || '') || OTHER.test(ask) || (it.parts || []).filter(function (p) { return p.ans && p.ans.type !== 'choice'; })[0] !== part) return null;
      if (/\d \d+\/\d+/.test(it.q || '')) return /\bfraction of\b/i.test(ask) ? null : 'mixed';
      return /\d\/\d+ of\b/.test(it.q || '') && /\b(fraction|how much)\b/i.test(ask) && !/\b(plants|cars|members|books)\b/.test(it.q || '') ? 'of' : null;
    }
    return null;
  }
  // what his question shows (mixed numbers, fractions, x parts, sums), the values it asks for, and the steps it holds:
  // tops that meet, a top with a bottom, x parts put together, the number taken from 180
  function taken(it) {
    var shown = {}, keys = {}, steps = {}, t = wordsOf(it) + ' ' + (it.parts || []).map(function (p) { return ((p.ans || {}).options || []).join(' ; '); }).join(' ; '), re = /\d+ \d+\/\d+|\d+\/\d+|\d+x(?: [+\u2212] \d+)?/g, m, tops = [], bots = [], xs = [], ks = [], i, j;
    while ((m = re.exec(t))) shown[m[0]] = 1;
    var neg = new RegExp(M + '?\\d+ ' + M + ' \\(' + M + '\\d+\\)', 'g');
    while ((m = neg.exec(t))) shown[m[0]] = 1;
    re = /(\d+) (\d+)\/(\d+)|(\d+)\/(\d+)|(\d*)x(?: [+\u2212] (\d+))?|(\d+)/g;
    while ((m = re.exec(t))) {
      if (m[3]) { tops.push(+m[1] * +m[3] + +m[2]); bots.push(+m[3]); } else if (m[5]) { tops.push(+m[4]); bots.push(+m[5]); }
      else if (m[8]) tops.push(+m[8]); else { xs.push(m[6] ? +m[6] : 1); if (m[7]) ks.push(+m[7]); }
    }
    for (i = 0; i < tops.length; i++) { for (j = i + 1; j < tops.length; j++) { steps['t' + two(tops[i], tops[j])] = 1; } for (j = 0; j < bots.length; j++) steps['c' + two(tops[i], bots[j])] = 1; }
    for (i = 0; i < xs.length; i++) for (j = i + 1; j < xs.length; j++) steps['x' + two(xs[i], xs[j])] = 1;
    for (i = 0; i < ks.length; i++) { steps['k' + ks[i]] = 1; for (j = i + 1; j < ks.length; j++) { steps['k' + (ks[i] + ks[j])] = 1; steps['k' + Math.abs(ks[i] - ks[j])] = 1; } }
    re = /(\d+) and (\d+)/g; while ((m = re.exec(t))) steps['c' + two(+m[1], +m[2])] = 1;
    (it.parts || []).forEach(function (p) {
      var a = p.ans || {}, v = a.value; if (a.type !== 'num' || v == null) return;
      v = String(v).replace(/-/g, M); keys[v] = 1; keys['x=' + v] = 1;
    });
    return { shown: shown, keys: keys, steps: steps };
  }
  // true when a walkthrough could hand him something about his own question: one of its starting numbers is one of his
  // (its first step would then be a step of his), both fractions are his, one of its steps is a step of his, its new
  // question has his answer, or a fraction or mixed number he is asked for is written anywhere in it
  function clashes(w, T) {
    var all = JSON.stringify([w.steps, w.proof.q, w.proof.ans.value, w.proof.work]).replace(/<svg.*?<\/svg>/g, ' '), hit = all.match(/\d+ \d+\/\d+|\d+\/\d+/g) || [];
    return w.shows.some(function (v) { v = String(v).replace(/-/g, M); return T.shown[v] || T.keys[v]; })
      || (w.pairs || []).some(function (p) { return T.shown[p[0]] && T.shown[p[1]]; })
      || (w.asks || []).some(function (a) { return T.steps[a]; })
      || !!T.keys[String(w.proof.ans.value).replace(/-/g, M)] || hit.some(function (v) { return T.keys[v]; });
  }
  function pick(it, past, now) {
    var k = kindOf(it || {}, now); if (!k) return null;
    var K = KINDS[k], T = taken(it), had = past || [], best = null, rank = -1, i, w, r;
    for (i = 0; i < K.list.length; i++) {
      r = had.indexOf(i); if (r < 0) r = 1e9;
      if (r <= rank) continue;
      w = K.make(K.list[i]); if (!clashes(w, T)) { w.at = i; best = w; rank = r; }
    }
    return best;
  }
  // words for the voice: 2 1/3 is "2 and 1 over 3", a minus in front of a number is "negative"
  function spoken(t) {
    return String(t || '').replace(/(\d+) (\d+)\/(\d+)/g, '$1 and $2 over $3').replace(/(\d+)\/(\d+)/g, '$1 over $2').replace(/(^|[(\s])\u2212(\d)/g, '$1negative $2')
      .replace(/\u2212/g, ' minus ').replace(/\u00d7/g, ' times ').replace(/\u00b0/g, ' degrees').replace(/[()]/g, ' ').replace(/=/g, ' equals ').replace(/\s+/g, ' ').trim();
  }
  return { pick: pick, kindOf: kindOf, kinds: KINDS, spoken: spoken, _taken: taken, _clashes: clashes, _pics: { bars: bars, fourParts: fourParts, product: product, grid: grid, line: line, lines: lines } };
});
