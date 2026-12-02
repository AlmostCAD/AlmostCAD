// Resolvers for sheet metal features: document form (parameters, sketch refs, rule ids) -> kernel payload
// (numbers, 2D loops + frames, topological refs, evaluated rule).
import { registerResolvers, resolveProfile, paramVal, ResolveError, sketchPoint3 } from '../doc/resolve.js';
import { pt } from '../sketch/model.js';
import { findRule, evalRule, activeRuleId } from './rules.js';

/** Evaluated rule of a feature (its own rule id, else the active rule). */
export function ruleFor(ctx, f) {
  const id = f.rule || activeRuleId(ctx.doc, ctx.prefs);
  const rule = findRule(ctx.doc, id, ctx.prefs);
  if (!rule) throw new ResolveError(`Sheet metal rule "${id}" was not found`);
  try { return evalRule(ctx.doc, rule); } catch (e) { throw new ResolveError(e.message); }
}

const optParam = (doc, name, what) => (name ? paramVal(doc, name, what) : undefined);

function extentOf(doc, f) {
  const e = f.extent || { type: 'full' };
  if (e.type === 'offsets') return { type: 'offsets', o1: optParam(doc, e.o1Param, 'Offset 1') ?? 0, o2: optParam(doc, e.o2Param, 'Offset 2') ?? 0 };
  if (e.type === 'width') return { type: 'width', width: optParam(doc, e.widthParam, 'Width'), shift: optParam(doc, e.shiftParam, 'Offset') ?? 0 };
  return { type: 'full' };
}

/**
 * Ordered open chain (lines/arcs, 2D in the sketch frame) from a set of sketch curve refs {sketch, id}.
 * Curves are walked end to end starting from a free end.
 */
export function resolveChain(ctx, path) {
  if (!path || !path.length) throw new ResolveError('Select an open profile (lines and arcs)');
  const sid = path[0].sketch;
  if (path.some((c) => c.sketch !== sid)) throw new ResolveError('The profile must come from one sketch');
  const f = ctx.doc.feature(sid);
  const sd = ctx.sketches.get(sid);
  if (!f || !sd) throw new ResolveError('The profile sketch is not available');
  let segs = [];
  const where = new Map(); // point id -> where it is (sketch x, y)
  const onArc = new Set();
  for (const c of path) {
    const e = f.sk.ents[c.id];
    if (!e) throw new ResolveError('A profile curve was deleted');
    if (e.t === 'line') {
      const a = pt(f.sk, e.p1), b = pt(f.sk, e.p2);
      where.set(e.p1, a); where.set(e.p2, b);
      segs.push({ type: 'line', p: [e.p1, e.p2], a, b });
    } else if (e.t === 'arc') {
      const cc = pt(f.sk, e.c), s = pt(f.sk, e.s), en = pt(f.sk, e.e);
      where.set(e.s, s); where.set(e.e, en); onArc.add(e.s); onArc.add(e.e);
      const r = Math.hypot(s[0] - cc[0], s[1] - cc[1]);
      segs.push({ type: 'arc', p: [e.s, e.e], c: cc, r, a0: Math.atan2(s[1] - cc[1], s[0] - cc[0]), a1: Math.atan2(en[1] - cc[1], en[0] - cc[0]), ccw: true });
    } else throw new ResolveError('Contour flanges use lines and arcs only');
  }
  // (0.86.0) ends are joined where they meet, not only where curves share a point: lines drawn one by one, and arcs,
  // keep points of their own at the joins (the profile was "never one open chain")
  const reps = [], canon = new Map();
  // an arc's end is where its circle puts it: a line meeting it moves onto it (a gap of a hair would not close the joint)
  for (const [id, q] of [...where].sort((x, y) => onArc.has(y[0]) - onArc.has(x[0]))) {
    const r = reps.find((x) => Math.hypot(x.q[0] - q[0], x.q[1] - q[1]) < 1e-5);
    if (r) canon.set(id, r.id); else { reps.push({ id, q }); canon.set(id, id); }
  }
  for (const s of segs) {
    s.p = s.p.map((id) => canon.get(id));
    if (s.type === 'line') { s.a = where.get(s.p[0]); s.b = where.get(s.p[1]); }
  }
  segs = segs.filter((s) => s.type !== 'line' || s.p[0] !== s.p[1]); // a line of no length joins nothing
  // endpoints by (joined) point
  const count = new Map();
  for (const s of segs) for (const p of s.p) count.set(p, (count.get(p) || 0) + 1);
  const xy = (id) => { const q = where.get(id); return `(${+q[0].toFixed(4)}, ${+q[1].toFixed(4)})`; };
  const branch = [...count.entries()].find(([, n]) => n > 2);
  if (branch) throw new ResolveError(`The profile branches at ${xy(branch[0])} (${branch[1]} curves meet there): select a single open chain`);
  const ends = [...count.entries()].filter(([, n]) => n === 1).map(([k]) => k);
  if (!ends.length) throw new ResolveError('The profile is a closed loop: a contour flange takes an open chain of lines and arcs (a closed loop makes a base flange)');
  if (ends.length !== 2) {
    let best = null;
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
      const a = where.get(ends[i]), b = where.get(ends[j]);
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (!best || d < best.d) best = { a: ends[i], b: ends[j], d };
    }
    throw new ResolveError(`The profile is ${ends.length / 2} separate pieces, not one chain: its free ends are at ${ends.map(xy).join(', ')} (sketch x, y)${best ? `; the nearest two, ${xy(best.a)} and ${xy(best.b)}, are ${+best.d.toFixed(4)} in apart` : ''}. The curves must meet end to end`);
  }
  const out = [];
  let cur = ends[0];
  const used = new Set();
  for (let k = 0; k < segs.length; k++) {
    const i = segs.findIndex((s, j) => !used.has(j) && s.p.includes(cur));
    if (i < 0) throw new ResolveError('The profile curves are not connected');
    used.add(i);
    const s = segs[i];
    const forward = s.p[0] === cur;
    if (s.type === 'line') out.push(forward ? { type: 'line', a: s.a, b: s.b } : { type: 'line', a: s.b, b: s.a });
    else out.push(forward ? { type: 'arc', c: s.c, r: s.r, a0: s.a0, a1: s.a1, ccw: true } : { type: 'arc', c: s.c, r: s.r, a0: s.a1, a1: s.a0, ccw: false });
    cur = forward ? s.p[1] : s.p[0];
  }
  return { chain: out, frame: sd.frame };
}

export const SHEET_RESOLVERS = {
  smFlange: (ctx, f) => {
    const d = ctx.doc;
    const rule = ruleFor(ctx, f);
    if (f.profiles && f.profiles.length) {
      return { id: f.id, type: 'smFlange', rule, profiles: f.profiles.map((p) => resolveProfile(ctx, p)), side: f.side || 'one', op: f.op || 'new', targets: f.targets || null };
    }
    return {
      id: f.id, type: 'smFlange', name: f.name || null, rule, edges: f.edges || [],
      height: paramVal(d, f.heightParam, 'Height'),
      angle: f.angleParam ? paramVal(d, f.angleParam, 'Angle') : 90,
      datum: f.datum || 'outer', position: f.position || 'inside', flip: !!f.flip,
      extent: extentOf(d, f),
      radius: optParam(d, f.radiusParam, 'Bend radius'),
    };
  },
  smHem: (ctx, f) => {
    const d = ctx.doc;
    // (0.102.0) Six hem types: Setback (Double), Miter Corners, and Override Rules' bend relief (Open, Double)
    const ro = f.reliefOverride;
    return {
      id: f.id, type: 'smHem', name: f.name || null, rule: ruleFor(ctx, f), edges: f.edges || [], hemType: f.hemType || 'flat',
      gap: optParam(d, f.gapParam, 'Gap'), length: optParam(d, f.lengthParam, 'Length'),
      radius: optParam(d, f.radiusParam, 'Radius'), angle: optParam(d, f.angleParam, 'Angle'),
      setback: optParam(d, f.setbackParam, 'Setback'),
      position: f.position || 'tangent', flip: !!f.flip, miter: !!f.miter,
      reliefOverride: ro ? { shape: ro.shape || 'round', width: optParam(d, ro.widthParam, 'Relief Width'), depth: optParam(d, ro.depthParam, 'Relief Depth') } : null,
    };
  },
  smContour: (ctx, f) => {
    const d = ctx.doc;
    const { chain, frame } = resolveChain(ctx, f.path);
    return {
      id: f.id, type: 'smContour', rule: ruleFor(ctx, f), chain, frame, side: f.side || 'left',
      distance: paramVal(d, f.distanceParam, 'Distance'), mode: f.mode || 'one', flipDir: !!f.flipDir,
      radius: optParam(d, f.radiusParam, 'Bend radius'), op: f.op || 'new', targets: f.targets || null,
    };
  },
  smBend: (ctx, f) => {
    const d = ctx.doc;
    const l = f.line;
    if (!l) throw new ResolveError('Select a bend line');
    const sk = ctx.doc.feature(l.sketch);
    const e = sk?.sk.ents[l.id];
    if (!e || e.t !== 'line') throw new ResolveError('The bend line was deleted');
    return {
      id: f.id, type: 'smBend', rule: ruleFor(ctx, f), face: f.face,
      line: [sketchPoint3(ctx, l.sketch, e.p1), sketchPoint3(ctx, l.sketch, e.p2)],
      angle: f.angleParam ? paramVal(d, f.angleParam, 'Angle') : 90, position: f.position || 'center',
      flipSide: !!f.flipSide, flipDir: !!f.flipDir, radius: optParam(d, f.radiusParam, 'Bend radius'),
    };
  },
  smConvert: (ctx, f) => ({ id: f.id, type: 'smConvert', rule: ruleFor(ctx, f), face: f.face }),
  smUnfold: (ctx, f) => ({ id: f.id, type: 'smUnfold', face: f.face }),
  smRefold: (ctx, f) => ({ id: f.id, type: 'smRefold', bodies: f.bodies || [] }),
  smRip: (ctx, f) => ({ id: f.id, type: 'smRip', rule: ruleFor(ctx, f), edges: f.edges || [], gap: optParam(ctx.doc, f.gapParam, 'Gap') ?? 0.0625 }),
  // (0.102.0) Corner Closure: two flanges' edges (the first leads), alignment, relief, extents and transition
  smCorner: (ctx, f) => {
    const d = ctx.doc;
    const corner = (o, what) => (o ? { shape: o.shape || 'round', size: optParam(d, o.sizeParam, what) } : null);
    return {
      id: f.id, type: 'smCorner', name: f.name || null, rule: ruleFor(ctx, f), edges: f.edges || [],
      alignment: f.alignment === 'overlap' ? 'overlap' : 'symmetric', gap: optParam(d, f.gapParam, 'Gap'),
      overlap: optParam(d, f.overlapParam, 'Overlap') ?? 1, flipOverlap: !!f.flipOverlap,
      relief: f.relief || 'default', reliefSize: optParam(d, f.reliefSizeParam, 'Relief Size'),
      extents: f.extents === 'perpendicular' ? 'perpendicular' : 'align', transition: ['line', 'trim'].includes(f.transition) ? f.transition : 'smooth',
      corner2: corner(f.corner2, '2-Bend Corner Relief Size'), corner3: corner(f.corner3, '3-Bend Corner Relief Size'),
    };
  },
};

export function registerSheetResolvers() { registerResolvers(SHEET_RESOLVERS); }

