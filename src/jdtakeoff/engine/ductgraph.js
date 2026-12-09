// How the straight stretches of duct join (pure): end to end in line (a joint, or a transition when the width
// changes), at an angle (an elbow, at the corner where the centrelines cross), into the side of another (a tap or a
// tee), onto an air device (a drop) or a VAV box; an end that meets nothing is a cap (a line across it) or open. Then
// the stretches chain into runs - main to branch to runout - each a polyline with a size per piece, the way JDcad's
// TAKEOFF builds a takeoff (job.js "design" runs).
//
//   link = { kind: 'joint' | 'transition' | 'elbow' | 'tap' | 'device' | 'vav' | 'cap' | 'riser' | 'open',
//            from: end, to: end | null, at: [x, y], stretch (the main a tap goes into), device, vav, angle }
//   end  = { s (stretch index), w: 'a' | 'b' }

const DEG = Math.PI / 180;

function endsOf(st, i) {
  const out = (w) => (w === 'a' ? [-st.dir[0], -st.dir[1]] : [st.dir[0], st.dir[1]]);
  return ['a', 'b'].map((w) => ({ s: i, w, p: st[w], out: out(w), d: st.dPt }));
}

/** Where two lines (point + direction) cross, or null when they are (nearly) parallel. */
function cross(p, u, q, v) {
  const den = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den;
  return [p[0] + u[0] * t, p[1] + u[1] * t];
}

/** Where a VAV box's tag points: its leader's end when it has one, else the tag itself. */
export const vavPoint = (v) => v.lead || [v.x, v.y];

/**
 * The VAV boxes among the stretches: a box's casing is drawn like a short piece of duct next to its label. For each
 * label, the short stretch nearest it (within 7 feet) is taken as its casing: st.vav = tag, and the box sits there.
 * (round 8) Measured from where the tag's leader ends when it has one, and then within 2 feet of it (the leader points
 * at the box: a dual duct box's tag written several feet off it). A casing is no smaller than its inlet, and a dual duct box's
 * (its schedule gives a hot deck inlet) as long or as wide as its two inlets side by side: the bar under a box's tag
 * paired with its inlet's collar, a "duct" far narrower than its inlet under the tag, was taken for its casing. opts.inlets / opts.hot: the
 * schedule's inlets by tag, inches.
 */
export function markVavs(stretches, vavs, { ptPerFt = 9, inlets = new Map(), hot = new Map() } = {}) {
  const ft = ptPerFt;
  const pairs = [];
  vavs.forEach((v, vi) => {
    const [px, py] = vavPoint(v);
    const reach = v.lead ? 2 * ft : 7 * ft;
    const inIn = inlets.get(v.tag) || 0, hotIn = hot.get(v.tag) || 0;
    stretches.forEach((st, si) => {
      const L = st.u1 - st.u0;
      if (st.vav || L > 6 * ft || L < 0.8 * ft || st.dPt < 0.5 * ft) return; // (a casing already a box's is taken)
      const big = Math.max(st.dPt, L);
      if (inIn > 0 && big < ((inIn - 0.5) / 12) * ft) return;
      if (inIn > 0 && hotIn > 0 && big < (0.85 * (inIn + hotIn) / 12) * ft) return;
      const u = st.dir[0] * px + st.dir[1] * py, r = st.nrm[0] * px + st.nrm[1] * py;
      const du = u < st.u0 ? st.u0 - u : u > st.u1 ? u - st.u1 : 0;
      const dist = Math.hypot(du, Math.max(0, Math.abs(r - st.rho) - st.dPt / 2));
      if (dist > reach) return;
      pairs.push({ vi, si, dist });
    });
  });
  pairs.sort((a, b) => a.dist - b.dist);
  const vDone = new Set(), sDone = new Set();
  for (const p of pairs) {
    if (vDone.has(p.vi) || sDone.has(p.si)) continue;
    vDone.add(p.vi); sDone.add(p.si);
    const st = stretches[p.si];
    st.vav = vavs[p.vi].tag;
    if (hot.get(st.vav) > 0) st.vavDual = true;
    vavs[p.vi].box = { x: (st.a[0] + st.b[0]) / 2, y: (st.a[1] + st.b[1]) / 2, stretch: p.si };
  }
  return vavs;
}

/**
 * (round 8) The pairs of lines lying over a box's casing, along it - unlabelled, their middle inside the casing's width,
 * their length within the casing's (a few inches past it): the box's own drawing (its side boxes, its controls), not
 * ducts. Dropped; the boxes' casing indexes follow. -> stretches
 */
export function dropOverCasings(stretches, vavs, ptPerFt = 9) {
  const drop = new Set();
  for (const C of stretches) {
    if (!C.vav) continue;
    for (const X of stretches) {
      if (X === C || X.vav || X.label || drop.has(X)) continue;
      if (Math.abs(X.dir[0] * C.dir[0] + X.dir[1] * C.dir[1]) < Math.cos(5 * DEG)) continue;
      const mx = (X.a[0] + X.b[0]) / 2, my = (X.a[1] + X.b[1]) / 2;
      if (Math.abs(C.nrm[0] * mx + C.nrm[1] * my - C.rho) > C.dPt / 2) continue;
      const u0 = Math.min(C.dir[0] * X.a[0] + C.dir[1] * X.a[1], C.dir[0] * X.b[0] + C.dir[1] * X.b[1]);
      const u1 = Math.max(C.dir[0] * X.a[0] + C.dir[1] * X.a[1], C.dir[0] * X.b[0] + C.dir[1] * X.b[1]);
      const slack = 0.3 * ptPerFt;
      if (u0 < C.u0 - slack || u1 > C.u1 + slack) continue;
      drop.add(X);
    }
  }
  if (!drop.size) return stretches;
  const keep = stretches.filter((st) => !drop.has(st));
  for (const v of vavs || []) if (v.box?.stretch != null) v.box.stretch = keep.indexOf(stretches[v.box.stretch]);
  return keep;
}

/**
 * Links every stretch end to what it meets. opts: { devices (air device boxes), vavs ([{ tag, x, y }]: a box near an end
 * left over), boxless (the plan's VAV labels; one with no casing found gets the change of size nearest it, and its
 * `box`), segs + index (the duct lines: for caps across an end), ptPerFt, symbols (endsymbols.js, by end key), lines
 * ({ segs, index }: every line of the view - a duct drawn hidden where it passes another) }.
 */
export function linkStretches(stretches, { devices = [], vavs = [], boxless = [], vavInlets = new Map(), segs = [], index = null, ptPerFt = 9, symbols = new Map(), lines = null, risers = [], crop = [null, null, null, null] } = {}) {
  const ft = ptPerFt;
  // an offset: one duct jogging over in angled pieces between two ends of it in line (the pieces inside it are the
  // offset's own lines, not ducts)
  const offs = offsetsOf(stretches, index, segs);
  const inner = new Set(offs.flatMap((o) => o.inner));
  for (const k of inner) stretches[k].dropped = true;
  const ends = stretches.flatMap((st, i) => (inner.has(i) ? [] : endsOf(st, i)));
  const cands = [];
  // what the drawing says at an end (endsymbols.js) comes first: a break continues off the view; a turn box where
  // another duct starts is one duct changing level; a turn box over another duct drops (or rises) into it; one on an
  // air device's spot is that device (left to the links below); any other is a riser
  const forced = forcedEnds(stretches, ends, symbols, devices);
  for (const o of offs) {
    const E = ends.find((e) => e.s === o.a.s && e.w === o.a.w), F = ends.find((e) => e.s === o.b.s && e.w === o.b.w);
    if (!E || !F || forced.links.some((l) => [l.from, l.to].some((e) => e && ((e.s === E.s && e.w === E.w) || (e.s === F.s && e.w === F.w))))) continue;
    forced.links.push({ kind: 'offset', from: E, to: F, at: [(E.p[0] + F.p[0]) / 2, (E.p[1] + F.p[1]) / 2], pts: [E.p, F.p], ...(o.diff ? { diff: true } : {}) });
  }
  // a duct passing over or under another: the stretch of the way ahead of an end (0..t1) that crosses other ducts
  // square to it (a runout drawn through a main to the grille beyond it, its walls stopping at the main's)
  // (drawn over it: one end of the duct lies inside the other's walls - two branches tapping a main from both sides at
  // one spot stop at its walls)
  const inside = (X, q) => {
    const u = X.dir[0] * q[0] + X.dir[1] * q[1];
    return u > X.u0 - 1 && u < X.u1 + 1 && Math.abs(X.nrm[0] * q[0] + X.nrm[1] * q[1] - X.rho) < X.dPt / 2 - 1;
  };
  // (or drawn hidden through it: short lines across the way ahead inside its walls (t0..t1), the duct's width long,
  // centred on it - not a collar's lines outside them, two branches tapping it from both sides)
  const ticks = (E, t0, t1) => {
    let n = 0;
    if (!lines) return 0;
    const q = [E.p[0] + E.out[0] * (t0 + t1) / 2, E.p[1] + E.out[1] * (t0 + t1) / 2], r = (t1 - t0) / 2 + E.d;
    for (const i of lines.index.query(q[0] - r, q[1] - r, q[0] + r, q[1] + r)) {
      const g = lines.segs[i];
      const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
      if (L < 0.8 * E.d || L > 1.2 * E.d + 1 || Math.abs((gx * E.out[0] + gy * E.out[1]) / L) > 0.15) continue;
      const mx = (g.x1 + g.x2) / 2 - E.p[0], my = (g.y1 + g.y2) / 2 - E.p[1];
      const t = mx * E.out[0] + my * E.out[1], v = mx * -E.out[1] + my * E.out[0];
      if (t > t0 + 0.8 && t < t1 - 0.8 && Math.abs(v) < 1) n++;
    }
    return n;
  };
  // (or drawn hidden with dashed walls: short lines along the way ahead on its two wall lines, inside the crossed duct)
  const dashes = (E, t0, t1) => {
    let n = 0;
    if (!lines) return 0;
    const q = [E.p[0] + E.out[0] * (t0 + t1) / 2, E.p[1] + E.out[1] * (t0 + t1) / 2], r = (t1 - t0) / 2 + E.d;
    for (const i of lines.index.query(q[0] - r, q[1] - r, q[0] + r, q[1] + r)) {
      const g = lines.segs[i];
      const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
      if (L < 0.4 || Math.abs((gx * E.out[0] + gy * E.out[1]) / L) < 0.97) continue;
      const mx = (g.x1 + g.x2) / 2 - E.p[0], my = (g.y1 + g.y2) / 2 - E.p[1];
      const t = mx * E.out[0] + my * E.out[1], v = mx * -E.out[1] + my * E.out[0];
      if (Math.abs(Math.abs(v) - E.d / 2) >= Math.max(1, 0.12 * E.d)) continue;
      // (a line drawn with a dash pattern: one line, dashed by the pen - on a wall's line across the crossed duct)
      if (lines.paths?.[g.p]?.dash) {
        const a = (g.x1 - E.p[0]) * E.out[0] + (g.y1 - E.p[1]) * E.out[1], b = (g.x2 - E.p[0]) * E.out[0] + (g.y2 - E.p[1]) * E.out[1];
        if (Math.min(Math.max(a, b), t1) - Math.max(Math.min(a, b), t0) > 0.5 * (t1 - t0)) n += 2;
        continue;
      }
      if (L > 0.8 * (t1 - t0)) continue;
      if (t > t0 + 0.3 && t < t1 - 0.3) n++;
    }
    return n;
  };
  // (round 7) the end's two walls drawn on, solid, right across a duct ahead of it: one duct crossing over (or both
  // drawn through each other) - two branches tapping it from both sides stop at its walls
  const heavyPen = new Set(segs);
  const solidOver = (E, t0, t1, fineOnly = false) => {
    if (!lines) return 0;
    const sides = new Set();
    const q = [E.p[0] + E.out[0] * (t0 + t1) / 2, E.p[1] + E.out[1] * (t0 + t1) / 2], r = (t1 - t0) / 2 + E.d;
    for (const i of lines.index.query(q[0] - r, q[1] - r, q[0] + r, q[1] + r)) {
      const g = lines.segs[i];
      if (lines.paths?.[g.p]?.dash) continue;
      if (fineOnly && heavyPen.has(g)) continue;
      const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
      if (L < 0.8 * (t1 - t0) || Math.abs((gx * E.out[0] + gy * E.out[1]) / L) < 0.995) continue;
      const P = [[g.x1, g.y1], [g.x2, g.y2]].map(([x, y]) => [(x - E.p[0]) * E.out[0] + (y - E.p[1]) * E.out[1], (x - E.p[0]) * -E.out[1] + (y - E.p[1]) * E.out[0]]);
      const v = (P[0][1] + P[1][1]) / 2;
      if (Math.abs(Math.abs(v) - E.d / 2) >= Math.max(1, 0.12 * E.d)) continue;
      const a = Math.min(P[0][0], P[1][0]), b = Math.max(P[0][0], P[1][0]);
      if (a <= t0 + 0.1 * (t1 - t0) && b >= t1 - 0.1 * (t1 - t0)) sides.add(Math.sign(v));
    }
    return sides.size;
  };
  const crossings = (E, t1, F = null) => {
    let covered = 0, last = 0;
    const by = [], rels = [];
    for (const [k, X] of stretches.entries()) {
      if (k === E.s || X.dropped) continue;
      const c = X.nrm[0] * E.out[0] + X.nrm[1] * E.out[1];
      if (Math.abs(c) < 0.94) continue; // square to it (within about 20 degrees)
      const tc = (X.rho - (X.nrm[0] * E.p[0] + X.nrm[1] * E.p[1])) / c;
      const half = X.dPt / 2 / Math.abs(c);
      const lo = Math.max(0, tc - half), hi = Math.min(t1, tc + half);
      if (hi - lo < 0.5) continue;
      const u = X.dir[0] * (E.p[0] + E.out[0] * tc) + X.dir[1] * (E.p[1] + E.out[1] * tc);
      if (u < X.u0 - 1 || u > X.u1 + 1) continue;
      // (the walls drawn on across it: either end's own, each as wide as its own duct - a transition between them)
      const walled = solidOver(E, tc - half, tc + half) >= 2 || (F && solidOver(F, t1 - tc - half, t1 - tc + half) >= 2);
      const over = inside(X, E.p) || !!(F && inside(X, F.p));
      // (its walls drawn on across it in a finer pen than the duct's: hidden, under it)
      const hid = ticks(E, tc - half, tc + half) >= 2 || dashes(E, tc - half, tc + half) >= 2 || solidOver(E, tc - half, tc + half, true) >= 2 || !!(F && solidOver(F, t1 - tc - half, t1 - tc + half, true) >= 2);
      if (!over && !hid && !walled) continue;
      covered += hi - lo;
      last = Math.max(last, hi);
      by.push(k);
      // which of the two is on top, from what is drawn: its end inside the other's walls (the other's walls broken
      // under it) = drawn on top; short fine lines or dashed walls inside the other = drawn hidden, under it; both
      // (or only solid walls drawn across) = the drawing does not say. Where it crosses: the point.
      rels.push({ s: k, rel: over && !hid ? 'over' : hid && !over ? 'under' : 'unclear', at: [E.p[0] + E.out[0] * tc, E.p[1] + E.out[1] * tc] });
    }
    return { covered, by, last, rels };
  };
  // a shoe at an end onto a duct's side: an angled line from one of the branch's walls flaring out to that duct's
  // wall (a 45-degree entry), within about the branch's width of it. -> { flare: [x, y] (the way along the main the
  // shoe opens to, a unit vector) } | null
  // a slanted line crossed by another line slanted to the branch inside both (an X's two strokes; not a damper's line
  // across the branch in its shoe)
  const xCrossed = (g, gi, out) => {
    const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
    for (const j of index.query(Math.min(g.x1, g.x2), Math.min(g.y1, g.y2), Math.max(g.x1, g.x2), Math.max(g.y1, g.y2))) {
      if (j === gi) continue;
      const h = segs[j];
      const hx = h.x2 - h.x1, hy = h.y2 - h.y1, M = Math.hypot(hx, hy);
      if (M < 0.25 * L) continue;
      const ch = Math.abs((hx * out[0] + hy * out[1]) / M);
      if (ch < 0.3 || ch > 0.95) continue;
      const den = gx * hy - gy * hx;
      if (Math.abs(den) < 0.2 * L * M) continue; // (near parallel)
      const s = ((h.x1 - g.x1) * hy - (h.y1 - g.y1) * hx) / den, t = ((h.x1 - g.x1) * gy - (h.y1 - g.y1) * gx) / den;
      if (s > 0.15 && s < 0.85 && t > 0.15 && t < 0.85) return true;
    }
    return false;
  };
  // a line along the branch at the flare's wall (A.v) covering from before the flare's start to past it toward the main
  const wallRunsOn = (E, A, B) => {
    const r = Math.abs(B.t) + Math.abs(A.t) + E.d + 3;
    for (const j of index.query(E.p[0] - r, E.p[1] - r, E.p[0] + r, E.p[1] + r)) {
      const h = segs[j];
      const P = [[h.x1, h.y1], [h.x2, h.y2]].map(([x, y]) => [(x - E.p[0]) * E.out[0] + (y - E.p[1]) * E.out[1], (x - E.p[0]) * -E.out[1] + (y - E.p[1]) * E.out[0]]);
      if (Math.abs(P[0][1] - A.v) > 1 || Math.abs(P[1][1] - A.v) > 1) continue; // (along the branch, on that wall)
      const t0 = Math.min(P[0][0], P[1][0]), t1 = Math.max(P[0][0], P[1][0]);
      if (t0 < A.t - 0.5 && t1 > A.t + Math.max(1, 0.6 * (B.t - A.t))) return true;
    }
    return false;
  };
  const shoeAt = (E, T, off) => {
    if (!index) return null;
    if (Math.abs(E.out[0] * T.nrm[0] + E.out[1] * T.nrm[1]) < 0.94) return null; // square into it (not an elbow's corner)
    const wallR = T.rho + Math.sign(off) * T.dPt / 2; // the near wall's line
    const r = 1.6 * E.d + 3;
    for (const i of index.query(E.p[0] - r, E.p[1] - r, E.p[0] + r, E.p[1] + r)) {
      const g = segs[i];
      const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
      if (L < 0.25 * E.d || L > 2 * E.d + 4) continue;
      const c = Math.abs((gx * E.out[0] + gy * E.out[1]) / L);
      if (c < 0.3 || c > 0.95) continue; // angled: neither along the branch nor across it
      const P = [[g.x1, g.y1], [g.x2, g.y2]].map(([x, y]) => {
        const t = (x - E.p[0]) * E.out[0] + (y - E.p[1]) * E.out[1], v = (x - E.p[0]) * -E.out[1] + (y - E.p[1]) * E.out[0];
        return { t, v, onT: Math.abs(T.nrm[0] * x + T.nrm[1] * y - wallR) < 1.5 };
      });
      const [A, B] = P[0].onT ? [P[1], P[0]] : [P[0], P[1]];
      if (!B.onT || A.onT) continue;
      // (from a wall of the branch, short of the main, out wider at the main's wall)
      if (Math.abs(Math.abs(A.v) - E.d / 2) > Math.max(1.5, 0.15 * E.d) || A.t < -1.5 * E.d || A.t > B.t - 0.5) continue;
      if (Math.sign(B.v) !== Math.sign(A.v) || Math.abs(B.v) < Math.abs(A.v) + 0.5) continue;
      // (round 7) not one stroke of an X - a damper's or a riser's box drawn on the main beside the end, its corner by
      // the branch's wall: a shoe's flare crosses no other slanted line
      if (xCrossed(g, i, E.out)) continue;
      // (round 7) and the branch's wall stops where the flare starts: a wall running on past it to the main - a duct
      // passing under the main, a symbol's slanted stroke touching its wall - has no shoe
      if (wallRunsOn(E, A, B)) continue;
      const side = Math.sign(B.v), left = [-E.out[1], E.out[0]];
      const along = Math.sign(left[0] * side * T.dir[0] + left[1] * side * T.dir[1]) || 1;
      return { flare: [T.dir[0] * along, T.dir[1] * along] };
    }
    return null;
  };
  // any duct lying square across the way ahead of an end (0..t1), drawn hidden or not
  const between = (E, t1) => {
    for (const [k, X] of stretches.entries()) {
      if (k === E.s || X.dropped) continue;
      const c = X.nrm[0] * E.out[0] + X.nrm[1] * E.out[1];
      if (Math.abs(c) < 0.94) continue;
      const tc = (X.rho - (X.nrm[0] * E.p[0] + X.nrm[1] * E.p[1])) / c;
      if (tc < 0.5 || tc > t1 - 0.5) continue;
      const u = X.dir[0] * (E.p[0] + E.out[0] * tc) + X.dir[1] * (E.p[1] + E.out[1] * tc);
      if (u >= X.u0 - 1 && u <= X.u1 + 1) return k;
    }
    return -1;
  };
  const kindOf = (S, T, big = Math.max(S.dPt, T.dPt)) => (Math.abs(S.dPt - T.dPt) > Math.max(0.6, 0.06 * big) || (S.size && T.size && (S.size.w !== T.size.w || S.size.d !== T.size.d)) ? 'transition' : 'joint');
  for (let i = 0; i < ends.length; i++) {
    const E = ends[i];
    const S = stretches[E.s];
    for (let j = i + 1; j < ends.length; j++) {
      const F = ends[j];
      if (F.s === E.s) continue;
      const T = stretches[F.s];
      // two ducts labelled for different systems (12"x10" SA, 28"x28" RA) do not join end to end
      if (S.sysFrom === 'label' && T.sysFrom === 'label' && S.sys && T.sys && S.sys !== T.sys) continue;
      const gapV = [F.p[0] - E.p[0], F.p[1] - E.p[1]];
      const dist = Math.hypot(gapV[0], gapV[1]);
      const big = Math.max(E.d, F.d);
      if (dist > 3 * big + 2 * ft) continue;
      const dot = E.out[0] * F.out[0] + E.out[1] * F.out[1];
      if (dot < -Math.cos(4 * DEG)) {
        // in line, facing: a joint or a transition
        const ahead = gapV[0] * E.out[0] + gapV[1] * E.out[1];
        const lateral = Math.abs(gapV[0] * -E.out[1] + gapV[1] * E.out[0]);
        if (lateral > Math.abs(E.d - F.d) / 2 + Math.max(2, 0.12 * big)) continue;
        let through = null, crossRels = null;
        // (another duct between the two ends, straight across: they pass under or over it only when drawn so - hidden
        // lines across, or one end inside its walls; else they are two branches tapping it from both sides)
        const xk = ahead <= Math.max(2.6 * big, 14) && ahead > 1 ? between(E, ahead) : -1;
        if (xk >= 0) {
          // (a shoe at either end onto it: two branches tapping it from both sides; else one duct drawn broken where
          // it passes under it)
          const X = stretches[xk];
          const offE = X.nrm[0] * E.p[0] + X.nrm[1] * E.p[1] - X.rho, offF = X.nrm[0] * F.p[0] + X.nrm[1] * F.p[1] - X.rho;
          if (shoeAt(E, X, offE) || shoeAt(F, X, offF)) continue;
          // (drawn hidden through it, or one end inside it: one duct passing it, never tapping it)
          const x = crossings(E, ahead, F);
          if (x.by.length) { through = x.by; crossRels = x.rels; }
        } else if (ahead > Math.max(2.6 * big, 14)) {
          // (or one duct on both sides of another it passes over or under)
          const x = crossings(E, ahead, F);
          // (a transition drawn on the way - 10" into 16" past the duct it passes under - takes its own length of the way:
          // about four times the change of width)
          const slack = Math.max(1.2 * big, 8) + (kindOf(S, T) === 'transition' ? 4 * Math.abs(E.d - F.d) : 0);
          if (!x.by.length || ahead - x.covered > slack) continue;
          through = x.by;
          crossRels = x.rels;
        }
        if (ahead < -2) continue;
        const kind = kindOf(S, T, big);
        cands.push({ kind, from: E, to: F, at: [(E.p[0] + F.p[0]) / 2, (E.p[1] + F.p[1]) / 2], cost: ahead + lateral * 2, through, ...(crossRels ? { crossRels } : {}) });
      } else if (Math.abs(dot) < Math.cos(20 * DEG)) {
        // at an angle: an elbow where the centrelines cross, ahead of both ends
        const X = cross(E.p, E.out, F.p, F.out);
        if (!X) continue;
        const tE = (X[0] - E.p[0]) * E.out[0] + (X[1] - E.p[1]) * E.out[1];
        const tF = (X[0] - F.p[0]) * F.out[0] + (X[1] - F.p[1]) * F.out[1];
        const reach = 2.8 * big + 6;
        // (a mitered elbow's two pieces both run on into its corner: crossing behind both ends; crossing well inside
        // one of them while the other reaches it is a branch into its side - a tap, not an elbow)
        if (tE < -0.6 * E.d || tF < -0.6 * F.d || tE > reach || tF > reach) continue;
        if ((tE < -0.3 * E.d && tF > 0.3 * F.d) || (tF < -0.3 * F.d && tE > 0.3 * E.d)) continue;
        // (an elbow joins one duct: two widths far apart - a 6" runout by a 12" main's end - are less likely one)
        const wide = Math.max(E.d, F.d) / Math.max(1e-6, Math.min(E.d, F.d)) > 1.4 ? 8 : 0;
        cands.push({ kind: 'elbow', from: E, to: F, at: X, angle: Math.acos(Math.max(-1, Math.min(1, -dot))) / DEG, cost: tE + tF + 4 + wide, reachE: Math.max(tE, tF), tE, tF });
      }
    }
  }
  // a line across an end: the duct is capped there (a cap line, its end's own line)
  const capCache = new Map();
  const capLine = (E) => {
    const k = `${E.s}${E.w}`;
    if (capCache.has(k)) return capCache.get(k);
    let cap = false;
    const S = stretches[E.s];
    if (index) {
      for (const i of index.query(E.p[0] - E.d, E.p[1] - E.d, E.p[0] + E.d, E.p[1] + E.d)) {
        const g = segs[i];
        const gx = g.x2 - g.x1, gy = g.y2 - g.y1;
        const L = Math.hypot(gx, gy);
        if (L < 0.75 * E.d || L > 1.4 * E.d + 2) continue;
        if (Math.abs((gx * S.dir[0] + gy * S.dir[1]) / L) > 0.15) continue; // across the duct
        const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
        if (Math.hypot(mx - E.p[0], my - E.p[1]) < Math.max(3, 0.3 * E.d)) { cap = true; break; }
      }
    }
    capCache.set(k, cap);
    return cap;
  };
  // an end cap drawn as its own piece: two lines across the end, close together (a thin closed box)
  const capPieceCache = new Map();
  const capPiece = (E) => {
    const k = `${E.s}${E.w}`;
    if (capPieceCache.has(k)) return capPieceCache.get(k);
    const S = stretches[E.s];
    const across = [];
    if (index) {
      for (const i of index.query(E.p[0] - E.d, E.p[1] - E.d, E.p[0] + E.d, E.p[1] + E.d)) {
        const g = segs[i];
        const gx = g.x2 - g.x1, gy = g.y2 - g.y1;
        const L = Math.hypot(gx, gy);
        if (L < 0.9 * E.d || L > E.d + 1.5 || Math.abs((gx * S.dir[0] + gy * S.dir[1]) / L) > 0.05) continue;
        const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
        const u = (mx - E.p[0]) * E.out[0] + (my - E.p[1]) * E.out[1];
        const v = (mx - E.p[0]) * -E.out[1] + (my - E.p[1]) * E.out[0];
        if (Math.abs(v) < 0.3 * E.d && u > -2 && u < 5) across.push(u);
      }
    }
    // (the outermost two: a collar or a tap's fitting goes on past them toward what it joins)
    const us = [...new Set(across.map((u) => Math.round(u * 10) / 10))].sort((a, b) => a - b).filter((u, i, a) => i === 0 || u - a[i - 1] > 0.3);
    const n = us.length;
    const cap = n >= 2 && us[n - 1] - us[n - 2] < 1.3 && us[n - 2] < 2;
    capPieceCache.set(k, cap);
    return cap;
  };
  // an end the duct goes on past in an elbow: angled duct lines just ahead of it (a radius elbow's arc, a mitered
  // elbow's cheek), within its width
  const turnsOn = (E) => {
    if (!index) return false;
    let n = 0;
    for (const i of index.query(E.p[0] - E.d * 1.5, E.p[1] - E.d * 1.5, E.p[0] + E.d * 1.5, E.p[1] + E.d * 1.5)) {
      const g = segs[i];
      const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
      if (L < 0.2) continue;
      // (neither along it nor across it: an arc's pieces, a miter's cheek - not an end cap's line)
      const c = Math.abs(((g.x2 - g.x1) * E.out[0] + (g.y2 - g.y1) * E.out[1]) / L);
      if (c < 0.2 || c > 0.98) continue;
      for (const [x, y] of [[g.x1, g.y1], [g.x2, g.y2]]) {
        const t = (x - E.p[0]) * E.out[0] + (y - E.p[1]) * E.out[1], v = (x - E.p[0]) * -E.out[1] + (y - E.p[1]) * E.out[0];
        if (t > 0.3 && t < 1.3 * E.d && Math.abs(v) < 1.3 * E.d) { n++; break; }
      }
    }
    return n >= 2;
  };
  // which way an end's elbow turns: +1 / -1 (its angled lines' side, across it), 0 when not clear
  const turnSide = (E) => {
    if (!index) return 0;
    let sv = 0, n = 0;
    for (const i of index.query(E.p[0] - E.d * 1.5, E.p[1] - E.d * 1.5, E.p[0] + E.d * 1.5, E.p[1] + E.d * 1.5)) {
      const g = segs[i];
      const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
      if (L < 0.2) continue;
      const c = Math.abs(((g.x2 - g.x1) * E.out[0] + (g.y2 - g.y1) * E.out[1]) / L);
      if (c < 0.2 || c > 0.98) continue;
      for (const [x, y] of [[g.x1, g.y1], [g.x2, g.y2]]) {
        const t = (x - E.p[0]) * E.out[0] + (y - E.p[1]) * E.out[1], v = (x - E.p[0]) * -E.out[1] + (y - E.p[1]) * E.out[0];
        if (t > 0.3 && t < 1.3 * E.d && Math.abs(v) < 1.3 * E.d) { sv += v; n++; }
      }
    }
    return n >= 2 && Math.abs(sv / n) > 0.25 * E.d ? Math.sign(sv) : 0;
  };
  // taps: an end that runs into the side of another stretch
  for (const E of ends) {
    for (const [k, T] of stretches.entries()) {
      if (k === E.s || T.dropped) continue;
      const u = T.dir[0] * E.p[0] + T.dir[1] * E.p[1];
      if (u < T.u0 - 0.3 * T.dPt || u > T.u1 + 0.3 * T.dPt) continue;
      const r = T.nrm[0] * E.p[0] + T.nrm[1] * E.p[1];
      const off = r - T.rho;
      const gap = Math.abs(off) - T.dPt / 2;
      // (a shoe or a 45-degree tee between them, and the damper past it: about the branch's width, or a foot)
      if (gap > Math.max(1.1 * E.d, 1.2 * ft)) continue;
      // (a narrower duct drawn on over it, its end well inside its walls: into it from above - an elbow down into its
      // top; a duct passing on over it to something beyond does not, below)
      const over = gap < -0.4 * E.d - 1;
      if (over && (gap < -T.dPt / 2 - 1 || E.d > T.dPt - 1)) continue;
      // heading into it
      // (drawn on over it, at or past its centreline: across it either way)
      const toward = [-Math.sign(off) * T.nrm[0], -Math.sign(off) * T.nrm[1]];
      if (over ? Math.abs(E.out[0] * T.nrm[0] + E.out[1] * T.nrm[1]) < 0.6 : E.out[0] * toward[0] + E.out[1] * toward[1] < 0.6) continue;
      // a branch is not wider than its main (its bigger side: a round runout into the narrow side of a deep duct)
      // (a shoe drawn onto it says so whatever the widths: the branch's plan width is not the main's height)
      const shoe = !over && shoeAt(E, T, off);
      const tBig = T.size && T.size.shape === 'rect' ? Math.max(T.size.w, T.size.d) * ft / 12 : T.dPt;
      if (!shoe && E.d > Math.max(T.dPt, tBig) + 1.5) continue;
      if (gap > 1 && capPiece(E)) continue; // an end cap of its own beside it, not into it
      const at = [T.dir[0] * u + T.nrm[0] * T.rho, T.dir[1] * u + T.nrm[1] * T.rho];
      // (round 7) a duct labelled for another system (a supply under a return drawn over it): a supply does not tap a
      // return - the last thing taken, when nothing else (its own duct run on past it, its own main under it) is there
      const S = stretches[E.s];
      const otherSys = S.sysFrom === 'label' && T.sysFrom === 'label' && S.sys && T.sys && S.sys !== T.sys ? 30 : 0;
      if (over) { cands.push({ kind: 'tap', from: E, to: null, stretch: k, at, cost: 10 + Math.abs(gap) + otherSys, over: 'above' }); continue; }
      // (a long way into it - a shoe and a damper - is less sure than an air device just round an elbow)
      // (past the very end of that duct, its own width hanging off it: less likely a tap than a turn)
      const offEnd = u + E.d / 2 > T.u1 + 0.5 || u - E.d / 2 < T.u0 - 0.5 ? 6 : 0;
      cands.push({ kind: 'tap', from: E, to: null, stretch: k, at, cost: (shoe ? 6 : 8) + Math.abs(gap) + (gap > Math.max(1.1 * E.d, 8) ? 10 : 0) + offEnd + otherSys, ...(shoe ? { shoe } : {}) });
    }
  }
  // a runout drawn hidden under a duct on to an air device under it: the end stops at that duct's wall and its walls
  // go on as fine dashes inside it - straight on, or round a hidden elbow along it - to a device drawn dashed there.
  // Follow the dashes (pieces end to end, inside that duct) from the end's mouth: the way they run along the duct is
  // the way the hidden elbow turns, and the device that way, under the duct, is the one it feeds.
  const hiddenTo = (E) => {
    if (!lines || E.d > ft) return null;
    for (const [k, T] of stretches.entries()) {
      if (k === E.s || T.dropped || T.dPt < 1.4 * E.d) continue;
      const c = T.nrm[0] * E.out[0] + T.nrm[1] * E.out[1];
      if (Math.abs(c) < 0.94) continue;
      const off = T.nrm[0] * E.p[0] + T.nrm[1] * E.p[1] - T.rho;
      // (its end on the near wall, heading in)
      if (Math.abs(Math.abs(off) - T.dPt / 2) > 2.5 || Math.sign(off) * c > 0) continue;
      const u0 = T.dir[0] * E.p[0] + T.dir[1] * E.p[1];
      if (u0 < T.u0 + 1 || u0 > T.u1 - 1) continue;
      const inBand = (q) => Math.abs(T.nrm[0] * q[0] + T.nrm[1] * q[1] - T.rho) < T.dPt / 2 - 0.5;
      const fine = (g) => { const w = lines.paths?.[g.p]?.w; const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1); return (w == null || w < 0.6) && L > 0.2 && L < 8; };
      // (the seeds: dashes on the end's two wall lines just inside the duct)
      const seen = new Set(), sides = new Set(), queue = [];
      const r0 = E.d + 4;
      for (const i of lines.index.query(E.p[0] - r0, E.p[1] - r0, E.p[0] + r0, E.p[1] + r0)) {
        const g = lines.segs[i];
        if (!fine(g)) continue;
        const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
        if (Math.abs(((g.x2 - g.x1) * E.out[0] + (g.y2 - g.y1) * E.out[1]) / L) < 0.97) continue;
        const mx = (g.x1 + g.x2) / 2 - E.p[0], my = (g.y1 + g.y2) / 2 - E.p[1];
        const t = mx * E.out[0] + my * E.out[1], v = mx * -E.out[1] + my * E.out[0];
        if (t > 0 && t < E.d + 4 && Math.abs(Math.abs(v) - E.d / 2) < 1) { seen.add(i); sides.add(Math.sign(v)); queue.push(i); }
      }
      if (sides.size < 2) continue; // (both walls dashed)
      const reach = 7 * ft;
      while (queue.length && seen.size < 600) {
        const g = lines.segs[queue.shift()];
        for (const [x, y] of [[g.x1, g.y1], [g.x2, g.y2]]) {
          for (const j of lines.index.query(x - 4, y - 4, x + 4, y + 4)) {
            if (seen.has(j)) continue;
            const h = lines.segs[j];
            if (!fine(h)) continue;
            const m = [(h.x1 + h.x2) / 2, (h.y1 + h.y2) / 2];
            if (!inBand(m) || Math.hypot(m[0] - E.p[0], m[1] - E.p[1]) > reach) continue;
            if (Math.min(Math.hypot(h.x1 - x, h.y1 - y), Math.hypot(h.x2 - x, h.y2 - y)) > 4) continue;
            seen.add(j); queue.push(j);
          }
        }
      }
      if (seen.size < 4) continue;
      // (how far the dashes run along the duct, either way: the farther way is the way it turns; straight on if
      // neither runs on past about the runout's width)
      let lo = 0, hi = 0;
      for (const i of seen) {
        const g = lines.segs[i];
        const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
        if (Math.abs(((g.x2 - g.x1) * T.dir[0] + (g.y2 - g.y1) * T.dir[1]) / L) < 0.97) continue;
        for (const q of [[g.x1, g.y1], [g.x2, g.y2]]) { const du = T.dir[0] * q[0] + T.dir[1] * q[1] - u0; lo = Math.min(lo, du); hi = Math.max(hi, du); }
      }
      const way = Math.max(hi, -lo) < 1.5 * E.d ? 0 : hi > -lo ? 1 : -1;
      const span = way > 0 ? hi : -lo;
      let best = null;
      for (const [dk, d] of devices.entries()) {
        if (d.turnBox) continue;
        const du = T.dir[0] * d.cx + T.dir[1] * d.cy - u0;
        const dn = T.nrm[0] * d.cx + T.nrm[1] * d.cy - T.rho;
        const half = Math.max(d.x1 - d.x0, d.y1 - d.y0) / 2;
        let hit;
        if (way) {
          // (under the duct - its centre within the duct's width - the way the dashes run, about where they stop)
          if (Math.abs(dn) > T.dPt / 2 + half / 2 || du * way < E.d / 2 || du * way > span + half + E.d) continue;
          hit = Math.abs(du * way - span);
        } else {
          // (straight on: under the duct or just past its far wall, in line with the runout)
          if (Math.abs(du) > half + E.d / 2) continue;
          const t = -Math.sign(off) * dn + T.dPt / 2;
          if (t < 0 || t > T.dPt + 2 * half + 4) continue;
          hit = Math.abs(du);
        }
        if (!best || hit < best.hit) best = { device: dk, hit };
      }
      if (best) return { ...best, under: k, way };
    }
    return null;
  };
  for (const E of ends) {
    const h = hiddenTo(E);
    if (!h) continue;
    const d = devices[h.device];
    // (round a hidden elbow: the run turns where it lines up with the device, along the duct it passes under)
    let via = null;
    if (h.way) {
      const t = Math.max(E.d / 2, Math.min(stretches[h.under].dPt, (d.cx - E.p[0]) * E.out[0] + (d.cy - E.p[1]) * E.out[1]));
      via = [[E.p[0] + E.out[0] * t, E.p[1] + E.out[1] * t]];
    }
    cands.push({ kind: 'device', from: E, to: null, device: h.device, at: [d.cx, d.cy], cost: 10 + h.hit / 8, through: [h.under], hidden: true, crossRels: [{ s: h.under, rel: 'under', at: [d.cx, d.cy] }], ...(via ? { via, elbow: true } : {}) });
  }
  // (round 8) a branch leaving a main's side hidden under a duct that runs along over it, then turning off it to its box:
  // the branch's end stops short of that duct (its elbow round to it), its outer wall runs on in the duct's pen along
  // that duct's edge to the main's side, its inner wall drawn hidden under the duct (a finer pen, or dashed) one width in.
  // The end taps the main there, round the elbow - not the duct it runs under (its end had tapped that duct, a return).
  const hiddenLeg = (E) => {
    if (!index || !lines || E.d > 2 * ft) return null;
    let best = null;
    for (const [k, T] of stretches.entries()) {
      if (k === E.s || T.dropped) continue;
      const c = T.nrm[0] * E.out[0] + T.nrm[1] * E.out[1];
      if (Math.abs(c) < 0.94) continue;
      const off = T.nrm[0] * E.p[0] + T.nrm[1] * E.p[1] - T.rho;
      const s = Math.sign(off);
      if (s * c > 0 || Math.abs(off) <= T.dPt / 2) continue; // (outside it, heading in)
      if (Math.abs(off) - T.dPt / 2 > 2 * E.d + 2) continue;
      const uE = T.dir[0] * E.p[0] + T.dir[1] * E.p[1];
      if (uE < T.u0 - E.d || uE > T.u1 + E.d) continue;
      // the outer wall: the duct pen's pieces along T between its near wall (less half a branch) and the end, joined
      const R = 8 * ft;
      const pieces = [];
      for (const i of index.query(E.p[0] - R, E.p[1] - R, E.p[0] + R, E.p[1] + R)) {
        const g = segs[i];
        const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
        if (L < 1 || Math.abs(((g.x2 - g.x1) * T.dir[0] + (g.y2 - g.y1) * T.dir[1]) / L) < 0.995) continue;
        const r = (T.nrm[0] * (g.x1 + g.x2) + T.nrm[1] * (g.y1 + g.y2)) / 2 - T.rho;
        // (outside T's near wall - never T's own - and short of the end)
        if (s * r < T.dPt / 2 + 0.5 || s * r > Math.abs(off) - 1) continue;
        const a = T.dir[0] * g.x1 + T.dir[1] * g.y1, b = T.dir[0] * g.x2 + T.dir[1] * g.y2;
        pieces.push({ r, u0: Math.min(a, b), u1: Math.max(a, b) });
      }
      pieces.sort((p, q) => p.r - q.r || p.u0 - q.u0);
      const walls = [];
      for (const p of pieces) {
        const w = walls.find((x) => Math.abs(x.r - p.r) < 0.4 && p.u0 <= x.u1 + 1.5 && p.u1 >= x.u0 - 1.5);
        if (w) { w.u0 = Math.min(w.u0, p.u0); w.u1 = Math.max(w.u1, p.u1); } else walls.push({ ...p });
      }
      for (const W of walls) {
        for (const way of [1, -1]) {
          const near = way > 0 ? W.u0 - uE : uE - W.u1; // (from the end's middle line round its elbow)
          if (near < 0.3 * E.d || near > 2.2 * E.d) continue;
          const far = way > 0 ? W.u1 : W.u0;
          if (Math.abs(far - uE) < 2 * E.d) continue;
          // its inner wall one width in, hidden under T: along most of it
          const ri = W.r - s * E.d;
          if (Math.abs(ri) > T.dPt / 2 - 0.5) continue;
          const mid = [T.dir[0] * (W.u0 + W.u1) / 2 + T.nrm[0] * (T.rho + ri), T.dir[1] * (W.u0 + W.u1) / 2 + T.nrm[1] * (T.rho + ri)];
          const rr = (W.u1 - W.u0) / 2 + 2;
          let cov = 0;
          for (const i of lines.index.query(mid[0] - rr, mid[1] - rr, mid[0] + rr, mid[1] + rr)) {
            const g = lines.segs[i];
            const P = lines.paths?.[g.p];
            const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
            if (L < 0.3 || !(P?.dash || (P?.w ?? 0) < 0.6) || Math.abs(((g.x2 - g.x1) * T.dir[0] + (g.y2 - g.y1) * T.dir[1]) / L) < 0.995) continue;
            const r = (T.nrm[0] * (g.x1 + g.x2) + T.nrm[1] * (g.y1 + g.y2)) / 2 - T.rho;
            if (Math.abs(r - ri) > Math.max(1, 0.15 * E.d)) continue;
            const a = T.dir[0] * g.x1 + T.dir[1] * g.y1, b = T.dir[0] * g.x2 + T.dir[1] * g.y2;
            cov += Math.max(0, Math.min(Math.max(a, b), W.u1) - Math.max(Math.min(a, b), W.u0));
          }
          if (cov < 0.5 * (W.u1 - W.u0)) continue;
          // the main: a duct square to T whose side the outer wall runs to, the branch's middle within its length
          const rc = W.r - (s * E.d) / 2;
          for (const [m, M] of stretches.entries()) {
            if (m === k || m === E.s || M.dropped || Math.abs(M.dir[0] * T.nrm[0] + M.dir[1] * T.nrm[1]) < 0.94) continue;
            const uW = T.dir[0] * (M.a[0] + M.b[0]) / 2 + T.dir[1] * (M.a[1] + M.b[1]) / 2 - (way * M.dPt) / 2;
            if (Math.abs(far - uW) > 2) continue;
            const P = [T.dir[0] * uW + T.nrm[0] * (T.rho + rc), T.dir[1] * uW + T.nrm[1] * (T.rho + rc)];
            const um = M.dir[0] * P[0] + M.dir[1] * P[1];
            // (within its length, or just past its end where it changes size under the duct crossing it)
            const outBy = Math.max(0, M.u0 - um, um - M.u1);
            if (outBy > M.dPt) continue;
            const corner = [T.dir[0] * uE + T.nrm[0] * (T.rho + rc), T.dir[1] * uE + T.nrm[1] * (T.rho + rc)];
            const cost = 7 + Math.abs(far - uW) + outBy / 4;
            if (!best || cost < best.cost) best = { kind: 'tap', from: E, to: null, stretch: m, at: P, via: [corner], through: [k], hidden: true, cost };
          }
        }
      }
    }
    return best;
  };
  for (const E of ends) { const h = hiddenLeg(E); if (h) cands.push(h); }
  // devices: an end on (or at) an air device
  for (const E of ends) {
    for (const [k, d] of devices.entries()) {
      if (d.turnBox) continue;
      const out = Math.max(d.x0 - E.p[0], 0, E.p[0] - d.x1) + Math.max(d.y0 - E.p[1], 0, E.p[1] - d.y1);
      const near = Math.max(4, 0.4 * E.d);
      if (out <= near) { cands.push({ kind: 'device', from: E, to: null, device: k, at: [d.cx, d.cy], cost: 12 + out }); continue; }
      // (just round an elbow: beside the way ahead, within about two widths, the elbow's lines drawn past the end)
      // (a runout: a foot wide at most, narrower than the device)
      if (out <= 2 * E.d + 4 && E.d <= ft && Math.min(d.x1 - d.x0, d.y1 - d.y0) >= 1.2 * E.d) {
        const c = [d.cx - E.p[0], d.cy - E.p[1]];
        // (on the side the elbow turns to)
        const sd = turnSide(E), lat = c[0] * -E.out[1] + c[1] * E.out[0];
        if (c[0] * E.out[0] + c[1] * E.out[1] >= -0.5 * E.d && turnsOn(E) && !(sd && Math.abs(lat) > E.d / 2 && Math.sign(lat) !== sd)) { cands.push({ kind: 'device', from: E, to: null, device: k, at: [d.cx, d.cy], cost: 12 + out, elbow: true }); continue; }
      }
      // (beyond a duct it passes over or under: straight ahead, the way there all but the crossing)
      if (out > 4 * ft) continue;
      const tIn = rayBox(E.p, E.out, d);
      if (tIn == null || tIn > 4 * ft) continue;
      const x = crossings(E, tIn);
      // (drawn hidden on to it, nothing crossed: lines across the way, the duct's width long)
      if (!x.by.length && tIn <= 2.5 * ft && ticks(E, 0, tIn) >= 2) { cands.push({ kind: 'device', from: E, to: null, device: k, at: [d.cx, d.cy], cost: 12 + tIn / 2 }); continue; }
      // (the device beyond it, not under it; its hidden stubs either side of it and the neck's collar left over)
      if (!x.by.length || tIn - x.covered > Math.max(6, 0.8 * E.d) || tIn < x.last - 1) continue;
      cands.push({ kind: 'device', from: E, to: null, device: k, at: [d.cx, d.cy], cost: 12 + tIn - x.covered, through: x.by, crossRels: x.rels });
    }
  }
  // one duct passing under a narrower one stacked on top of it in plan: two ends of the same width facing each other
  // on one centreline, the way between them drawn as narrower duct on that same centreline (the duct on top hides it)
  for (let i = 0; i < ends.length; i++) {
    const E = ends[i];
    for (let j = i + 1; j < ends.length; j++) {
      const F = ends[j];
      if (F.s === E.s || Math.abs(E.d - F.d) > 1.2) continue;
      if (E.out[0] * F.out[0] + E.out[1] * F.out[1] > -0.999) continue;
      const g = [F.p[0] - E.p[0], F.p[1] - E.p[1]];
      const ahead = g[0] * E.out[0] + g[1] * E.out[1];
      if (ahead < 3 * E.d || ahead > 30 * ft || Math.abs(g[0] * -E.out[1] + g[1] * E.out[0]) > 1.5) continue;
      const by = [];
      let covered = 0;
      for (const [k, X] of stretches.entries()) {
        if (k === E.s || k === F.s || X.dropped || X.dPt > 0.9 * E.d) continue;
        if (Math.abs(X.dir[0] * E.out[0] + X.dir[1] * E.out[1]) < 0.999) continue;
        const m = [(X.a[0] + X.b[0]) / 2 - E.p[0], (X.a[1] + X.b[1]) / 2 - E.p[1]];
        if (Math.abs(m[0] * -E.out[1] + m[1] * E.out[0]) > 1.5) continue;
        const ta = (X.a[0] - E.p[0]) * E.out[0] + (X.a[1] - E.p[1]) * E.out[1], tb = (X.b[0] - E.p[0]) * E.out[0] + (X.b[1] - E.p[1]) * E.out[1];
        const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(ahead, Math.max(ta, tb));
        if (hi - lo < 1) continue;
        covered += hi - lo;
        by.push(k);
      }
      if (!by.length || covered < 0.8 * ahead) continue;
      const S = stretches[E.s], T = stretches[F.s];
      const kind = S.size && T.size && (S.size.w !== T.size.w || S.size.d !== T.size.d) ? 'transition' : 'joint';
      cands.push({ kind, from: E, to: F, at: [(E.p[0] + F.p[0]) / 2, (E.p[1] + F.p[1]) / 2], cost: 9, through: by, stacked: true, crossRels: by.map((k) => ({ s: k, rel: 'under', at: [(E.p[0] + F.p[0]) / 2, (E.p[1] + F.p[1]) / 2] })) });
    }
  }
  // a narrow end in line with a much wider one, and round an elbow from a duct its own width: the elbow (the narrow
  // duct turning, drawn over the wide one where they stack in plan), not a big reducer in line
  for (const c of cands) {
    if (c.kind !== 'transition' || !c.to || c.cost === Infinity) continue;
    const [N, W] = c.from.d < c.to.d ? [c.from, c.to] : [c.to, c.from];
    if (W.d < 1.4 * N.d) continue;
    const alt = cands.some((e) => e.kind === 'elbow' && e.cost !== Infinity && e.cost < c.cost + 10 && [e.from, e.to].some((x) => x.s === N.s && x.w === N.w) && Math.abs((e.from.s === N.s && e.from.w === N.w ? e.to : e.from).d - N.d) <= 0.1 * N.d + 0.5);
    if (alt) c.cost += 10;
  }
  // an elbow onto one of two ends in line with each other (a joint or a transition between them): the other duct of
  // the elbow comes into the side of that fitting (a tee off it), not round a corner at the first duct's end
  const inLine = new Map();
  for (const c of cands) if ((c.kind === 'joint' || c.kind === 'transition') && c.to && !c.stacked) for (const [X, Z] of [[c.from, c.to], [c.to, c.from]]) (inLine.get(`${X.s}${X.w}`) || inLine.set(`${X.s}${X.w}`, []).get(`${X.s}${X.w}`)).push(Z);
  for (const c of cands.slice()) {
    if (c.kind !== 'elbow' || c.cost === Infinity) continue;
    for (const [X, Y] of [[c.from, c.to], [c.to, c.from]]) {
      const Zs = inLine.get(`${X.s}${X.w}`) || [];
      const Z = Zs.find((z) => {
        const span = (z.p[0] - X.p[0]) * X.out[0] + (z.p[1] - X.p[1]) * X.out[1];
        const g = [Y.p[0] - X.p[0], Y.p[1] - X.p[1]];
        const t = g[0] * X.out[0] + g[1] * X.out[1], side = Math.abs(g[0] * -X.out[1] + g[1] * X.out[0]);
        // (a branch narrower than both)
        return span > 2 && Y.d <= 0.8 * Math.min(X.d, z.d) && t > -1 && t < span + 1 && side <= Math.max(X.d, z.d) / 2 + Y.d + 4 && Math.abs(Y.out[0] * X.out[0] + Y.out[1] * X.out[1]) < 0.5;
      });
      if (!Z) continue;
      const t = (Y.p[0] - X.p[0]) * X.out[0] + (Y.p[1] - X.p[1]) * X.out[1];
      c.cost = Infinity;
      cands.push({ kind: 'tap', from: Y, to: null, stretch: X.s, at: [X.p[0] + X.out[0] * t, X.p[1] + X.out[1] * t], cost: 6, fitting: true });
      break;
    }
  }
  // two ends that join each other and both touch the same air device: one duct passing over it (an elbow over a
  // diffuser's box), not two ducts into one device
  const devOf = new Map();
  for (const c of cands) if (c.kind === 'device') (devOf.get(`${c.from.s}${c.from.w}`) || devOf.set(`${c.from.s}${c.from.w}`, new Set()).get(`${c.from.s}${c.from.w}`)).add(c.device);
  for (const c of cands) {
    if (!c.to || (c.kind !== 'elbow' && c.kind !== 'joint' && c.kind !== 'transition')) continue;
    // (one duct: about one width, its ends close)
    if (Math.abs(c.from.d - c.to.d) > 1.5 || Math.hypot(c.from.p[0] - c.to.p[0], c.from.p[1] - c.to.p[1]) > 1.5 * Math.max(c.from.d, c.to.d) + 2) continue;
    const a = devOf.get(`${c.from.s}${c.from.w}`), b = devOf.get(`${c.to.s}${c.to.w}`);
    if (a && b && [...a].some((k) => b.has(k))) c.cost = Math.min(c.cost, 5);
  }
  // an end that passes over or under a duct to something beyond it does not tap that duct
  const passes = new Map();
  for (const c of cands) if (c.through) for (const e of [c.from, c.to]) if (e) for (const k of c.through) passes.set(`${e.s}${e.w}>${k}`, true);
  // (a shoe drawn at its wall says the end taps it: nothing passes over or under a duct its end has a shoe onto)
  const shoeOn = new Set(cands.filter((c) => c.kind === 'tap' && c.shoe).map((c) => `${c.from.s}${c.from.w}>${c.stretch}`));
  for (const c of cands) {
    if (c.kind === 'tap' && !c.shoe && passes.has(`${c.from.s}${c.from.w}>${c.stretch}`)) c.cost = Infinity;
    if (c.through && [c.from, c.to].some((e) => e && c.through.some((k) => shoeOn.has(`${e.s}${e.w}>${k}`)))) c.cost = Infinity;
  }
  // a link onto a VAV box's casing is the other end's 'vav' (the casing is the box, not a run)
  for (const c of cands) {
    const vs = c.to && stretches[c.to.s].vav ? c.to : stretches[c.from.s].vav && c.to ? c.from : null;
    if (c.kind === 'tap' && stretches[c.stretch].vav) { c.kind = 'vav'; c.vav = { tag: stretches[c.stretch].vav, x: c.at[0], y: c.at[1] }; c.cost += 1; continue; }
    if (!vs) continue;
    // a box joins its ducts in line; an elbow onto its casing is a duct turning beside it, unless tight to its end
    // (round 8: never a dual duct box's - its ducts join it in line or on its sides, the casing's ends are closed: a
    // duct turning past a box drawn across its ducts was read as its discharge)
    if (c.kind === 'elbow' && (c.reachE > Math.max(c.from.d, c.to.d) || stretches[vs.s].vavDual)) { c.cost = Infinity; continue; }
    const other = vs === c.to ? c.from : c.to;
    if (stretches[other.s].vav) continue;
    c.kind = 'vav'; c.vav = { tag: stretches[vs.s].vav, x: c.at[0], y: c.at[1] };
    c.from = other; c.to = null;
  }
  // greedy: cheapest first, an end takes one link (a stretch's side takes many taps)
  cands.sort((a, b) => a.cost - b.cost);
  const taken = new Map();
  const key = (e) => `${e.s}${e.w}`;
  const links = [];
  for (const c of forced.links) {
    taken.set(key(c.from), c);
    if (c.to) taken.set(key(c.to), c);
    links.push(c);
  }
  // an end at a turn box on an air device's spot links to that device only
  for (const c of cands) if (forced.deviceOnly.has(key(c.from)) && (c.kind !== 'device' || c.to)) c.cost = Infinity;
  const hiddenDev = new Set(); // (one hidden runout to a device)
  for (const c of cands) {
    if (c.cost === Infinity) continue;
    if (taken.has(key(c.from)) || (c.to && taken.has(key(c.to)))) continue;
    if (c.hidden && hiddenDev.has(c.device)) continue;
    if (c.hidden) hiddenDev.add(c.device);
    taken.set(key(c.from), c);
    if (c.to) taken.set(key(c.to), c);
    links.push(c);
  }
  // a branch into the very end of a duct whose end joins nothing else: the duct turns into the branch there (an
  // elbow, the main's end and the branch one duct), not a capped end with a tap beside it
  for (const c of links.slice()) {
    if (c.kind !== 'tap' || c.over) continue;
    const T = stretches[c.stretch];
    const u = T.dir[0] * c.at[0] + T.dir[1] * c.at[1];
    for (const w of ['a', 'b']) {
      const uEnd = w === 'a' ? T.u0 : T.u1;
      if (Math.abs(u - uEnd) > 0.6 * T.dPt) continue;
      const k2 = `${c.stretch}${w}`;
      if (taken.has(k2)) continue; // its end is taken by something else
      const F = ends.find((e) => e.s === c.stretch && e.w === w);
      const dot = F.out[0] * c.from.out[0] + F.out[1] * c.from.out[1];
      if (Math.abs(dot) > Math.cos(60 * DEG)) continue; // at an angle to it
      c.kind = 'elbow'; c.to = F; c.at = [T.dir[0] * uEnd + T.nrm[0] * T.rho, T.dir[1] * uEnd + T.nrm[1] * T.rho]; c.angle = 90; delete c.stretch;
      taken.set(k2, c);
      break;
    }
  }
  // a VAV box whose casing was not found (drawn on as the outlet duct, the same width): the change of size nearest its
  // label (within 5 feet) is the box - the run is cut there, the inlet ending at the box and the outlet starting there
  for (const v of boxless) {
    // a casing guessed by markVavs that no duct reaches at both ends is doubtful: a change of size near the label wins
    // (a short piece beside the box - its controls - can pass for one); and a duct changing size right at a guessed
    // casing (within 2.5 feet) runs through the box itself: the box is there
    const onCasing = links.filter((l) => l.kind === 'vav' && l.vav?.tag === v.tag);
    const trans = (l) => l.to && l.kind === 'transition';
    const through = v.box && v.box.stretch != null
      ? links.filter((l) => trans(l) && Math.hypot(l.at[0] - v.box.x, l.at[1] - v.box.y) < 2.5 * ft).sort((a, b) => Math.hypot(a.at[0] - v.box.x, a.at[1] - v.box.y) - Math.hypot(b.at[0] - v.box.x, b.at[1] - v.box.y))[0]
      : null;
    // the surest sign: within 7 feet of the label, a duct as wide as the schedule's inlet (within an inch and a half)
    // runs into something wider - the box
    if (v.box && v.box.stretch != null && onCasing.length >= 2 && !through) continue; // a casing both ducts reach
    const inletIn = vavInlets.get(v.tag);
    const vp = vavPoint(v); // (where its tag's leader ends, when it has one)
    let inlet = null, bi = 7 * ft;
    if (inletIn > 0) {
      for (const l of links) {
        if (!l.to || (l.kind !== 'transition' && l.kind !== 'joint')) continue;
        const [wa, wb] = [stretches[l.from.s].wIn, stretches[l.to.s].wIn];
        const nar = Math.abs(wa - inletIn) <= 1.5 && wb > wa + 1.5 ? l.from : Math.abs(wb - inletIn) <= 1.5 && wa > wb + 1.5 ? l.to : null;
        if (!nar) continue;
        const dd = Math.hypot(l.at[0] - vp[0], l.at[1] - vp[1]);
        if (dd < bi) { bi = dd; inlet = l; }
      }
    }
    if (!inlet && v.box && v.box.stretch == null) continue;
    let best = inlet || through || null, bd = 5 * ft;
    if (!best) {
      for (const l of links) {
        if (!l.to || (l.kind !== 'transition' && l.kind !== 'joint')) continue;
        const dd = Math.hypot(l.at[0] - vp[0], l.at[1] - vp[1]) + (l.kind === 'joint' ? 1.5 * ft : 0);
        if (dd < bd) { bd = dd; best = l; }
      }
    }
    if (!best) continue;
    if (v.box && v.box.stretch != null) {
      stretches[v.box.stretch].vav = null;
      for (const l of onCasing) { links.splice(links.indexOf(l), 1); taken.delete(key(l.from)); }
    }
    links.splice(links.indexOf(best), 1);
    for (const e of [best.from, best.to]) {
      const c = { kind: 'vav', from: e, to: null, vav: { tag: v.tag, x: best.at[0], y: best.at[1] }, at: best.at };
      taken.set(key(e), c);
      links.push(c);
    }
    v.box = { x: best.at[0], y: best.at[1], stretch: null, at: best === inlet ? 'inlet' : 'transition' };
  }
  // a casing's end with nothing in line with it: the box's outlet (or inlet) fitting is drawn as a flare the walls do
  // not pair through (a diverging transition, a plenum splitting in two): every free duct end facing it within 2.5 feet
  // ahead and within its width either side joins the box there
  for (const [si, st] of stretches.entries()) {
    if (!st.vav) continue;
    for (const E of endsOf(st, si)) {
      if (taken.has(key(E))) continue;
      const got = [];
      for (const F of ends) {
        if (F.s === si || taken.has(key(F)) || stretches[F.s].vav) continue;
        const T = stretches[F.s];
        if (st.sysFrom === 'label' && T.sysFrom === 'label' && st.sys && T.sys && st.sys !== T.sys) continue;
        if (E.out[0] * F.out[0] + E.out[1] * F.out[1] > -Math.cos(20 * DEG)) continue;
        const g = [F.p[0] - E.p[0], F.p[1] - E.p[1]];
        const ahead = g[0] * E.out[0] + g[1] * E.out[1], lateral = Math.abs(g[0] * -E.out[1] + g[1] * E.out[0]);
        if (ahead < -2 || ahead > 2.5 * ft || lateral > (E.d + F.d) / 2 + 1) continue;
        got.push(F);
      }
      for (const F of got) {
        const c = { kind: 'vav', from: F, to: null, vav: { tag: st.vav, x: E.p[0], y: E.p[1] }, at: E.p };
        taken.set(key(F), c);
        links.push(c);
      }
      if (got.length) taken.set(key(E), { kind: 'vav-end', from: E, to: null, at: E.p });
    }
  }
  // (round 8) a box drawn across its ducts - a dual duct terminal's casing, its two inlets on one long side and its
  // outlet (through its transition) on the other: a free duct end facing a long side, within 2 feet of it and within its
  // length, joins the box
  for (const [si, st] of stretches.entries()) {
    if (!st.vav) continue;
    for (const F of ends) {
      if (F.s === si || taken.has(key(F)) || stretches[F.s].vav) continue;
      const facing = F.out[0] * st.nrm[0] + F.out[1] * st.nrm[1];
      if (Math.abs(facing) < Math.cos(15 * DEG)) continue;
      const u = st.dir[0] * F.p[0] + st.dir[1] * F.p[1];
      if (u < st.u0 - 2 || u > st.u1 + 2) continue;
      const r = st.nrm[0] * F.p[0] + st.nrm[1] * F.p[1] - st.rho;
      if (r * facing >= 0) continue; // outside the casing, pointing at it
      const gap = Math.abs(r) - st.dPt / 2;
      if (gap < -2 || gap > 2 * ft) continue;
      const c = { kind: 'vav', from: F, to: null, vav: { tag: st.vav, x: F.p[0], y: F.p[1] }, at: F.p, across: true };
      taken.set(key(F), c);
      links.push(c);
    }
  }
  // what is left: a duct running on in line into a corner where another turns (a tee: the third duct of an elbow's
  // corner), a VAV box near (its label), a cap line across the end, or open (a turn box no device took: a riser)
  for (const E of ends) {
    if (taken.has(key(E))) continue;
    let corner = null;
    for (const F of ends) {
      if (F.s === E.s) continue;
      const lf = taken.get(key(F));
      if (!lf || lf.kind !== 'elbow') continue;
      const T = stretches[F.s];
      if (E.out[0] * F.out[0] + E.out[1] * F.out[1] > -Math.cos(10 * DEG)) continue; // facing it, in line
      const g = [F.p[0] - E.p[0], F.p[1] - E.p[1]];
      const ahead = g[0] * E.out[0] + g[1] * E.out[1], lateral = Math.abs(g[0] * -E.out[1] + g[1] * E.out[0]);
      if (ahead < -1 || ahead > 1.3 * Math.max(E.d, T.dPt) || lateral > T.dPt / 2) continue;
      if (!corner || ahead < corner.ahead) corner = { F, ahead };
    }
    if (corner) {
      const c = { kind: 'tap', from: E, to: null, stretch: corner.F.s, at: corner.F.p, corner: true };
      taken.set(key(E), c);
      links.push(c);
      continue;
    }
    const sym = symbols.get(key(E));
    if (sym?.kind === 'turn') {
      const c = { kind: 'riser', from: E, to: null, at: sym.center, up: sym.up, ...(sym.size ? { size: sym.size } : {}) };
      taken.set(key(E), c);
      links.push(c);
      continue;
    }
    // round an elbow into the side of a duct beside it (a runout off a main's bottom or top, turning up or down into
    // it): a tap there
    const side = turnSide(E);
    if (side) {
      const n = [-E.out[1] * side, E.out[0] * side];
      let tb = null;
      for (const [k, T] of stretches.entries()) {
        if (k === E.s || T.dropped || Math.abs(T.dir[0] * E.out[0] + T.dir[1] * E.out[1]) < 0.95) continue;
        if (E.d > T.dPt + 1) continue; // (a branch, not wider than the duct it turns into)
        const off = (T.nrm[0] * E.p[0] + T.nrm[1] * E.p[1]) - T.rho;
        const lat = -off * (T.nrm[0] * n[0] + T.nrm[1] * n[1]);
        const u = T.dir[0] * E.p[0] + T.dir[1] * E.p[1];
        if (u < T.u0 - E.d || u > T.u1 + E.d) continue;
        const gap = lat - T.dPt / 2;
        if (lat <= 0 || gap > 1.5 * E.d + 2 || gap < -E.d) continue;
        if (!tb || gap < tb.gap) tb = { k, T, u, gap };
      }
      if (tb) {
        const T = tb.T;
        const c = { kind: 'tap', from: E, to: null, stretch: tb.k, at: [T.dir[0] * tb.u + T.nrm[0] * T.rho, T.dir[1] * tb.u + T.nrm[1] * T.rho], elbow: true };
        taken.set(key(E), c);
        links.push(c);
        continue;
      }
    }
    // a round riser just past it (straight on, or round an elbow - a fire damper between): the duct turns up or down
    // there, into it
    const rz = risers.map((z) => {
      const g = [z.center[0] - E.p[0], z.center[1] - E.p[1]];
      const ahead = g[0] * E.out[0] + g[1] * E.out[1], side = Math.abs(g[0] * -E.out[1] + g[1] * E.out[0]);
      return { z, ahead, side, gap: Math.hypot(g[0], g[1]) - z.r };
    }).filter((q) => q.ahead >= -E.d / 2 && q.gap <= Math.max(2.5 * E.d, 1.5 * ft) && (q.side <= q.z.r || turnsOn(E)))
      .sort((a, b) => a.gap - b.gap)[0];
    if (rz) {
      const c = { kind: 'riser', from: E, to: null, at: rz.z.center, up: rz.z.up, round: true, elbow: rz.side > rz.z.r };
      taken.set(key(E), c);
      links.push(c);
      continue;
    }
    const S = stretches[E.s];
    let vav = null, vd = 7 * ft;
    for (const v of vavs) { const dd = Math.hypot(v.x - E.p[0], v.y - E.p[1]); if (dd < vd) { vd = dd; vav = v; } }
    let cap = false;
    if (index) {
      for (const i of index.query(E.p[0] - E.d, E.p[1] - E.d, E.p[0] + E.d, E.p[1] + E.d)) {
        const g = segs[i];
        const gx = g.x2 - g.x1, gy = g.y2 - g.y1;
        const L = Math.hypot(gx, gy);
        if (L < 0.75 * E.d || L > 1.4 * E.d + 2) continue;
        if (Math.abs((gx * S.dir[0] + gy * S.dir[1]) / L) > 0.15) continue; // across the duct
        const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
        if (Math.hypot(mx - E.p[0], my - E.p[1]) < Math.max(3, 0.3 * E.d)) { cap = true; break; }
      }
    }
    // at the view's cropped edge, not capped: it runs on past the view
    const nearCrop = crop.some((v, k) => v != null && Math.abs(E.p[k % 2] - v) <= Math.max(3, E.d / 2 + 1.5));
    if (!cap && nearCrop) {
      const c = { kind: 'continues', from: E, to: null, at: E.p, crop: true };
      taken.set(key(E), c);
      links.push(c);
      continue;
    }
    const c = vav && !cap ? { kind: 'vav', from: E, to: null, vav, at: [vav.x, vav.y] } : { kind: cap ? 'cap' : 'open', from: E, to: null, at: E.p };
    taken.set(key(E), c);
    links.push(c);
  }
  return { links, endLink: (s, w) => taken.get(`${s}${w}`) || null };
}

/** The links the end symbols settle: { links, deviceOnly: Set(end key) }. */
function forcedEnds(stretches, ends, symbols, devices) {
  const key = (e) => `${e.s}${e.w}`;
  const links = [];
  const deviceOnly = new Set();
  const turns = [];
  for (const E of ends) {
    const sym = symbols.get(key(E));
    if (!sym) continue;
    if (sym.kind === 'break') links.push({ kind: 'continues', from: E, to: null, at: E.p });
    else if (sym.kind === 'turn') turns.push({ E, sym });
  }
  // two ends sharing one turn box: one duct changing level there
  const done = new Set();
  for (let i = 0; i < turns.length; i++) {
    if (done.has(i)) continue;
    const A = turns[i];
    let j = -1;
    for (let k = i + 1; k < turns.length; k++) {
      if (done.has(k) || turns[k].E.s === A.E.s) continue;
      if (Math.hypot(turns[k].sym.center[0] - A.sym.center[0], turns[k].sym.center[1] - A.sym.center[1]) < 2) { j = k; break; }
    }
    if (j < 0) continue;
    const B = turns[j];
    done.add(i); done.add(j);
    const dot = A.E.out[0] * B.E.out[0] + A.E.out[1] * B.E.out[1];
    const S = stretches[A.E.s], T = stretches[B.E.s];
    const inLine = dot < -Math.cos(20 * DEG);
    const kind = inLine ? (Math.abs(S.dPt - T.dPt) > 0.6 ? 'transition' : 'joint') : 'elbow';
    links.push({ kind, from: A.E, to: B.E, at: A.sym.center, rise: A.sym.up ? 'up' : 'down', angle: inLine ? 0 : Math.acos(Math.max(-1, Math.min(1, -dot))) / DEG });
  }
  // one end at a turn box over another duct: into its side from above (or below)
  for (let i = 0; i < turns.length; i++) {
    if (done.has(i)) continue;
    const { E, sym } = turns[i];
    const [x, y] = sym.center;
    // another duct's end at the same corner, square to it: one duct turning there and changing level (a round elbow
    // drawn as its circle)
    const used = new Set(links.flatMap((l) => [l.from, l.to].filter(Boolean).map(key)));
    const F = ends.filter((f) => f.s !== E.s && !used.has(key(f)) && Math.abs(f.out[0] * E.out[0] + f.out[1] * E.out[1]) < 0.5
      && Math.hypot(f.p[0] - x, f.p[1] - y) <= 0.75 * Math.max(E.d, f.d) + 1 && (x - f.p[0]) * f.out[0] + (y - f.p[1]) * f.out[1] > -1)
      .sort((a, b) => Math.hypot(a.p[0] - x, a.p[1] - y) - Math.hypot(b.p[0] - x, b.p[1] - y))[0];
    if (F) {
      links.push({ kind: 'elbow', from: E, to: F, at: [x, y], rise: sym.up ? 'up' : 'down', angle: 90 });
      done.add(i);
      continue;
    }
    let best = null;
    for (const [k, T] of stretches.entries()) {
      if (k === E.s || T.vav) continue;
      if (Math.abs(T.dir[0] * E.out[0] + T.dir[1] * E.out[1]) > 0.97 && Math.abs(T.nrm[0] * x + T.nrm[1] * y - T.rho) < 1) continue; // its own line
      const u = T.dir[0] * x + T.dir[1] * y, r = T.nrm[0] * x + T.nrm[1] * y;
      if (Math.abs(r - T.rho) > T.dPt / 2 + 1) continue;
      const beyond = u < T.u0 ? T.u0 - u : u > T.u1 ? u - T.u1 : 0;
      // past its end only in a gap the same duct runs on beyond (a wall broken where something crosses it)
      if (beyond > 1 && !stretches.some((T2, k2) => k2 !== k && k2 !== E.s && Math.abs(T2.dir[0] * T.dir[0] + T2.dir[1] * T.dir[1]) > 0.999
        && Math.abs(T2.rho * (T2.dir[0] * T.dir[0] + T2.dir[1] * T.dir[1]) - T.rho) < 1.5 && Math.abs(T2.dPt - T.dPt) < 0.35 * T.dPt
        && ((u > T.u1 && T2.u0 * Math.sign(T2.dir[0] * T.dir[0] + T2.dir[1] * T.dir[1]) >= u - 1) || (u < T.u0 && T2.u1 * Math.sign(T2.dir[0] * T.dir[0] + T2.dir[1] * T.dir[1]) <= u + 1))
        && Math.abs(u - (u > T.u1 ? T.u1 : T.u0)) < 3 * T.dPt)) continue;
      if (T.dPt < 0.9 * E.d) continue; // a branch drops into a duct at least its width
      const cost = beyond + Math.abs(r - T.rho);
      if (!best || cost < best.cost) best = { k, T, u, cost };
    }
    if (best) {
      const T = best.T;
      links.push({ kind: 'tap', from: E, to: null, stretch: best.k, at: [T.dir[0] * best.u + T.nrm[0] * T.rho, T.dir[1] * best.u + T.nrm[1] * T.rho], over: sym.up ? 'below' : 'above' });
      done.add(i);
      continue;
    }
    // on an air device's spot: the device (a return grille in the ceiling under the duct's end)
    if (devices.some((d) => x >= d.x0 - 1 && x <= d.x1 + 1 && y >= d.y0 - 1 && y <= d.y1 + 1 && d.letter)) { deviceOnly.add(key(E)); continue; }
    // else a riser: up or down to another level
    links.push({ kind: 'riser', from: E, to: null, at: sym.center, up: sym.up, ...(sym.size ? { size: sym.size } : {}) });
  }
  return { links, deviceOnly };
}

/**
 * Sizes and systems carried along: a stretch with no label of its own takes the size of the labelled stretch it joins
 * (in line or round an elbow, same drawn width) and the system of anything it joins.
 */
export function carrySizes(stretches, links) {
  const adj = stretches.map(() => []);
  for (const l of links) {
    if (!l.to) continue;
    // in line or round an elbow; a "transition" between widths within the carrying tolerance below is one duct
    if (l.kind === 'joint' || l.kind === 'elbow' || l.kind === 'transition') { adj[l.from.s].push(l.to.s); adj[l.to.s].push(l.from.s); }
  }
  // sizes: breadth first from every labelled stretch
  const q = [];
  stretches.forEach((s, i) => { if (s.size) { s.sizeFrom = 'label'; q.push(i); } });
  while (q.length) {
    const i = q.shift();
    for (const j of adj[i]) {
      const t = stretches[j];
      // the same drawn width (within an inch and a quarter: a duct is drawn its exact width, a fitting box an inch over)
      const off = t.wIn != null && stretches[i].wIn != null ? Math.abs(t.wIn - stretches[i].wIn) > 1.25 : Math.abs(t.dPt - stretches[i].dPt) > Math.max(0.8, 0.08 * t.dPt);
      if (t.size || off) continue;
      t.size = { ...stretches[i].size };
      t.sizeFrom = 'carried';
      q.push(j);
    }
  }
  // a piece with no label of its own past a change of width from a sized one (a transition, a wall stepping in): its
  // drawn width, the neighbour's depth and shape (a 26"/18" flat oval narrowing to a piece drawn 22" wide is 22"/18";
  // round stays round) - to check, not confirmed
  // (sizeW: what the drawing gives when nothing better does - a device's neck or a VAV box's inlet comes first)
  const q3 = [];
  stretches.forEach((s, i) => { if (s.size) q3.push(i); });
  while (q3.length) {
    const i = q3.shift();
    const src = stretches[i].size || stretches[i].sizeW;
    for (const l of links) {
      if (!l.to || (l.kind !== 'transition' && l.kind !== 'joint')) continue;
      const j = l.from.s === i ? l.to.s : l.to.s === i ? l.from.s : null;
      if (j == null) continue;
      const t = stretches[j];
      if (t.size || t.sizeW || t.wIn == null || t.vav) continue;
      const w = t.wIn > 12 ? 2 * Math.round(t.wIn / 2) : Math.max(4, Math.round(t.wIn));
      t.sizeW = src.shape === 'round' ? { shape: 'round', w, d: w } : { shape: src.shape, w, d: src.d };
      q3.push(j);
    }
  }
  // systems: through every kind of join (a tap carries its main's system to the branch)
  const sAdj = stretches.map(() => []);
  for (const l of links) {
    const a = l.from.s, b = l.to ? l.to.s : l.kind === 'tap' ? l.stretch : null;
    if (b == null) continue;
    sAdj[a].push(b); sAdj[b].push(a);
  }
  const q2 = [];
  stretches.forEach((s, i) => { if (s.sys) q2.push(i); });
  while (q2.length) {
    const i = q2.shift();
    for (const j of sAdj[i]) if (!stretches[j].sys) { stretches[j].sys = stretches[i].sys; q2.push(j); }
  }
  return stretches;
}

const CHAIN = new Set(['joint', 'transition', 'elbow', 'offset']);

/**
 * The offsets: two ends of about one width in line, facing, side by side by more than a joint allows (up to about
 * one and a half widths) and up to three widths apart, with angled duct lines between them (the offset's pieces).
 * -> [{ a: { s, w }, b: { s, w }, inner: [stretch indices lying inside it] }]
 */
export function offsetsOf(stretches, index, segs) {
  const ends = stretches.flatMap((st, i) => endsOf(st, i));
  const out = [];
  const used = new Set();
  const inQuad = (q, P, pad) => {
    // convex quad P (4 points in order), grown by pad
    for (let i = 0; i < 4; i++) {
      const a = P[i], b = P[(i + 1) % 4], c = P[(i + 2) % 4];
      const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
      const side = (p) => (ex * (p[1] - a[1]) - ey * (p[0] - a[0])) / L;
      if (side(q) * Math.sign(side(c)) < -pad) return false;
    }
    return true;
  };
  for (const E of ends) {
    for (const F of ends) {
      if (F.s === E.s || used.has(`${E.s}${E.w}`) || used.has(`${F.s}${F.w}`)) continue;
      if (E.out[0] * F.out[0] + E.out[1] * F.out[1] > -Math.cos(4 * DEG)) continue;
      const S = stretches[E.s], T = stretches[F.s];
      if (S.sysFrom === 'label' && T.sysFrom === 'label' && S.sys && T.sys && S.sys !== T.sys) continue;
      const big = Math.max(E.d, F.d);
      // (an offset with a transition in it: the far duct another width, the angled pieces between them still two lines)
      const diff = Math.abs(E.d - F.d) > Math.max(1.5, 0.15 * big);
      if (diff && big > 2.2 * Math.min(E.d, F.d)) continue;
      const g = [F.p[0] - E.p[0], F.p[1] - E.p[1]];
      const ahead = g[0] * E.out[0] + g[1] * E.out[1];
      const side = g[0] * -E.out[1] + g[1] * E.out[0];
      if (ahead < 0.2 * big || ahead > 3 * big + 6) continue;
      // (0.119.0: or up to three widths when the jog is two radius elbows back to back, drawn in many short chords - a
      // lined return's S-bend out through a wall, 2-1/2 widths over)
      if (Math.abs(side) <= Math.max(2, 0.12 * big) || Math.abs(side) > 3 * big + 2) continue;
      const wide = Math.abs(side) > 1.5 * big + 2;
      const n = [-E.out[1], E.out[0]];
      const P = [[E.p[0] + n[0] * E.d / 2, E.p[1] + n[1] * E.d / 2], [F.p[0] + n[0] * F.d / 2, F.p[1] + n[1] * F.d / 2],
        [F.p[0] - n[0] * F.d / 2, F.p[1] - n[1] * F.d / 2], [E.p[0] - n[0] * E.d / 2, E.p[1] - n[1] * E.d / 2]];
      // the angled lines between them
      let angled = 0;
      if (index) {
        const xs = P.map((q) => q[0]), ys = P.map((q) => q[1]);
        for (const i of index.query(Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1)) {
          const sg = segs[i];
          const L = Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1);
          if (L < 2) continue;
          const c = Math.abs(((sg.x2 - sg.x1) * E.out[0] + (sg.y2 - sg.y1) * E.out[1]) / L);
          if (c > 0.97 || c < 0.26) continue; // neither along nor across: angled
          if (inQuad([sg.x1, sg.y1], P, 1.5) && inQuad([sg.x2, sg.y2], P, 1.5)) angled++;
        }
      }
      if (angled < (wide ? 6 : 2)) continue;
      // (two ducts of different widths: it takes the angled lines of both sides to be one fitting, not two ducts side by side)
      if (diff && angled < 2) continue;
      // (and each angled line has to run corner to corner: the near end's wall to the far end's wall on its own side, not
      // some other duct's slanted lines that happen to lie between)
      if (diff) {
        const tol = Math.max(1.5, 0.15 * big) + 1;
        const near = (q, c) => Math.hypot(q[0] - c[0], q[1] - c[1]) <= tol;
        const hit = (c1, c2) => index.query(Math.min(c1[0], c2[0]) - tol, Math.min(c1[1], c2[1]) - tol, Math.max(c1[0], c2[0]) + tol, Math.max(c1[1], c2[1]) + tol).some((i) => {
          const sg = segs[i], p = [sg.x1, sg.y1], q = [sg.x2, sg.y2];
          return (near(p, c1) && near(q, c2)) || (near(p, c2) && near(q, c1));
        });
        if (!hit(P[0], P[1]) || !hit(P[3], P[2])) continue;
      }
      const inner = [];
      stretches.forEach((st, k) => { if (k !== E.s && k !== F.s && inQuad(st.a, P, 2) && inQuad(st.b, P, 2)) inner.push(k); });
      used.add(`${E.s}${E.w}`); used.add(`${F.s}${F.w}`);
      out.push({ a: { s: E.s, w: E.w }, b: { s: F.s, w: F.w }, inner, ...(diff ? { diff: true } : {}) });
    }
  }
  return out;
}

/**
 * Stretches chained into runs: in-line joints, transitions and elbows continue a run; a tap, a device, a VAV box, a
 * cap or an open end finishes it. Each run starts at its source end (a tap into its main, a VAV outlet) and ends at
 * the far end. -> [{ stretches: [index], parts: [[stretch index]] (one per piece), pts: [[x, y]], sizes: [size | null]
 * (one per piece), start: link,
 * end: link, fittings: [{ kind, at, angle }] }]
 */
export function chainRuns(stretches, links, endLink) {
  const cont = (s, w) => {
    const l = endLink(s, w);
    if (!l || !l.to || !CHAIN.has(l.kind)) return null;
    const other = l.from.s === s && l.from.w === w ? l.to : l.from;
    return { l, other };
  };
  const seen = new Set();
  const runs = [];
  const walk = (s0, w0) => {
    // from end w0 of stretch s0 through the stretch and on
    const items = [];
    let s = s0, w = w0, guard = 0;
    while (s != null && !seen.has(s) && guard++ < 10000) {
      seen.add(s);
      const out = w === 'a' ? 'b' : 'a';
      items.push({ s, inW: w, outW: out });
      const c = cont(s, out);
      if (!c || seen.has(c.other.s)) { items[items.length - 1].endLink = endLink(s, out); break; }
      items[items.length - 1].next = c.l;
      s = c.other.s;
      w = c.other.w;
    }
    return items;
  };
  // a VAV box's casing is no run
  stretches.forEach((st, s) => { if (st.vav || st.dropped) seen.add(s); });
  const startsOf = [];
  stretches.forEach((st, s) => { if (st.vav) return; for (const w of ['a', 'b']) if (!cont(s, w)) startsOf.push([s, w]); });
  for (const [s, w] of startsOf) {
    if (seen.has(s)) continue;
    const items = walk(s, w);
    if (items.length) runs.push({ items, startLink: endLink(s, w) });
  }
  stretches.forEach((st, s) => { if (!seen.has(s)) { const items = walk(s, 'a'); if (items.length) runs.push({ items, startLink: endLink(s, 'a') }); } });
  // the source end first: a tap or a VAV outlet starts a run; a device, a cap or an open end finishes one
  const rank = (l) => (!l ? 3 : l.kind === 'tap' ? 0 : l.kind === 'vav' ? 1 : l.kind === 'riser' ? 0 : l.kind === 'open' ? 2 : 4);
  const out = [];
  for (const r of runs) {
    let { items, startLink } = r;
    let endL = items[items.length - 1].endLink || null;
    if (rank(endL) < rank(startLink)) {
      items = items.slice().reverse().map((it, k, arr) => ({ s: it.s, inW: it.outW, outW: it.inW, next: k < arr.length - 1 ? arr[k + 1].next : undefined }));
      // the links between pieces stay with the piece before them
      const nexts = r.items.map((it) => it.next).filter(Boolean).reverse();
      items.forEach((it, k) => { it.next = nexts[k]; });
      [startLink, endL] = [endL, startLink];
    }
    const pts = [];
    const sizes = [];
    const parts = []; // the stretches of each piece (pieces of one size in line are one)
    const fittings = [];
    const crossed = []; // the ducts it passes over or under, as drawn: [{ s (that duct's stretch), rel, at, stretch (the run's own) }]
    const st0 = stretches[items[0].s];
    const p0 = startLink && (startLink.kind === 'tap' || startLink.kind === 'device' || startLink.kind === 'riser') ? startLink.at : st0[items[0].inW];
    pts.push(p0);
    // (a device just round an elbow: the run turns there)
    // (round a hidden elbow on the way: its corner)
    for (const v of (startLink?.via || []).slice().reverse()) { pts.push(v); sizes.push(st0.size); parts.push([items[0].s]); }
    if ((startLink?.kind === 'device' || startLink?.kind === 'riser' || startLink?.kind === 'tap') && startLink.elbow) { pts.push(st0[items[0].inW]); sizes.push(st0.size); parts.push([items[0].s]); }
    items.forEach((it, k) => {
      const st = stretches[it.s];
      if (k > 0) {
        const l = items[k - 1].next;
        parts.push([items[k - 1].s]);
        if (l.kind === 'elbow') { pts.push(l.at); sizes.push(stretches[items[k - 1].s].size); fittings.push({ kind: 'elbow', at: l.at, angle: Math.round(l.angle) }); } else if (l.kind === 'offset') {
          // the jog: from the end of one straight to the start of the next (the offset piece between)
          const [p, q] = l.from.s === items[k - 1].s ? l.pts : l.pts.slice().reverse();
          // (an offset with a transition in it: the angled piece takes the size it ends at)
          pts.push(p, q); sizes.push(stretches[items[k - 1].s].size, l.diff ? st.size : stretches[items[k - 1].s].size);
          parts.push([items[k - 1].s]); // (the offset piece: the duct before it, its size)
          fittings.push({ kind: 'offset', at: l.at });
        } else {
          // a joint: the run goes straight on; a transition: its middle is where the size changes
          pts.push(l.at); sizes.push(stretches[items[k - 1].s].size);
          // (it passes over or under another duct here: which, as drawn)
          if (l.crossRels?.length) for (const x of l.crossRels) crossed.push({ ...x, stretch: items[k - 1].s });
          if (l.kind === 'transition') fittings.push({ kind: 'transition', at: l.at, from: stretches[items[k - 1].s].size, to: st.size });
        }
      }
    });
    const last = items[items.length - 1];
    const stL = stretches[last.s];
    for (const [l, own] of [[startLink, items[0].s], [endL, last.s]]) if (l?.crossRels?.length) for (const x of l.crossRels) crossed.push({ ...x, stretch: own });
    const pEnd = endL && (endL.kind === 'device' || endL.kind === 'riser' || (endL.kind === 'tap' && (endL.over || endL.elbow))) ? endL.at : stL[last.outW];
    if ((endL?.kind === 'device' || endL?.kind === 'riser' || endL?.kind === 'tap') && endL.elbow) { pts.push(stL[last.outW]); sizes.push(stL.size); parts.push([last.s]); }
    for (const v of endL?.via || []) { pts.push(v); sizes.push(stL.size); parts.push([last.s]); }
    pts.push(pEnd);
    sizes.push(stL.size);
    parts.push([last.s]);
    // straight joints of one size leave a point on the line: drop it
    for (let i = pts.length - 2; i > 0; i--) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const crossV = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const lenV = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
      const sa = sizes[i - 1], sb = sizes[i];
      const sameSize = (!sa && !sb) || (sa && sb && sa.shape === sb.shape && sa.w === sb.w && sa.d === sb.d);
      if (lenV > 0 && Math.abs(crossV) / lenV < 0.01 && sameSize) { pts.splice(i, 1); sizes.splice(i, 1); parts[i - 1].push(...parts[i]); parts.splice(i, 1); }
    }
    // a narrow scrap past a duct's capped or open end (part of a riser's or an end's symbol drawn in double line):
    // unlabelled, under 2 feet, and at most 0.6 of the labelled duct it ends: left off the run
    const scrapAt = (end) => {
      const k = end ? sizes.length - 1 : 0, nb = end ? k - 1 : 1;
      const l = end ? endL : startLink;
      if (sizes.length < 2 || (l && l.kind !== 'open' && l.kind !== 'cap') || sizes[k] || !sizes[nb]) return false;
      // reached through a drawn transition (a taper down to a runout's size): a piece of duct, not a scrap
      const joint = end ? pts[pts.length - 2] : pts[1];
      if (fittings.some((f) => f.kind === 'transition' && Math.hypot(f.at[0] - joint[0], f.at[1] - joint[1]) < 1)) return false;
      const len = parts[k].reduce((a, i) => a + Math.hypot(stretches[i].b[0] - stretches[i].a[0], stretches[i].b[1] - stretches[i].a[1]), 0);
      return len <= 2 * (stretches[parts[k][0]].dPt / Math.max(1e-6, stretches[parts[k][0]].wIn / 12)) && stretches[parts[k][0]].dPt <= 0.6 * stretches[parts[nb][0]].dPt;
    };
    const trimmed = [];
    if (scrapAt(true)) { pts.pop(); sizes.pop(); trimmed.push(...parts.pop()); }
    if (scrapAt(false)) { pts.shift(); sizes.shift(); trimmed.push(...parts.shift()); }
    out.push({ stretches: items.map((it) => it.s).filter((s) => !trimmed.includes(s)), parts, pts, sizes, start: startLink, end: endL, fittings, trimmed, crossed });
  }
  return out;
}

/** Where a ray from p along unit `dir` first enters an axis box {x0,y0,x1,y1} (distance), or null. */
function rayBox(p, dir, b) {
  let t0 = 0, t1 = Infinity;
  for (const [o, v, lo, hi] of [[p[0], dir[0], b.x0, b.x1], [p[1], dir[1], b.y0, b.y1]]) {
    if (Math.abs(v) < 1e-9) { if (o < lo || o > hi) return null; continue; }
    let a = (lo - o) / v, c = (hi - o) / v;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
  }
  return t0 <= t1 ? t0 : null;
}
