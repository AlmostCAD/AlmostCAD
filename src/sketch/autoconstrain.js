// AutoConstrain (0.113.0, c113s): the constraints a sketch already almost keeps - points within the tolerance of each
// other (Coincident; two centers: Concentric), a point by a line's middle (Midpoint) or an end on a line (Coincident),
// lines nearly level or plumb (Horizontal / Vertical), nearly parallel or square to each other, curves meeting at an
// end nearly smoothly (Tangent), lines nearly as long as each other and circles or arcs nearly as big (Equal) - and
// then, if asked, the dimensions that fully define what can still move. Each one is tried on a copy of the sketch with
// the solver: one that adds nothing (it is already held) or fights what is there is left out, so the list is what the
// sketch needs. Applying the plan to the sketch is one undo step (the command's or Finish Sketch's).
//
//   planAutoConstrain(sk, dimValue, { tol, angTol (degrees), kinds: Set, dims, skip: Set(keys) })
//     -> { items: [{ key, kind, t, a, b, words }], dims: [{ key, kind: 'dimension', d, value, words }], dofBefore, dofAfter, sk (the planned sketch) }
//   applyAutoPlan(sk, plan, newParam(expr, kind)) puts the planned sketch in place of sk and gives each dimension its
//     parameter.
import { solveSketch } from './solver.js';
import { ORIGIN_ID, isCurve, pt, arcRadius, endTangent, addCons, measureDim, nid, curveEnds } from './model.js';
import { mergePoints } from './ops.js';

export const AUTO_KINDS = ['coincident', 'concentric', 'horizontalVertical', 'midpoint', 'tangent', 'perpendicular', 'parallel', 'equal'];
export const AUTO_DEFAULTS = Object.freeze({ tol: 1 / 64, angTol: 1 });
const DEG = Math.PI / 180;
const MAX_TRIES = 400;

const clone = (x) => JSON.parse(JSON.stringify(x));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Words for an entity id: "line 3", "point 7", "the origin". */
export function entWords(sk, id) {
  if (id === ORIGIN_ID) return 'the origin';
  const e = sk.ents[id];
  const n = String(id).replace(/^[a-z]+/, '');
  const kind = { point: 'point', line: 'line', circle: 'circle', arc: 'arc', spline: 'spline', ellipse: 'ellipse', earc: 'elliptical arc', conic: 'conic curve', cspline: 'control point spline', text: 'text' }[e?.t] || 'item';
  return `${kind} ${n}`;
}
const NAMES = { coincident: 'Coincident', concentric: 'Concentric', horizontal: 'Horizontal', vertical: 'Vertical', midpoint: 'Midpoint', tangent: 'Tangent', perpendicular: 'Perpendicular', parallel: 'Parallel', equal: 'Equal' };

function lineDir(sk, id) {
  const e = sk.ents[id];
  const a = pt(sk, e.p1), b = pt(sk, e.p2);
  const L = dist(a, b);
  return L > 1e-12 ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L, L] : null;
}
const hasCons = (sk, t, a, b) => sk.cons.some((c) => c.t === t && ((c.a === a && (c.b ?? null) === (b ?? null)) || (b !== undefined && c.a === b && c.b === a)));

/** The points of the sketch a constraint may move (not the origin, projected or helper points). */
function freePoints(sk) {
  return Object.entries(sk.ents).filter(([, e]) => e.t === 'point' && !e.helper && !e.ref).map(([id]) => id);
}
const centerOf = (sk) => {
  const out = new Map();
  for (const [id, e] of Object.entries(sk.ents)) if ((e.t === 'circle' || e.t === 'arc') && e.c) out.set(e.c, id);
  return out;
};

/** The candidates the sketch nearly keeps, in the order they are tried. */
function candidates(sk, { tol, angTol, kinds }) {
  const out = [];
  const lines = Object.entries(sk.ents).filter(([, e]) => e.t === 'line' && !e.ref).map(([id]) => id);
  const sin = Math.sin(angTol * DEG);
  if (kinds.has('horizontalVertical')) {
    for (const l of lines) {
      const d = lineDir(sk, l);
      if (!d) continue;
      if (Math.abs(d[1]) < sin && !hasCons(sk, 'horizontal', l)) out.push({ kind: 'horizontalVertical', t: 'horizontal', a: l });
      else if (Math.abs(d[0]) < sin && !hasCons(sk, 'vertical', l)) out.push({ kind: 'horizontalVertical', t: 'vertical', a: l });
    }
  }
  if (kinds.has('midpoint')) {
    for (const p of freePoints(sk)) {
      const q = pt(sk, p);
      for (const l of lines) {
        const e = sk.ents[l];
        if (e.p1 === p || e.p2 === p) continue;
        const a = pt(sk, e.p1), b = pt(sk, e.p2);
        if (dist(q, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) < tol && !hasCons(sk, 'midpoint', p, l)) out.push({ kind: 'midpoint', t: 'midpoint', a: p, b: l });
      }
    }
  }
  if (kinds.has('coincident')) {
    // an end of a curve on a line (between its ends)
    for (const [cid, c] of Object.entries(sk.ents)) {
      if (!isCurve(c) || c.ref) continue;
      for (const p of curveEnds(c)) {
        const q = pt(sk, p);
        for (const l of lines) {
          if (l === cid) continue;
          const e = sk.ents[l];
          if (e.p1 === p || e.p2 === p) continue;
          const a = pt(sk, e.p1), b = pt(sk, e.p2);
          const d = lineDir(sk, l);
          if (!d) continue;
          const t = (q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1];
          if (t <= tol || t >= d[2] - tol) continue;
          const off = Math.abs((q[0] - a[0]) * d[1] - (q[1] - a[1]) * d[0]);
          if (off < tol && !hasCons(sk, 'coincident', p, l) && !hasCons(sk, 'midpoint', p, l)) out.push({ kind: 'coincident', t: 'coincident', a: p, b: l });
        }
      }
    }
  }
  if (kinds.has('tangent')) {
    const curves = Object.entries(sk.ents).filter(([, e]) => (e.t === 'line' || e.t === 'arc') && !e.ref).map(([id]) => id);
    for (let i = 0; i < curves.length; i++) {
      for (let j = i + 1; j < curves.length; j++) {
        const A = sk.ents[curves[i]], B = sk.ents[curves[j]];
        if (A.t === 'line' && B.t === 'line') continue;
        const shared = curveEnds(A).find((q) => curveEnds(B).includes(q));
        if (!shared || hasCons(sk, 'tangent', curves[i], curves[j])) continue;
        const ta = endTangent(sk, curves[i], shared), tb = endTangent(sk, curves[j], shared);
        // smooth: the two leave the shared end in opposite directions
        if (Math.abs(ta[0] * tb[1] - ta[1] * tb[0]) < sin && ta[0] * tb[0] + ta[1] * tb[1] < 0) out.push({ kind: 'tangent', t: 'tangent', a: curves[i], b: curves[j] });
      }
    }
  }
  if (kinds.has('perpendicular') || kinds.has('parallel')) {
    for (let i = 0; i < lines.length; i++) {
      const u = lineDir(sk, lines[i]);
      if (!u) continue;
      for (let j = i + 1; j < lines.length; j++) {
        const v = lineDir(sk, lines[j]);
        if (!v) continue;
        const cr = Math.abs(u[0] * v[1] - u[1] * v[0]), dt = Math.abs(u[0] * v[0] + u[1] * v[1]);
        if (kinds.has('perpendicular') && dt < sin && !hasCons(sk, 'perpendicular', lines[i], lines[j])) out.push({ kind: 'perpendicular', t: 'perpendicular', a: lines[i], b: lines[j] });
        else if (kinds.has('parallel') && cr < sin && !hasCons(sk, 'parallel', lines[i], lines[j]) && !hasCons(sk, 'collinear', lines[i], lines[j])) out.push({ kind: 'parallel', t: 'parallel', a: lines[i], b: lines[j] });
      }
    }
  }
  if (kinds.has('equal')) {
    for (let i = 0; i < lines.length; i++) {
      const u = lineDir(sk, lines[i]);
      for (let j = i + 1; j < lines.length && u; j++) {
        const v = lineDir(sk, lines[j]);
        if (v && Math.abs(u[2] - v[2]) < tol && !hasCons(sk, 'equal', lines[i], lines[j])) out.push({ kind: 'equal', t: 'equal', a: lines[i], b: lines[j] });
      }
    }
    const rounds = Object.entries(sk.ents).filter(([, e]) => (e.t === 'circle' || e.t === 'arc') && !e.ref).map(([id]) => id);
    const rad = (id) => (sk.ents[id].t === 'circle' ? sk.ents[id].r : arcRadius(sk, sk.ents[id]));
    for (let i = 0; i < rounds.length; i++) for (let j = i + 1; j < rounds.length; j++) {
      if (Math.abs(rad(rounds[i]) - rad(rounds[j])) < tol && !hasCons(sk, 'equal', rounds[i], rounds[j])) out.push({ kind: 'equal', t: 'equal', a: rounds[i], b: rounds[j] });
    }
  }
  return out;
}

/** Pairs of points to join (Coincident), and centers to line up (Concentric), nearest first. */
function joins(sk, { tol, kinds }) {
  const pts = freePoints(sk).concat(ORIGIN_ID).filter((id) => sk.ents[id]);
  const centers = centerOf(sk);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j];
      const d = dist(pt(sk, a), pt(sk, b));
      if (!(d < tol)) continue;
      const ca = centers.get(a), cb = centers.get(b);
      if (ca && cb) { if (kinds.has('concentric')) out.push({ d, kind: 'concentric', t: 'concentric', a: ca, b: cb }); continue; }
      if (kinds.has('coincident')) out.push({ d, kind: 'coincident', t: 'coincident', a, b });
    }
  }
  return out.sort((x, y) => x.d - y.d);
}

const keyOf = (c) => `${c.t}:${c.a}:${c.b ?? ''}`;

/** The plan: what AutoConstrain would add, tried one by one on a copy of the sketch. */
export function planAutoConstrain(sk0, dimValue, opts = {}) {
  const tol = opts.tol > 0 ? opts.tol : AUTO_DEFAULTS.tol;
  const angTol = opts.angTol > 0 ? opts.angTol : AUTO_DEFAULTS.angTol;
  const kinds = opts.kinds instanceof Set ? opts.kinds : new Set(AUTO_KINDS);
  const skip = opts.skip instanceof Set ? opts.skip : new Set();
  const sk = clone(sk0);
  const solve = () => solveSketch(sk, dimValue);
  let r = solve();
  const dofBefore = r.dof;
  let dof = r.dof;
  const items = [];
  let tries = 0;
  // 1. points joined first (they change which points the rest name)
  for (const j of joins(sk, { tol, kinds })) {
    if (!sk.ents[j.a] || !sk.ents[j.b]) continue;
    const key = keyOf(j);
    const words = j.t === 'concentric' ? `Concentric: ${entWords(sk, j.a)} and ${entWords(sk, j.b)}` : `Coincident: ${entWords(sk, j.a)} and ${entWords(sk, j.b)}`;
    if (skip.has(key)) { items.push({ key, kind: j.kind, t: j.t, a: j.a, b: j.b, words, off: true }); continue; }
    if (tries++ > MAX_TRIES) break;
    const before = JSON.stringify(sk);
    if (j.t === 'coincident') mergePoints(sk, j.a, j.b); else addCons(sk, { t: 'concentric', a: j.a, b: j.b });
    const s = solve();
    if (!s.ok || s.dof >= dof) { Object.keys(sk).forEach((k) => delete sk[k]); Object.assign(sk, JSON.parse(before)); solve(); continue; }
    dof = s.dof;
    items.push({ key, kind: j.kind, t: j.t, a: j.a, b: j.b, words });
  }
  // 2. the rest, in order
  for (const c of candidates(sk, { tol, angTol, kinds })) {
    if (!sk.ents[c.a] || (c.b && !sk.ents[c.b])) continue;
    const key = keyOf(c);
    const words = `${NAMES[c.t]}: ${entWords(sk, c.a)}${c.b ? ` and ${entWords(sk, c.b)}` : ''}`;
    if (skip.has(key)) { items.push({ ...c, key, words, off: true }); continue; }
    if (dof <= 0 || tries++ > MAX_TRIES) break;
    const cid = addCons(sk, { t: c.t, a: c.a, ...(c.b ? { b: c.b } : {}) });
    const s = solve();
    if (!s.ok || s.dof >= dof) { sk.cons = sk.cons.filter((k) => k.id !== cid); solve(); continue; }
    dof = s.dof;
    items.push({ ...c, key, words });
  }
  // 3. dimensions for what can still move
  const dims = [];
  if (opts.dims && dof > 0) {
    for (const d of dimCandidates(sk)) {
      if (dof <= 0 || tries++ > MAX_TRIES) break;
      const key = `dim:${d.t}:${d.a}:${d.b ?? ''}`;
      const value = measureDim(sk, d);
      if (!Number.isFinite(value) || value < 1e-9) continue;
      const words = dimWords(sk, d);
      if (skip.has(key)) { dims.push({ key, kind: 'dimension', d, value, words, off: true }); continue; }
      const rec = { id: nid(sk, 'd'), ...d, param: `__auto_${dims.length}`, _v: value };
      sk.dims.push(rec);
      const dv = (x) => (x._v !== undefined ? x._v : dimValue(x));
      const s = solveSketch(sk, dv);
      if (!s.ok || s.dof >= dof) { sk.dims = sk.dims.filter((x) => x !== rec); continue; }
      dof = s.dof;
      dims.push({ key, kind: 'dimension', d: rec, value, words });
    }
  }
  return { items, dims, dofBefore, dofAfter: dof, sk };
}

function dimWords(sk, d) {
  const what = { distance: 'Length', hdistance: 'Horizontal distance', vdistance: 'Vertical distance', diameter: 'Diameter', radius: 'Radius', majorRadius: 'Major radius', minorRadius: 'Minor radius' }[d.t] || 'Dimension';
  return `${what}: ${entWords(sk, d.a)}${d.b ? ` to ${entWords(sk, d.b)}` : ''}`;
}

/** Dimensions worth offering, in order: sizes first (lines, circles, arcs, ellipses), then where points sit from the origin. */
function dimCandidates(sk) {
  const out = [];
  const has = (t, a, b) => sk.dims.some((d) => d.t === t && d.a === a && (d.b ?? null) === (b ?? null));
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.ref || e.cons) continue;
    if (e.t === 'line' && !has('distance', id)) out.push({ t: 'distance', a: id });
    else if (e.t === 'circle' && !has('diameter', id)) out.push({ t: 'diameter', a: id });
    else if (e.t === 'arc' && !has('radius', id)) out.push({ t: 'radius', a: id });
    else if (e.t === 'ellipse' || e.t === 'earc') { if (!has('majorRadius', id)) out.push({ t: 'majorRadius', a: id }); if (!has('minorRadius', id)) out.push({ t: 'minorRadius', a: id }); }
  }
  const o = pt(sk, ORIGIN_ID);
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.t !== 'point' || e.origin || e.ref || e.helper) continue;
    out.push({ t: 'hdistance', a: ORIGIN_ID, b: id, sign: Math.sign(e.x - o[0]) || 1 });
    out.push({ t: 'vdistance', a: ORIGIN_ID, b: id, sign: Math.sign(e.y - o[1]) || 1 });
  }
  return out;
}

/** The plan put into the sketch (in place); each dimension gets its parameter from newParam(expr, kind). */
export function applyAutoPlan(sk, plan, newParam) {
  const next = clone(plan.sk);
  for (const d of next.dims) {
    if (typeof d.param === 'string' && d.param.startsWith('__auto_')) {
      d.param = newParam(d._v, d.t === 'angle' ? 'angle' : 'length');
      delete d._v;
    }
  }
  Object.keys(sk).forEach((k) => delete sk[k]);
  Object.assign(sk, next);
  return { constraints: plan.items.filter((i) => !i.off).length, dims: plan.dims.filter((i) => !i.off).length };
}
