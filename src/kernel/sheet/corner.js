// Corner Closure (0.102.0, DESIGN > SHEET METAL > MODIFY > Corner Closure): two flanges of one sheet body that
// meet at a corner are extended (or trimmed) to meet there with a Symmetric gap (both mitered, a centred gap) or an
// Overlap gap (one flange over part or all of the other's thickness: 0 = an open corner, 1 = a half-open one).
//
// Each flange is read back from the body (its bend: axis, inside radius, sweep; its straight wall; the panel both bend
// from), its end near the corner is cleared and the flange made again past the corner from its own section, then cut
// by its closure plane (Width extents Align) or square to its edge where that plane lets it (Perpendicular). Bend
// transition: Smooth is the plane's own cut through the bend; Trim to bend cuts the bend zone square where the plane
// first reaches it; Straight line keeps the folded model smooth and draws the flat pattern's bend end straight (the
// body's meta.transitions, read by the unfold). The corner relief goes where the two bend start lines meet; with one,
// an Overlap gap's leading flange ends its bend there (only its wall runs on over the other's end).
import { R, V, volumeOf, explodeSolids, bboxOf } from '../occ.js';
import { rotVec, rotPt, box, tidy, topology } from './topo.js';
import { flangeParts } from './features.js';
import { nameAll, journalFid } from '../history.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export const CORNER_ALIGN = ['symmetric', 'overlap'];
export const CORNER_EXTENTS = ['align', 'perpendicular'];
export const CORNER_TRANSITIONS = ['smooth', 'line', 'trim'];

/** A corner closure refusal (the dialog's message; nothing is added). */
const refuse = (m) => new Error(m);

// ------------------------------------------------------------------ the body's bends
/** Cylinder faces grouped into bends (one axis line; the inside and outside faces T apart), with their sweep. */
function sheetBends(topo, T, scale) {
  const tolL = 1e-6 * scale + 1e-8;
  const groups = [];
  for (const f of topo.faces) {
    const g = f.g;
    if (g.type !== 'cyl') continue;
    const grp = groups.find((G) => Math.abs(Math.abs(V.dot(G.ax, g.ax)) - 1) < 1e-7 && V.len(V.cross(V.sub(g.o, G.o), G.ax)) < tolL
      && G.radii.some((r) => Math.abs(r - g.r) < tolL || Math.abs(Math.abs(r - g.r) - T) < Math.max(T * 1e-3, tolL)));
    if (grp) { grp.faces.push(f.index); if (!grp.radii.some((r) => Math.abs(r - g.r) < tolL)) grp.radii.push(g.r); grp.convex.push(g.convex); }
    else groups.push({ o: g.o, ax: g.ax, radii: [g.r], faces: [f.index], convex: [g.convex] });
  }
  const out = [];
  for (const G of groups) {
    const rIn = G.radii.length > 1 ? Math.min(...G.radii) : (G.convex[0] ? G.radii[0] - T : G.radii[0]);
    if (rIn < -1e-9) continue;
    // every boundary point of its faces: the angular range (a bend sweeps less than a full turn) and the run along it
    const pts = [];
    for (const fi of G.faces) for (const h of topo.faces[fi].edges) { const e = topo.edges.get(h); pts.push(...(e.g.type === 'LINE' ? [e.g.a, e.g.b] : e.g.sample(16))); }
    const rad = (p) => { const q = V.sub(p, G.o); return V.sub(q, V.mul(G.ax, V.dot(q, G.ax))); };
    const e1 = V.norm(rad(pts[0]));
    const e2 = V.cross(G.ax, e1);
    const angs = pts.map((p) => { const r = rad(p); let a = Math.atan2(V.dot(r, e2), V.dot(r, e1)); if (a < 0) a += TAU; return a; }).sort((a, b) => a - b);
    let gapAt = angs.length - 1, gapW = angs[0] + TAU - angs[angs.length - 1];
    for (let i = 0; i + 1 < angs.length; i++) { const w = angs[i + 1] - angs[i]; if (w > gapW) { gapW = w; gapAt = i; } }
    const start = angs[(gapAt + 1) % angs.length];
    const sweep = TAU - gapW;
    const ax0 = pts.map((p) => V.dot(V.sub(p, G.o), G.ax));
    const at = (phi) => V.add(V.mul(e1, Math.cos(phi)), V.mul(e2, Math.sin(phi)));
    out.push({ o: G.o, ax: G.ax, rIn, faces: G.faces, rs: at(start), re: at(start + sweep), sweep, aMin: Math.min(...ax0), aMax: Math.max(...ax0) });
  }
  return out;
}

/** The two sides of a bend: the face where it starts and where it ends ({rho, t (the way the sheet runs off the bend)}). */
const sidesOf = (b) => ({
  start: { rho: b.rs, t: V.mul(V.cross(b.ax, b.rs), -1) },
  end: { rho: b.re, t: V.cross(b.ax, b.re) },
});

/** Where a point is on a bend: in its zone, or in the sheet off its start or end side (or nowhere). */
function placesOn(b, m, T, tol) {
  const out = [];
  const q = V.sub(m, b.o);
  const a = V.dot(q, b.ax);
  const tolA = b.rIn + 3 * T + tol;
  if (a < b.aMin - tolA || a > b.aMax + tolA) return out;
  const rv = V.sub(q, V.mul(b.ax, a));
  const r = V.len(rv);
  if (r >= b.rIn - tol && r <= b.rIn + T + tol && r > 1e-12) {
    const e2 = V.cross(b.ax, b.rs);
    let ang = Math.atan2(V.dot(rv, e2), V.dot(rv, b.rs)); if (ang < -1e-6) ang += TAU;
    if (ang <= b.sweep + 1e-4) out.push('zone');
  }
  const S = sidesOf(b);
  for (const k of ['start', 'end']) {
    const { rho, t } = S[k];
    const h = V.dot(q, rho);
    if (h < b.rIn - tol || h > b.rIn + T + tol) continue;
    if (V.dot(V.sub(m, V.add(b.o, V.mul(rho, b.rIn))), t) < -tol) continue;
    out.push(k);
  }
  return out;
}

/**
 * One flange of the corner, read back from the body: its frame (as flangeParts builds it: O on the panel's inner face
 * at the bend start, d along the bend, w out over the bend, up from the panel toward the bend's axis), the bend's inside
 * radius and sweep, the straight wall's length, its run along d and the back-most point of its end at the corner.
 */
function flangeOf(topo, b, panelSide, T, scale) {
  const S = sidesOf(b);
  const wallSide = panelSide === 'start' ? 'end' : 'start';
  const e1 = S[panelSide].rho;
  const d = panelSide === 'start' ? b.ax : V.mul(b.ax, -1);
  const w = V.cross(d, e1);
  const up = V.mul(e1, -1);
  const O = V.add(b.o, V.mul(e1, b.rIn));
  // the wall: planar faces on the wall side's inner plane, next to the bend
  const rhoW = S[wallSide].rho, tW = S[wallSide].t;
  const qW = V.add(b.o, V.mul(rhoW, b.rIn));
  const tol = Math.max(T * 1e-3, 1e-6 * scale);
  const bendEdges = new Set(b.faces.flatMap((fi) => topo.faces[fi].edges));
  const ownEdges = new Set(bendEdges);
  let Lf = 0;
  const pts = [];
  for (const f of topo.faces) {
    if (f.g.type !== 'plane') continue;
    if (Math.abs(Math.abs(V.dot(f.g.n, rhoW)) - 1) > 1e-6 || Math.abs(V.dot(V.sub(f.g.o, qW), rhoW)) > tol) continue;
    if (!f.edges.some((h) => bendEdges.has(h))) continue;
    for (const h of f.edges) ownEdges.add(h);
    for (const h of f.edges) {
      const e = topo.edges.get(h);
      for (const p of e.g.type === 'LINE' ? [e.g.a, e.g.b] : e.g.sample(8)) { Lf = Math.max(Lf, V.dot(V.sub(p, qW), tW)); pts.push(p); }
    }
  }
  for (const fi of b.faces) for (const h of topo.faces[fi].edges) { const e = topo.edges.get(h); pts.push(...(e.g.type === 'LINE' ? [e.g.a, e.g.b] : e.g.sample(8))); }
  const aOf = (p) => V.dot(V.sub(p, O), d);
  const as = pts.map(aOf);
  return { b, O, d, w, up, R0: b.rIn, theta: b.sweep, Lf: Math.max(Lf, 0), T, aMin: Math.min(...as), aMax: Math.max(...as), aOf, panelSide, wallSide, ownEdges };
}

/** The faces of a flange's end at the corner (flat, not along the bend): their points' back-most run toward the corner. */
function endBack(topo, X, dir, T) {
  let back = dir > 0 ? X.aMax : X.aMin;
  const mid = (X.aMin + X.aMax) / 2;
  const own = X.ownEdges;
  for (const f of topo.faces) {
    if (f.g.type !== 'plane' || Math.abs(V.dot(f.g.n, X.d)) < 0.05) continue;
    if (!f.edges.some((h) => own.has(h))) continue;
    const pts = f.edges.flatMap((h) => { const e = topo.edges.get(h); return e.g.type === 'LINE' ? [e.g.a, e.g.b] : e.g.sample(8); });
    const as = pts.map(X.aOf);
    const c = as.reduce((s, v) => s + v, 0) / as.length;
    if ((c - mid) * dir <= 0) continue;
    for (const a of as) back = dir > 0 ? Math.min(back, a) : Math.max(back, a);
  }
  return back;
}

/** A flange's frame for flangeParts (delta 0: its bend starts at O). */
const partsSpec = (X, a0, a1, extra = {}) => ({ info: { E0: X.O, d: X.d, n: X.up, w: X.w, len: Math.abs(a1 - a0) }, T: X.T, R0: X.R0, theta: X.theta, Lf: X.Lf, delta: 0, a0: Math.min(a0, a1), a1: Math.max(a0, a1), flip: false, ...extra });

/** Points of a flange's section at a = 0 (the bend's inner and outer arcs, the wall's end). bendOnly: the bend's. */
function sectionPoints(X, bendOnly = false) {
  const P = (u) => V.add(X.O, V.mul(X.up, u));
  const ax = V.add(X.O, V.mul(X.up, X.R0));
  const out = [];
  const n = Math.max(6, Math.ceil(X.theta / (8 * DEG)));
  for (let i = 0; i <= n; i++) { const ph = (X.theta * i) / n; for (const u of [0, -X.T]) out.push(rotPt(P(u), ax, X.d, ph)); }
  if (!bendOnly && X.Lf > 1e-9) {
    const wT = rotVec(X.w, X.d, X.theta);
    for (const u of [0, -X.T]) out.push(V.add(rotPt(P(u), ax, X.d, X.theta), V.mul(wT, X.Lf)));
  }
  return out;
}

/** Remove everything on the far side of a plane (point p, unit normal n pointing to what is kept). */
function beyond(p, n, big) {
  const t1 = V.norm(Math.abs(n[0]) < 0.9 ? V.cross(n, [1, 0, 0]) : V.cross(n, [0, 1, 0]));
  const t2 = V.cross(n, t1);
  const o = V.add(V.add(p, V.mul(t1, -big / 2)), V.mul(t2, -big / 2));
  return box(o, t1, t2, V.mul(n, -1), big, big, big);
}

function lineMeet(p1, d1, p2, d2) {
  const w = V.sub(p2, p1);
  const c = V.cross(d1, d2);
  const cc = V.dot(c, c);
  if (cc < 1e-12) return null;
  const t = V.dot(V.cross(w, d2), c) / cc;
  return V.add(p1, V.mul(d1, t));
}

/**
 * The kernel feature. f: { id, name, rule, edges: [first (leads), second], alignment, gap, overlap, flipOverlap,
 * relief ('default' | 'round' | 'square' | 'none'), reliefSize, extents ('align' | 'perpendicular'), transition
 * ('smooth' | 'line' | 'trim'), corner2 / corner3 ({ shape, size } overrides of the rule's corner relief) }
 */
export function smCorner(ctx) {
  const f = ctx.f;
  const rule = f.rule;
  if (!rule || !(rule.T > 0)) throw refuse('The sheet metal rule has no thickness');
  const edges = f.edges || [];
  if (edges.length !== 2) throw refuse('Select one edge from each of two flanges that meet at a corner');
  const r1 = ctx.ref.edge(edges[0]), r2 = ctx.ref.edge(edges[1]);
  if (r1.bodyId !== r2.bodyId) throw refuse('Select one edge from each of two flanges of one sheet metal body');
  const rec = ctx.state.body(r1.bodyId);
  if (!rec) throw refuse('A selected edge has no body');
  if (rec.kind !== 'sheet') throw refuse('Corner Closure works on sheet metal bodies');
  const alignment = f.alignment === 'overlap' ? 'overlap' : 'symmetric';
  const gap = f.gap ?? rule.miterGap ?? rule.T;
  if (!(gap > 1e-5)) throw refuse('The gap must be greater than zero (walls that touch cannot be unfolded)');
  const ov = f.overlap ?? 1;
  if (alignment === 'overlap' && !(ov >= -1e-9 && ov <= 1 + 1e-9)) throw refuse('Overlap must be between 0 and 1');
  const bodyRule = rec.meta?.sheet || rule;
  const T = bodyRule.T || rule.T;
  const shape0 = rec.shape;
  const bb = bboxOf(shape0);
  const scale = Math.max(V.dist(bb.min, bb.max), 1e-3);
  const tol = Math.max(T * 2e-3, 1e-6 * scale);
  const topo = topology(shape0);
  let A, B;
  try {
    const bends = sheetBends(topo, T, scale);
    const edgeGeom = (r) => {
      for (const [h, e] of topo.edges) if (h === r.edge.hashCode) return e.g;
      return null;
    };
    const gA = edgeGeom(r1), gB = edgeGeom(r2);
    if (!gA || !gB) throw refuse('Select one edge from each of two flanges that meet at a corner');
    if (gA.type !== 'LINE' || gB.type !== 'LINE') throw refuse('Select straight edges: one on each flange at the corner');
    const where = (g) => bends.flatMap((b) => placesOn(b, g.mid(), T, tol).map((s) => ({ b, s })));
    const wa = where(gA), wb = where(gB);
    // the two flanges: different bends that start from one panel (their start planes the same face, bending one way)
    let pick = null;
    const sameBendOnly = wa.length && wb.length && wa.every((x) => wb.every((y) => x.b === y.b));
    for (const x of wa) {
      for (const y of wb) {
        if (x.b === y.b) continue;
        for (const pa of ['start', 'end']) {
          if (x.s === pa) continue;
          for (const pb of ['start', 'end']) {
            if (y.s === pb) continue;
            const ra = sidesOf(x.b)[pa].rho, rb = sidesOf(y.b)[pb].rho;
            if (V.dot(ra, rb) < 1 - 1e-6) continue; // the same side of the panel (both bend the same way)
            const qa = V.add(x.b.o, V.mul(ra, x.b.rIn)), qb = V.add(y.b.o, V.mul(rb, y.b.rIn));
            if (Math.abs(V.dot(V.sub(qb, qa), ra)) > tol) continue;
            pick = { x, y, pa, pb };
            break;
          }
          if (pick) break;
        }
        if (pick) break;
      }
      if (pick) break;
    }
    if (!pick) {
      if (sameBendOnly) throw refuse('Those edges are on one flange: pick one edge on each of the two flanges at the corner');
      if (!wa.length || !wb.length) throw refuse('Select an edge on each flange (its wall, its bend or its end) at the corner');
      throw refuse('Those flanges do not meet at a corner');
    }
    A = flangeOf(topo, pick.x.b, pick.pa, T, scale);
    B = flangeOf(topo, pick.y.b, pick.pb, T, scale);
    // where the bend start lines meet: the corner
    const pc = lineMeet(A.O, A.d, B.O, B.d);
    if (!pc) throw refuse('Those flanges do not meet at a corner');
    for (const [X, Y] of [[A, B], [B, A]]) {
      const ac = X.aOf(pc);
      X.dir = ac >= (X.aMin + X.aMax) / 2 ? 1 : -1;
      X.aEnd = X.dir > 0 ? X.aMax : X.aMin;
      // the corner must be by its end (within reach of the other flange)
      const reach = Y.R0 + 2 * Y.T + Y.Lf + X.R0 + X.T + gap + 2 * T;
      if (Math.abs(ac - X.aEnd) > reach + tol) throw refuse('Those flanges do not meet at a corner');
      X.aPc = ac;
      X.back = endBack(topo, X, X.dir, T);
    }
    A.pc = pc;
    // a third bend through the corner: a 3-bend corner (its override applies, not the 2-bend one)
    A.bends3 = bends.some((b) => b !== pick.x.b && b !== pick.y.b && (() => {
      const q = V.sub(pc, b.o); const a = V.dot(q, b.ax);
      return a >= b.aMin - (b.rIn + 2 * T) && a <= b.aMax + (b.rIn + 2 * T) && V.len(V.sub(q, V.mul(b.ax, a))) <= b.rIn + 3 * T;
    })());
  } finally {
    topo.dispose();
  }
  const pc = A.pc;

  // ---------------------------------------------------------------- the closure planes (what each flange keeps)
  const wallNormal = (X) => rotVec(X.up, X.d, X.theta);                 // its wall's inner face normal
  const wallPoint = (X, u) => rotPt(V.add(X.O, V.mul(X.up, u)), V.add(X.O, V.mul(X.up, X.R0)), X.d, X.theta);
  const keepOf = new Map();
  // a point well inside each flange (a tenth of the way in from its far end, on its wall's mid-surface)
  const bulkOf = (X) => V.add(wallPoint(X, -T / 2), V.mul(X.d, X.dir > 0 ? X.aMin + 0.1 * (X.aMax - X.aMin) : X.aMax - 0.1 * (X.aMax - X.aMin)));
  if (alignment === 'symmetric') {
    // halfway between the two walls' mid-planes, Gap / 2 each side
    const nA = wallNormal(A), nB = wallNormal(B);
    let mn = V.sub(nA, nB);
    if (V.len(mn) < 1e-9) throw refuse('Those flanges do not meet at a corner');
    const lenN = V.len(mn);
    mn = V.norm(mn);
    const c0 = (V.dot(wallPoint(A, -T / 2), nA) - V.dot(wallPoint(B, -T / 2), nB)) / lenN;
    const planePt = V.mul(mn, c0);
    for (const X of [A, B]) {
      const n = V.mul(mn, Math.sign(V.dot(V.sub(bulkOf(X), planePt), mn)) || 1);
      keepOf.set(X, { p: V.add(planePt, V.mul(n, gap / 2)), n });
    }
  } else {
    const dominantFirst = !f.flipOverlap;
    const D = dominantFirst ? A : B, S = dominantFirst ? B : A;
    const nS = wallNormal(S), nD = wallNormal(D);
    // the dominant flange runs over the other's end: to its inner face and Overlap x T past it
    keepOf.set(D, { p: V.sub(wallPoint(S, 0), V.mul(nS, Math.max(0, Math.min(1, ov)) * T)), n: nS });
    // the other stops Gap short of the dominant one's inner face, and its bend Gap short of where the dominant one's
    // bend starts (the two bends would take the same metal at the corner: the dominant one's runs through)
    keepOf.set(S, { p: V.add(wallPoint(D, 0), V.mul(nD, gap)), n: nD, bend: { p: V.sub(D.O, V.mul(D.w, gap)), n: V.mul(D.w, -1) } });
  }
  // each flange's bulk must be on its kept side, and running toward the corner must leave it
  for (const X of [A, B]) {
    const k = keepOf.get(X);
    for (const pl of [k, k.bend].filter(Boolean)) {
      if (V.dot(V.sub(bulkOf(X), pl.p), pl.n) < 0) pl.n = V.mul(pl.n, -1);
      if (V.dot(X.d, pl.n) * X.dir > -1e-6) throw refuse('Those flanges do not meet at a corner');
    }
  }

  // ---------------------------------------------------------------- how far each is trimmed and extended
  const big = 1e3 * Math.max(1, scale);
  const sig = (X, a) => X.dir * a;
  const crossAt = (X, s, k) => V.dot(V.sub(k.p, s), k.n) / V.dot(X.d, k.n);   // a where point s (at a = 0) meets the plane
  const extents = f.extents === 'perpendicular' ? 'perpendicular' : 'align';
  for (const X of [A, B]) {
    const k = keepOf.get(X);
    const sec = sectionPoints(X);
    const cuts = sec.map((s) => sig(X, crossAt(X, s, k)));
    X.cutBack = Math.min(...cuts);       // where the plane first reaches the section (sig: toward the corner is up)
    X.cutFwd = Math.max(...cuts);
    if (extents === 'perpendicular') {
      // square to its edge, as far as its whole section stays on its side of the plane
      X.square = X.cutBack;
      X.cutFwd = X.cutBack;
    }
    X.bendBack = Math.min(...sectionPoints(X, true).map((s) => sig(X, crossAt(X, s, k))));
    // (overlap) the bend's own stop short of the leading flange's bend
    if (k.bend) X.bendStop = Math.min(...sectionPoints(X, true).map((s) => sig(X, crossAt(X, s, k.bend))));
    const other = sig(X, X.dir > 0 ? X.aMin : X.aMax);
    if (X.cutBack <= other + 1e-6) throw refuse(`The gap is larger than the flange: ${alignment === 'overlap' ? 'the Overlap or Gap' : 'the Gap'} would cut the whole flange away`);
  }
  for (const [X, Y] of [[A, B], [B, A]]) {
    const lean = (Y.R0 + Y.T + Y.Lf) * Math.abs(V.dot(X.d, Y.d)) + T;
    X.sB = Math.min(sig(X, X.back), X.cutBack, X.bendBack, X.bendStop ?? Infinity, sig(X, X.aPc) - lean) - 0.5 * T;
    const otherEnd = sig(X, X.dir > 0 ? X.aMin : X.aMax);
    if (X.sB <= otherEnd + 1e-6) X.sB = otherEnd + 0.5 * Math.min(T, (X.cutBack - otherEnd) / 2);
    X.sFar = X.cutFwd + T;
    X.sZone = Math.max(sig(X, X.aEnd), X.sFar) + X.R0 + 2 * X.T + X.Lf + gap + 1;
  }

  // the corner relief that goes where the two bend start lines meet: this closure's Corner Relief Shape, else the 2-bend
  // (or 3-bend) corner override, else the rule's
  const ov2 = A.bends3 ? f.corner3 : f.corner2;
  let rShape = bodyRule.cornerShape || 'none', rSize = bodyRule.cornerSize || 0;
  if (ov2) { rShape = ov2.shape || rShape; rSize = ov2.size ?? rSize; }
  if (f.relief && f.relief !== 'default') { rShape = f.relief; rSize = f.reliefSize ?? rSize; }
  const relieved = rShape !== 'none' && rSize > 1e-6;
  // (Overlap gap) the leading flange: its wall runs on over the other's end, its bend stops at the corner when a relief
  // is cut there (past it, a piece of its bend would be left on the far side of the relief: a short extra bend)
  const lead = alignment === 'overlap' ? (f.flipOverlap ? B : A) : null;

  // ---------------------------------------------------------------- clear both ends, make them again, close the corner
  const e = Math.max(T * 0.02, 1e-4);
  const aOfSig = (X, s) => X.dir * s;
  let body = shape0;
  for (const X of [A, B]) {
    const fp = flangeParts(partsSpec(X, aOfSig(X, X.sB), aOfSig(X, X.sZone), { inflate: e, Lf: X.Lf + e }));
    for (const s of fp.parts) { body = body.cut(s); s.delete?.(); }
  }
  const pieces = [];
  for (const X of [A, B]) {
    const k = keepOf.get(X);
    // (0.103.0) the flange made again here is named as this closure's (faces it merges with keep the flange's names)
    const which = X === A ? 1 : 2;
    const nameFn = journalFid() ? (kind, i, role) => `${f.id}.cc${which}.${kind}${i}.${role}` : null;
    // its bend made about the body's own bend axis (a reversed axis keeps the old and new bend faces apart, and the
    // cleanup that merges the walls then leaves the old bend face unclosed)
    const fp = flangeParts(partsSpec(X, aOfSig(X, X.sB), aOfSig(X, X.sFar), { axisHint: X.b.ax, ...(nameFn ? { name: nameFn } : {}) }));
    const cutPlane = extents === 'perpendicular' ? { p: V.add(X.O, V.mul(X.d, aOfSig(X, X.square))), n: V.mul(X.d, -X.dir) } : k;
    const away = beyond(cutPlane.p, cutPlane.n, big);
    nameAll(away, `${f.id}.cc${which}.end`);
    let solids = fp.parts.map((s) => s.cut(away));
    // Trim to bend: the bend zone ends square where the closure first reaches it
    if (f.transition === 'trim' && solids.length) {
      const sq = beyond(V.add(X.O, V.mul(X.d, aOfSig(X, Math.min(X.bendBack, X.square ?? Infinity, X.bendStop ?? Infinity)))), V.mul(X.d, -X.dir), big);
      solids[0] = solids[0].cut(sq);
    } else if (k.bend && solids.length) {
      // (overlap) the flange that stops short keeps its bend clear of the leading one's
      solids[0] = solids[0].cut(beyond(k.bend.p, k.bend.n, big));
    }
    // (overlap, a corner relief) the leading flange's bend ends at the corner point, so the relief cut there takes its
    // end: its wall alone runs on to the closure
    if (X === lead && relieved && solids.length) solids[0] = solids[0].cut(beyond(pc, V.mul(X.d, -X.dir), big));
    solids = solids.filter((s) => { try { return volumeOf(s) > 1e-12; } catch { return false; } });
    // the sheet under the extended bend and past it to the corner goes (the other flange's metal it takes there is
    // made again with that flange's end)
    const W = (X.R0 + X.T) * (X.theta >= Math.PI / 2 ? 1 : Math.sin(X.theta)) + e;
    const lo = Math.min(aOfSig(X, X.sB), aOfSig(X, X.sZone)), hi = Math.max(aOfSig(X, X.sB), aOfSig(X, X.sZone));
    body = body.cut(box(V.add(V.add(X.O, V.mul(X.d, lo)), V.mul(X.up, -X.T - e)), X.d, X.w, X.up, hi - lo, W, X.T + 2 * e));
    pieces.push({ X, solids });
  }
  // the two new ends never take the same metal (the planes keep them apart; an Overlap of 1 only covers the end)
  const tolV = Math.max(1e-10, T * T * T * 1e-3);
  for (const s of pieces[0].solids) for (const t of pieces[1].solids) {
    let com = null; try { com = s.intersect(t); } catch { com = null; }
    const v = com ? volumeOf(com) : 0; com?.delete?.();
    if (v > tolV) throw refuse(`Wall 1 of ${f.name || 'this corner closure'} overlaps wall 2 of ${f.name || 'this corner closure'} at the corner: set a Gap, use an Open corner, or shorten one of them.`);
  }
  // nor metal already there (a hem on a wall's edge, another closure)
  for (const pz of pieces) {
    for (const s of pz.solids) {
      let com = null; try { com = s.intersect(body); } catch { com = null; }
      const v = com ? volumeOf(com) : 0;
      if (v > tolV) {
        const cb = bboxOf(com); com?.delete?.();
        const c = V.mul(V.add(cb.min, cb.max), 0.5);
        const w = (rec.walls || []).find((x) => x.box && [0, 1, 2].every((i) => c[i] >= x.box.min[i] - T && c[i] <= x.box.max[i] + T));
        throw refuse(`Wall ${pz.X === A ? 1 : 2} of ${f.name || 'this corner closure'} overlaps ${w ? `wall ${w.k} of ${w.name || 'a flange'}` : 'the sheet already there'} by ${(Math.round(Math.max(...[0, 1, 2].map((i) => cb.max[i] - cb.min[i])) * 1e4) / 1e4).toFixed(4)} in at the corner: set a Gap, use an Open corner, or shorten one of them.`);
      }
      com?.delete?.();
    }
  }
  for (const pz of pieces) for (const s of pz.solids) body = body.fuse(s);
  // the corner relief (above) where the two bend start lines meet
  if (relieved) {
    const h = T + Math.max(A.R0, B.R0) + 2.5 * T;
    const base = V.add(pc, V.mul(A.up, -T - 0.25 * T));
    let tool;
    if (rShape === 'square') {
      const ex = A.d, ey = V.norm(V.cross(A.up, ex));
      tool = box(V.add(V.add(base, V.mul(ex, -rSize / 2)), V.mul(ey, -rSize / 2)), ex, ey, A.up, rSize, rSize, h);
    } else tool = R.makeCylinder(rSize / 2, h, base, A.up);
    nameAll(tool, `${f.id}.relief`);
    body = body.cut(tool);
  }
  body = tidy(body);
  const parts = explodeSolids(body);
  if (!parts.length) throw refuse('The corner closure removed the whole body');
  if (parts.length > 1) ctx.warnings.push('The corner closure split the body into pieces');
  const meta = { ...(rec.meta || {}) };
  const reach = 2 * (Math.max(A.R0, B.R0) + T) + gap + 2 * T;
  meta.transitions = (meta.transitions || []).filter((t) => V.dist(t.p, pc) > 1e-6);
  if (f.transition === 'line') meta.transitions.push({ type: 'line', p: pc, r: [A.R0, B.R0], reach });
  if (!meta.transitions.length) delete meta.transitions;
  const walls = pieces.map((pz, i) => {
    let bx = null;
    for (const s of pz.solids) { const x = bboxOf(s); bx = bx ? { min: bx.min.map((v, j) => Math.min(v, x.min[j])), max: bx.max.map((v, j) => Math.max(v, x.max[j])) } : x; }
    return { fid: f.id, name: f.name || null, kind: 'corner', k: i + 1, box: bx };
  });
  ctx.state.setBody(rec.id, { ...rec, shape: parts.length === 1 ? parts[0] : body, meta, walls: [...(rec.walls || []).filter((w) => w.fid !== f.id), ...walls].slice(-96) });
  ctx.result.modified.push(rec.id);
  ctx.result.corner = { kind: A.bends3 ? '3-bend' : '2-bend' };
}

