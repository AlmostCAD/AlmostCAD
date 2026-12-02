// Sheet metal feature builders (worker side): base flange, edge flange, hem, contour flange, bend on a
// sketch line, convert-to-sheet-metal and rip. Every builder receives a fully resolved feature whose
// `rule` carries plain numbers: {T, K, R, reliefShape, reliefW, reliefD, cornerShape, cornerSize, miterGap,
// hemGap, name}.
import { R, V, regionToFace, loopToWire, volumeOf, explodeSolids, bboxOf } from '../occ.js';
import { putBodies, applyOp } from '../features/common.js';
import { prismNamed, revolNamed, nameAll, keyOf, journalFid, faceIndex } from '../history.js';
import { edgeSources, allGone } from '../features/solid.js';
import { edgeGeom, normalAt, rotVec, rotPt, quad, box, tidy, topology, faceArea, onFace } from './topo.js';
import { unfoldSheet, unfoldOpts } from './unfold.js';
import { hemPlan, HEM_RELIEF_TYPES } from '../../sheet/hemgeom.js';
import { smCorner } from './corner.js';

const DEG = Math.PI / 180;
const vecR = (a) => new R.Vector(a);

/** Sheet body metadata stored on the state body record. */
export const sheetMeta = (rule) => ({ sheet: { ...rule } });

function ruleOf(f) {
  const r = f.rule;
  if (!r || !(r.T > 0)) throw new Error('The sheet metal rule has no thickness');
  return r;
}

// =============================================================================== base flange (profile)
function baseFlange(ctx, f, rule) {
  const T = rule.T;
  let tool = null;
  for (const p of f.profiles || []) {
    const face = regionToFace(p.region, p.frame);
    const n = V.norm(p.frame.n);
    // (0.103.0) its edges named by sketch curve (the flanges and hems on them follow it), its two faces start and end
    const srcs = journalFid() ? edgeSources(face, p.region, p.frame) : null;
    const names = srcs ? { side: (k) => (srcs[k] ? `${f.id}.s.${srcs[k]}` : null), first: `${f.id}.start`, last: `${f.id}.end` } : null;
    let solid;
    if (f.side === 'mid') {
      const f0 = face.clone().translate(...V.mul(n, -T / 2));
      solid = names ? prismNamed(f0, V.mul(n, T), names) : R.basicFaceExtrusion(f0, vecR(V.mul(n, T)));
    } else {
      const dir = f.side === 'flip' ? -1 : 1;
      solid = names ? prismNamed(face, V.mul(n, T * dir), names) : R.basicFaceExtrusion(face, vecR(V.mul(n, T * dir)));
    }
    tool = tool ? tool.fuse(solid) : solid;
  }
  if (!tool) throw new Error('Select a profile');
  tool = tidy(tool);
  const op = f.op || 'new';
  if (op === 'join') {
    applyOp(ctx, tool, 'join', f.targets, f.id, 'sheet', sheetMeta(rule));
  } else {
    const ids = putBodies(ctx, f.id, tool, 'sheet', sheetMeta(rule), null);
    ctx.result.created.push(...ids);
  }
}

// =============================================================================== edge analysis
/** Faces of `shape` that contain an edge with hash `h`. */
function facesOfEdge(shape, h) {
  const out = [];
  for (const face of shape.faces) {
    let has = false;
    for (const e of face.edges) { if (e.hashCode === h) has = true; e.delete?.(); }
    if (has) out.push(face); else face.delete?.();
  }
  return out;
}

/** Max extent of a face's boundary points from m along dir. */
function faceExtent(face, m, dir) {
  let mx = -Infinity;
  for (const e of face.edges) {
    const g = edgeGeom(e);
    const pts = g.type === 'LINE' ? [g.a, g.b] : g.sample(8);
    for (const p of pts) mx = Math.max(mx, V.dot(V.sub(p, m), dir));
    e.delete?.();
  }
  return mx;
}

/**
 * A straight edge on the rim of a sheet panel: the panel face F (normal n) and the thickness face S
 * (normal w, pointing away from the material). Returns {E0, E1, d, len, n, w}.
 */
export function panelEdgeInfo(shape, edge, T) {
  const g = edgeGeom(edge);
  if (g.type !== 'LINE') throw new Error('Flanges and hems need straight edges');
  const adj = facesOfEdge(shape, g.hash);
  if (adj.length !== 2) { adj.forEach((f) => f.delete?.()); throw new Error('The edge is not on the rim of a sheet'); }
  const m = g.mid();
  const n1 = normalAt(adj[0], m), n2 = normalAt(adj[1], m);
  const tolT = Math.max(T * 0.02, 1e-5);
  const ext2 = faceExtent(adj[1], m, V.mul(n1, -1));
  const ext1 = faceExtent(adj[0], m, V.mul(n2, -1));
  adj.forEach((f) => f.delete?.());
  let n, w;
  if (Math.abs(ext2 - T) < tolT) { n = n1; w = n2; }
  else if (Math.abs(ext1 - T) < tolT) { n = n2; w = n1; }
  else throw new Error('Select an edge on the side of the sheet (where the thickness face meets the panel)');
  if (Math.abs(V.dot(n, w)) > 1e-3) throw new Error('The sheet edge must be square to the panel');
  return { E0: g.a, E1: g.b, d: g.line.d, len: g.len, n, w, hash: g.hash };
}

// =============================================================================== flange geometry
/** Bend start offset (along w from the original edge, <= 0 trims the panel) for a bend position. */
function bendStart(position, theta, R0, T) {
  const t2 = Math.tan(Math.min(theta, 179 * DEG) / 2);
  switch (position) {
    case 'inside': return -(R0 + T) * t2;      // outer mold line at the original edge
    case 'outside': return -R0 * t2;           // inner mold line at the original edge
    case 'tangent': return theta >= Math.PI / 2 - 1e-9 ? -(R0 + T) : -(R0 + T) * Math.sin(theta);
    default: return 0;                         // 'edge': the bend starts at the edge
  }
}

/** Straight flange length (after the bend) from a height and its datum. */
function straightLength(H, datum, theta, R0, T) {
  if (datum === 'straight') return H;
  const t2 = Math.tan(Math.min(theta, 179 * DEG) / 2);
  if (datum === 'inner') return H - R0 * t2;
  return H - (R0 + T) * t2;
}

/**
 * Solids of one flange: bend (revolved section) and plate (extruded rotated section), plus helpers.
 * spec: {info, T, R0, theta (rad), Lf, delta, a0, a1, flip, steps?, inflate?}
 * (0.102.0) `steps` folds the section by a chain instead (src/sheet/hemgeom.js: { R, angle[, rev] } bends and { leg }
 * runs: a rope's turn back, a double hem's second fold); `inflate` grows the section by that much on both faces (the
 * zone a corner closure clears). Without them the one bend and plate are made exactly as before.
 */
export function flangeParts(spec) {
  const { info, T, R0, theta, Lf, delta, a0, a1, flip } = spec;
  const { E0, d, n, w } = info;
  const up = flip ? V.mul(n, -1) : n;
  const O = flip ? V.add(E0, V.mul(n, -T)) : E0;          // a point on the inner face plane at the edge start
  const P = (a, ww, u) => V.add(V.add(V.add(O, V.mul(d, a)), V.mul(w, ww)), V.mul(up, u));
  const e = spec.inflate || 0;
  const sec = quad(P(a0, delta, e), P(a1, delta, e), P(a1, delta, -T - e), P(a0, delta, -T - e));
  const axisPt = P(0, delta, R0);
  const k = V.norm(V.cross(w, up));
  const parts = [];
  const steps = spec.steps || [...(R0 > 1e-9 || theta > 1e-9 ? [{ R: R0, angle: theta }] : []), ...(Lf > 1e-9 ? [{ leg: Lf }] : [])];
  // (0.103.0) spec.name(kind, step, role): each face of a bend (b) or a leg (l) of the chain named by the side of the
  // section it is swept from (inside, outside, the end at a0 or a1) or its start / end, so a hem or a corner closure
  // picked on it finds it again after the flange is made again
  const roles = spec.name ? sectionRoles(sec, [P(a0, delta, e), P(a1, delta, e), P(a1, delta, -T - e), P(a0, delta, -T - e)]) : null;
  const named = (kind, i, flip = false) => (roles ? {
    side: (k) => (roles[k] ? spec.name(kind, i, roles[k]) : null),
    first: spec.name(kind, i, flip ? 'end' : 'start'), last: spec.name(kind, i, flip ? 'start' : 'end'),
  } : null);
  // the chain: the section where it is now, which way the sheet runs (t), the inner face's outward normal (nA) and a
  // point on the inner face at a = 0 (pA); a bend turns about an axis R off the inner face (rev: R off the outer face)
  let cur = sec.clone(), t = w, nA = up, pA = P(0, delta, 0);
  for (const [si, s] of steps.entries()) {
    if (s.leg !== undefined) {
      if (!(s.leg > 1e-9)) continue;
      const v = V.mul(t, s.leg);
      parts.push(roles ? prismNamed(cur, v, named('l', si)) : R.basicFaceExtrusion(cur, vecR(v)));
      const nx = cur.clone().translate(...v); cur.delete?.(); cur = nx;
      pA = V.add(pA, v);
      continue;
    }
    if (!(s.angle > 1e-9) && !(s.R > 1e-9)) continue;
    const ax = s.rev ? V.sub(pA, V.mul(nA, T + s.R)) : V.add(pA, V.mul(nA, s.R));
    const kk = s.rev ? V.mul(k, -1) : k;
    const nx = cur.clone().rotate(s.angle / DEG, ax, kk);
    // (0.102.0) axisHint: the bend's faces turn about the axis the way the hint points (swept back from its end), so a
    // corner closure's new end runs on the body's own bend surfaces and the cleanup can merge them into one face
    const back = spec.axisHint && V.dot(kk, spec.axisHint) < 0;
    parts.push(back ? revolNamed(nx.clone(), ax, V.mul(kk, -1), s.angle / DEG, named('b', si, true)) : revolNamed(cur.clone(), ax, kk, s.angle / DEG, named('b', si)));
    cur.delete?.(); cur = nx;
    t = rotVec(t, kk, s.angle); nA = rotVec(nA, kk, s.angle); pA = rotPt(pA, ax, kk, s.angle);
  }
  cur.delete?.();
  sec.delete?.();
  return { parts, axisPt, k, up, O, P, wT: rotVec(w, k, theta), upT: rotVec(up, k, theta) };
}

/** (0.103.0) Which side of a flange's section each of its edges is (in the face's edge order): in, e1, out, e0. */
function sectionRoles(sec, corners) {
  const sides = ['in', 'e1', 'out', 'e0'];
  const mids = corners.map((p, i) => V.mul(V.add(p, corners[(i + 1) % 4]), 0.5));
  const fi = faceIndex(sec.wrapped, 'EDGE');
  try {
    return fi.list.map((e) => {
      const w = new R.Edge(R.downcast(e));
      try {
        const q = w.pointAt(0.5); const at = [q.x, q.y, q.z]; q.delete?.();
        let best = 0, bd = Infinity;
        mids.forEach((m, i) => { const d = V.dist(m, at); if (d < bd) { bd = d; best = i; } });
        return sides[best];
      } finally { w.delete?.(); }
    });
  } finally { fi.free(); }
}

/** Relief cut (in the panel) next to a partial flange end. side: +1 beyond a1, -1 before a0. */
function reliefCut(fp, spec, aEnd, side, rule) {
  const { T, delta } = spec;
  const shape = rule.reliefShape || 'round';
  if (shape === 'none') return null;
  const rw = shape === 'tear' ? Math.max(T * 0.05, 0.002) : Math.max(rule.reliefW || T, 1e-4);
  const depth = Math.min(delta, 0) - Math.max(rule.reliefD ?? T * 0.5, 0);
  const eps = T * 0.25;
  const aA = side > 0 ? aEnd : aEnd - rw;
  const { P, up } = fp;
  const ex = V.norm(V.sub(P(1, 0, 0), P(0, 0, 0)));
  const ey = V.norm(V.sub(P(0, 1, 0), P(0, 0, 0)));
  let cut = box(P(aA, depth, -T - eps), ex, ey, up, rw, -depth + eps, T + 2 * eps);
  if (shape === 'round' && rw > 1e-6) {
    // obround end inside the panel
    const c = P(aA + rw / 2, depth, -T - eps);
    const cyl = R.makeCylinder(rw / 2, T + 2 * eps, c, up);
    cut = cut.fuse(cyl);
  }
  return cut;
}

/** Points where two flange edges meet (shared endpoint), with which ends. */
function sharedCorner(a, b, tol) {
  const ends = (x) => [x.info.E0, x.info.E1];
  const ea = ends(a), eb = ends(b);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) if (V.dist(ea[i], eb[j]) < tol) return { ia: i, ib: j, p: ea[i] };
  return null;
}

/** Where two solids overlap: {v (volume), along (its extent along dir), center} or null when they do not. */
function overlapOf(a, b, dir, tolV) {
  let com = null;
  try { com = a.intersect(b); } catch { return null; }
  let v = 0;
  try { v = volumeOf(com); } catch { v = 0; }
  if (!(v > tolV)) { com.delete?.(); return null; }
  const bb = bboxOf(com);
  com.delete?.();
  let lo = Infinity, hi = -Infinity;
  for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) {
    const t = V.dot([x, y, z], dir); lo = Math.min(lo, t); hi = Math.max(hi, t);
  }
  return { v, along: hi - lo, center: V.mul(V.add(bb.min, bb.max), 0.5) };
}

const boxesMeet = (p, q, tol) => [0, 1, 2].every((i) => p.min[i] <= q.max[i] + tol && q.min[i] <= p.max[i] + tol);

/**
 * (0.102.0) Mitcad's wall-overlap refusal: two walls that would take the same metal are never fused into one lump (its
 * flat pattern cannot be made); the message names both. Walls are numbered in the order their edges were picked.
 */
export function wallOverlapError({ wallA, wallB, along, corner = true, hint = 'set a Gap, use an Open corner, or shorten one of them' }) {
  return new Error(`${wallA} overlaps ${wallB} by ${(Math.round(along * 1e4) / 1e4).toFixed(4)} in${corner ? ' at the corner' : ''}: ${hint}.`);
}

/** The walls a sheet body's flange, hem and corner closure features made (worker-only, plain data): which one is where. */
function wallsWith(rec, add, fid) {
  const kept = (rec.walls || []).filter((w) => w.fid !== fid);
  return [...kept, ...add].slice(-96);
}

/** The earlier wall a point is in (the smallest box that holds it), for naming what a new wall runs into. */
function wallAt(rec, p, tol) {
  let best = null;
  for (const w of rec.walls || []) {
    const b = w.box;
    if (!b || ![0, 1, 2].every((i) => p[i] >= b.min[i] - tol && p[i] <= b.max[i] + tol)) continue;
    const vol = (b.max[0] - b.min[0] + tol) * (b.max[1] - b.min[1] + tol) * (b.max[2] - b.min[2] + tol);
    if (!best || vol < best.vol) best = { w, vol };
  }
  return best?.w || null;
}
const wallName = (w) => `wall ${w.k} of ${w.name || (w.kind === 'hem' ? 'a hem' : w.kind === 'corner' ? 'a corner closure' : 'a flange')}`;

/** Hem tags on a sheet body (meta.hems): one per fold, so the flat pattern and Fab Check know a hem by its fold. */
function withHemTags(meta, tags) {
  const list = [...(meta?.hems || [])];
  for (const t of tags) {
    if (!list.some((x) => x.type === t.type && x.fold === t.fold && Math.abs(x.r - t.r) < 1e-9 && Math.abs(x.angle - t.angle) < 1e-7 && (x.extra || 0) === (t.extra || 0))) list.push(t);
  }
  return { ...(meta || {}), hems: list };
}

/** The half of space past a plane (point o, unit normal mn) on side sgn, beyond gap / 2: a removal tool. */
function halfSpace(o0, mn, sgn, gap, big) {
  const o = V.add(o0, V.mul(mn, -sgn * gap / 2));
  const t1 = V.norm(Math.abs(mn[0]) < 0.9 ? V.cross(mn, [1, 0, 0]) : V.cross(mn, [0, 1, 0]));
  const t2 = V.cross(mn, t1);
  const corner = V.add(V.add(o, V.mul(t1, -big / 2)), V.mul(t2, -big / 2));
  return box(corner, t1, t2, V.mul(mn, sgn), big, big, big);
}

/** Corner relief (round: a cylinder, square: a box) through the sheet at pc, its axis along up. */
function cornerReliefTool(pc, up, ex, shape, size, h, T) {
  if (shape === 'none' || !(size > 1e-6)) return null;
  const base = V.add(pc, V.mul(up, -T - 0.25 * T));
  if (shape === 'square') {
    const ey = V.norm(V.cross(up, ex));
    return box(V.add(V.add(base, V.mul(ex, -size / 2)), V.mul(ey, -size / 2)), ex, ey, up, size, size, h);
  }
  return R.makeCylinder(size / 2, h, base, up);
}

/**
 * Build flanges (or hems) on edges of sheet bodies.
 * items: [{ref, H|Lf, datum, theta, position, flip, extent:{type, o1, o2, width}, R0, steps?, relief?}]
 * opts: { hem, miter (hems: corners between this feature's hems mitered like flanges), tags (hem folds for the flat
 * pattern), name (the feature's, for the overlap refusal) }
 */
function buildEdgeFlanges(ctx, f, rule, items, { hem = false, miter = false, tags = null, name = null } = {}) {
  const T = rule.T;
  const what = hem ? 'hem' : 'flange';
  const featName = name || f.name || (hem ? 'this hem' : 'this flange');
  // group by body
  const groups = new Map();
  // (0.103.0) an edge that is gone is left out (the rest are made) and the step says which
  ctx.picks = { of: items.length, kind: 'edge', verb: hem ? 'hemmed' : 'flanged' };
  for (const it of items) {
    const r = ctx.ref.tryEdge ? ctx.ref.tryEdge(it.ref) : ctx.ref.edge(it.ref);
    if (!r) continue;
    const rec = ctx.state.body(r.bodyId);
    if (!rec) throw new Error('A selected edge has no body');
    if (rec.kind !== 'sheet') throw new Error('Flanges can only be added to sheet metal bodies');
    if (!groups.has(rec.id)) groups.set(rec.id, { rec, list: [] });
    groups.get(rec.id).list.push({ ...it, edge: r.edge, k: items.indexOf(it) + 1, ename: r.name || null });
  }
  if (!groups.size && ctx.lost?.length) throw allGone(ctx, 'edge');
  // each wall named for the edge it stands on (its pick's name), so dropping another edge leaves its names alone
  // (by the edge's name as it is found now, not as the pick stores it: a pick that learns its name keeps its walls' names)
  const wallOf = (S) => (Array.isArray(S.it.ename) ? `w${keyOf(S.it.ename.join('|'))}` : `wk${S.k}`);
  const nameFn = (S) => (journalFid() ? (kind, i, role) => `${f.id}.${wallOf(S)}.${kind}${i}.${role}` : null);
  for (const { rec, list: picked } of groups.values()) {
    let list = picked;
    const body0 = rec.shape;
    const bodyRule = rec.meta?.sheet || rule;
    const Tb = bodyRule.T || T;
    if (Math.abs(Tb - T) > 1e-6) ctx.warnings.push(`The body's rule thickness (${Tb}) differs from the feature rule (${T}); using the body's.`);
    // the top and bottom edges of one side of the sheet are the same side: one flange there, not two overlapping ones
    const seen = [];
    const sameSide = (a, b) => V.dot(a.w, b.w) > 0.999 && V.dot(a.n, b.n) < -0.999
      && Math.abs(V.dot(V.sub(b.E0, a.E0), a.w)) < Math.max(Tb * 0.02, 1e-5)
      && Math.abs(Math.abs(V.dot(V.sub(b.E0, a.E0), a.n)) - Tb) < Math.max(Tb * 0.02, 1e-5);
    list = list.filter((it) => {
      const info = panelEdgeInfo(body0, it.edge, Tb);
      if (seen.some((x) => sameSide(x, info))) {
        ctx.warnings.push(`Both edges of one side of the sheet were selected; one ${what} was made there`);
        return false;
      }
      seen.push(info);
      return true;
    });
    const specs = list.map((it) => {
      const info = panelEdgeInfo(body0, it.edge, Tb);
      const theta = it.theta;
      const R0 = it.R0 ?? bodyRule.R;
      const delta = bendStart(it.position, theta, R0, Tb);
      const Lf = it.Lf !== undefined ? it.Lf : straightLength(it.H, it.datum, theta, R0, Tb);
      if (Lf < -1e-9) throw new Error(`${hem ? 'Hem length' : 'Flange height'} is too small for the bend radius and thickness`);
      let a0 = 0, a1 = info.len;
      const ex = it.extent || { type: 'full' };
      if (ex.type === 'offsets') { a0 = Math.max(0, ex.o1 || 0); a1 = info.len - Math.max(0, ex.o2 || 0); }
      else if (ex.type === 'width') { const W = Math.min(ex.width || info.len, info.len); const c = info.len / 2 + (ex.shift || 0); a0 = c - W / 2; a1 = c + W / 2; }
      if (a1 - a0 < 1e-6) throw new Error('The flange width is zero');
      return { it, k: it.k, info, theta, R0, delta, Lf: Math.max(Lf, 0), steps: it.steps || null, a0, a1, flip: !!it.flip, T: Tb, ext0: 0, ext1: 0, partial0: a0 > 1e-6, partial1: a1 < info.len - 1e-6 };
    });
    // (0.86.0) which way each wall goes from its edge (the way it was picked decides it, and nothing else said so)
    ctx.result.flanges = [...(ctx.result.flanges || []), ...specs.map((sp) => {
      const up = sp.flip ? V.mul(sp.info.n, -1) : sp.info.n;
      const k = V.norm(V.cross(sp.info.w, up));
      return { wall: rotVec(sp.info.w, k, sp.theta), edge_middle: V.add(sp.info.E0, V.mul(sp.info.d, sp.info.len / 2)) };
    })];
    // corners between flanges on adjacent edges (same panel side, same direction)
    const tolC = Math.max(Tb * 1e-3, 1e-6);
    const corners = [];
    for (let i = 0; i < specs.length; i++) {
      for (let j = i + 1; j < specs.length; j++) {
        const A = specs[i], B = specs[j];
        if (V.dot(A.info.n, B.info.n) < 0.999 || A.flip !== B.flip) continue;
        const c = sharedCorner(A, B, tolC);
        if (!c) continue;
        const fullA = c.ia === 0 ? !A.partial0 : !A.partial1;
        const fullB = c.ib === 0 ? !B.partial0 : !B.partial1;
        if (!fullA || !fullB) continue;
        corners.push({ A, B, ...c });
      }
    }
    // extensions so flanges meet at closed corners (then mitered); hems butt instead (later one shortened) unless
    // Miter Corners is on: then they are extended and mitered like flanges
    for (const cn of corners) {
      const { A, B } = cn;
      if (hem && !miter) {
        // auto relief: the later hem is shortened at the shared end
        const cut = B.R0 + B.T;
        if (cn.ib === 0) B.a0 += cut; else B.a1 -= cut;
        continue;
      }
      // how far a wall stands out past its edge at the corner: what the other one is extended by to meet it
      const outerOff = hem ? (S) => S.delta + S.R0 + S.T
        : (S) => S.delta + (S.R0 + S.T) * Math.sin(Math.min(S.theta, Math.PI / 2)) + Math.max(0, S.Lf * Math.cos(S.theta)) + S.T;
      const eA = Math.max(0, outerOff(B)), eB = Math.max(0, outerOff(A));
      if (cn.ia === 0) A.ext0 = Math.max(A.ext0, eA); else A.ext1 = Math.max(A.ext1, eA);
      if (cn.ib === 0) B.ext0 = Math.max(B.ext0, eB); else B.ext1 = Math.max(B.ext1, eB);
    }
    // panel trims and reliefs (over the flange's edge span; the bend replaces that strip)
    let cutTool = null;
    const addCut = (s) => { if (s) cutTool = cutTool ? cutTool.fuse(s) : s; };
    const partsOf = (S, a0, a1, named = false) => flangeParts({ info: S.info, T: S.T, R0: S.R0, theta: S.theta, Lf: S.Lf, delta: S.delta, a0, a1, flip: S.flip, steps: S.steps, ...(named ? { name: nameFn(S) } : {}) });
    for (const S of specs) {
      if (S.delta < -1e-9) {
        const fp = partsOf(S, S.a0, S.a1);
        fp.parts.forEach((x) => x.delete?.());
        const eps = S.T * 0.25;
        const ex = V.norm(S.info.d), ey = V.norm(S.info.w);
        addCut(box(fp.P(S.a0, S.delta, -S.T - eps), ex, ey, fp.up, S.a1 - S.a0, -S.delta + eps, S.T + 2 * eps));
        if (S.partial0) addCut(reliefCut(fp, S, S.a0, -1, bodyRule));
        if (S.partial1) addCut(reliefCut(fp, S, S.a1, +1, bodyRule));
      }
    }
    const gap = Math.max(bodyRule.miterGap ?? Tb, 0);
    // ends that run into existing material (an earlier flange or hem) are pulled back with a gap, like
    // automatic relief, reported instead of silent
    const remain = cutTool ? body0.cut(cutTool) : body0;
    const unprobed = [];
    for (const S of specs) {
      const c0 = corners.some((c) => (c.A === S && c.ia === 0) || (c.B === S && c.ib === 0));
      const c1 = corners.some((c) => (c.A === S && c.ia === 1) || (c.B === S && c.ib === 1));
      if (c0 && c1) { unprobed.push(S); continue; }
      const e = Math.max(S.T * 0.05, 1e-4);
      const probe = partsOf(S, S.a0 - (c0 ? 0 : e), S.a1 + (c1 ? 0 : e));
      let i0 = Infinity, i1 = -Infinity;
      for (const part of probe.parts) {
        let com = null;
        try { com = part.intersect(remain); } catch { com = null; }
        if (com && volumeOf(com) > 1e-12) {
          const bb = bboxOf(com);
          for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) {
            const t = V.dot(V.sub([x, y, z], S.info.E0), S.info.d);
            i0 = Math.min(i0, t); i1 = Math.max(i1, t);
          }
        }
        part.delete?.();
      }
      if (!(i1 >= i0)) continue;
      const mid = (S.a0 + S.a1) / 2;
      const was = S.a1 - S.a0;
      const a0w = S.a0, a1w = S.a1;
      if (i0 >= mid - 1e-9 && !c1) S.a1 = Math.min(S.a1, i0 - gap);
      else if (i1 <= mid + 1e-9 && !c0) S.a0 = Math.max(S.a0, i1 + gap);
      else throw new Error(`The ${what} runs into existing material along its length`);
      if (S.a1 - S.a0 < 1e-6) throw new Error(`The ${what} has no room between existing flanges`);
      ctx.warnings.push(`${hem ? 'Hem' : 'Flange'} shortened by ${(was - (S.a1 - S.a0)).toFixed(4)} in to clear existing material`);
      // (0.102.0) a hem's bend relief override: a relief of its own where it stops short
      const rel = S.it.relief;
      if (rel && S.delta < -1e-9) {
        const fp = partsOf(S, S.a0, S.a1);
        fp.parts.forEach((x) => x.delete?.());
        const rr = { reliefShape: rel.shape, reliefW: rel.width, reliefD: rel.depth };
        if (S.a1 < a1w - 1e-9) addCut(reliefCut(fp, S, S.a1, +1, rr));
        if (S.a0 > a0w + 1e-9) addCut(reliefCut(fp, S, S.a0, -1, rr));
      }
    }
    const built = specs.map((S) => {
      const fp = partsOf(S, S.a0 - S.ext0, S.a1 + S.ext1, true);
      return { S, fp, solids: fp.parts };
    });
    // miters at closed corners
    for (const cn of corners) {
      if (hem && !miter) continue;
      const bA = built.find((b) => b.S === cn.A), bB = built.find((b) => b.S === cn.B);
      let planePt, mn, sA;
      const big = 1e3 * Math.max(1, bA.S.info.len + bB.S.info.len);
      if (hem) {
        // a hem's layers lie along the sheet: the miter is the upright plane halfway between the two edges
        mn = V.sub(bA.S.info.w, bB.S.info.w);
        if (V.len(mn) < 1e-9) continue;
        mn = V.norm(mn);
        planePt = cn.p;
        const testA = V.add(V.add(bA.S.info.E0, V.mul(bA.S.info.d, bA.S.info.len / 2)), V.mul(bA.S.info.w, -bA.S.T));
        sA = Math.sign(V.dot(V.sub(testA, planePt), mn)) || 1;
      } else {
        // mid-planes of the two plates: normal = rotated "up", through the plate's mid surface
        const mid = (b) => {
          const { fp, S } = b;
          const nrm = fp.upT; // inner-side normal of the plate
          const q = rotPt(fp.P((S.a0 + S.a1) / 2, S.delta, -S.T / 2), fp.axisPt, fp.k, S.theta);
          return { q, nrm };
        };
        const mA = mid(bA), mB = mid(bB);
        mn = V.sub(mA.nrm, mB.nrm);
        if (V.len(mn) < 1e-9) continue;
        mn = V.norm(mn);
        const off = V.dot(mA.q, mA.nrm) - V.dot(mB.q, mB.nrm);
        // bisector plane: dot(x, mn) = off / |nA - nB|  (equal distance to both mid-planes)
        const lenN = V.len(V.sub(mA.nrm, mB.nrm));
        const c0 = off / lenN;
        planePt = V.mul(mn, c0);
        // which side keeps A: test a point well inside A's plate
        const testA = V.add(mA.q, V.mul(rotVec(bA.S.info.w, bA.fp.k, bA.S.theta), Math.max(bA.S.Lf * 0.5, bA.S.T)));
        sA = Math.sign(V.dot(V.sub(testA, planePt), mn)) || 1;
      }
      // remove from A everything on B's side (beyond -gap/2) and vice versa
      const cutA = halfSpace(planePt, mn, -sA, gap, big), cutB = halfSpace(planePt, mn, sA, gap, big);
      // (0.103.0) the miter faces named for the wall they end
      nameAll(cutA, `${f.id}.${wallOf(bA.S)}.miter`); nameAll(cutB, `${f.id}.${wallOf(bB.S)}.miter`);
      bA.solids = bA.solids.map((s) => s.cut(cutA));
      bB.solids = bB.solids.map((s) => s.cut(cutB));
      // corner relief at the meeting point of the two bend start lines
      const shape = bodyRule.cornerShape || 'none';
      if (shape !== 'none' && bodyRule.cornerSize > 1e-6) {
        const SA = bA.S, SB = bB.S;
        const pA = bA.fp.P(cn.ia === 0 ? 0 : SA.info.len, SA.delta, 0);
        const pc = V.add(pA, V.mul(SB.info.w, SB.delta));
        const h = SA.T + SA.R0 + SA.T + 0.5 * SA.T;
        addCut(cornerReliefTool(pc, bA.fp.up, V.norm(SA.info.d), shape, bodyRule.cornerSize, h, SA.T));
      }
    }
    // (0.102.0) walls that would take the same metal are refused, both named: this feature's walls against each other,
    // and a wall whose ends both sit at this feature's corners (the only kind not cleared above) against what is there
    const tolV = Math.max(1e-10, Tb * Tb * Tb * 1e-3);
    const boxes = built.map((b) => b.solids.map((s) => bboxOf(s)));
    const myName = (S) => `Wall ${S.k} of ${featName}`;
    for (let i = 0; i < built.length; i++) {
      for (let j = i + 1; j < built.length; j++) {
        for (let p = 0; p < built[i].solids.length; p++) {
          for (let q = 0; q < built[j].solids.length; q++) {
            if (!boxesMeet(boxes[i][p], boxes[j][q], 0)) continue;
            const o = overlapOf(built[i].solids[p], built[j].solids[q], built[j].S.info.d, tolV);
            if (!o) continue;
            const cornerPair = corners.some((c) => (c.A === built[i].S && c.B === built[j].S) || (c.A === built[j].S && c.B === built[i].S));
            throw wallOverlapError({
              wallA: myName(built[j].S), wallB: `wall ${built[i].S.k} of ${featName}`, along: o.along, corner: cornerPair,
              hint: hem && cornerPair ? 'tick Miter Corners, or hem one of these edges in a Hem of its own' : undefined,
            });
          }
        }
      }
    }
    for (const S of unprobed) {
      const b = built.find((x) => x.S === S);
      for (const s of b.solids) {
        const o = overlapOf(s, remain, S.info.d, tolV);
        if (!o) continue;
        const w = wallAt(rec, o.center, Tb);
        throw wallOverlapError({ wallA: myName(S), wallB: w ? wallName(w) : 'the sheet already there', along: o.along, corner: false });
      }
    }
    let body = body0;
    if (cutTool) body = body.cut(cutTool);
    for (const b of built) for (const s of b.solids) body = body.fuse(s);
    body = tidy(body);
    const pieces = explodeSolids(body);
    if (pieces.length > 1) ctx.warnings.push(`The ${what} split the body into pieces`);
    if (!pieces.length) throw new Error(`The ${what} produced no material`);
    const walls = built.map((b) => {
      let bb = null;
      for (const s of b.solids) { try { const x = bboxOf(s); bb = bb ? { min: bb.min.map((v, i) => Math.min(v, x.min[i])), max: bb.max.map((v, i) => Math.max(v, x.max[i])) } : x; } catch { /* */ } }
      return { fid: f.id, name: featName, kind: what, k: b.S.k, box: bb };
    });
    const next = { ...rec, shape: pieces.length === 1 ? pieces[0] : body, walls: wallsWith(rec, walls, f.id) };
    if (tags?.length) next.meta = withHemTags(rec.meta, tags);
    ctx.state.setBody(rec.id, next);
    ctx.result.modified.push(rec.id);
  }
}

// =============================================================================== flange (dispatch)
export function smFlange(ctx) {
  const f = ctx.f;
  const rule = ruleOf(f);
  if (f.profiles && f.profiles.length) return baseFlange(ctx, f, rule);
  if (!f.edges || !f.edges.length) throw new Error('Select a profile (base flange) or edges (edge flange)');
  const theta = (f.angle ?? 90) * DEG;
  if (!(theta > 0) || theta > Math.PI + 1e-9) throw new Error('The flange angle must be between 0 and 180 degrees');
  const items = f.edges.map((ref) => ({
    ref, theta, H: f.height, datum: f.datum || 'outer', position: f.position || 'inside', flip: !!f.flip,
    extent: f.extent, R0: f.radius ?? undefined,
  }));
  buildEdgeFlanges(ctx, f, rule, items, { name: f.name });
}

// =============================================================================== hem
/**
 * Hem (0.102.0: six types). Flat, Open and Rolled are made exactly as before (old designs keep their
 * 'flat' / 'open' / 'rolled' and 'tangent' / 'edge'); Teardrop, Rope and Double fold the edge by the chains
 * src/sheet/hemgeom.js works out. Every fold is tagged on the body (meta.hems) for the flat pattern, its DXF note,
 * Fab Check and the rule's Hem deduction.
 */
export function smHem(ctx) {
  const f = ctx.f;
  const rule = ruleOf(f);
  if (!f.edges || !f.edges.length) throw new Error('Select edges to hem');
  const T = rule.T;
  const type = f.hemType || 'flat';
  const plan = hemPlan({
    type, T, ruleR: rule.R, hemGap: rule.hemGap ?? 0.01,
    length: f.length ?? 0.5,
    gap: f.gap ?? (type === 'open' ? T : 1 / 16),
    radius: f.radius ?? (type === 'rolled' ? T : 0.125),
    angle: (f.angle ?? 225) * DEG,
    setback: f.setback ?? T,
  });
  // a bend relief override applies to open and double hems only
  const relief = f.reliefOverride && HEM_RELIEF_TYPES.has(type) ? {
    shape: f.reliefOverride.shape || rule.reliefShape || 'round',
    width: f.reliefOverride.width ?? rule.reliefW ?? T,
    depth: f.reliefOverride.depth ?? rule.reliefD ?? T,
  } : null;
  const items = f.edges.map((ref) => ({
    ref, theta: plan.theta, Lf: 0, steps: plan.steps, position: f.position || 'tangent', flip: !!f.flip, extent: { type: 'full' }, R0: plan.R0, relief,
  }));
  buildEdgeFlanges(ctx, f, rule, items, { hem: true, miter: !!f.miter, tags: plan.folds, name: f.name });
}

// =============================================================================== contour flange
/** Fillet sharp corners of an ordered 2D chain of lines/arcs. radiusAt(turnLeft) -> radius. */
function filletChain(chain, radiusAt) {
  const segs = chain.map((s) => ({ ...s }));
  const out = [];
  const dirOf = (s, end) => {
    if (s.type === 'line') return V2.norm(V2.sub(s.b, s.a));
    const ang = end ? s.a1 : s.a0;
    const t = [-Math.sin(ang), Math.cos(ang)];
    return s.ccw === false ? V2.mul(t, -1) : t;
  };
  for (let i = 0; i < segs.length; i++) {
    const cur = segs[i];
    out.push(cur);
    const nxt = segs[i + 1];
    if (!nxt) break;
    const t1 = dirOf(cur, true), t2 = dirOf(nxt, false);
    const cr = t1[0] * t2[1] - t1[1] * t2[0];
    const dt = t1[0] * t2[0] + t1[1] * t2[1];
    const turn = Math.atan2(cr, dt); // + left
    if (Math.abs(turn) < 0.5 * DEG) continue; // tangent already
    if (cur.type !== 'line' || nxt.type !== 'line') throw new Error('Contour corners must be between straight lines (or tangent arcs)');
    const r = radiusAt(turn > 0);
    if (r <= 1e-9) continue;
    const td = r * Math.tan(Math.abs(turn) / 2);
    const C = cur.b;
    if (td > V2.len(V2.sub(cur.b, cur.a)) + 1e-9 || td > V2.len(V2.sub(nxt.b, nxt.a)) + 1e-9) throw new Error('A contour segment is too short for the bend radius');
    const pA = V2.sub(C, V2.mul(t1, td));
    const pB = V2.add(C, V2.mul(t2, td));
    cur.b = pA; nxt.a = pB;
    const nL = turn > 0 ? [-t1[1], t1[0]] : [t1[1], -t1[0]];
    const ctr = V2.add(pA, V2.mul(nL, r));
    const a0 = Math.atan2(pA[1] - ctr[1], pA[0] - ctr[0]);
    const a1 = Math.atan2(pB[1] - ctr[1], pB[0] - ctr[0]);
    out.push({ type: 'arc', c: ctr, r, a0, a1, ccw: turn > 0 });
  }
  return out;
}

const V2 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1]],
  mul: (a, s) => [a[0] * s, a[1] * s],
  len: (a) => Math.hypot(a[0], a[1]),
  norm: (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; },
};

/** Offset a G1 chain of lines/arcs by distance o to the left (o > 0) or right (o < 0) of travel. */
function offsetChain(chain, o) {
  return chain.map((s) => {
    if (s.type === 'line') {
      const t = V2.norm(V2.sub(s.b, s.a));
      const nL = [-t[1], t[0]];
      return { type: 'line', a: V2.add(s.a, V2.mul(nL, o)), b: V2.add(s.b, V2.mul(nL, o)) };
    }
    // left of travel is toward the center for ccw arcs
    const r = s.ccw === false ? s.r + o : s.r - o;
    if (r <= 1e-9) throw new Error('The bend radius is too small for the thickness on that side');
    return { ...s, r };
  });
}

const segStart = (s) => (s.type === 'line' ? s.a : [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)]);
const segEnd = (s) => (s.type === 'line' ? s.b : [s.c[0] + s.r * Math.cos(s.a1), s.c[1] + s.r * Math.sin(s.a1)]);
const revSeg = (s) => (s.type === 'line' ? { type: 'line', a: s.b, b: s.a } : { ...s, a0: s.a1, a1: s.a0, ccw: s.ccw === false });

export function smContour(ctx) {
  const f = ctx.f;
  const rule = ruleOf(f);
  const T = rule.T, R0 = f.radius ?? rule.R;
  const chain = f.chain;
  if (!chain || !chain.length) throw new Error('Select an open sketch profile (lines and arcs)');
  const side = f.side || 'left'; // material side relative to the chain direction
  let ref, other;
  if (side === 'mid') {
    const filleted = filletChain(chain, () => R0 + T / 2);
    ref = offsetChain(filleted, T / 2);
    other = offsetChain(filleted, -T / 2);
  } else {
    const sL = side === 'left' ? 1 : -1;
    // material inside the turn -> the chain is the outer face (radius R + T); outside -> inner face (R)
    const filleted = filletChain(chain, (turnLeft) => ((turnLeft ? 1 : -1) === sL ? R0 + T : R0));
    ref = filleted;
    other = offsetChain(filleted, sL * T);
  }
  const loop = [...ref];
  loop.push({ type: 'line', a: segEnd(ref[ref.length - 1]), b: segEnd(other[other.length - 1]) });
  for (let i = other.length - 1; i >= 0; i--) loop.push(revSeg(other[i]));
  loop.push({ type: 'line', a: segStart(other[0]), b: segStart(ref[0]) });
  const frame = f.frame;
  const face = R.makeFace(loopToWire(loop, frame));
  const n = V.norm(frame.n);
  let d0 = 0, d1 = f.distance || 1;
  if (f.mode === 'symmetric') { d0 = -d1 / 2; d1 = d1 / 2; }
  else if (f.flipDir) { d0 = -d1; d1 = 0; }
  const f0 = d0 ? face.clone().translate(...V.mul(n, d0)) : face;
  let tool = R.basicFaceExtrusion(f0, vecR(V.mul(n, d1 - d0)));
  tool = tidy(tool);
  if (volumeOf(tool) < 1e-12) throw new Error('The contour flange has no volume');
  const op = f.op || 'new';
  if (op === 'join') applyOp(ctx, tool, 'join', f.targets, f.id, 'sheet', sheetMeta(rule));
  else ctx.result.created.push(...putBodies(ctx, f.id, tool, 'sheet', sheetMeta(rule)));
}

// =============================================================================== bend on a sketch line
export function smBend(ctx) {
  const f = ctx.f;
  const rule = ruleOf(f);
  const fr = ctx.ref.face(f.face);
  const rec = ctx.state.body(fr.bodyId);
  if (!rec || rec.kind !== 'sheet') throw new Error('Select a face of a sheet metal body');
  const bodyRule = rec.meta?.sheet || rule;
  const T = bodyRule.T, K = bodyRule.K ?? 0.44, R0 = f.radius ?? bodyRule.R;
  if (fr.face.geomType !== 'PLANE') throw new Error('Select a planar face');
  const [p0, p1] = f.line || [];
  if (!p0 || !p1) throw new Error('Select a bend line');
  const nF = normalAt(fr.face, p0);
  const fc0 = fr.face.center; const fcp = [fc0.x, fc0.y, fc0.z]; fc0.delete?.();
  if (Math.abs(V.dot(V.norm(V.sub(p1, p0)), nF)) > 1e-6 || Math.abs(V.dot(V.sub(p0, fcp), nF)) > 1e-5) {
    throw new Error('The bend line must lie on the selected face');
  }
  const d = V.norm(V.sub(p1, p0));
  let w = V.norm(V.cross(nF, d));
  if (f.flipSide) w = V.mul(w, -1);
  const up = f.flipDir ? V.mul(nF, -1) : nF;
  const O = f.flipDir ? V.add(p0, V.mul(nF, -T)) : p0;   // inner-face reference point on the line
  const theta = (f.angle ?? 90) * DEG;
  if (!(theta > 0) || theta > Math.PI + 1e-9) throw new Error('The bend angle must be between 0 and 180 degrees');
  const BA = theta * (R0 + K * T);
  let w0, w1;
  if (f.position === 'start') { w0 = 0; w1 = BA; } else if (f.position === 'end') { w0 = -BA; w1 = 0; } else { w0 = -BA / 2; w1 = BA / 2; }
  const shape = rec.shape;
  const bb = shape.boundingBox; const span = V.dist(bb.bounds[0], bb.bounds[1]) * 4 + 10; bb.delete?.();
  const k = V.norm(V.cross(w, up));
  const P = (a, ww, u) => V.add(V.add(V.add(O, V.mul(d, a)), V.mul(w, ww)), V.mul(up, u));
  // half-space boxes
  const halfBox = (wStart, dir) => box(P(-span / 2, wStart, -span / 2), d, V.mul(w, dir), up, span, span, span);
  const fixed = shape.cut(halfBox(w0, +1));
  const moving = shape.cut(halfBox(w1, -1));
  if (volumeOf(moving) < 1e-12 || volumeOf(fixed) < 1e-12) throw new Error('The bend line must cross the face');
  // section faces of the fixed part on the plane w = w0
  const secs = [];
  for (const fc of fixed.faces) {
    if (fc.geomType !== 'PLANE') { fc.delete?.(); continue; }
    const c = fc.center; const cp = [c.x, c.y, c.z]; c.delete?.();
    const nn = normalAt(fc, cp);
    if (Math.abs(Math.abs(V.dot(nn, w)) - 1) < 1e-6 && Math.abs(V.dot(V.sub(cp, P(0, w0, 0)), w)) < 1e-6) secs.push(fc);
    else fc.delete?.();
  }
  if (!secs.length) throw new Error('Could not find the sheet cross-section at the bend line');
  const axisPt = P(0, w0, R0);
  let result = fixed;
  for (const sc of secs) result = result.fuse(R.revolution(sc, axisPt, k, theta / DEG));
  const moved = moving.clone().translate(...V.mul(w, -(w1 - w0))).rotate(theta / DEG, axisPt, k);
  result = tidy(result.fuse(moved));
  const pieces = explodeSolids(result);
  if (pieces.length !== 1) ctx.warnings.push('The bend produced more than one piece');
  ctx.state.setBody(rec.id, { ...rec, shape: pieces[0] || result });
  ctx.result.modified.push(rec.id);
}

// =============================================================================== convert / rip
/** Thickness of a sheet-like body measured from a planar face to the nearest parallel opposite face. */
function measureThickness(shape, face) {
  const c = face.center; const cp = [c.x, c.y, c.z]; c.delete?.();
  const n = normalAt(face, cp);
  let best = Infinity;
  for (const g of shape.faces) {
    if (g.geomType === 'PLANE') {
      const gc = g.center; const gp = [gc.x, gc.y, gc.z]; gc.delete?.();
      const gn = normalAt(g, gp);
      if (V.dot(gn, n) < -0.9999) {
        const t = V.dot(V.sub(cp, gp), n);
        if (t > 1e-9 && t < best) best = t;
      }
    }
    g.delete?.();
  }
  return best;
}

/**
 * Sharp bends of a sheet-like body: pairs of an inner (concave) and an outer (convex) straight edge whose
 * faces are offset by the thickness T (inner face planes pushed back by T give the outer faces). Edges
 * without such a partner (relief cuts, panel rims) are not bends. Returns [{inner, outer}] where each edge is
 * {hash, a, b, d, len, faces:[i,j], nI, nJ, convex}.
 */
export function sharpBendEdges(shape, T) {
  const topo = topology(shape);
  const cand = [];
  try {
    for (const [h, er] of topo.edges) {
      if (er.g.type !== 'LINE' || er.faces.length !== 2) continue;
      const [i, j] = er.faces;
      const fi = topo.faces[i], fj = topo.faces[j];
      if (fi.g.type !== 'plane' || fj.g.type !== 'plane') continue;
      const m = er.g.mid();
      const ni = normalAt(fi.face, m), nj = normalAt(fj.face, m);
      if (V.dot(ni, nj) > 0.9999) continue;
      const l = er.g.line.d;
      let into = V.norm(V.cross(nj, l));
      if (!onFace(fj.face, V.add(m, V.mul(into, Math.min(T * 0.3, er.g.len * 0.1))), T * 0.01)) into = V.mul(into, -1);
      const convex = V.dot(ni, into) < 0;
      cand.push({ hash: h, a: er.g.a, b: er.g.b, m, d: l, len: er.g.len, convex, faces: [i, j], nI: ni, nJ: nj, pI: fi.g.o, pJ: fj.g.o });
    }
  } finally { topo.dispose(); }
  const pairs = [];
  const tol = Math.max(T * 0.02, 1e-5);
  const used = new Set();
  for (const e of cand) {
    if (e.convex) continue;
    // outer corner line: intersection of the inner face planes moved back by T
    const P1 = V.sub(e.m, V.mul(e.nI, T)), P2 = V.sub(e.m, V.mul(e.nJ, T));
    // point on both offset planes near e.m: solve in the plane perpendicular to d
    const n1 = e.nI, n2 = e.nJ;
    const c1 = V.dot(n1, P1), c2 = V.dot(n2, P2);
    const dd = V.cross(n1, n2);
    const den = V.dot(dd, dd);
    if (den < 1e-12) continue;
    const X = V.add(V.mul(V.cross(V.sub(V.mul(n2, c1), V.mul(n1, c2)), dd), 1 / den), V.mul(dd, V.dot(e.m, dd) / den));
    const partner = cand.find((c) => c.convex && !used.has(c.hash) && Math.abs(Math.abs(V.dot(c.d, e.d)) - 1) < 1e-6
      && V.len(V.cross(V.sub(c.m, X), e.d)) < tol
      && ((V.dot(c.nI, n1) < -0.9999 && V.dot(c.nJ, n2) < -0.9999) || (V.dot(c.nI, n2) < -0.9999 && V.dot(c.nJ, n1) < -0.9999)));
    if (!partner) continue;
    used.add(partner.hash);
    pairs.push({ inner: e, outer: partner });
  }
  return pairs;
}

/** Intersection of two coplanar 3D lines (p + t d); null if parallel. */
function lineX(p1, d1, p2, d2) {
  const w = V.sub(p2, p1);
  const c = V.cross(d1, d2);
  const cc = V.dot(c, c);
  if (cc < 1e-12) return null;
  const t = V.dot(V.cross(w, d2), c) / cc;
  return V.add(p1, V.mul(d1, t));
}

export function smConvert(ctx) {
  const f = ctx.f;
  const rule = ruleOf(f);
  const fr = ctx.ref.face(f.face);
  const rec = ctx.state.body(fr.bodyId);
  if (!rec) throw new Error('Select a face of the body to convert');
  if (fr.face.geomType !== 'PLANE') throw new Error('Select a planar face');
  const Tm = measureThickness(rec.shape, fr.face);
  if (!Number.isFinite(Tm)) throw new Error('Could not measure a uniform thickness from that face');
  // (0.86.0) an end or side face measures the part's width, not the sheet's thickness (a 4 x 3 plate became 3 in
  // thick, and its flat pattern a plain rectangle): a sheet is thin next to the face it is measured through. An end or
  // side face measures 1.5 to 50 times the root of its area; a broad face a few hundredths, a stout 1 in plate 3 x 3 a third
  const A = faceArea(fr.face);
  if (A > 0 && Tm > Math.sqrt(A) / 2) throw new Error(`That face measures ${+Tm.toFixed(4)} in through the body, which is not a sheet's thickness next to a face that small: pick one of the sheet's two broad faces`);
  const T = Tm;
  if (Math.abs(Tm - rule.T) > Math.max(1e-4, rule.T * 0.005)) ctx.warnings.push(`Body thickness ${Tm.toFixed(4)} in does not match the rule thickness ${rule.T.toFixed(4)} in; the body's thickness is used.`);
  const R0 = rule.R;
  let shape = rec.shape;
  // 1. corner reliefs where two inner (concave) bend edges meet on a common face
  let pairs = sharpBendEdges(shape, T);
  const conc = pairs.map((p) => p.inner);
  const c = Math.max(0.02, T * 0.5);
  const side = Math.max(R0 + T + c, rule.cornerSize || 0);
  let reliefs = null;
  let nCorners = 0;
  for (let i = 0; i < conc.length; i++) {
    for (let j = i + 1; j < conc.length; j++) {
      const A = conc[i], B = conc[j];
      const common = A.faces.find((x) => B.faces.includes(x));
      if (common === undefined) continue;
      const P = lineX(A.a, A.d, B.a, B.d);
      if (!P) continue;
      const reach = 3 * (R0 + T) + 0.25;
      const dA = Math.min(V.dist(P, A.a), V.dist(P, A.b)), dB = Math.min(V.dist(P, B.a), V.dist(P, B.b));
      if (dA > reach || dB > reach) continue;
      const farA = V.dist(P, A.a) > V.dist(P, A.b) ? A.a : A.b;
      const farB = V.dist(P, B.a) > V.dist(P, B.b) ? B.a : B.b;
      const d1 = V.norm(V.sub(farA, P)), d2 = V.norm(V.sub(farB, P));
      const nC = A.faces[0] === common ? A.nI : A.nJ; // normal of the common (inner) face
      const eps = T * 0.25;
      const o = V.add(V.add(V.add(P, V.mul(d1, -T - eps)), V.mul(d2, -T - eps)), V.mul(nC, -T - eps));
      const tool = box(o, d1, d2, nC, side + T + eps, side + T + eps, side + T + eps);
      reliefs = reliefs ? reliefs.fuse(tool) : tool;
      nCorners++;
    }
  }
  if (reliefs) shape = tidy(shape.cut(reliefs));
  // 2. sharp edges -> concentric bends (inner R, outer R + T)
  pairs = sharpBendEdges(shape, T);
  if (pairs.length) {
    const radii = new Map();
    for (const p of pairs) { radii.set(p.inner.hash, R0); radii.set(p.outer.hash, R0 + T); }
    try {
      shape = shape.fillet((e) => radii.get(e.hashCode) ?? null);
    } catch (e) {
      throw new Error(`Could not turn the sharp edges into bends: rip closed corners first (${e.message || e})`);
    }
    if (volumeOf(shape) > volumeOf(rec.shape) * 1.5) throw new Error('Bend creation failed (invalid result); rip closed corners first');
  }
  if (nCorners) ctx.warnings.push(`${nCorners} corner relief(s) added`);
  ctx.state.setBody(rec.id, { ...rec, shape: tidy(shape), kind: 'sheet', meta: { ...(rec.meta || {}), ...sheetMeta({ ...rule, T }) } });
  ctx.result.modified.push(rec.id);
}

export function smRip(ctx) {
  const f = ctx.f;
  const gap = Math.max(f.gap ?? 0.0625, 1e-4);
  if (!f.edges || !f.edges.length) throw new Error('Select corner edges to rip');
  const byBody = new Map();
  // (0.103.0) a corner edge that is gone is left out, the rest are ripped
  ctx.picks = { of: f.edges.length, kind: 'edge', verb: 'ripped' };
  for (const ref of f.edges) {
    const r = ctx.ref.tryEdge ? ctx.ref.tryEdge(ref) : ctx.ref.edge(ref);
    if (!r) continue;
    if (!byBody.has(r.bodyId)) byBody.set(r.bodyId, []);
    byBody.get(r.bodyId).push(r.edge);
  }
  if (!byBody.size && ctx.lost?.length) throw allGone(ctx, 'edge');
  for (const [bid, edgesSel] of byBody) {
    const rec = ctx.state.body(bid);
    let tool = null;
    const T = rec.meta?.sheet?.T || f.rule?.T || 0.06;
    // (0.86.0) a gap under twice the thickness leaves the walls touching: the flat pattern keeps a bend there
    if (gap < 2 * T - 1e-9) ctx.warnings.push(`The rip gap (${Math.round(gap * 1e4) / 1e4} in) is less than twice the sheet thickness (2 x ${Math.round(T * 1e4) / 1e4} = ${Math.round(2 * T * 1e4) / 1e4} in): the walls still touch and the flat pattern keeps a bend there; give ${Math.ceil(2 * T * 64 - 1e-9) / 64} in or more`);
    const sharp = sharpBendEdges(rec.shape, T).flatMap((p) => [p.inner, p.outer]);
    for (const e of edgesSel) {
      const g = edgeGeom(e);
      if (g.type !== 'LINE') throw new Error('Rip needs straight edges');
      const adj = facesOfEdge(rec.shape, g.hash);
      if (adj.length !== 2) { adj.forEach((x) => x.delete?.()); throw new Error('Pick an edge where two walls meet'); }
      const m = g.mid();
      const n1 = normalAt(adj[0], m), n2 = normalAt(adj[1], m);
      adj.forEach((x) => x.delete?.());
      const sN = V.add(n1, n2);
      if (V.len(sN) < 1e-9) throw new Error('The walls at that edge are parallel');
      const b = V.norm(V.mul(sN, -1));           // into the material, along the corner bisector
      const mDir = V.norm(V.sub(n1, n2));         // normal of the bisector plane
      const halfAng = Math.acos(Math.max(-1, Math.min(1, -V.dot(n1, n2)))) / 2;
      const depth = (2 * T) / Math.max(Math.sin(halfAng), 0.2) + T;
      // span: where both walls actually meet = the inner (concave) partner edge's extent along the corner
      let a0 = 0, a1 = g.len;
      const d = g.line.d;
      const partner = sharp.find((s) => !s.convex && Math.abs(Math.abs(V.dot(s.d, d)) - 1) < 1e-6
        && V.len(V.cross(V.sub(s.a, g.a), d)) < 3 * T);
      if (partner) {
        const ta = V.dot(V.sub(partner.a, g.a), d), tb = V.dot(V.sub(partner.b, g.a), d);
        a0 = Math.max(0, Math.min(ta, tb)); a1 = Math.min(g.len, Math.max(ta, tb));
      }
      if (a1 - a0 < 1e-6) continue;
      const start = V.add(V.add(V.add(g.a, V.mul(d, a0)), V.mul(b, -T * 0.5)), V.mul(mDir, -gap / 2));
      const piece = box(start, d, b, mDir, a1 - a0, depth, gap);
      nameAll(piece, `${f.id}.rip`);
      tool = tool ? tool.fuse(piece) : piece;
    }
    if (!tool) continue;
    const shape = tidy(rec.shape.cut(tool));
    ctx.state.setBody(bid, { ...rec, shape });
    ctx.result.modified.push(bid);
  }
}

// =============================================================================== unfold / refold
/** Rigid transform p -> M p + t of a shape (M orthonormal 3x3 rows). */
function rigid(shape, M, t) {
  const oc = R.getOC();
  const tr = new oc.gp_Trsf();
  tr.SetValues(M[0][0], M[0][1], M[0][2], t[0], M[1][0], M[1][1], M[1][2], t[1], M[2][0], M[2][1], M[2][2], t[2]);
  const b = new oc.BRepBuilderAPI_Transform(shape.wrapped, tr, true, false);
  const out = R.cast(b.Shape());
  b.delete(); tr.delete();
  return out;
}
const transpose = (m) => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
const mulV = (m, v) => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];

/** Flat-space slab of a bend strip (s in [s0, s1]) through the sheet, long along the bend axis. */
function stripSlab(b, s0, s1, nS, T, span) {
  const o = V.add(V.add(V.add(b.Xf, V.mul(b.axf, -span)), V.mul(b.wf, s0)), V.mul(nS, T * 2));
  return box(o, b.axf, b.wf, V.mul(nS, -1), 2 * span, s1 - s0, T * 4);
}

/** Map flat-space solids back to the folded configuration (panels rigidly, bend strips by slices). */
function foldPieces(x, fold, F, span) {
  const { nS, T } = fold;
  let outer = null;
  const add = (sh) => { outer = outer ? outer.fuse(sh) : sh; };
  // split off the bend strips
  let rest = x;
  for (const b of fold.bends) {
    const slab = stripSlab(b, 0, b.BA, nS, T, span);
    let inStrip = null;
    try { inStrip = x.intersect(slab); } catch { inStrip = null; }
    rest = rest.cut(slab);
    if (!inStrip || volumeOf(inStrip) < 1e-12) continue;
    // slices along the strip (about 2 degrees each)
    const phi = b.BA / b.Rn;
    const n = Math.max(1, Math.ceil(phi / (2 * DEG)));
    for (let k = 0; k < n; k++) {
      const s0 = (b.BA * k) / n, s1 = (b.BA * (k + 1)) / n;
      let sub = null;
      try { sub = inStrip.intersect(stripSlab(b, s0, s1, nS, T, span)); } catch { sub = null; }
      if (!sub) continue;
      for (const piece of explodeSolids(sub)) {
        const bb = bboxOf(piece);
        let a0 = Infinity, a1 = -Infinity;
        for (const px of [bb.min[0], bb.max[0]]) for (const py of [bb.min[1], bb.max[1]]) for (const pz of [bb.min[2], bb.max[2]]) {
          const a = V.dot(V.sub([px, py, pz], b.Xf), b.axf);
          a0 = Math.min(a0, a); a1 = Math.max(a1, a);
        }
        if (!(a1 - a0 > 1e-9)) continue;
        const ph0 = s0 / b.Rn, dph = (s1 - s0) / b.Rn;
        const rho = rotVec(b.rho0, b.ax, b.sgn * ph0);
        const eps = T * 0.05;
        const P = (a, r) => V.add(V.add(b.o, V.mul(b.ax, a + b.aRef)), V.mul(rho, r));
        const r0 = Math.max(b.rIn - eps, 1e-6), r1 = b.rIn + T + eps;
        const q = quad(P(a0, r0), P(a1, r0), P(a1, r1), P(a0, r1));
        add(R.revolution(q, b.o, b.sgn > 0 ? b.ax : V.mul(b.ax, -1), dph / DEG));
      }
    }
  }
  // panels: rigid inverse of each panel map (pick the panel whose folded image lands in F)
  for (const piece of explodeSolids(rest)) {
    const c = massCenter(piece);
    let done = false;
    for (const pm of fold.panels) {
      const Mi = transpose(pm.Rm);
      const ti = V.mul(mulV(Mi, pm.t), -1);
      const q = V.add(mulV(Mi, c), ti);
      const onPlane = pm.planes.some((pl) => Math.abs(V.dot(V.sub(q, pl.o), pl.n)) <= T * 1.05);
      if (!onPlane) continue;
      let inside = false;
      try { inside = distToShape(F, q) < T * 0.6; } catch { inside = false; }
      if (!inside) continue;
      add(rigid(piece, Mi, ti));
      done = true;
      break;
    }
    if (!done) add(rigid(piece, transpose(fold.panels[0].Rm), V.mul(mulV(transpose(fold.panels[0].Rm), fold.panels[0].t), -1)));
  }
  return outer;
}
function massCenter(sh) { try { const p = R.measureShapeVolumeProperties(sh); const c = p.centerOfMass; p.delete?.(); return c; } catch { const bb = bboxOf(sh); return V.mul(V.add(bb.min, bb.max), 0.5); } }
function distToShape(sh, p) { const v = R.makeVertex(p); const dt = new R.DistanceTool(); try { return dt.distanceBetween(v, sh); } finally { v.delete?.(); dt.delete?.(); } }

export function smUnfold(ctx) {
  const f = ctx.f;
  const fr = ctx.ref.face(f.face);
  const rec = ctx.state.body(fr.bodyId);
  if (!rec || rec.kind !== 'sheet') throw new Error('Select a face of a sheet metal body');
  if (rec.mirror) throw new Error('This part is in a linked copy: unfold it in the component the copy shows (its copies follow)');
  if (rec.unfold) throw new Error('The body is already unfolded; refold it first');
  const sm = rec.meta?.sheet;
  const r = unfoldSheet(rec.shape, { ...unfoldOpts(rec), K: sm.K ?? 0.44, stationary: fr.index });
  if (!r.flatShape) throw new Error(r.warnings.join('; ') || 'Could not unfold');
  if (r.warnings.length) ctx.warnings.push(...r.warnings);
  const fr3 = r.frame;
  const to3 = (p) => V.add(V.add(fr3.o, V.mul(fr3.x, p[0])), V.mul(fr3.y, p[1]));
  const bends3d = r.bends.map((b) => ({ ...b, start: b.start.map(to3), end: b.end.map(to3), center: b.center.map(to3) }));
  ctx.state.setBody(rec.id, { ...rec, shape: r.flatShape, unfold: { folded: rec.shape, flat0: r.flatShape, fold: r.fold, bends3d, nS: fr3.n } });
  ctx.result.modified.push(rec.id);
}

export function smRefold(ctx) {
  const f = ctx.f;
  const ids = (f.bodies && f.bodies.length) ? f.bodies : [...ctx.state.bodies.values()].filter((b) => b.unfold && !b.mirror && !b.gone).map((b) => b.id);
  if (!ids.length) throw new Error('No unfolded sheet metal body to refold');
  for (const id of ids) {
    const rec = ctx.state.body(id);
    if (rec?.mirror) throw new Error('This part is in a linked copy: refold it in the component the copy shows (its copies follow)');
    if (!rec?.unfold) throw new Error('That body is not unfolded');
    const { folded, flat0, fold } = rec.unfold;
    const U1 = rec.shape;
    const bb = bboxOf(folded);
    const span = V.dist(bb.min, bb.max) + 10;
    let removed = null, added = null;
    try { removed = flat0.cut(U1); } catch { removed = null; }
    try { added = U1.cut(flat0); } catch { added = null; }
    let shape = folded;
    if (removed && volumeOf(removed) > 1e-12) { const t = foldPieces(removed, fold, folded, span); if (t) shape = shape.cut(t); }
    if (added && volumeOf(added) > 1e-12) { const t = foldPieces(added, fold, folded, span); if (t) shape = shape.fuse(t); }
    shape = tidy(shape);
    const next = { ...rec, shape };
    delete next.unfold;
    // the exact blank (with the cuts made flat) stays available for the flat pattern while the body is unchanged
    next.flatExact = { shape, flat: U1, bends3d: rec.unfold.bends3d, nS: rec.unfold.nS };
    ctx.state.setBody(id, next);
    ctx.result.modified.push(id);
  }
}

export const SHEET_FEATURES = {
  smCorner,
  smUnfold,
  smRefold,
  smFlange,
  smHem,
  smContour,
  smBend,
  smConvert,
  smRip,
};
