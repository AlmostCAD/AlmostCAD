// Threads (0.113.0, worker side): the Thread command on a round face (outside or inside), and the Hole's Tapped and
// Taper Tapped types and its On Face placement.
//
// - A Cosmetic thread changes no geometry: the face keeps its size, the program draws the thread's look on it and the
//   drawing writes its note (both from the feature's data, main side). The kernel checks the face is round and the
//   thread fits on it.
// - A Modeled thread is a groove swept along a helix and cut out: outside, the space between the teeth from the face
//   (the major diameter) down 5H/8 (H = 0.866 P: the basic 60° profile; crest flat P/8, root flat P/4); inside, from
//   the face (the tap drill's bore) out to the major diameter. A pipe thread (NPT) runs on a cone, 1 in 16 on the
//   diameter, 0.8 P deep. The groove starts a pitch outside a free end (the cut runs out cleanly) and stops at the
//   thread's length.
// - Tapped hole: drilled with the thread's tap drill, threaded Thread Depth deep (the whole wall for a through hole
//   with Full Tap Depth). Taper Tapped (pipe): the bore is the cone of the thread's minor diameter from the gauge plane
//   at the top, its effective length deep, then the drill goes on straight.
// - On Face: the hole's center on a flat face at Offset 1 from one straight edge and Offset 2 from another, on the side
//   of each edge where the face was clicked; drilled square into the face.
import { R, V, volumeOf, frameFromNormal, regionToFace, loopToWire, offsetFrame, isValidShape } from '../occ.js';
import { SOLID_FEATURES } from './solid.js';
import { applyOp, pointInside, putBodies } from './common.js';
import { distTo } from './edgeplus.js';

const DEG = Math.PI / 180;
const TAN30 = Math.tan(30 * DEG);
const H_OVER_P = 0.866025;
const oc = () => R.getOC();
const pt = (v) => { const p = [v.x, v.y, v.z]; v.delete?.(); return p; };

// ------------------------------------------------------------------ the helix and the groove
/** A helix on a cylinder (taper 0) or cone (taper: half-angle in degrees, wider as it rises) of radius r at its start. */
function helixWire(o, d, x, r, pitch, turns, taper, lefthand) {
  const O = oc();
  const ax3 = new O.gp_Ax3(new O.gp_Pnt(o[0], o[1], o[2]), new O.gp_Dir(d[0], d[1], d[2]), new O.gp_Dir(x[0], x[1], x[2]));
  const a = taper * DEG;
  const surf = Math.abs(a) < 1e-9 ? new O.Geom_CylindricalSurface(ax3, r) : new O.Geom_ConicalSurface(ax3, a, r);
  const dv = Math.abs(a) < 1e-9 ? pitch : pitch / Math.cos(a);
  const du = lefthand ? -2 * Math.PI : 2 * Math.PI;
  const line = new O.Geom2d_Line(new O.gp_Pnt2d(0, 0), new O.gp_Dir2d(du, dv));
  const per = Math.hypot(2 * Math.PI, dv);
  // one turn an edge at most: a longer edge loses its shape, and with two turns an edge the cut of a long thread came
  // out wrong on about half the rods (nothing cut, or the whole rod gone: 0.113.0's round 1)
  const n = Math.max(1, Math.ceil(turns - 1e-9));
  const mw = new O.BRepBuilderAPI_MakeWire();
  for (let i = 0; i < n; i++) {
    const seg = new O.GC_MakeSegment2d(line.Value((turns * per * i) / n), line.Value((turns * per * (i + 1)) / n));
    const edge = new O.BRepBuilderAPI_MakeEdge(seg.Value(), surf).Edge();
    O.BRepLib.BuildCurves3d(edge);
    mw.Add(edge);
    seg.delete?.();
  }
  return R.cast(mw.Wire());
}

/**
 * The groove of a thread as a solid to cut: axis o + d (d points from the thread's start along it), x a direction
 * square to the axis (where the helix starts), r the face's radius at the start, internal or outside, spec { pitch,
 * d (major), type ('npt' tapered) }, from z0 to z1 along d (z0 may be below zero: the run-out), left hand or not.
 * taperSign: +1 when the cone widens along d, -1 when it narrows (pipe threads), 0 straight.
 */
export function grooveTool({ o, d, x, r, internal, spec, z0, z1, lefthand, taperSign = 0 }) {
  const P = spec.pitch;
  const npt = spec.type === 'npt';
  const depth = npt ? 0.8 * P : 0.625 * H_OVER_P * P;
  const e = Math.min(0.05 * P, 0.004);   // a hair into the open: no face of the groove lies on the face
  const flat = npt ? (P - 2 * depth * TAN30) / 2 : null;
  let poly;
  if (!internal) {
    const rIn = r - depth, root = npt ? flat : P / 4;
    const wOut = root + 2 * (depth + e) * TAN30;
    poly = [[r + e, -wOut / 2], [rIn, -root / 2], [rIn, root / 2], [r + e, wOut / 2]];
  } else {
    let rOut = r + depth;
    if (!npt && spec.d / 2 > r + 0.1 * P && spec.d / 2 < r + 1.5 * depth) rOut = spec.d / 2;
    const tip = npt ? flat : P / 8;
    const wIn = tip + 2 * (rOut - r + e) * TAN30;
    poly = [[r - e, -wIn / 2], [rOut, -tip / 2], [rOut, tip / 2], [r - e, wIn / 2]];
  }
  const width = Math.max(...poly.map((q) => Math.abs(q[1]))) * 2;
  if (width >= P * 1.05) throw new Error('The thread is too fine for this face');
  const taper = npt ? taperSign * Math.atan(1 / 32) / DEG : 0;   // 1 in 16 on the diameter: 1 in 32 on the radius
  const start = V.add(o, V.mul(d, z0));
  // the radius where the groove starts, on the cone at z0
  const tz = Math.tan(taper * DEG);
  const at = (rho, zeta) => V.add(start, V.add(V.mul(x, rho), V.mul(d, zeta)));
  const r0 = taper ? r + z0 * tz : r;   // the cone's radius where the groove starts
  const shift = r0 - r;
  const pts = poly.map(([rho, zeta]) => at(rho + shift, zeta));
  const profile = R.assembleWire(pts.map((p, i) => R.makeLine(p, pts[(i + 1) % pts.length])));
  const mid = (poly[0][0] + poly[1][0]) / 2 + shift;
  const turns = (z1 - z0) / P;
  const spine = helixWire(start, d, x, mid, P, turns, taper, lefthand);
  const O = oc();
  const b = new O.BRepOffsetAPI_MakePipeShell(spine.wrapped);
  b.SetMode(new O.gp_Dir(d[0], d[1], d[2]));
  b.Add(profile.wrapped, false, false);
  b.Build();
  if (!b.IsDone()) { b.delete?.(); throw new Error('The thread could not be swept'); }
  b.MakeSolid();
  let t = R.cast(b.Shape());
  b.delete?.();
  if (volumeOf(t) < 0) t = R.cast(t.wrapped.Reversed());
  if (!(volumeOf(t) > 1e-12)) throw new Error('The thread came out empty');
  return t;
}

// ------------------------------------------------------------------ the round face
/**
 * A round face's axis { ax, ap }: a cylinder's from its surface; a cone's from one of its round edges (this
 * OpenCascade build cannot hand over a cone's own axis).
 */
export function roundAxis(face) {
  const O = oc();
  if (face.geomType === 'CYLINDRE') {
    const ad = new O.BRepAdaptor_Surface(face.wrapped, false);
    const a = ad.Cylinder().Axis(); const dd = a.Direction(), l = a.Location();
    const out = { ax: [dd.X(), dd.Y(), dd.Z()], ap: [l.X(), l.Y(), l.Z()] };
    ad.delete();
    return out;
  }
  let out = null;
  for (const e of face.edges) {
    if (!out && e.geomType === 'CIRCLE') {
      const ad = new O.BRepAdaptor_Curve(e.wrapped);
      const c = ad.Circle(); const l = c.Location(), dd = c.Axis().Direction();
      out = { ax: [dd.X(), dd.Y(), dd.Z()], ap: [l.X(), l.Y(), l.Z()] };
      ad.delete();
    }
    e.delete?.();
  }
  return out;
}

/** A round face's axis, radius, whether it is a hole's wall, and where it runs along its axis ([lo, hi] from ap). */
export function roundFace(face) {
  const g = face.geomType;
  if (g !== 'CYLINDRE' && g !== 'CONE') return null;
  const axis = roundAxis(face);
  if (!axis) return null;
  const { ax, ap } = axis;
  let lo = Infinity, hi = -Infinity;
  for (const e of face.edges) {
    for (const p of [e.startPoint, e.endPoint]) { const t = V.dot(V.sub(pt(p), ap), ax); lo = Math.min(lo, t); hi = Math.max(hi, t); }
    e.delete?.();
  }
  const mid = V.add(ap, V.mul(ax, (lo + hi) / 2));
  // a point on the face at the middle: its normal toward the axis = a hole's wall
  const c = pt(face.pointOnSurface(0.5, 0.5));   // (a round face's centre of mass is on its axis)
  const radial = V.sub(c, V.add(ap, V.mul(ax, V.dot(V.sub(c, ap), ax))));
  const r = V.len(radial);
  const n = pt(face.normalAt(c));
  const internal = V.dot(n, radial) < 0;
  return { ax, ap, lo, hi, r, mid, internal, cone: g === 'CONE', radial: V.norm(radial) };
}

/** A direction square to d. */
const square = (d) => V.norm(Math.abs(d[2]) < 0.9 ? V.cross([0, 0, 1], d) : V.cross(d, [1, 0, 0]));

/**
 * A cosmetic thread's place handed back with the step (the program draws its look on the face it lies on, and a
 * drawing its thread lines and note: kernel/drawing/threads.js). `line` is the radius a drawing's thread lines take:
 * an outside thread's minor diameter, a hole's major; `key` names it for the drawing's note; `depth` a blind tapped
 * hole's thread depth (its note says it).
 */
function cosmetic(ctx, c) { (ctx.result.cosmetic ||= []).push({ ...c, key: `${ctx.f.id}:${(ctx.result.cosmetic || []).length}` }); }
/** The thread lines' radius on a face of radius r (see cosmetic). */
function lineRadius(spec, r, internal) {
  const P = spec.pitch;
  if (!internal) return r - (spec.type === 'npt' ? 0.8 * P : 0.613435 * P);
  if (spec.type !== 'npt' && spec.d / 2 > r + 1e-6 && spec.d / 2 < r + 1.5 * P) return spec.d / 2;
  return r + (spec.type === 'npt' ? 0.8 * P : 0.541266 * P);
}

// ------------------------------------------------------------------ the Thread feature
export function thread(ctx) {
  const f = ctx.f;
  const spec = f.spec;
  if (!spec || !(spec.pitch > 0)) throw new Error('Pick a thread size');
  ctx.picks = { of: (f.faces || []).length, kind: 'face', verb: 'threaded' };
  const tools = new Map();
  let n = 0;
  for (const [k, ref] of (f.faces || []).entries()) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    const g = roundFace(r.face);
    if (!g) throw new Error('A thread goes on a round face (a rod or a hole)');
    n++;
    const internal = g.internal;
    if (spec.internal !== undefined && spec.internal !== null && !!spec.internal !== internal) {
      ctx.warnings.push(internal ? `The face is a hole: class ${spec.cls || ''} is an outside thread's`.replace(' :', ':') : `The face is outside: class ${spec.cls || ''} is a hole's`.replace(' :', ':'));
    }
    // the face against the thread's size (a cosmetic thread changes nothing, so a wrong size is only said)
    const dia = 2 * g.r;
    const want = spec.type === 'npt' ? (internal ? spec.tapDrillDia : spec.d) : (internal ? spec.tapDrillDia : spec.d);
    if (Math.abs(dia - want) > Math.max(0.1 * want, 0.02)) ctx.warnings.push(`The face is ${dia.toFixed(3)}" across; a ${spec.designation} thread wants about ${want.toFixed(3)}"`);
    // which end the thread starts from: the end nearest where the face was picked, else the end the axis points to
    const at = Array.isArray(f.at?.[k]) ? f.at[k] : null;
    const along = at ? V.dot(V.sub(at, g.ap), g.ax) : g.hi;
    const fromHi = Math.abs(along - g.hi) <= Math.abs(along - g.lo);
    const d = fromHi ? V.mul(g.ax, -1) : g.ax;
    const startT = fromHi ? g.hi : g.lo;
    const o = V.add(g.ap, V.mul(g.ax, startT));
    const span = g.hi - g.lo;
    const off = f.full ? 0 : Math.max(0, Number(f.offset) || 0);
    const len = f.full ? span : Number(f.length);
    if (!f.full && !(len > 0)) throw new Error('Thread Length must be greater than zero');
    if (off + len > span + 1e-6) throw new Error(`The thread (${(off + len).toFixed(3)}") runs past the face (${span.toFixed(3)}" long)`);
    // (a drawing builds the design with a modeled thread drawn as a cosmetic one: ctx.simple, engine.js simpleAt)
    if (!f.modeled || ctx.simple) {
      // what the program draws on the face (its look) and where: the axis, the radius, from - to along the axis
      const a = startT + (fromHi ? -1 : 1) * off, b = startT + (fromHi ? -1 : 1) * (off + len);
      cosmetic(ctx, { body: r.bodyId, ap: g.ap, ax: g.ax, r: g.r, from: Math.min(a, b), to: Math.max(a, b), pitch: spec.pitch, internal, note: spec.note || '', line: lineRadius(spec, g.r, internal) });
      continue;
    }
    // the groove runs a pitch out past an end the thread reaches when that end is free (nothing of the part beyond it:
    // the cut then clears the end face instead of stopping on it); at a shoulder it stops where the face stops
    const rec = ctx.state.body(r.bodyId);
    const free = (t, way) => !rec || !pointInside(rec.shape, V.add(V.add(g.ap, V.mul(g.ax, t + way * spec.pitch * 0.5)), V.mul(g.radial, g.r + (internal ? 0.5 : -0.5) * spec.pitch * 0.5)));
    const farT = startT + (fromHi ? -1 : 1) * span;
    const runIn = off < 1e-9 && free(startT, fromHi ? 1 : -1) ? spec.pitch : 0;
    const runOut = off + len > span - 1e-6 && free(farT, fromHi ? -1 : 1) ? spec.pitch : 0;
    const taperSign = spec.type === 'npt' ? -1 : 0;
    const tool = grooveTool({ o, d, x: g.radial, r: g.r, internal, spec, z0: off - runIn, z1: off + len + runOut, lefthand: spec.hand === 'left', taperSign });
    // about what it takes from the body: the groove's turns that lie along the face (the run-outs are in the open)
    const takes = volumeOf(tool) * len / (len + runIn + runOut);
    const prev = tools.get(r.bodyId);
    tools.set(r.bodyId, prev ? { tool: prev.tool.fuse(tool), want: prev.want + takes } : { tool, want: takes });
  }
  if (!n) {
    if (ctx.lost.length) throw Object.assign(new Error(ctx.lost.length === 1 ? 'The face is gone' : `All ${ctx.lost.length} faces are gone`), { lostAll: ctx.lost.map((x) => ({ ...x })) });
    throw new Error('Select a round face to thread');
  }
  for (const [bid, t] of tools) {
    if (ctx.preview) previewGroove(ctx, bid, t.tool, f.id);
    else cutThread(ctx, bid, t.tool, t.want, f.id);
  }
}

/**
 * A dialog's preview of a modeled thread: the groove it will cut, shown as its own shape on the body (the cut itself
 * takes many seconds on a long thread: it is made once, at OK).
 */
function previewGroove(ctx, bid, tool, fid) {
  putBodies(ctx, `${fid}~groove~${bid}`, tool, 'solid', { preview: true });
  ctx.result.created.push(`${fid}~groove~${bid}`);
}

/**
 * A modeled thread's groove cut out of its body, checked: the body must still be there, one piece, valid, and smaller
 * by about what the groove takes (want, worked out from the groove itself: no second boolean). A thread that would
 * leave no body, or take nothing, fails with words, never "ok".
 */
function cutThread(ctx, bid, tool, want, fid) {
  const rec = ctx.state.body(bid);
  if (!rec) throw new Error('The body to thread is gone');
  const v0 = volumeOf(rec.shape);
  const out = applyOp({ ...ctx, boolOpts: { obb: true } }, tool, 'cut', [bid], fid);
  const after = (out.length ? out : [bid]).map((id) => ctx.state.body(id)).filter(Boolean);
  const v1 = after.reduce((a, x) => a + volumeOf(x.shape), 0);
  const took = v0 - v1;
  const fine = after.length === 1 && v1 > 0 && Math.abs(took - want) <= 0.2 * want + 1e-6 && isValidShape(after[0].shape);
  if (!fine) {
    // the body as it was (applyOp may have put pieces of it in, or nothing)
    for (const id of out) if (id !== bid) { ctx.state.removeBody(id); ctx.result.created = ctx.result.created.filter((x) => x !== id); }
    ctx.state.setBody(bid, rec);
    ctx.result.removed = ctx.result.removed.filter((x) => x !== bid);
    ctx.warnings = ctx.warnings.filter((w) => !/^The cut removes nothing/.test(w));
    throw new Error(after.length === 1 && Math.abs(took) < 1e-9
      ? 'The thread could not be cut: the groove does not reach into the body'
      : 'The thread could not be cut into the body (the geometry engine lost its shape): make it a cosmetic thread, or change its length');
  }
}

// ------------------------------------------------------------------ the Hole: On Face, Tapped and Taper Tapped
/** A straight edge's line { a, t } (an edge that is not straight is refused). */
function lineOf(r) {
  if (r.edge.geomType !== 'LINE') throw new Error('An offset reference must be a straight edge');
  const a = pt(r.edge.startPoint), b = pt(r.edge.endPoint);
  return { a, t: V.norm(V.sub(b, a)) };
}

/**
 * The center of an On Face hole: on the face's plane, Offset 1 from edge 1's line and Offset 2 from edge 2's, each on
 * the side of its edge where `at` (the click) is. { p, d } (d drills into the face; flip turns it).
 */
export function faceHolePoint(ctx, h) {
  const r = ctx.ref.face(h.face);
  if (r.face.geomType !== 'PLANE') throw new Error('An On Face hole goes on a flat face');
  const n = V.norm(pt(r.face.normalAt()));
  const q = pt(r.face.center);
  const lines = [h.e1, h.e2].map((e) => lineOf(ctx.ref.edge(e)));
  const at = h.at || q;
  const inPlane = (v) => V.sub(v, V.mul(n, V.dot(v, n)));
  const rows = lines.map((L, k) => {
    const t = V.norm(inPlane(L.t));
    let m = V.norm(V.cross(n, t));
    const side = V.dot(V.sub(at, L.a), m) >= 0 ? 1 : -1;
    m = V.mul(m, side);
    return { m, c: V.dot(L.a, m) + (k === 0 ? h.o1 : h.o2) };
  });
  // solve m1·p = c1, m2·p = c2, n·p = n·q
  const [A, B] = rows;
  const det = V.dot(A.m, V.cross(B.m, n));
  if (Math.abs(det) < 1e-9) throw new Error('The two reference edges run the same way: pick two edges that meet at an angle');
  const rhs = [A.c, B.c, V.dot(n, q)];
  const cB = V.cross(B.m, n), cN = V.cross(n, A.m), cA = V.cross(A.m, B.m);
  const p = V.mul(V.add(V.add(V.mul(cB, rhs[0]), V.mul(cN, rhs[1])), V.mul(cA, rhs[2])), 1 / det);
  if (distTo(r.face.wrapped, p) > 1e-5) throw new Error('The hole\'s center is off the face: check the offsets');
  return { p, d: h.flip ? n : V.mul(n, -1), key: h.key || 'face' };
}

/** The bodies' round walls coaxial with a hole (axis p + d, radius r): where each runs along d from p. */
function wallsOf(ctx, ids, p, d, r) {
  const out = [];
  for (const id of ids) {
    const rec = ctx.state.body(id);
    if (!rec) continue;
    for (const face of rec.shape.faces) {
      const g = roundFace(face);
      face.delete?.();
      if (!g || !g.internal || g.cone) continue;
      if (Math.abs(Math.abs(V.dot(g.ax, d)) - 1) > 1e-6 || Math.abs(g.r - r) > 1e-5) continue;
      const off = V.sub(g.ap, p);
      if (V.len(V.sub(off, V.mul(d, V.dot(off, d)))) > 1e-5) continue;
      const a = V.dot(V.sub(V.add(g.ap, V.mul(g.ax, g.lo)), p), d), b = V.dot(V.sub(V.add(g.ap, V.mul(g.ax, g.hi)), p), d);
      out.push({ id, from: Math.min(a, b), to: Math.max(a, b) });
    }
  }
  return out;
}

/** The cone of a taper tapped hole (and the straight drill below it), as a tool to cut. */
function taperTool(p, d, spec, threadDepth, depth, through, big) {
  const frame = frameFromNormal(p, d);
  const circ = (r) => ({ outer: [{ type: 'arc', c: [0, 0], r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [0, 0], r, a0: Math.PI, a1: Math.PI * 2, ccw: true }], holes: [] });
  const top = spec.minorTop / 2;
  const lift = Math.min(0.01, top * 0.05);
  const tl = Math.min(threadDepth, through ? big : depth);
  const bottomR = top - tl / 32;
  if (!(bottomR > 0)) throw new Error('The taper runs to a point: make the thread depth shorter');
  const cone = R.loft([
    loopToWire(circ(top + lift / 32).outer, offsetFrame(frame, -lift)),
    loopToWire(circ(bottomR).outer, offsetFrame(frame, tl)),
  ], { ruled: true });
  let t = cone;
  const rest = (through ? big : depth) - tl;
  if (rest > 1e-6) {
    const f0 = offsetFrame(frame, tl - 1e-4);
    const face = regionToFace(circ(Math.min(bottomR, spec.tapDrillDia / 2)), f0);
    const O = oc();
    const v = new O.gp_Vec(d[0] * (rest + 1e-4), d[1] * (rest + 1e-4), d[2] * (rest + 1e-4));
    const mk = new O.BRepPrimAPI_MakePrism(face.wrapped, v, false, true);
    const cyl = R.cast(mk.Shape()); mk.delete(); v.delete();
    t = t.fuse(cyl);
  }
  return t;
}

export function holePlus(ctx) {
  const f0 = ctx.f;
  const points = (f0.points || []).map((p, k) => (p.kind === 'face' ? faceHolePoint(ctx, { ...p, key: p.key || `f${k}` }) : p));
  const tap = f0.tap === 'tapped' || f0.tap === 'tapered' ? f0.tap : 'simple';
  const spec = f0.thread || null;
  if (tap !== 'simple' && !(spec?.pitch > 0)) throw new Error('Pick the thread size of the tapped hole');
  const f = { ...f0, points };
  if (tap === 'tapped') f.dia = spec.tapDrillDia;
  ctx.f = f;
  // --- 0.113.0 c115d --- each hole's place and sizes handed back with the step: a drawing's Hole & Thread note and Hole
  // Table read them (nothing about the shape changes)
  ctx.result.holes = f.points.filter((pp) => Array.isArray(pp?.p) && Array.isArray(pp?.d)).map((pp, k) => ({
    k, p: pp.p.slice(), d: V.norm(pp.d), dia: tap === 'tapered' ? spec.minorTop : f.dia, through: !!f.through, depth: f.depth || 0,
    kind: f.kind || 'simple', cbDia: f.cbDia || 0, cbDepth: f.cbDepth || 0, csDia: f.csDia || 0, csAngle: f.csAngle || 0, tap,
    ...(tap !== 'simple' ? { tapDrill: tap === 'tapped' ? spec.tapDrillDia : 0, thread: { note: spec.note || '', length: f.through && f.fullTap ? 0 : (f.threadDepth || spec.l2 || 0), full: !!(f.through && f.fullTap) } } : {}),
  }));
  try {
    if (tap === 'tapered') {
      if (!f.points.length) throw new Error('Select hole center points');
      const big = (() => { let s = 0; for (const rec of ctx.prev.bodies.values()) { try { const b = rec.shape.boundingBox; s = Math.max(s, V.dist(b.bounds[0], b.bounds[1])); } catch { /* skip */ } } return s * 2 + 10; })();
      let tool = null;
      for (const pp of f.points) {
        const t = taperTool(pp.p, V.norm(pp.d), spec, f.threadDepth || spec.l2 || f.depth, f.depth, f.through, big);
        tool = tool ? tool.fuse(t) : t;
      }
      applyOp(ctx, tool, 'cut', f.targets, f.id);
    } else {
      SOLID_FEATURES.hole(ctx);
    }
    if (tap === 'simple') return;
    if (!f.modeled || ctx.simple) {
      // a cosmetic tapped hole (a modeled one too, when a drawing builds it simply): its wall's look, for the length
      // the thread runs; its note says the depth unless the thread goes all the way through
      const blind = !(f.through && f.fullTap);
      const ids0 = [...new Set([...ctx.result.modified, ...ctx.result.created])];
      for (const pp of f.points) {
        const d = V.norm(pp.d);
        const r = tap === 'tapered' ? spec.minorTop / 2 : spec.tapDrillDia / 2;
        const walls = tap === 'tapered' ? [] : wallsOf(ctx, ids0, pp.p, d, r);
        for (const w of walls) {
          const from = Math.max(0, w.from), to = f.through && f.fullTap ? w.to : Math.min(w.to, from + (f.threadDepth || 0));
          if (to - from > 1e-6) cosmetic(ctx, { body: w.id, ap: pp.p, ax: d, r, from, to, pitch: spec.pitch, internal: true, note: spec.note || '', line: lineRadius(spec, r, true), ...(blind ? { depth: to - from } : {}) });
        }
        if (tap === 'tapered') for (const id of ids0) cosmetic(ctx, { body: id, ap: pp.p, ax: d, r, from: 0, to: f.threadDepth || spec.l2, pitch: spec.pitch, internal: true, cone: -1 / 32, note: spec.note || '', line: lineRadius(spec, r, true) });
      }
      return;
    }
    // the modeled thread in each hole's wall
    const ids = [...new Set([...ctx.result.modified, ...ctx.result.created])];
    for (const [k, pp] of f.points.entries()) {
      const d = V.norm(pp.d);
      const x = square(d);
      let from, to, r;
      if (tap === 'tapered') {
        r = spec.minorTop / 2;
        from = 0; to = f.threadDepth || spec.l2;
      } else {
        r = spec.tapDrillDia / 2;
        const walls = wallsOf(ctx, ids, pp.p, d, r);
        if (!walls.length) { ctx.warnings.push('A tapped hole has no wall to thread'); continue; }
        from = Math.max(0, Math.min(...walls.map((w) => w.from)));
        const end = Math.max(...walls.map((w) => w.to));
        to = f.through && f.fullTap ? end : Math.min(end, from + (f.threadDepth || 0));
        if (!(to - from > 1e-6)) continue;
      }
      const tool = grooveTool({ o: pp.p, d, x, r, internal: true, spec, z0: from - spec.pitch, z1: to, lefthand: spec.hand === 'left', taperSign: tap === 'tapered' ? -1 : 0 });
      if (ctx.preview) { previewGroove(ctx, ids[0] || 'hole', tool, `${f.id}~${k}`); continue; }
      for (const id of ids) {
        const rec = ctx.state.body(id);
        if (!rec) continue;
        try {
          const out = rec.shape.cut(tool, { obb: true });
          if (volumeOf(out) < volumeOf(rec.shape) - 1e-12) ctx.state.setBody(id, { ...rec, shape: out });
        } catch (e) { throw new Error(`The thread could not be cut: ${e.message || e}`); }
      }
    }
  } finally { ctx.f = f0; }
}

// ------------------------------------------------------------------ questions from the dialogs (main side, before a step)
/**
 * What a dialog needs from the model at a step: 'round' { refs } -> per face { ok, internal, dia, length } (the Thread
 * dialog: which classes, which size); 'offsets' { face, e1, e2, p } -> the distances from the point to the two edges'
 * lines in the face (the hole's offsets where it was clicked).
 */
export function query(ask, o, st, rs) {
  if (ask === 'round') {
    return (o.refs || []).map((ref) => {
      try {
        const r = rs.face(ref);
        const g = roundFace(r.face);
        if (!g) return { ok: false };
        return { ok: true, internal: g.internal, dia: 2 * g.r, length: g.hi - g.lo, cone: g.cone };
      } catch { return { ok: false }; }
    });
  }
  if (ask === 'offsets') {
    const out = [];
    for (const e of [o.e1, o.e2]) {
      try {
        if (!e) { out.push(null); continue; }
        const L = lineOf(rs.edge(e));
        const v = V.sub(o.p, L.a);
        out.push(V.len(V.sub(v, V.mul(L.t, V.dot(v, L.t)))));
      } catch { out.push(null); }
    }
    return out;
  }
  throw new Error(`Unknown question ${ask}`);
}
