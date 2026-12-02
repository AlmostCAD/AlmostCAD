// Auto Dimension (drawings, through automation): the dimensions a made part's shop drawing needs, laid out the way a
// detailer would — overall length, width and thickness once across the views (each model direction in the view that
// shows its ends best: real corners and round ends the dimension can hold on to), each hole size once (with its count:
// "2X Ø13/32"), and the hole positions from the part's left and bottom ends. A round end (an ear, a slot's end) is
// dimensioned to its centre with its radius given (R3/8), as a detailer does; other arcs (a saddle's cradle, fillets)
// get their radius once, and a cradle cut into an edge is located like a hole. Horizontal dimensions stack below their
// view, vertical ones to its right, positions nearest the view and the overall size outermost; a position another
// view's dimensions already fix is not given again. Hole and radius callouts go where their text sits clear of the
// part's lines and of the other dimensions. Pure (Node-tested); the drawing workspace turns the plan into anchored
// dimensions that follow design changes (src/drawings/workspace.js autoDimension).
//
//   planAutoDims(views, opts) -> {dims: [...], skipped: [text]}
//     views: [{id, label, frame: {x, y} (model directions of the view's right and up), scale (paper inches per model
//             inch; optional), pts: [{p (view coords), q (paper), body, ...}], circles: [{c, r, q, rq, full, body, ...}]
//             (full circles and arcs), box: [x0, y0, x1, y1] (paper, y down), ext: [x0, y0, x1, y1] (view coords:
//             where its lines reach; optional), lines: [[x, y, x, y, ...]] (paper polylines; optional)}]
//     opts:  {overall, holes, positions (all true), style (the drawing's: the text the callouts will carry), place,
//             obstacles: {segs, boxes} already on the sheet (sheetObstacles)}
//     dims:  {view, kind: 'linear', orient: 'h' | 'v', a: pt, b: pt, at: [x, y], what}
//            {view, kind: 'diameter' | 'radius', circle, qty, at, what}
import { layoutDim, viewLayout, noteLayout, balloonLayout, tableLayout, titleBlockRect, frameLayout, headingLayout } from './render.js';
import { dimDisplay, measureDim, DEFAULT_STYLE } from './model.js';

/** Hole sizes are written to 1/64 (a 13/32 clearance drill would read 3/8 at the drawing's 1/16). */
export const HOLE_DENOM = 64;

export const AUTO = {
  start: 0.35,     // paper inches from the view to the first row of dimensions
  step: 0.3,       // between rows
  rows: 3,         // hole position rows per side (the overall size goes outside them)
  tol: 1e-4,       // model inches: points this close are one place
  sag: 0.004,      // paper inches: how far a view's drawn arc may fall short of the true one (its chords)
  leaderMax: 1.6,  // paper inches: the longest callout leader tried before the text may touch something
};

const key = (v) => Math.round(v / AUTO.tol);
const dirKey = (d) => d.map((x) => Math.round(Math.abs(x) * 1e6)).join(',');
/** +1 / -1: turns a view coordinate along d into one along the direction's positive form (shared by every view). */
const dirSign = (d) => { const i = d.findIndex((x) => Math.abs(x) > 1e-6); return i < 0 || d[i] > 0 ? 1 : -1; };
const same = (a, b) => Math.abs(a - b) <= AUTO.tol;

/** The point with the smallest / largest coordinate i, ties broken by the other coordinate (lowest or rightmost). */
function extreme(pts, i, max, tie) {
  let best = null;
  for (const s of pts) {
    if (!best) { best = s; continue; }
    const d = s.p[i] - best.p[i];
    if (Math.abs(d) > AUTO.tol) { if (max ? d > 0 : d < 0) best = s; continue; }
    if (tie(s, best)) best = s;
  }
  return best;
}

const tieOf = (i) => (i === 0 ? (s, b) => s.p[1] < b.p[1] - AUTO.tol : (s, b) => s.p[0] > b.p[0] + AUTO.tol);

/**
 * Where a part ends on one side: its outermost corner, or — when its lines reach further round a circle (a round end,
 * a tube seen end-on) — that circle's centre (flagged `arc` when it is not a whole circle). A corner that is the
 * circle's own seam point does not count as a corner. side: 0 left, 1 right, 2 bottom, 3 top. sag: model inches the
 * drawn arc may fall short of the true one. Null when nothing there can hold a dimension (a round part seen edge-on).
 */
function endOf(pts, circles, ext, side, sag) {
  const i = side < 2 ? 0 : 1, max = side % 2 === 1;
  const tie = tieOf(i);
  const corner = extreme(pts, i, max, tie);
  if (!ext || !corner) return corner;
  const reach = ext[i + (max ? 2 : 0)];
  const round = circles.filter((c) => {
    const over = max ? c.c[i] + c.r - reach : reach - (c.c[i] - c.r);
    return over >= -10 * AUTO.tol && over <= sag;
  });
  // The corners out there: when one of them is off every round that reaches there, a flat face ends the part (an arc
  // ending at its far side with a flat running on from it). When all of them sit on a round — a whole circle's seam
  // point (a tube seen end-on), a pole where a round face closes — the round is the end.
  const reachers = pts.filter((s) => Math.abs(s.p[i] - reach) <= 10 * AUTO.tol);
  const on = (s, c) => Math.abs(Math.hypot(s.p[0] - c.c[0], s.p[1] - c.c[1]) - c.r) <= 10 * AUTO.tol;
  if (reachers.length && (!round.length || reachers.some((s) => !round.some((c) => on(s, c))))) return extreme(reachers, i, max, tie);
  if (!round.length) return null;
  // associative circles first (a dimension to them follows the model), then the tie order
  const c = round.reduce((a, b) => {
    if (!!b.body !== !!a.body) return b.body ? b : a;
    return tie({ p: b.c }, { p: a.c }) ? b : a;
  });
  return { p: c.c, q: c.q, circle: c, arc: !c.full };
}

/** One circle per place in the view (a hole's front and back edges show as one): whole ones and associative ones win. */
function distinctCircles(circles) {
  const out = [];
  for (const c of circles) {
    const i = out.findIndex((o) => same(o.c[0], c.c[0]) && same(o.c[1], c.c[1]) && same(o.r, c.r));
    if (i < 0) { out.push(c); continue; }
    const o = out[i];
    if ((c.full && !o.full) || (c.full === o.full && c.body && !o.body)) out[i] = c;
  }
  return out;
}

/** The paper scale of a view (paper inches per model inch). */
function scaleOf(v) {
  if (v.scale > 0) return v.scale;
  const c = (v.circles || []).find((x) => x.r > 0 && x.rq > 0);
  if (c) return c.rq / c.r;
  const P = v.pts || [];
  for (let i = 1; i < P.length; i++) {
    const d = Math.hypot(P[i].p[0] - P[0].p[0], P[i].p[1] - P[0].p[1]);
    if (d > 1e-3) return Math.hypot(P[i].q[0] - P[0].q[0], P[i].q[1] - P[0].q[1]) / d;
  }
  return 1;
}

/** How well a pair of ends holds a size: associative ends score, a round end a little more (its radius shows there). */
function quality(a, b) {
  const assoc = (e) => (e.circle ? (e.circle.body ? 1 : 0) : (e.body ? 1 : 0));
  return assoc(a) + assoc(b) + (a.arc ? 0.25 : 0) + (b.arc ? 0.25 : 0);
}

/** Look at a view once: its points, circles, ends, and the overall size it could give each way. */
function prepare(v) {
  // points on the part's lines (an arc's centre point is not where the part ends); associative ones first: a dimension
  // to them follows the model
  const outline = v.pts.filter((s) => s.code !== 3);
  const pts = outline.filter((s) => s.body).length ? outline.filter((s) => s.body) : outline;
  if (!pts.length || !v.box) return null;
  const all = distinctCircles(v.circles || []);
  const sag = AUTO.sag / scaleOf(v) + 10 * AUTO.tol;
  const [left, right, bottom, top] = [0, 1, 2, 3].map((s) => endOf(pts, all, v.ext, s, sag));
  // positions are measured from the left and bottom ends: a corner or a round end's centre (else the outermost corner)
  // (a corner stands in for an end only where the lines really end: a round part's outline is no edge of the body, and the
  // nearest vertex can sit inside it — a cross hole's seam, where a boss meets a ring)
  const stand = (end, i) => { if (end) return end; const c = extreme(pts, i, false, tieOf(i)); return !v.ext || Math.abs(c.p[i] - v.ext[i]) <= 10 * AUTO.tol ? c : null; };
  const left0 = stand(left, 0);
  const bottom0 = stand(bottom, 1);
  // heights of holes on the left half are given on the left, from the bottom edge's leftmost corner
  const bottom0L = !bottom0 || bottom0.circle ? bottom0 : extreme(pts.filter((s) => same(s.p[1], bottom0.p[1])), 0, false, tieOf(0));
  const cand = (a, b, d, i) => {
    if (!d || !a || !b) return null;
    const k = dirKey(d), s = dirSign(d);
    // a ring, or a tube seen end-on: its radius or diameter gives the size both ways
    if (a.circle && b.circle && a.circle === b.circle) return { k, s, i, a, b, q: 3, dim: false };
    if (Math.abs(b.p[i] - a.p[i]) <= AUTO.tol) return null;
    return { k, s, i, a, b, q: quality(a, b), dim: true };
  };
  return {
    v, pts, all, left, right, bottom, top, left0, bottom0, bottom0L,
    cx: cand(left, right, v.frame?.x, 0), cy: cand(bottom, top, v.frame?.y, 1),
  };
}

/** Plan the dimensions of a set of views (each size in the view that holds it best; ties go to the first view). */
export function planAutoDims(views, { overall = true, holes = true, positions = true, style = DEFAULT_STYLE, place = true, obstacles = null } = {}) {
  const dims = [];
  const skipped = [];
  const leaders = [];
  const doneSizes = new Set();
  const doneRadii = new Set();
  // where each model direction's coordinates are already fixed by a dimension (positions from them need nothing more)
  const located = new Map();
  const locate = (k, s, ...vals) => { if (!located.has(k)) located.set(k, []); located.get(k).push(...vals.map((x) => x * s)); };
  const isLocated = (k, s, x) => (located.get(k) || []).some((y) => same(y, x * s));

  const prep = views.map(prepare);
  const owner = new Map();
  prep.forEach((P, vi) => {
    for (const c of P ? [P.cx, P.cy] : []) {
      if (!c) continue;
      const o = owner.get(c.k);
      if (!o || c.q > o.q + 1e-9) owner.set(c.k, { vi, q: c.q, c });
    }
  });

  prep.forEach((P) => {
    if (!P) return;
    const { v, all, left0, bottom0, bottom0L } = P;
    const [x0, , x1, y1] = v.box;
    let rowsH = 0, rowsV = 0, rowsVL = 0;
    const atH = (a, b) => [(a.q[0] + b.q[0]) / 2, y1 + AUTO.start + AUTO.step * rowsH++];
    const atV = (a, b) => [x1 + AUTO.start + AUTO.step * rowsV++, (a.q[1] + b.q[1]) / 2];
    const atVL = (a, b) => [x0 - AUTO.start - AUTO.step * rowsVL++, (a.q[1] + b.q[1]) / 2];
    // the overall sizes this view gives (located first: a hole position that would repeat one is left out)
    const owns = (c) => overall && c && owner.get(c.k)?.c === c;
    const give = [P.cx, P.cy].map((c) => (owns(c) ? c : null));
    for (const c of give) {
      if (!c) continue;
      if (c.dim) locate(c.k, c.s, c.a.p[c.i], c.b.p[c.i]);
      else locate(c.k, c.s, c.a.p[c.i]);
    }

    // round ends this view's sizes end on: their radius, once per view (the same radius elsewhere is another feature)
    const endArcs = [];
    for (const [c, ends] of [[give[0], [[P.left, Math.PI], [P.right, 0]]], [give[1], [[P.bottom, Math.PI / 2], [P.top, -Math.PI / 2]]]]) {
      if (!c) continue;
      for (const [end, out] of ends) if (end?.arc && !endArcs.some((e) => e.circle === end.circle)) endArcs.push({ circle: end.circle, out });
    }
    const viewRadii = new Set();
    for (const { circle, out } of endArcs) {
      const k = key(circle.r);
      if (viewRadii.has(k)) continue;
      viewRadii.add(k);
      doneRadii.add(k);
      leaders.push({ dim: push({ view: v.id, kind: 'radius', circle, qty: 1, what: `round end R${circle.r.toFixed(4)}` }), prefs: outward(out) });
    }

    // holes seen end-on in this view (whole circles): sizes once across the drawing, positions from the left and
    // bottom ends; arcs that are not ends (a cradle, fillets): their radius once, and a cradle cut into an edge (its
    // centre on or past the part's outline) is located like a hole
    const ends = new Set(endArcs.map((e) => e.circle));
    const circles = all.filter((c) => c.full);
    const arcs = all.filter((c) => !c.full && !ends.has(c));
    if (holes) {
      const bySize = new Map();
      for (const c of circles) {
        const k = key(c.r);
        if (!bySize.has(k)) bySize.set(k, []);
        bySize.get(k).push(c);
      }
      for (const [k, list] of bySize) {
        if (doneSizes.has(k)) continue;
        doneSizes.add(k);
        // the leader leaves the top-right-most hole of the size
        const c = list.reduce((a, b) => (b.q[0] - b.q[1] > a.q[0] - a.q[1] ? b : a));
        leaders.push({ dim: push({ view: v.id, kind: 'diameter', circle: c, qty: list.length, what: `hole size Ø${(2 * c.r).toFixed(4)} x ${list.length}` }), prefs: HOLE_DIRS });
      }
    }
    if (overall || holes) {
      const byR = new Map();
      for (const c of arcs) {
        const k = key(c.r);
        if (!byR.has(k)) byR.set(k, []);
        byR.get(k).push(c);
      }
      for (const [k, list] of byR) {
        if (doneRadii.has(k)) continue;
        doneRadii.add(k);
        const c = list.reduce((a, b) => (b.q[0] - b.q[1] > a.q[0] - a.q[1] ? b : a));
        leaders.push({ dim: push({ view: v.id, kind: 'radius', circle: c, qty: list.length, what: `radius R${c.r.toFixed(4)} x ${list.length}` }), prefs: HOLE_DIRS });
      }
    }
    const ext = v.ext || null;
    const cut = (c) => ext && (c.c[0] < ext[0] - AUTO.tol || c.c[0] > ext[2] + AUTO.tol || c.c[1] < ext[1] - AUTO.tol || c.c[1] > ext[3] + AUTO.tol
      || [0, 1].some((i) => same(c.c[i], ext[i]) || same(c.c[i], ext[i + 2])));
    const placed = [...circles, ...arcs.filter(cut)];
    if (positions && placed.length) {
      for (const [i, ref, d, orient] of [[0, left0, v.frame?.x, 'h'], [1, bottom0, v.frame?.y, 'v']]) {
        if (!ref) { skipped.push(`${v.label}: hole positions ${i ? 'up' : 'across'} (nothing on the part's ${i ? 'bottom' : 'left'} outline to measure from)`); continue; }
        const list = [...new Map(placed.map((c) => [key(c.c[i]), c])).values()].sort((a, b) => a.c[i] - b.c[i]);
        const k = d ? dirKey(d) : null, s = d ? dirSign(d) : 1;
        // not on the end it is measured from, and not fixed already (by an overall size or another view's positions)
        const use = list.filter((c) => !same(c.c[i], ref.p[i]) && !(k && isLocated(k, s, ref.p[i]) && isLocated(k, s, c.c[i])));
        // heights go beside the half of the view the hole is in, from that end of the bottom edge
        const word = i === 0 ? 'across' : 'up';
        const mid = (x0 + x1) / 2;
        const sides = orient === 'h' ? [['h', use]] : [['L', use.filter((c) => c.q[0] < mid)], ['R', use.filter((c) => c.q[0] >= mid)]];
        for (const [side, cs] of sides) {
          if (!cs.length) continue;
          const a0 = side === 'L' ? bottom0L : ref;
          const row = side === 'h' ? atH : side === 'L' ? atVL : atV;
          const pt = (c) => ({ p: c.c, q: c.q, circle: c });
          if (cs.length <= AUTO.rows) {
            // each from the end, a row each (nearest first)
            for (const c of cs) { const b = pt(c); push({ view: v.id, kind: 'linear', orient, a: a0, b, at: row(a0, b), what: `hole position ${word}` }); }
          } else {
            // more holes than rows: a chain in one row (the end to the first hole, then each to the next); where a
            // link is too short for its text, every other link steps out a row
            const links = [];
            let prev = a0;
            for (const c of cs) { const b = pt(c); links.push(push({ view: v.id, kind: 'linear', orient, a: prev, b, at: null, what: `hole position ${word} (chain)` })); prev = b; }
            const first = row(a0, links[0].b);
            const lane = (d, at) => (orient === 'h' ? [(d.a.q[0] + d.b.q[0]) / 2, at[1]] : [at[0], (d.a.q[1] + d.b.q[1]) / 2]);
            for (const d of links) d.at = lane(d, first);
            const tight = links.some((d) => layoutDim(paperDim(d, style))?.outside);
            if (tight) {
              const second = row(a0, links[0].b);
              links.forEach((d, n) => { if (n % 2) d.at = lane(d, second); });
            }
          }
          if (k) for (const c of cs) locate(k, s, ref.p[i], c.c[i]);
        }
      }
    }

    // the overall size along each of the view's directions it holds best, outermost
    const [gx, gy] = give;
    if (gx?.dim) push({ view: v.id, kind: 'linear', orient: 'h', a: gx.a, b: gx.b, at: atH(gx.a, gx.b), what: gx.a.arc || gx.b.arc ? 'overall across (to the round end centre)' : 'overall across' });
    if (gy?.dim) push({ view: v.id, kind: 'linear', orient: 'v', a: gy.a, b: gy.b, at: atV(gy.a, gy.b), what: gy.a.arc || gy.b.arc ? 'overall up (to the round end centre)' : 'overall up' });
  });

  // callouts last: where their text sits clear of the part's lines and of every other dimension
  if (place) placeLeaders(views, dims, leaders, style, obstacles);
  else for (const l of leaders) l.dim.at = candidate(l.dim, l.prefs[0], l.dim.circle.rq + 0.4);
  return { dims, skipped };

  function push(d) { dims.push(d); return d; }
}

// ------------------------------------------------------------------ callout placement
const DEG = Math.PI / 180;
// paper angles (y down): up-right, up-left, down-right, down-left, then steeper and flatter ones
const HOLE_DIRS = [-45, -135, 45, 135, -60, -120, -30, -150, 60, 120, 30, 150].map((a) => a * DEG);
/** Leader directions for a round end, outward first (out: paper angle pointing away from the part). */
function outward(out) {
  const order = [45, -45, 30, -30, 60, -60, 80, -80, 100, -100, 135, -135];
  // round ends: down and outward first (hole callouts leave up and to the right)
  const flip = Math.cos(out) < -0.5 || Math.sin(out) < -0.5 ? -1 : 1;
  return order.map((a) => out + flip * a * DEG);
}

const candidate = (d, ang, dist) => [d.circle.q[0] + dist * Math.cos(ang), d.circle.q[1] + dist * Math.sin(ang)];

/** The dimension as the sheet will draw it (paper), with the text it will carry. */
function paperDim(d, style) {
  if (d.kind === 'linear') {
    const value = measureDim({ kind: 'linear', orient: d.orient }, { a: d.a.p, b: d.b.p });
    return { kind: 'linear', orient: d.orient, a: d.a.q, b: d.b.q, at: d.at, text: dimDisplay({ kind: 'linear', orient: d.orient }, value, style) };
  }
  const value = d.kind === 'diameter' ? 2 * d.circle.r : d.circle.r;
  return { kind: d.kind, c: d.circle.q, r: d.circle.rq, at: d.at, text: dimDisplay({ kind: d.kind, qty: d.qty, denom: HOLE_DENOM }, value, style) };
}

const boxOf = (flat, pad = 0) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k + 1 < flat.length; k += 2) { x0 = Math.min(x0, flat[k]); x1 = Math.max(x1, flat[k]); y0 = Math.min(y0, flat[k + 1]); y1 = Math.max(y1, flat[k + 1]); }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
};
const boxesMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** True when segment [x0, y0, x1, y1] touches box [bx0, by0, bx1, by1] (Liang-Barsky clip). */
function segMeetsBox(s, b) {
  let t0 = 0, t1 = 1;
  const dx = s[2] - s[0], dy = s[3] - s[1];
  for (const [p, q] of [[-dx, s[0] - b[0]], [dx, b[2] - s[0]], [-dy, s[1] - b[1]], [dy, b[3] - s[1]]]) {
    if (Math.abs(p) < 1e-12) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

/** The angles (of those given) where the circle's point is on a drawn line of the view; all of them when none is. */
function onDrawn(angles, dim, lines) {
  if (!lines?.length) return angles;
  const c = dim.circle.q, r = dim.circle.rq;
  const near = (p) => lines.some((pl) => {
    for (let k = 0; k + 3 < pl.length; k += 2) if (segDist(p, [pl[k], pl[k + 1]], [pl[k + 2], pl[k + 3]]) <= 0.01) return true;
    return false;
  });
  const ok = angles.filter((a) => near([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]));
  return ok.length ? ok : angles;
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * Put each callout (hole size, radius) where its text touches no line of the part, no other dimension and no other
 * callout: the shortest leader that does, the preferred directions first. When nothing within reach is clear, the
 * first choice stands.
 */
function placeLeaders(views, dims, leaders, style, obstacles) {
  const segs = [...(obstacles?.segs || [])];
  const texts = [...(obstacles?.boxes || [])];
  for (const v of views) {
    for (const pl of v.lines || []) for (let k = 0; k + 3 < pl.length; k += 2) segs.push([pl[k], pl[k + 1], pl[k + 2], pl[k + 3]]);
  }
  const keep = (L) => {
    for (const s of L.segments || []) segs.push(s.p);
    for (const a of L.arrows || []) texts.push(boxOf(a.pts, 0.01));
    if (L.text) texts.push(boxOf(L.text.corners, 0.03));
  };
  for (const d of dims) {
    if (d.kind !== 'linear') continue;
    const L = layoutDim(paperDim(d, style));
    if (L) keep(L);
  }
  const linesOf = new Map(views.map((v) => [v.id, v.lines || []]));
  for (const { dim, prefs: all } of leaders) {
    // a radius callout's arrow lands on the arc where it is drawn (a cradle's arc is not a whole circle)
    const prefs = dim.kind === 'radius' ? onDrawn(all, dim, linesOf.get(dim.view)) : all;
    const tries = [];
    for (let n = 0; ; n++) {
      const dist = dim.circle.rq + 0.25 + 0.125 * n;
      if (dist > dim.circle.rq + AUTO.leaderMax) break;
      prefs.forEach((ang, j) => tries.push({ ang, dist, score: dist + 0.1 * j }));
    }
    tries.sort((a, b) => a.score - b.score);
    let best = null, bestL = null;
    for (const t of tries) {
      dim.at = candidate(dim, t.ang, t.dist);
      const L = layoutDim(paperDim(dim, style));
      if (!L?.text) continue;
      const tb = boxOf(L.text.corners, 0.04);
      if (segs.some((s) => segMeetsBox(s, tb)) || texts.some((b) => boxesMeet(b, tb))) continue;
      // its leader and shoulder cross no text
      if ((L.segments || []).some((s) => texts.some((b) => segMeetsBox(s.p, b)))) continue;
      best = dim.at; bestL = L;
      break;
    }
    if (!best) {
      dim.at = candidate(dim, prefs[0], dim.circle.rq + 0.4);
      bestL = layoutDim(paperDim(dim, style));
    } else dim.at = best;
    if (bestL) keep(bestL);
  }
}

/**
 * What a sheet already carries that a callout must keep clear of (paper inches, from the render model buildSheet
 * makes): the border, the title block and heading, the dimensions, notes, balloons and tables, and the captions that
 * stay where they are (fixed: ids of views whose caption was moved by hand, or a detail's). Other captions go under
 * whatever dimensions hang below their view (over the view when that runs into another view: buildSheet), so they make
 * room for the new ones themselves. skip: ids of dimensions about to make way (Auto Dimension run again replaces its
 * own).
 */
export function sheetObstacles(model, fixed = new Set(), skip = new Set()) {
  const segs = [];
  const boxes = [];
  if (!model) return { segs, boxes };
  const w = model.w || 17, h = model.h || 11;
  const { border } = frameLayout(w, h);
  const bx = [border.x, border.y, border.x + border.w, border.y + border.h];
  segs.push([bx[0], bx[1], bx[2], bx[1]], [bx[2], bx[1], bx[2], bx[3]], [bx[2], bx[3], bx[0], bx[3]], [bx[0], bx[3], bx[0], bx[1]]);
  const tb = titleBlockRect(model);
  boxes.push([tb.x, tb.y, tb.x + tb.w, tb.y + tb.h]);
  const hd = headingLayout(w, model.heading || '');
  if (hd) { const half = (0.6 * hd.size * [...hd.text].length) / 2; boxes.push([hd.x - half, hd.y - hd.size, hd.x + half, hd.y + 0.06]); }
  for (const e of model.views || []) {
    if (!fixed.has(e.id)) continue;
    const L = viewLayout(e);
    for (const [t, k] of [[L.label, 0.06], [L.sublabel, 0.03]]) {
      if (!t) continue;
      const half = (0.6 * t.size * [...t.text].length) / 2;
      boxes.push([t.x - half, t.y - t.size, t.x + half, t.y + k]);
    }
  }
  for (const d of model.dims || []) {
    if (skip.has(d.id)) continue;
    const L = layoutDim(d);
    if (!L) continue;
    for (const s of L.segments || []) segs.push(s.p);
    if (L.text) boxes.push(boxOf(L.text.corners, 0.03));
  }
  for (const n of model.notes || []) {
    const L = noteLayout(n);
    if (!L) continue;
    boxes.push(L.box);
    if (L.leader) segs.push(L.leader.line);
  }
  for (const b of model.balloons || []) {
    const L = balloonLayout(b);
    if (!L) continue;
    boxes.push([L.x - L.r, L.y - L.r, L.x + L.r, L.y + L.r]);
    if (L.line) segs.push(L.line);
  }
  for (const t of model.tables || []) {
    const L = tableLayout(t);
    if (L) boxes.push([L.x, L.y, L.x + L.w, L.y + L.h]);
  }
  return { segs, boxes };
}
