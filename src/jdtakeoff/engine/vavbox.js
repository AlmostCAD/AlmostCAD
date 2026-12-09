// VAV boxes on a plan (pure), found by their controls box: on this kind of drawing a VAV box is drawn as a piece of
// the duct (often one double line with its outlet, a line or two across it where the casing ends) with a small
// rectangle of fine lines at its side - the controls enclosure - butting the casing (usually across a short heavy bar).
// The rectangle nearest the box's tag, open (or closed) towards a duct wall within a foot, says which duct is the box
// and where along it the box sits; the lines across that duct near it say where the casing starts and ends.
//
//   controls = { a, b (the rectangle's two sides that run towards the duct: segments), c (the side away from it),
//                cx, cy (its centre), w (across, points), h (along the duct, points), out: [x, y] (towards the duct) }
//   place    = { tag, si (stretch index), u (where along it, the stretch's own measure), at: [x, y], u0, u1 (the
//                casing along the stretch), controls }

const DEG = Math.PI / 180;

const lenOf = (g) => Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
const dirOf = (g) => { const L = lenOf(g) || 1; return [(g.x2 - g.x1) / L, (g.y2 - g.y1) / L]; };
const near = (p, q, tol) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;

/**
 * The controls boxes near a point: three fine lines making a rectangle open on one side (or four, closed), each side
 * 0.6 to 2.6 feet. -> [controls]
 */
export function controlsBoxesNear(x, y, segs, index, thin, { ptPerFt = 9, reach = 10 } = {}) {
  const R = reach * ptPerFt, lo = 0.6 * ptPerFt, hi = 2.6 * ptPerFt;
  // the fine lines near it, pieces of one line joined (a side is often drawn in pieces, broken where something
  // crosses it), duplicates dropped
  const lines = [];
  for (const i of index.query(x - R, y - R, x + R, y + R)) {
    const g = segs[i];
    if (!thin(g) || lenOf(g) < 0.3) continue;
    let th = Math.atan2(g.y2 - g.y1, g.x2 - g.x1);
    if (th < 0) th += Math.PI;
    if (th >= Math.PI - 0.5 * DEG) th = 0;
    const d = [Math.cos(th), Math.sin(th)], n = [-d[1], d[0]];
    const u1 = g.x1 * d[0] + g.y1 * d[1], u2 = g.x2 * d[0] + g.y2 * d[1];
    lines.push({ th, d, n, rho: g.x1 * n[0] + g.y1 * n[1], u0: Math.min(u1, u2), u1: Math.max(u1, u2) });
  }
  lines.sort((a, b) => a.th - b.th || a.rho - b.rho || a.u0 - b.u0);
  const merged = [];
  for (const l of lines) {
    const m = merged.find((q) => Math.abs(q.th - l.th) < 1.5 * DEG && Math.abs(q.rho - l.rho) < 0.4 && l.u0 <= q.u1 + 2.5 && l.u1 >= q.u0 - 2.5);
    if (m) { m.u0 = Math.min(m.u0, l.u0); m.u1 = Math.max(m.u1, l.u1); } else merged.push({ ...l });
  }
  const uniq = merged.filter((m) => m.u1 - m.u0 >= lo && m.u1 - m.u0 <= hi)
    .map((m) => ({ x1: m.d[0] * m.u0 + m.n[0] * m.rho, y1: m.d[1] * m.u0 + m.n[1] * m.rho, x2: m.d[0] * m.u1 + m.n[0] * m.rho, y2: m.d[1] * m.u1 + m.n[1] * m.rho }));
  const out = [];
  const ends = (g) => [[g.x1, g.y1], [g.x2, g.y2]];
  for (const c of uniq) {
    const dc = dirOf(c);
    const [p, q] = ends(c);
    // a side leaving each end of c at a right angle, on the same side of c
    const legs = (pt) => uniq.filter((g) => g !== c && Math.abs(dirOf(g)[0] * dc[0] + dirOf(g)[1] * dc[1]) < Math.sin(4 * DEG) && ends(g).some((e) => near(e, pt, 0.9)));
    for (const a of legs(p)) {
      for (const b of legs(q)) {
        if (a === b) continue;
        const fa = ends(a).find((e) => !near(e, p, 0.9)), fb = ends(b).find((e) => !near(e, q, 0.9));
        if (!fa || !fb) continue;
        const va = [fa[0] - p[0], fa[1] - p[1]], vb = [fb[0] - q[0], fb[1] - q[1]];
        if (va[0] * vb[0] + va[1] * vb[1] <= 0) continue; // both on one side
        const La = Math.hypot(va[0], va[1]), Lb = Math.hypot(vb[0], vb[1]);
        if (Math.abs(La - Lb) > Math.max(1.2, 0.2 * Math.max(La, Lb))) continue;
        const out1 = [(va[0] + vb[0]) / (La + Lb), (va[1] + vb[1]) / (La + Lb)];
        const n = Math.hypot(out1[0], out1[1]) || 1;
        const h = lenOf(c), w = (La + Lb) / 2;
        out.push({ a, b, c, w, h, out: [out1[0] / n, out1[1] / n], cx: (p[0] + q[0]) / 2 + (out1[0] / n) * (w / 2), cy: (p[1] + q[1]) / 2 + (out1[1] / n) * (w / 2), mouth: [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2] });
      }
    }
  }
  return out;
}

/**
 * Where each VAV box sits: for each tag, the controls box nearest it whose open side faces a duct's wall within about a
 * foot (the casing). vavs: [{ tag, x, y }]; stretches: ducts.js stretches; segs/index: the view's linework (fine
 * lines included); ductSegs/ductIndex: the duct pen's lines (the lines across a casing); thin: segment -> fine line?
 * -> [place]
 */
export function placeVavBoxes(stretches, vavs, { segs, index, thin, ductSegs = [], ductIndex = null, ptPerFt = 9, reach = 10 } = {}) {
  const ft = ptPerFt;
  const places = [];
  const used = new Set();
  const offers = [];
  vavs.forEach((v, vi) => {
    // (round 8: from where its tag's leader ends, when it has one)
    const [vx, vy] = v.lead || [v.x, v.y];
    for (const cb of controlsBoxesNear(vx, vy, segs, index, thin, { ptPerFt, reach })) {
      // the heavy bar at its mouth (drawn with the duct's pen, as long as the box's side): the mark of a VAV box's
      // controls on this kind of drawing - a rectangle without one is something else

      const dc = dirOf(cb.c);
      const o = (x, y) => (x - cb.mouth[0]) * cb.out[0] + (y - cb.mouth[1]) * cb.out[1];
      const along = (x, y) => (x - cb.mouth[0]) * dc[0] + (y - cb.mouth[1]) * dc[1];
      let barEnd = null;
      const bars = [];
      if (ductIndex) {
        const R = 1.5 * ft + cb.h;
        for (const i of ductIndex.query(cb.mouth[0] - R, cb.mouth[1] - R, cb.mouth[0] + R, cb.mouth[1] + R)) {
          const g = ductSegs[i];
          const L = lenOf(g);
          if (L < 0.6 * cb.h || L > 1.35 * cb.h + 1) continue;
          const d = dirOf(g);
          if (Math.abs(d[0] * dc[0] + d[1] * dc[1]) < Math.cos(4 * DEG)) continue;
          const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
          const oo = o(mx, my);
          if (oo < -0.45 * cb.w || oo > 0.8 * ft || Math.abs(along(mx, my)) > 0.35 * cb.h + 1) continue;
          bars.push({ oo, L });
        }
      }
      // a bar is drawn as a thick outline: two such lines a little apart (a casing's one wall is not a bar)
      for (const p of bars) for (const q of bars) if (q.oo - p.oo >= 2 && q.oo - p.oo <= 8 && Math.abs(p.L - q.L) <= 0.25 * Math.max(p.L, q.L)) barEnd = Math.max(barEnd ?? -Infinity, q.oo);
      if (barEnd == null) continue;
      const base = Math.max(barEnd, 0); // the bar's far side, or the box's mouth when its sides run past the bar
      // the casing: a duct running across the box's mouth, beyond the bar, its near wall within a foot of it
      for (const [si, st] of stretches.entries()) {
        if (Math.abs(st.dir[0] * cb.out[0] + st.dir[1] * cb.out[1]) > Math.sin(6 * DEG)) continue;
        const uC = st.dir[0] * cb.mouth[0] + st.dir[1] * cb.mouth[1];
        const cen = [st.dir[0] * uC + st.nrm[0] * st.rho, st.dir[1] * uC + st.nrm[1] * st.rho];
        const oc = o(cen[0], cen[1]);
        if (oc <= base + 0.3) continue; // the bar itself (or this side of it)
        const gap = oc - st.dPt / 2 - base;
        if (gap < -1 || gap > 1.0 * ft) continue;
        // along the box's side: the casing is the duct the controls box sits beside the most (its inlet, narrower,
        // can run past the box's end too)
        const uM = st.dir[0] * cb.cx + st.dir[1] * cb.cy;
        const lap = Math.min(st.u1, uM + cb.h / 2) - Math.max(st.u0, uM - cb.h / 2);
        if (lap < 0.25 * cb.h) continue;
        const dist = Math.hypot(cb.cx - vx, cb.cy - vy);
        offers.push({ vi, si, cb, gap, cost: dist + 2 * Math.max(0, gap) - 0.25 * lap * st.dPt / Math.max(1, cb.h), uC: Math.max(st.u0, Math.min(st.u1, uM)) });
      }
    }
  });
  offers.sort((a, b) => a.cost - b.cost);
  const vDone = new Set();
  for (const o of offers) {
    // one controls box, one VAV (the boxes are found anew for each tag: known by where they are)
    const cbKey = `${Math.round(o.cb.cx)},${Math.round(o.cb.cy)}`;
    if (vDone.has(o.vi) || used.has(cbKey)) continue;
    vDone.add(o.vi); used.add(cbKey);
    const st = stretches[o.si];
    const [u0, u1] = casingOf(st, o.uC, o.cb, { ductSegs, ductIndex, ptPerFt });
    const at = [st.dir[0] * o.uC + st.nrm[0] * st.rho, st.dir[1] * o.uC + st.nrm[1] * st.rho];
    const P = (u) => [st.dir[0] * u + st.nrm[0] * st.rho, st.dir[1] * u + st.nrm[1] * st.rho];
    places.push({ tag: vavs[o.vi].tag, vi: o.vi, si: o.si, u: o.uC, at, u0, u1, ends: [P(u0), P(u1)], controls: o.cb });
  }
  // (0.120.0) another family's drawing: the controls drawn as closed boxes in the duct's own pen, hung on the casing's
  // wall (sharing it), 1 to 2.6 ft along it and only 0.3 to 0.8 ft deep, the tag's leader ending at one - a set's five
  // boxes went unread (one placed at its inlet's reducer, 5 ft off)
  if (ductIndex) {
    vavs.forEach((v, vi) => {
      if (vDone.has(vi)) return;
      const [vx, vy] = v.lead || [v.x, v.y];
      let best = null;
      // (within 7 ft of the tag: its leader is not always found, and the tag is written a few feet off the box)
      for (const r of hungBoxesNear(vx, vy, ductSegs, ductIndex, { ptPerFt, reach: Math.min(reach, 7) })) {
        if (used.has(`${Math.round(r.cx)},${Math.round(r.cy)}`)) continue;
        for (const [si, st] of stretches.entries()) {
          // the box's long side along the stretch, on one of its walls, overlapping it along most of the box
          if (Math.abs(st.dir[0] * r.d[0] + st.dir[1] * r.d[1]) < Math.cos(4 * DEG)) continue;
          const rr = st.nrm[0] * r.cx + st.nrm[1] * r.cy;
          const wall = Math.abs(Math.abs(rr - st.rho) - (st.dPt / 2 + r.w / 2));
          if (wall > 1.2) continue;
          const uM = st.dir[0] * r.cx + st.dir[1] * r.cy;
          const lap = Math.min(st.u1, uM + r.h / 2) - Math.max(st.u0, uM - r.h / 2);
          if (lap < 0.6 * r.h) continue;
          const cost = Math.hypot(r.cx - vx, r.cy - vy) + 3 * wall;
          if (!best || cost < best.cost) best = { si, st, r, uM, cost };
        }
      }
      if (!best) return;
      vDone.add(vi); used.add(`${Math.round(best.r.cx)},${Math.round(best.r.cy)}`);
      const { st, si } = best;
      const uC = Math.max(st.u0, Math.min(st.u1, best.uM));
      const cb = { cx: best.r.cx, cy: best.r.cy, h: best.r.h, w: best.r.w, out: best.r.out, c: best.r.c, hung: true };
      const [u0, u1] = casingOf(st, uC, cb, { ductSegs, ductIndex, ptPerFt });
      const P = (u) => [st.dir[0] * u + st.nrm[0] * st.rho, st.dir[1] * u + st.nrm[1] * st.rho];
      places.push({ tag: v.tag, vi, si, u: uC, at: P(uC), u0, u1, ends: [P(u0), P(u1)], controls: cb });
    });
  }
  return places;
}

/**
 * (0.120.0) Closed boxes of the duct's pen near a point, 1 to 2.6 ft long and 0.3 to 0.8 ft deep (a VAV box's controls
 * drawn hung on its casing's wall): [{ cx, cy, d (along the long side), h (long), w (deep), out (from the casing), c }]
 * - out and c are filled by the caller's use only as far as casingOf needs (c: the long side away from the casing).
 */
export function hungBoxesNear(x, y, ductSegs, ductIndex, { ptPerFt = 9, reach = 4 } = {}) {
  const R = reach * ptPerFt;
  const lines = [];
  for (const i of ductIndex.query(x - R, y - R, x + R, y + R)) {
    const g = ductSegs[i];
    const L = lenOf(g);
    if (L < 0.25 * ptPerFt || L > 2.7 * ptPerFt) continue;
    lines.push(g);
  }
  const out = [];
  const seen = new Set();
  const ends = (g) => [[g.x1, g.y1], [g.x2, g.y2]];
  for (const a of lines) {
    const da = dirOf(a), La = lenOf(a);
    if (La < 1.0 * ptPerFt) continue; // a long side
    for (const b of lines) {
      if (b === a) continue;
      const db = dirOf(b);
      if (Math.abs(da[0] * db[0] + da[1] * db[1]) < Math.cos(3 * DEG) || Math.abs(lenOf(b) - La) > 1.2) continue;
      const n = [-da[1], da[0]];
      const off = (b.x1 - a.x1) * n[0] + (b.y1 - a.y1) * n[1];
      const w = Math.abs(off);
      if (w < 0.3 * ptPerFt || w > 0.8 * ptPerFt) continue;
      const ua = [a.x1 * da[0] + a.y1 * da[1], a.x2 * da[0] + a.y2 * da[1]].sort((p, q) => p - q);
      const ub = [b.x1 * da[0] + b.y1 * da[1], b.x2 * da[0] + b.y2 * da[1]].sort((p, q) => p - q);
      if (Math.abs(ua[0] - ub[0]) > 1.2 || Math.abs(ua[1] - ub[1]) > 1.2) continue;
      // closed: a short side across each end
      const across = (pt) => lines.some((c) => c !== a && c !== b && Math.abs(lenOf(c) - w) <= 1.2 && Math.abs(dirOf(c)[0] * da[0] + dirOf(c)[1] * da[1]) < Math.sin(4 * DEG) && ends(c).some((e) => near(e, pt, 1.2)));
      const pa = ends(a);
      if (!across(pa[0]) || !across(pa[1])) continue;
      const cx = (a.x1 + a.x2 + b.x1 + b.x2) / 4, cy = (a.y1 + a.y2 + b.y1 + b.y2) / 4;
      const key = `${Math.round(cx)},${Math.round(cy)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ cx, cy, d: da, h: La, w, out: [n[0] * Math.sign(off || 1), n[1] * Math.sign(off || 1)], c: b });
    }
  }
  return out;
}

/**
 * The casing along its stretch: the stretch itself when short (a casing drawn as its own piece), else from the
 * stretch's end nearest the controls box (when that is within 2.5 feet: the box starts where its inlet joins) to the
 * last of the lines across the duct that come close together from there (the first within 4 feet, each within a foot
 * of the one before, none past 4.5 feet), or, mid-stretch, the lines across it either side of the
 * controls box (else the controls box's own length). -> [u0, u1]
 */
export function casingOf(st, uC, cb, { ductSegs = [], ductIndex = null, ptPerFt = 9 } = {}) {
  const ft = ptPerFt;
  if (st.u1 - st.u0 <= 4.5 * ft) return [st.u0, st.u1];
  // lines across the duct: as long as it is wide (within a fifth), centred on it
  const across = [];
  if (ductIndex) {
    const [x0, x1] = [Math.min(st.a[0], st.b[0]) - st.dPt, Math.max(st.a[0], st.b[0]) + st.dPt];
    const [y0, y1] = [Math.min(st.a[1], st.b[1]) - st.dPt, Math.max(st.a[1], st.b[1]) + st.dPt];
    for (const i of ductIndex.query(x0, y0, x1, y1)) {
      const g = ductSegs[i];
      const L = lenOf(g);
      if (Math.abs(L - st.dPt) > Math.max(1, 0.2 * st.dPt)) continue;
      const d = dirOf(g);
      if (Math.abs(d[0] * st.dir[0] + d[1] * st.dir[1]) > Math.sin(5 * DEG)) continue;
      const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
      if (Math.abs(st.nrm[0] * mx + st.nrm[1] * my - st.rho) > 0.25 * st.dPt) continue;
      const u = st.dir[0] * mx + st.dir[1] * my;
      if (u > st.u0 + 0.2 && u < st.u1 - 0.2) across.push(u);
    }
  }
  across.sort((a, b) => a - b);
  const half = cb.h / 2;
  if (uC - st.u0 <= 2.5 * ft || st.u1 - uC <= 2.5 * ft) {
    const fromA = uC - st.u0 <= st.u1 - uC;
    const e = fromA ? st.u0 : st.u1;
    // the casing's lines across (its end, a flange, a seam) come close together: the first within 4 feet of the end,
    // then each within a foot of the one before (a joint of the outlet further on is not the casing's)
    const dists = across.map((u) => Math.abs(u - e)).filter((x) => x >= Math.abs(uC - e)).sort((a, b) => a - b);
    let reach = null;
    for (const x of dists) {
      if (reach == null ? x > 4 * ft : x - reach > 1 * ft || x > 4.5 * ft) break;
      reach = x;
    }
    const far = reach != null ? (fromA ? e + reach : e - reach) : (fromA ? uC + half : uC - half);
    return fromA ? [st.u0, far] : [far, st.u1];
  }
  const below = across.filter((u) => u <= uC - half + 0.5 && u >= uC - half - 1.5 * ft);
  const above = across.filter((u) => u >= uC + half - 0.5 && u <= uC + half + 1.5 * ft);
  return [below.length ? Math.max(...below) : uC - half, above.length ? Math.min(...above) : uC + half];
}

/**
 * The casings cut out of their ducts: a casing that is the whole stretch is marked as the box (st.vav = tag); one that
 * is part of a longer double line (the box drawn on as its outlet or inlet) is cut out of it, the pieces either side
 * staying ducts. Each placed VAV gets its `box` ({ x, y, stretch, at: 'controls' }). -> the new stretches (indices
 * change)
 */
export function cutCasings(stretches, vavs, places) {
  const bySi = new Map();
  for (const q of places) (bySi.get(q.si) || bySi.set(q.si, []).get(q.si)).push(q);
  const out = [];
  const piece = (st, u0, u1) => ({
    ...st, u0, u1, flags: [...(st.flags || [])],
    a: [st.dir[0] * u0 + st.nrm[0] * st.rho, st.dir[1] * u0 + st.nrm[1] * st.rho],
    b: [st.dir[0] * u1 + st.nrm[0] * st.rho, st.dir[1] * u1 + st.nrm[1] * st.rho],
  });
  for (const [si, st] of stretches.entries()) {
    const qs = bySi.get(si);
    if (!qs) { out.push(st); continue; }
    const min = Math.max(2, 0.25 * st.dPt); // a sliver left beside a casing is the casing's
    // the casings along the stretch in order (two boxes drawn on one double line: each cut out), not overlapping
    // a casing may run past the stretch's end (the box drawn wider than its duct, its walls not paired)
    let at = Math.min(st.u0, ...qs.map((q) => q.u0));
    const end = Math.max(st.u1, ...qs.map((q) => q.u1));
    for (const q of qs.slice().sort((a, b) => a.u0 - b.u0)) {
      let u0 = Math.max(q.u0, at), u1 = Math.max(q.u1, u0);
      if (u0 - at < min) u0 = at;
      if (end - u1 < min) u1 = end;
      if (u1 - u0 < 0.5) continue; // no room left for it on this stretch: placed by the older rules instead
      if (u0 > at) out.push(piece(st, at, u0));
      const casing = piece(st, u0, u1);
      casing.vav = q.tag;
      casing.size = null; casing.label = null; casing.sizeFrom = null;
      const ci = out.push(casing) - 1;
      const v = vavs[q.vi];
      v.box = { x: (casing.a[0] + casing.b[0]) / 2, y: (casing.a[1] + casing.b[1]) / 2, stretch: ci, at: 'controls' };
      // (the casing itself, so its index follows when stretches are dropped after this: `reindexBoxes`)
      Object.defineProperty(v.box, 'cas', { value: casing, enumerable: false, writable: true });
      at = u1;
    }
    if (at < end) out.push(at === st.u0 && end === st.u1 ? st : piece(st, at, end));
  }
  return out;
}

/**
 * Stretches are filtered after the casings are cut (turn boxes, pairs inside a wider duct): every placed box's
 * `stretch` index must follow its casing, or the box takes another duct's direction (a VAV turned at an odd angle on a
 * plan with ducts at other angles). A casing that was dropped leaves the box on its spot only (stretch null).
 */
export function reindexBoxes(stretches, vavs) {
  for (const v of vavs || []) if (v.box?.cas) { const i = stretches.indexOf(v.box.cas); v.box.stretch = i >= 0 ? i : null; }
}
