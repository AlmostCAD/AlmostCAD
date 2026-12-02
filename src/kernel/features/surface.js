// (0.113.0 c118f) Surface bodies and the SURFACE tab's steps (worker side).
//
// A surface body is an open shell (or one face, or a closed shell that was not made a solid): its record's kind is
// 'surface'. It is drawn with its two sides in two colours, listed with the bodies, measured by its area, saved as the
// steps that make it (never its shape), exported to STEP as a shell, and passed through the validity gate as an open
// shell (surfaceGate). Solid steps leave surfaces alone (common.js candidateTargets).
//
// CREATE: Extrude, Revolve, Sweep and Loft of sketch curves (open or closed), model edges or profiles, with no caps;
// Patch (a closed loop of curves or edges filled, Connected / Tangent / Curvature to the faces the edges belong to);
// Ruled (a strip off edges: Normal / Tangent to their face, or along a Direction, at an angle); Offset (faces of a
// surface or a solid, a copy that far along their normals); Boundary Fill (the closed cells bodies and planes make,
// picked ones made a solid). MODIFY: Trim (a tool cuts the surface; the picked piece goes), Untrim (a face's surface
// back to its own bounds: all loops, its outer loop or its holes), Extend (free edges carried on Natural / Tangent /
// Perpendicular), Stitch (surfaces sewn within a tolerance; closed, a solid), Unstitch (a body's faces as surfaces),
// Reverse Normal, Delete Face (a solid's faces taken off, healed with a patch or left open) and Flat Development (flat,
// cylindrical and conical faces laid out flat exactly).
import { R, V, bboxOf, bboxUnion, bboxDiag, isValidShape, isFatal, regionToFace, volumeOf, explodeSolids, cleanedCopy, transformShape, areaOf } from '../occ.js';
import { applyOp, candidateTargets, pointInside } from './common.js';
import { newComponent } from './comps.js';
import { nameAll } from '../history.js';
import { rotation } from '../xform.js';

const oc = () => R.getOC();
const pt = (v) => { const p = [v.x, v.y, v.z]; v.delete?.(); return p; };
const gpP = (p) => new (oc().gp_Pnt)(p[0], p[1], p[2]);
const gpD = (d) => new (oc().gp_Dir)(d[0], d[1], d[2]);
const gpV = (d) => new (oc().gp_Vec)(d[0], d[1], d[2]);
const XYZ = (p) => [p.X(), p.Y(), p.Z()];
const range = () => new (oc().Message_ProgressRange)();
const TOL = 1e-6;
const DEG = Math.PI / 180;

export const SURFACE = 'surface';
export const isSurface = (rec) => rec?.kind === SURFACE;

// ------------------------------------------------------------------ shells
// (replicad's outerWire / innerWires delete the face they are asked of: these ask a copy)
const outerOf = (face) => face.clone().outerWire();
const holesOf = (face) => face.clone().innerWires();
/** A wire's edges in order, each as it runs in the wire (a seam comes twice, once each way). */
function wireEdges(w) {
  const O = oc();
  const out = [];
  const ex = new O.TopExp_Explorer(w.wrapped, O.TopAbs_ShapeEnum.TopAbs_EDGE, O.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) out.push(R.cast(O.TopoDS.Edge(ex.Current())));
  ex.delete();
  return out;
}
/** The faces of a shape (raw OCCT faces, in order). */
function rawFaces(shape) { return shape.faces.map((f) => f.wrapped); }

/** Faces sewn within tol into connected pieces: [{ shape (replicad), free (number of free edges) }]. */
export function sewPieces(faces, tol = TOL) {
  const O = oc();
  if (!faces.length) return [];
  const sew = new O.BRepBuilderAPI_Sewing(tol, true, true, true, false);
  for (const f of faces) sew.Add(f);
  sew.Perform(range());
  const res = sew.SewedShape();
  sew.delete();
  const out = [];
  const shells = new O.TopExp_Explorer(res, O.TopAbs_ShapeEnum.TopAbs_SHELL, O.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; shells.More(); shells.Next()) out.push(R.cast(O.TopoDS.Shell(shells.Current())));
  shells.delete();
  // faces sewing left on their own (no shell round them)
  const loose = new O.TopExp_Explorer(res, O.TopAbs_ShapeEnum.TopAbs_FACE, O.TopAbs_ShapeEnum.TopAbs_SHELL);
  for (; loose.More(); loose.Next()) out.push(R.cast(O.TopoDS.Face(loose.Current())));
  loose.delete();
  return out.map((s) => ({ shape: s, free: freeEdges(s).length }));
}

/** The edges of a shell or face that belong to one face only (its open boundary). */
export function freeEdges(shape) {
  const count = [];
  for (const f of shape.faces) {
    for (const e of f.edges) {
      const hit = count.find((c) => c.e.wrapped.IsSame(e.wrapped));
      if (hit) hit.n++; else count.push({ e, n: 1 });
    }
  }
  // a seam (a cylinder's own edge, used twice by one face) is not free
  return count.filter((c) => c.n === 1 && !isSeam(c.e, shape)).map((c) => c.e);
}
function isSeam(e, shape) {
  const O = oc();
  for (const f of shape.faces) {
    if (!f.edges.some((x) => x.wrapped.IsSame(e.wrapped))) continue;
    try { if (O.BRep_Tool.IsClosed(O.TopoDS.Edge(e.wrapped), O.TopoDS.Face(f.wrapped))) return true; } catch (err) { if (isFatal(err)) throw err; }
  }
  return false;
}

/** A closed shell made a solid (outward), else null. */
export function solidFromShell(shell) {
  const O = oc();
  try {
    const fix = new O.ShapeFix_Solid();
    const solid = fix.SolidFromShell(O.TopoDS.Shell(shell.wrapped));
    fix.delete();
    let s = R.cast(solid);
    if (volumeOf(s) < 0) s = R.cast(s.wrapped.Reversed());
    return volumeOf(s) > 1e-12 ? s : null;
  } catch (e) { if (isFatal(e)) throw e; return null; }
}

/**
 * The validity gate for a surface body: the kernel's own check of the shell, every face with some area, no solid
 * inside it. A shell that fails is sewn again (a near-miss joint closed) and checked once more; returns the shape to
 * keep and whether it was repaired, or { bad: true }.
 */
export function surfaceGate(shape) {
  const okShape = (s) => {
    try {
      if (!isValidShape(s)) return false;
      if (explodeSolids(s).length) return false;
      for (const f of s.faces) { const p = R.measureShapeSurfaceProperties(f); const a = p.area; p.delete?.(); if (!(a > 1e-12)) return false; }
      return true;
    } catch (e) { if (isFatal(e)) throw e; return false; }
  };
  if (okShape(shape)) return { shape, repaired: false };
  const again = sewPieces(rawFaces(shape), 1e-4);
  if (again.length === 1 && okShape(again[0].shape)) return { shape: again[0].shape, repaired: true };
  return { shape, bad: true };
}

/** Surfaces stored as bodies: each connected piece one body (the first keeps `id`). op 'newComp': in a new component. */
export function putSurfaces(ctx, id, shape, { op = 'new', meta = {}, nameHint = null, sew = true } = {}) {
  const pieces = sew ? sewPieces(rawFaces(shape)).map((p) => p.shape) : [shape];
  if (!pieces.length) throw new Error('The step made no surface');
  const ids = [];
  const comp = op === 'newComp' ? newComponent(ctx) : undefined;
  pieces.forEach((s, k) => {
    const bid = k === 0 ? id : `${id}~${k}`;
    nameAll(s, `${ctx.f.id}.surf`);
    ctx.state.setBody(bid, { shape: s, kind: SURFACE, meta: { ...meta }, nameHint, ...(comp ? { comp } : {}) });
    ids.push(bid);
  });
  ctx.result.created.push(...ids);
  return ids;
}

/** A body record's shape changed (kept as a surface unless `kind` says otherwise). */
function setShape(ctx, id, shape, kind = null) {
  const rec = ctx.state.body(id);
  ctx.state.setBody(id, { ...rec, shape, ...(kind ? { kind } : {}) });
  ctx.result.modified.push(id);
}

// ------------------------------------------------------------------ inputs: curves, edges, profiles -> wires
/** One payload segment as an edge (line, arc, circle, smooth spline through points). */
function segEdge(s) {
  if (s.type === 'line') return V.dist(s.a, s.b) > 1e-9 ? R.makeLine(s.a, s.b) : null;
  if (s.type === 'arc') return R.makeThreePointArc(s.s, s.m, s.e);
  if (s.type === 'circle') return R.makeCircle(s.r, s.c, s.n);
  if (s.type === 'spline') {
    const pts = s.pts.filter((p, k) => k === 0 || V.dist(p, s.pts[k - 1]) > 1e-9);
    if (pts.length < 2) return null;
    if (pts.length === 2) return R.makeLine(pts[0], pts[1]);
    return R.makeBSplineApproximation(pts, { tolerance: 1e-6, degMin: 2, degMax: 3 });
  }
  if (s.type === 'edge') return s.edge.clone();
  return null;
}
/** A closed smooth curve in two halves (an edge that closes on itself has no ends for the wire to meet). */
function segEdges(s) {
  if (s.type === 'spline' && s.closed && s.pts.length > 4) {
    const h = Math.floor(s.pts.length / 2);
    return [segEdge({ type: 'spline', pts: s.pts.slice(0, h + 1) }), segEdge({ type: 'spline', pts: s.pts.slice(h) })].filter(Boolean);
  }
  const e = segEdge(s);
  return e ? [e] : [];
}
const ends = (e) => [pt(e.startPoint), pt(e.endPoint)];

/** Edges chained into wires by their ends (each connected run one wire). */
export function chainWires(edges) {
  const items = edges.map((e) => ({ e, p: ends(e), used: false }));
  const wires = [];
  const near = (a, b) => V.dist(a, b) < 1e-6;
  for (const first of items) {
    if (first.used) continue;
    first.used = true;
    const run = [first];
    let head = first.p[0], tail = first.p[1];
    let grew = true;
    while (grew && !near(head, tail)) {
      grew = false;
      for (const it of items) {
        if (it.used) continue;
        if (near(it.p[0], tail) || near(it.p[1], tail)) { tail = near(it.p[0], tail) ? it.p[1] : it.p[0]; run.push(it); it.used = true; grew = true; }
        else if (near(it.p[0], head) || near(it.p[1], head)) { head = near(it.p[0], head) ? it.p[1] : it.p[0]; run.unshift(it); it.used = true; grew = true; }
      }
    }
    wires.push(R.assembleWire(run.map((r) => r.e)));
  }
  return wires;
}

/**
 * The wires of an input: `chains` (each a list of payload segments: one sketch's picked curves), `edges` (model edge
 * references) and `profiles` (closed sketch profiles: their outer loop and holes). Returns { wires, normal } (the
 * sketch's normal when the curves came from one, else null).
 */
export function inputWires(ctx, inp, what = 'curves or edges') {
  const wires = [];
  let normal = null;
  for (const ch of inp.chains || []) {
    const edges = ch.segs.flatMap(segEdges);
    if (edges.length) wires.push(...chainWires(edges));
    if (!normal && ch.n) normal = ch.n;
  }
  const modelEdges = [];
  for (const ref of inp.edges || []) {
    const r = ctx.ref.tryEdge ? ctx.ref.tryEdge(ref) : ctx.ref.edge(ref);
    if (r) modelEdges.push(r.edge.clone());
  }
  if (modelEdges.length) wires.push(...chainWires(modelEdges));
  for (const p of inp.profiles || []) {
    const face = regionToFace(p.region, p.frame);
    wires.push(outerOf(face), ...holesOf(face));
    if (!normal) normal = p.frame.n;
  }
  if (!wires.length) throw new Error(`Select ${what}`);
  return { wires, normal };
}

/** Raw faces of the shapes made from wires. */
const facesOf = (shapes) => shapes.flatMap((s) => rawFaces(s));
/** A wire's points (its edges' ends and middles), for a best-fit plane. */
function wirePoints(w) {
  const out = [];
  for (const e of w.edges) for (const t of [0, 0.5, 1]) out.push(pt(e.pointAt(t)));
  return out;
}
/** The normal of the plane the points lie in (null when they do not lie in one, or lie on a line). */
function planeNormal(pts) {
  if (pts.length < 3) return null;
  const c = pts.reduce((a, p) => V.add(a, p), [0, 0, 0]).map((x) => x / pts.length);
  let best = null;
  for (let i = 0; i < pts.length && !best; i++) for (let j = i + 1; j < pts.length; j++) {
    const n = V.cross(V.sub(pts[i], c), V.sub(pts[j], c));
    if (V.len(n) > 1e-6) { best = V.norm(n); break; }
  }
  if (!best) return null;
  return pts.every((p) => Math.abs(V.dot(V.sub(p, c), best)) < 1e-6) ? best : null;
}

/** A direction given as a plane (its normal), an axis or an edge, resolved in the state. */
function directionOf(ctx, ref) {
  if (!ref) return null;
  if (ref.kind === 'origin' && ['X', 'Y', 'Z'].includes(ref.name)) return ctx.ref.axisOf(ref).d;
  if (ref.kind === 'origin' || ref.kind === 'cplane' || ref.kind === 'frame') return V.norm(ctx.ref.plane(ref).n);
  if (ref.kind === 'face') {
    const r = ctx.ref.face(ref.ref || ref);
    if (r.sig.t === 'PLANE' && r.sig.n) return r.sig.n;
    return ctx.ref.axisOf(ref).d;
  }
  return ctx.ref.axisOf(ref).d;
}

// ------------------------------------------------------------------ CREATE: Extrude
/** Extent along a direction: One Side (Flip: the other way), Symmetric (Distance is the whole), Two Sides. */
function spanOf(f) {
  const d1 = f.d1;
  if (!(d1 > 0)) throw new Error('Distance must be greater than zero');
  if (f.mode === 'symmetric') return [-d1 / 2, d1 / 2];
  if (f.mode === 'two') { if (!(f.d2 > 0)) throw new Error('Distance 2 must be greater than zero'); return [-f.d2, d1]; }
  return f.flip ? [-d1, 0] : [0, d1];
}

export function surfExtrude(ctx) {
  const f = ctx.f;
  const { wires, normal } = inputWires(ctx, f, 'sketch curves, edges or profiles to extrude');
  let dir = f.dirRef ? directionOf(ctx, f.dirRef) : normal;
  if (!dir) dir = planeNormal(wires.flatMap(wirePoints));
  if (!dir) throw new Error('The edges do not lie in one plane: pick a Direction (a plane, a flat face, an axis or a straight edge)');
  dir = V.norm(dir);
  const [a, b] = spanOf(f);
  const O = oc();
  const shapes = [];
  for (const w of wires) {
    const start = a ? w.clone().translate(...V.mul(dir, a)) : w;
    const v = gpV(V.mul(dir, b - a));
    const mk = new O.BRepPrimAPI_MakePrism(start.wrapped, v, false, true);
    shapes.push(R.cast(mk.Shape())); mk.delete(); v.delete();
  }
  putSurfaces(ctx, f.id, R.compoundShapes(shapes), { op: f.op });
}

// ------------------------------------------------------------------ CREATE: Revolve
export function surfRevolve(ctx) {
  const f = ctx.f;
  const { wires } = inputWires(ctx, f, 'sketch curves, edges or profiles to revolve');
  if (!f.axis) throw new Error('Select an axis');
  const ax = ctx.ref.axisOf(f.axis);
  const d = V.norm(ax.d);
  let a0 = 0, a1;
  if (f.mode === 'full') a1 = 360;
  else {
    if (!(f.angle1 > 0)) throw new Error('Angle must be greater than zero');
    if (f.mode === 'symmetric') { a0 = -f.angle1 / 2; a1 = f.angle1 / 2; }
    else if (f.mode === 'two') { if (!(f.angle2 > 0)) throw new Error('Angle 2 must be greater than zero'); a0 = -f.angle2; a1 = f.angle1; }
    else if (f.flip) { a0 = -f.angle1; a1 = 0; } else a1 = f.angle1;
  }
  if (a1 - a0 > 360 + 1e-9) throw new Error('The angles add up to more than a full turn');
  const O = oc();
  const shapes = [];
  for (const w of wires) {
    const start = a0 ? transformShape(w, rotation(ax.o, d, a0)) : w;
    const gax = new O.gp_Ax1(gpP(ax.o), gpD(d));
    const mk = new O.BRepPrimAPI_MakeRevol(start.wrapped, gax, (a1 - a0) * DEG, true);
    shapes.push(R.cast(mk.Shape())); mk.delete(); gax.delete();
  }
  putSurfaces(ctx, f.id, R.compoundShapes(shapes), { op: f.op });
}

// ------------------------------------------------------------------ CREATE: Sweep
/** A sweep or loft spine from a path input (curves and edges chained into one wire). */
function spineOf(ctx, inp, what) {
  const { wires } = inputWires(ctx, inp, what);
  if (wires.length > 1) throw new Error(`The ${what.replace(/^Select (a |an )?/, '')} must be one connected chain`);
  return wires[0];
}
function pipeShell(spine, profiles, orientation, aux = null) {
  const O = oc();
  const mk = new O.BRepOffsetAPI_MakePipeShell(O.TopoDS.Wire(spine.wrapped));
  try {
    if (aux) mk.SetMode(O.TopoDS.Wire(aux.wrapped), true, O.BRepFill_TypeOfContact.BRepFill_NoContact);
    else if (orientation === 'parallel') { const a2 = new O.gp_Ax2(); mk.SetMode(a2); a2.delete(); }
    else mk.SetMode(false);
    mk.SetTransitionMode(O.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RoundCorner);
    for (const p of profiles) mk.Add(p.wrapped, false, false);
    mk.Build(range());
    if (!mk.IsDone()) throw new Error('nothing');
    return R.cast(mk.Shape());
  } catch (e) {
    if (isFatal(e)) throw e;
    throw new Error('The profile cannot be swept along this path (a tight bend or a profile far from the path?)');
  } finally { mk.delete(); }
}

export function surfSweep(ctx) {
  const f = ctx.f;
  const { wires } = inputWires(ctx, f, 'the profile (sketch curves, edges or a profile)');
  const spine = spineOf(ctx, f.path || {}, 'Select a path');
  const shapes = wires.map((w) => pipeShell(spine, [w], f.orientation));
  putSurfaces(ctx, f.id, R.compoundShapes(shapes), { op: f.op });
}

// ------------------------------------------------------------------ CREATE: Loft
export function surfLoft(ctx) {
  const f = ctx.f;
  const secs = (f.sections || []).map((s, k) => {
    const { wires } = inputWires(ctx, s, `section ${k + 1}`);
    if (wires.length !== 1) throw new Error(`Section ${k + 1} must be one connected chain of curves or edges`);
    return wires[0];
  });
  if (secs.length < 2) throw new Error('Select two or more sections');
  const rails = (f.rails || []).map((r, k) => spineOf(ctx, r, `Select rail ${k + 1}`));
  if (rails.length > 2) throw new Error('A loft takes at most two rails');
  let shape;
  if (rails.length) {
    // along the first rail, the second (when there is one) holding the sections' turn
    shape = pipeShell(rails[0], secs, 'perpendicular', rails[1] || null);
  } else {
    const O = oc();
    const ts = new O.BRepOffsetAPI_ThruSections(false, !!f.ruled, 1e-6);
    try {
      for (const w of secs) ts.AddWire(O.TopoDS.Wire(w.wrapped));
      if (f.closed) ts.AddWire(O.TopoDS.Wire(secs[0].wrapped));
      ts.CheckCompatibility(true);
      ts.Build(range());
      if (!ts.IsDone()) throw new Error('nothing');
      shape = R.cast(ts.Shape());
    } catch (e) {
      if (isFatal(e)) throw e;
      throw new Error('The sections cannot be lofted (open and closed sections cannot be mixed)');
    } finally { ts.delete(); }
  }
  putSurfaces(ctx, f.id, shape, { op: f.op });
}

// ------------------------------------------------------------------ CREATE: Patch
const CONTINUITY = { connected: 'GeomAbs_C0', tangent: 'GeomAbs_G1', curvature: 'GeomAbs_G2' };

/** The face of a body an edge bounds (a surface's one face; of a solid's two, the one most across the patch). */
function supportFace(rec, edge, across) {
  const faces = rec.shape.faces.filter((fc) => fc.edges.some((e) => e.wrapped.IsSame(edge.wrapped)));
  if (faces.length <= 1 || !across) return faces[0] || null;
  const mid = pt(edge.pointAt(0.5));
  let best = null, bestDot = 2;
  for (const fc of faces) {
    let n = null;
    try { n = V.norm(pt(fc.normalAt(mid))); } catch (e) { if (isFatal(e)) throw e; continue; }
    const d = Math.abs(V.dot(n, across));
    if (d < bestDot) { bestDot = d; best = fc; }
  }
  return best;
}

/** (0.118.0) How many separate loops edges make, by their ends (a closed circle is a loop of its own). */
export function loopCount(edgeEnds, tol = 1e-5) {
  const n = edgeEnds.length, up = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (edgeEnds[i].some((p) => edgeEnds[j].some((q) => V.dist(p, q) < tol))) up[find(i)] = find(j);
  }
  return new Set(up.map((_, i) => find(i))).size;
}

export function patch(ctx) {
  const f = ctx.f;
  const O = oc();
  const order = CONTINUITY[f.continuity] || CONTINUITY.connected;
  // every boundary edge: its own shape, and the face it continues (model edges only)
  const bound = [];
  for (const ch of f.chains || []) for (const s of ch.segs) for (const e of segEdges(s)) bound.push({ e });
  for (const p of f.profiles || []) for (const e of regionToFace(p.region, p.frame).outerWire().edges) bound.push({ e });
  const owners = new Set();
  const pts = [];
  for (const ref of f.edges || []) {
    const r = ctx.ref.tryEdge ? ctx.ref.tryEdge(ref) : ctx.ref.edge(ref);
    if (!r) continue;
    bound.push({ e: r.edge, rec: ctx.state.body(r.bodyId) });
    owners.add(r.bodyId);
  }
  if (!bound.length) throw new Error('Select a closed loop of edges or sketch curves');
  for (const b of bound) pts.push(...[0, 0.5, 1].map((t) => pt(b.e.pointAt(t))));
  const across = planeNormal(pts) || bestNormal(pts);
  // the loop must close: every end meets another end
  const endsAll = bound.flatMap((b) => ends(b.e));
  const open = endsAll.filter((p) => endsAll.filter((q) => V.dist(p, q) < 1e-5).length < 2);
  if (open.length) throw new Error('The boundary does not close: pick edges or curves that make one closed loop');
  // (0.118.0) one loop only: two closed loops picked together were filled as one odd face, said nowhere
  const loops = loopCount(bound.map((b) => ends(b.e)));
  if (loops > 1) throw new Error(`The boundary is ${loops} closed loops: Patch fills one loop. Pick the edges or curves of one loop (a patch for each), or a sketch profile to keep the holes inside it`);
  // (0.118.0) a sketch profile with holes in it: the flat face with its holes (the outline alone filled them over)
  const holed = (f.profiles || []).filter((p) => (p.region?.holes || []).length);
  if (holed.length && f.profiles.length === 1 && !(f.edges || []).length && !(f.chains || []).length) {
    const face = regionToFace(holed[0].region, holed[0].frame);
    putSurfaces(ctx, f.id, face, { op: f.op === 'stitch' ? 'new' : f.op });
    return;
  }
  // a flat loop filled Connected (or with nothing to follow): a true plane
  const flatN = planeNormal(pts);
  if (flatN && (order === CONTINUITY.connected || !bound.some((b) => b.rec))) {
    try {
      const w = chainWires(bound.map((b) => b.e.clone()));
      if (w.length === 1) {
        const mk = new O.BRepBuilderAPI_MakeFace(O.TopoDS.Wire(w[0].wrapped), true);
        if (mk.IsDone()) {
          const face = R.cast(mk.Face()); mk.delete();
          if (f.op === 'stitch' && owners.size) {
            const ids = [...owners].filter((id) => isSurface(ctx.state.body(id)));
            if (!ids.length) throw new Error('Stitch fills surfaces: the edges belong to no surface body (use New Body)');
            stitchInto(ctx, ids, [face.wrapped], TOL * 100, true);
            return;
          }
          putSurfaces(ctx, f.id, face, { op: f.op === 'stitch' ? 'new' : f.op });
          return;
        }
        mk.delete();
      }
    } catch (e) { if (isFatal(e) || /^Stitch fills/.test(e.message)) throw e; }
  }
  const fill = new O.BRepOffsetAPI_MakeFilling(3, 15, 2, false, 1e-5, 1e-4, 0.01, 0.1, 8, 9);
  let face;
  try {
    for (const b of bound) {
      const sup = b.rec && order !== CONTINUITY.connected ? supportFace(b.rec, b.e, across) : null;
      if (sup) fill.Add(O.TopoDS.Edge(b.e.wrapped), O.TopoDS.Face(sup.wrapped), O.GeomAbs_Shape[order], true);
      else fill.Add(O.TopoDS.Edge(b.e.wrapped), O.GeomAbs_Shape.GeomAbs_C0, true);
    }
    fill.Build(range());
    if (!fill.IsDone()) throw new Error('nothing');
    face = R.cast(fill.Shape());
  } catch (e) {
    if (isFatal(e)) throw e;
    throw new Error('The loop cannot be filled (a loop that crosses itself, or edges too far apart to meet)');
  } finally { fill.delete(); }
  if (f.op === 'stitch' && owners.size) {
    // sewn into the surfaces whose edges it fills (a closed result is a solid)
    const ids = [...owners].filter((id) => isSurface(ctx.state.body(id)));
    if (!ids.length) throw new Error('Stitch fills surfaces: the edges belong to no surface body (use New Body)');
    stitchInto(ctx, ids, [face.wrapped], TOL * 100, true);
    return;
  }
  putSurfaces(ctx, f.id, face, { op: f.op === 'stitch' ? 'new' : f.op });
}
/** A normal for points that do not lie in one plane: the cross of the two longest spans from their middle. */
function bestNormal(pts) {
  const c = pts.reduce((a, p) => V.add(a, p), [0, 0, 0]).map((x) => x / pts.length);
  let n = [0, 0, 0];
  for (let i = 0; i + 1 < pts.length; i++) n = V.add(n, V.cross(V.sub(pts[i], c), V.sub(pts[i + 1], c)));
  return V.len(n) > 1e-12 ? V.norm(n) : [0, 0, 1];
}

// ------------------------------------------------------------------ edges on faces: the frames Ruled and Extend use
/**
 * Along an edge of a face: n points, each with the edge's tangent t, the face's outward normal there (nf) and the
 * direction across the edge out of the face, in its tangent plane (out).
 */
function edgeFrames(face, edge, n) {
  const O = oc();
  const S = O.BRep_Tool.Surface(O.TopoDS.Face(face.wrapped));
  const reversed = face.wrapped.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED;
  const ca = new O.BRepAdaptor_Curve(O.TopoDS.Edge(edge.wrapped));
  const c2 = new O.BRepAdaptor_Curve2d(O.TopoDS.Edge(edge.wrapped), O.TopoDS.Face(face.wrapped));
  const t0 = ca.FirstParameter(), t1 = ca.LastParameter();
  const out = [];
  try {
    for (let i = 0; i <= n; i++) {
      const t = t0 + ((t1 - t0) * i) / n;
      const r1 = ca.EvalD1(t);
      const p = XYZ(r1.Point), tan = V.norm(XYZ(r1.D1));
      const uv = c2.Value(c2.FirstParameter() + ((c2.LastParameter() - c2.FirstParameter()) * i) / n);
      const d = S.EvalD1(uv.X(), uv.Y());
      let nf = V.norm(V.cross(XYZ(d.D1U), XYZ(d.D1V)));
      if (reversed) nf = V.mul(nf, -1);
      let out1 = V.norm(V.cross(nf, tan));
      // out of the face: a step that way leaves it (the face's own point a little in lies the other way)
      const inPt = V.add(p, V.mul(out1, -1e-3));
      if (distTo(face, inPt) > distTo(face, V.add(p, V.mul(out1, 1e-3)))) out1 = V.mul(out1, -1);
      out.push({ p, t: tan, nf, out: out1 });
      uv.delete?.();
    }
  } finally { ca.delete(); c2.delete(); }
  return out;
}
function distTo(shape, p) {
  try { return R.measureDistanceBetween(R.makeVertex(p), shape); } catch (e) { if (isFatal(e)) throw e; return 1e9; }
}
/** The faces of a body an edge bounds. */
function facesOfEdge(shape, edge) { return shape.faces.filter((fc) => fc.edges.some((e) => e.wrapped.IsSame(edge.wrapped))); }

/** An edge curve through points (a straight line when they lie on one). */
function curveThrough(pts) {
  const a = pts[0], b = pts[pts.length - 1];
  const d = V.sub(b, a), L = V.len(d);
  if (L > 1e-9 && pts.every((p) => V.len(V.cross(V.sub(p, a), d)) / L < 1e-7)) return R.makeLine(a, b);
  return R.makeBSplineApproximation(pts, { tolerance: 1e-6, degMin: 2, degMax: 3 });
}
/** The strip between an edge and a curve through `far` (its points at the same places along it). */
function stripOf(edge, far) {
  const O = oc();
  const ts = new O.BRepOffsetAPI_ThruSections(false, true, 1e-6);
  try {
    ts.AddWire(O.TopoDS.Wire(R.assembleWire([edge.clone()]).wrapped));
    ts.AddWire(O.TopoDS.Wire(R.assembleWire([curveThrough(far)]).wrapped));
    ts.Build(range());
    if (!ts.IsDone()) throw new Error('nothing');
    return R.cast(ts.Shape());
  } finally { ts.delete(); }
}
const turnAbout = (v, axis, ang) => {
  // Rodrigues: v turned ang radians about the unit axis
  const c = Math.cos(ang), s = Math.sin(ang);
  return V.add(V.add(V.mul(v, c), V.mul(V.cross(axis, v), s)), V.mul(axis, V.dot(axis, v) * (1 - c)));
};
const SAMPLES = 24;

/**
 * Ruled: a strip off each picked edge, Distance long, Normal to its face, Tangent to it (carried on past the edge) or
 * along a Direction, turned Angle about the edge (Flip: the other way). An edge of a solid uses the first of its two faces
 * (Alternate Face: the other).
 */
export function ruled(ctx) {
  const f = ctx.f;
  if (!(f.d > 0)) throw new Error('Distance must be greater than zero');
  const refs = f.edges || [];
  if (!refs.length) throw new Error('Select edges');
  const fixed = f.type2 === 'direction' ? directionOf(ctx, f.dirRef) : null;
  if (f.type2 === 'direction' && !fixed) throw new Error('Select the Direction (a plane, a flat face, an axis or a straight edge)');
  const strips = [];
  for (const ref of refs) {
    const r = ctx.ref.edge(ref);
    const rec = ctx.state.body(r.bodyId);
    const faces = facesOfEdge(rec.shape, r.edge);
    if (!faces.length) throw new Error('A picked edge belongs to no face');
    const face = faces.length > 1 && f.alternate ? faces[1] : faces[0];
    const fr = edgeFrames(face, r.edge, SAMPLES);
    const ang = (f.angle || 0) * DEG;
    const far = fr.map((q) => {
      let dir;
      if (f.type2 === 'normal') dir = turnAbout(q.nf, q.t, ang);
      else if (f.type2 === 'direction') dir = V.norm(fixed);
      else dir = turnAbout(q.out, q.t, ang);
      // Flip: the strip on the other side of the edge (into the face's side, against its normal, against the direction)
      if (f.flip) dir = V.mul(dir, -1);
      return V.add(q.p, V.mul(dir, f.d));
    });
    try { strips.push(stripOf(r.edge, far)); } catch (e) { if (isFatal(e)) throw e; throw new Error('A strip cannot be made off one of the edges (try a smaller Distance or Angle)'); }
  }
  putSurfaces(ctx, f.id, R.compoundShapes(strips), { op: f.op });
}

// ------------------------------------------------------------------ Thicken (a surface into a solid)
/** A shell offset d along its normals (faces meeting at sharp edges carried on to meet), else each face alone. */
function offsetShell(shell, d) {
  const O = oc();
  if (Math.abs(d) < 1e-12) return shell;
  for (const how of ['join', 'simple']) {
    const mk = new O.BRepOffsetAPI_MakeOffsetShape();
    try {
      if (how === 'join') mk.PerformByJoin(shell.wrapped, d, 1e-6, O.BRepOffset_Mode.BRepOffset_Skin, false, false, O.GeomAbs_JoinType.GeomAbs_Intersection, false, range());
      else mk.PerformBySimple(shell.wrapped, d);
      if (mk.IsDone()) { const s = R.cast(mk.Shape()); if (s.faces.length) return s; }
    } catch (e) { if (isFatal(e)) throw e; } finally { mk.delete(); }
  }
  return null;
}

/**
 * A surface grown into a solid between offsets a and b along its normals (a < b; 0 = the surface itself): the two
 * offset shells, and a wall from each open edge of one to the matching open edge of the other, sewn shut. Its faces stay
 * the surface's own kinds (a cylinder stays a cylinder, its edges lines and circles), so the solid converts to sheet
 * metal and lays flat. Null when it does not close (the caller then thickens face by face).
 */
export function thickShell(shell, a, b) {
  const A = offsetShell(shell, a), B = offsetShell(shell, b);
  if (!A || !B) return null;
  const fa = freeEdges(A), fb = freeEdges(B);
  if (fa.length !== fb.length) return null;
  const gap = Math.abs(b - a);
  const walls = [];
  const used = new Set();
  for (const e of fa) {
    const m = pt(e.pointAt(0.5));
    let best = -1, bd = Infinity;
    fb.forEach((g, k) => { if (used.has(k)) return; const d = distTo(g, m); if (d < bd) { bd = d; best = k; } });
    if (best < 0 || bd > gap * 1.5 + 1e-6) return null;
    used.add(best);
    const O = oc();
    const ts = new O.BRepOffsetAPI_ThruSections(false, true, 1e-6);
    try {
      ts.AddWire(O.TopoDS.Wire(R.assembleWire([e.clone()]).wrapped));
      ts.AddWire(O.TopoDS.Wire(R.assembleWire([fb[best].clone()]).wrapped));
      ts.Build(range());
      if (!ts.IsDone()) return null;
      walls.push(...rawFaces(R.cast(ts.Shape())));
    } catch (err) { if (isFatal(err)) throw err; return null; } finally { ts.delete(); }
  }
  const sewn = sewPieces([...rawFaces(A), ...rawFaces(B), ...walls], Math.max(1e-6, gap * 1e-4));
  if (sewn.length !== 1 || sewn[0].free) return null;
  let solid = solidFromShell(sewn[0].shape);
  if (!solid) return null;
  try { const u = solid.simplify ? solid.simplify() : solid; if (u && volumeOf(u) > 1e-12) solid = u; } catch (e) { if (isFatal(e)) throw e; }
  return isValidShape(solid) ? solid : null;
}

// ------------------------------------------------------------------ CREATE: Offset
export function offsetSurf(ctx) {
  const f = ctx.f;
  if (!Number.isFinite(f.d) || Math.abs(f.d) < 1e-9) throw new Error('Offset Distance must not be zero');
  const by = new Map();
  for (const ref of f.faces || []) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, []);
    by.get(r.bodyId).push(r.face);
  }
  if (!by.size) throw new Error('Select faces to offset');
  const d = f.flip ? -f.d : f.d;
  const O = oc();
  const out = [];
  for (const faces of by.values()) {
    for (const piece of sewPieces(faces.map((x) => x.wrapped))) {
      // faces meeting at a sharp edge are carried on to meet again (the join by intersection); else each face alone
      let made = null;
      for (const how of ['join', 'simple']) {
        const mk = new O.BRepOffsetAPI_MakeOffsetShape();
        try {
          if (how === 'join') mk.PerformByJoin(piece.shape.wrapped, d, 1e-6, O.BRepOffset_Mode.BRepOffset_Skin, false, false, O.GeomAbs_JoinType.GeomAbs_Intersection, false, range());
          else mk.PerformBySimple(piece.shape.wrapped, d);
          if (mk.IsDone()) { const s = R.cast(mk.Shape()); if (s.faces.length) made = s; }
        } catch (e) { if (isFatal(e)) throw e; } finally { mk.delete(); }
        if (made) break;
      }
      if (!made) throw new Error('The faces cannot be offset this far (a round face would turn inside out: try a smaller distance)');
      out.push(made);
    }
  }
  putSurfaces(ctx, f.id, R.compoundShapes(out), { op: f.op });
}

// ------------------------------------------------------------------ CREATE: Boundary Fill
function modelBox(ctx) {
  let bb = null;
  for (const rec of ctx.prev.bodies.values()) { try { bb = bboxUnion(bb, bboxOf(rec.shape)); } catch (e) { if (isFatal(e)) throw e; } }
  return bb;
}
function bigPlane(fr, size) {
  const O = oc();
  const pln = new O.gp_Pln(gpP(fr.o), gpD(fr.n));
  const mk = new O.BRepBuilderAPI_MakeFace(pln, -size, size, -size, size);
  const face = R.cast(mk.Face()); mk.delete(); pln.delete();
  return face;
}
function splitShape(objects, tools) {
  const O = oc();
  const L = (arr) => { const l = new O.NCollection_List_TopoDS_Shape(); for (const s of arr) l.Append(s); return l; };
  const sp = new O.BRepAlgoAPI_Splitter();
  try {
    sp.SetArguments(L(objects));
    sp.SetTools(L(tools));
    sp.Build(range());
    if (!sp.IsDone() || sp.HasErrors()) throw new Error('The tools could not be worked out against each other');
    return R.cast(sp.Shape());
  } finally { sp.delete(); }
}

/**
 * The closed cells the tools make: a box round them split by every tool; the pieces that do not reach the box's walls
 * are the cells, in order of their middles (x, then y, then z). [{ shape, c, v }]
 */
export function cellsOf(ctx, tools) {
  const shapes = [];
  let bb = null;
  for (const t of tools || []) {
    if (t.kind === 'body') {
      const rec = ctx.state.body(t.body);
      if (!rec) continue;
      shapes.push(rec.shape);
      bb = bboxUnion(bb, bboxOf(rec.shape));
    }
  }
  const planes = (tools || []).filter((t) => t.kind !== 'body');
  if (!shapes.length && !planes.length) throw new Error('Select tools: surfaces, bodies or planes that close off a space');
  if (!bb) bb = modelBox(ctx) || { min: [-10, -10, -10], max: [10, 10, 10] };
  const size = bboxDiag(bb) + 10;
  const raw = [...shapes.map((s) => s.wrapped), ...planes.map((p) => bigPlane(ctx.ref.plane(p.plane || p), size * 2).wrapped)];
  const lo = bb.min.map((x) => x - size / 2), hi = bb.max.map((x) => x + size / 2);
  const box = R.makeBox(lo, hi);
  const res = splitShape([box.wrapped], raw);
  const cells = [];
  for (const s of explodeSolids(res)) {
    const b = bboxOf(s);
    const reaches = [0, 1, 2].some((k) => b.min[k] <= lo[k] + 1e-6 || b.max[k] >= hi[k] - 1e-6);
    if (reaches) continue;
    const p = R.measureShapeVolumeProperties(s);
    const c = [p.centerOfMass[0], p.centerOfMass[1], p.centerOfMass[2]], v = p.volume;
    p.delete?.();
    cells.push({ shape: s, c, v, inside: insideOf(s, c, b) });
  }
  cells.sort((a, b) => a.c[0] - b.c[0] || a.c[1] - b.c[1] || a.c[2] - b.c[2]);
  return cells;
}
/** A point inside a cell (its middle when that is inside, else a point found along the box's long axis). */
function insideOf(s, c, b) {
  if (pointInside(s, c)) return c;
  for (let k = 1; k < 20; k++) {
    for (const ax of [0, 1, 2]) {
      const q = c.slice(); q[ax] = b.min[ax] + ((b.max[ax] - b.min[ax]) * k) / 20;
      if (pointInside(s, q)) return q;
    }
  }
  return c;
}

export function boundaryFill(ctx) {
  const f = ctx.f;
  const cells = cellsOf(ctx, f.tools);
  if (!cells.length) throw new Error('The tools close off no space: they must meet all round (extend a surface or add a plane)');
  let pick;
  if (f.all) pick = cells;
  else {
    pick = [];
    for (const p of f.cells || []) {
      const c = cells.find((x) => pointInside(x.shape, p)) || null;
      if (c && !pick.includes(c)) pick.push(c);
    }
    if ((f.cells || []).length && !pick.length) throw new Error('The picked cells are gone (the tools changed): pick the cells again');
  }
  if (!pick.length) throw new Error('Pick the cells to fill');
  let tool = pick[0].shape;
  for (const c of pick.slice(1)) tool = tool.fuse(c.shape);
  try { tool = tool.simplify ? tool.simplify() : tool; } catch (e) { if (isFatal(e)) throw e; }
  const clean = cleanedCopy(tool);
  if (clean) tool = clean;
  nameAll(tool, `${f.id}.fill`);
  if (f.removeTools) {
    for (const t of f.tools || []) if (t.kind === 'body' && isSurface(ctx.state.body(t.body))) { ctx.state.removeBody(t.body); ctx.result.removed.push(t.body); }
  }
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id);
}

// ------------------------------------------------------------------ MODIFY: Trim
/** A trimming tool as raw shapes: a body (a surface or a solid), a face (its own surface carried on), a plane, curves. */
function trimTools(ctx, tool) {
  const bb = modelBox(ctx);
  const size = (bb ? bboxDiag(bb) : 100) * 2 + 10;
  if (!tool) throw new Error('Select the trimming tool');
  if (tool.kind === 'body') {
    const rec = ctx.state.body(tool.body);
    if (!rec) throw new Error('The trimming tool body is gone');
    return [rec.shape.wrapped];
  }
  if (tool.kind === 'face') return [ctx.ref.face(tool.ref || tool).face.wrapped];
  if (tool.kind === 'plane') return [bigPlane(ctx.ref.plane(tool.plane), size).wrapped];
  if (tool.kind === 'curves') {
    const O = oc();
    const out = [];
    for (const ch of tool.chains || []) {
      const n = V.norm(ch.n);
      for (const s of ch.segs) for (const e of segEdges(s)) {
        const back = e.clone().translate(...V.mul(n, -size));
        const v = gpV(V.mul(n, 2 * size));
        const mk = new O.BRepPrimAPI_MakePrism(back.wrapped, v, false, true);
        out.push(mk.Shape()); mk.delete(); v.delete();
      }
    }
    if (!out.length) throw new Error('The sketch curves give nothing to trim with');
    return out;
  }
  throw new Error('Unknown trimming tool');
}

/**
 * The pieces a body's faces fall in once split by the tools: faces joined across the edges they share, except an edge
 * that lies on a tool (the cut). Each piece sewn into one shell.
 */
function splitPieces(shape, tools) {
  const res = splitShape([shape.wrapped], tools);
  const faces = res.faces;
  const toolShapes = tools.map((t) => R.cast(t));
  const onTool = (e) => { const m = pt(e.pointAt(0.5)); return toolShapes.some((t) => distTo(t, m) < 1e-6); };
  const edgeOwners = [];
  faces.forEach((fc, i) => {
    for (const e of fc.edges) {
      const hit = edgeOwners.find((x) => x.e.wrapped.IsSame(e.wrapped));
      if (hit) hit.f.push(i); else edgeOwners.push({ e, f: [i] });
    }
  });
  const group = faces.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  for (const { e, f } of edgeOwners) {
    if (f.length < 2 || onTool(e)) continue;
    for (const j of f.slice(1)) group[find(j)] = find(f[0]);
  }
  const by = new Map();
  faces.forEach((fc, i) => { const g = find(i); if (!by.has(g)) by.set(g, []); by.get(g).push(fc.wrapped); });
  return [...by.values()].map((fs) => (fs.length === 1 ? R.cast(fs[0]) : sewPieces(fs)[0].shape));
}

export function trim(ctx) {
  const f = ctx.f;
  // the surfaces picked pieces of (none yet: every surface, so the preview shows where the tool cuts them)
  const toolBody = f.tool?.kind === 'body' ? f.tool.body : f.tool?.kind === 'face' ? ctx.ref.face(f.tool.ref || f.tool).bodyId : null;
  const ids = (f.bodies?.length ? f.bodies : [...ctx.state.bodies.keys()]).filter((b) => b !== toolBody && isSurface(ctx.state.body(b)));
  if (!ids.length) throw new Error('There is no surface to trim (make one in SURFACE > CREATE)');
  const tools = trimTools(ctx, f.tool);
  const marks = f.remove || [];
  let cut = 0;
  for (const id of ids) {
    const rec = ctx.state.body(id);
    const pieces = splitPieces(rec.shape, tools);
    if (pieces.length < 2) { ctx.warnings.push(`${rec.nameHint || id}: the tool does not cut it in two`); continue; }
    if (!marks.length) { cut++; continue; }   // nothing picked to remove: the preview shows the pieces
    // each click: the piece nearest it (a click lands on the drawn mesh, a little off a curved surface)
    const reach = Math.max(0.05, bboxDiag(bboxOf(rec.shape)) * 0.01);
    const gone = [];
    for (const q of marks) {
      let best = null, bd = Infinity;
      for (const p of pieces) { const d = distTo(p, q); if (d < bd) { bd = d; best = p; } }
      if (best && bd < reach && !gone.includes(best)) gone.push(best);
    }
    if (!gone.length) continue;
    const keep = pieces.filter((p) => !gone.includes(p));
    if (!keep.length) throw new Error(`${rec.nameHint || id}: every piece is picked to go: pick only the pieces to remove`);
    cut++;
    const sewn = sewPieces(facesOf(keep));
    ctx.state.removeBody(id);
    sewn.forEach((p, k) => {
      const bid = k === 0 ? id : `${id}~${String(f.id).slice(-4)}${k}`;
      ctx.state.setBody(bid, { ...rec, shape: p.shape });
      (k === 0 ? ctx.result.modified : ctx.result.created).push(bid);
    });
  }
  if (!cut) throw new Error(marks.length ? 'Pick a piece to remove: click the surface on the side to take off' : 'The tool does not cut the surfaces');
  if (!marks.length) {
    // the dialog's preview: the surfaces shown in their pieces until a piece is picked
    for (const id of ids) {
      const rec = ctx.state.body(id);
      const pieces = splitPieces(rec.shape, tools);
      if (pieces.length < 2) continue;
      ctx.state.setBody(id, { ...rec, shape: R.compoundShapes(pieces) });
      ctx.result.modified.push(id);
    }
    ctx.warnings.push('Pick the pieces to remove');
  }
}

// ------------------------------------------------------------------ MODIFY: Untrim
const INF = 1e50;
/** A face rebuilt on its own surface: all its loops gone ('all'), its outer loop gone ('outer'), its holes gone ('inner'). */
function untrimFace(face, loop, extend) {
  const O = oc();
  const F = O.TopoDS.Face(face.wrapped);
  const S = O.BRep_Tool.Surface(F);
  const b = O.BRepTools.UVBounds(F, 0, 0, 0, 0);
  const nat = S.Bounds(0, 0, 0, 0);
  // the surface's own bounds; an endless one (a plane, a cylinder's length) carried Extend past the face's
  const grow = (lo, hi, nlo, nhi, res) => [nlo < -INF / 2 ? lo - extend * res : nlo, nhi > INF / 2 ? hi + extend * res : nhi];
  const resU = 1 / Math.max(1e-9, V.len(XYZ(S.EvalD1((b.UMin + b.UMax) / 2, (b.VMin + b.VMax) / 2).D1U)));
  const resV = 1 / Math.max(1e-9, V.len(XYZ(S.EvalD1((b.UMin + b.UMax) / 2, (b.VMin + b.VMax) / 2).D1V)));
  const [u0, u1] = grow(b.UMin, b.UMax, nat.U1, nat.U2, resU);
  const [v0, v1] = grow(b.VMin, b.VMax, nat.V1, nat.V2, resV);
  const outer = outerOf(face);
  const holes = holesOf(face);
  let mk;
  if (loop === 'inner') {
    mk = new O.BRepBuilderAPI_MakeFace(S, O.TopoDS.Wire(outer.wrapped), true);
  } else {
    mk = new O.BRepBuilderAPI_MakeFace(S, u0, u1, v0, v1, 1e-7);
    if (loop === 'outer') for (const h of holes) mk.Add(O.TopoDS.Wire(h.wrapped));
  }
  if (!mk.IsDone()) { mk.delete(); throw new Error('The face cannot be untrimmed'); }
  let out = R.cast(mk.Face());
  mk.delete();
  if (face.wrapped.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED) out = R.cast(out.wrapped.Reversed());
  // a fix of the new face's wires (a hole added to a new face keeps its own orientation)
  try { const fx = new O.ShapeFix_Face(O.TopoDS.Face(out.wrapped)); fx.Perform(); out = R.cast(fx.Face()); fx.delete(); } catch (e) { if (isFatal(e)) throw e; }
  return out;
}

/** A body's faces with some replaced by new ones, sewn again (one piece kept in the body, any more as new bodies). */
function rebuildBody(ctx, id, swap, extra = []) {
  const rec = ctx.state.body(id);
  const faces = rec.shape.faces.map((fc, i) => (swap.has(i) ? swap.get(i) : fc)).filter(Boolean).map((x) => x.wrapped);
  const pieces = sewPieces([...faces, ...extra]);
  if (!pieces.length) { ctx.state.removeBody(id); ctx.result.removed.push(id); return; }
  pieces.forEach((p, k) => {
    const bid = k === 0 ? id : `${id}~${String(ctx.f.id).slice(-4)}${k}`;
    ctx.state.setBody(bid, { ...rec, shape: p.shape, kind: SURFACE });
    (k === 0 ? ctx.result.modified : ctx.result.created).push(bid);
  });
}

function facesByBody(ctx, refs, what) {
  const by = new Map();
  for (const ref of refs || []) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, new Map());
    by.get(r.bodyId).set(r.index, r.face);
  }
  if (!by.size) {
    if (ctx.lost.length) throw Object.assign(new Error('The faces are gone'), { lostAll: ctx.lost.map((x) => ({ ...x })) });
    throw new Error(`Select ${what}`);
  }
  return by;
}

export function untrim(ctx) {
  const f = ctx.f;
  const by = facesByBody(ctx, f.faces, 'faces of surfaces to untrim');
  const loop = ['all', 'outer', 'inner'].includes(f.loop) ? f.loop : 'all';
  const extend = Number.isFinite(f.extend) && f.extend > 0 ? f.extend : 1;
  for (const [id, faces] of by) {
    if (!isSurface(ctx.state.body(id))) throw new Error('Untrim works on surface bodies (Unstitch a solid first)');
    const swap = new Map();
    for (const [i, face] of faces) {
      if (loop === 'inner' && !holesOf(face).length) { ctx.warnings.push('A picked face has no holes to take out'); continue; }
      swap.set(i, untrimFace(face, loop, extend));
    }
    if (swap.size) rebuildBody(ctx, id, swap);
  }
}

// ------------------------------------------------------------------ MODIFY: Extend
/** A face extended past one of its edges along its own surface (an untrimmed face whose edge runs along u or v). */
function naturalExtend(face, edge, d) {
  const O = oc();
  const F = O.TopoDS.Face(face.wrapped);
  const S = O.BRep_Tool.Surface(F);
  const b = O.BRepTools.UVBounds(F, 0, 0, 0, 0);
  const e = O.BRepTools.UVBounds(F, O.TopoDS.Edge(edge.wrapped), 0, 0, 0, 0);
  // the face must be its surface's whole rectangle (no trim) for its edge to carry on along u or v
  if (holesOf(face).length || face.edges.length > 4) return null;
  const tol = 1e-7;
  const mid = S.EvalD1((b.UMin + b.UMax) / 2, (b.VMin + b.VMax) / 2);
  const du = d / Math.max(1e-9, V.len(XYZ(mid.D1U))), dv = d / Math.max(1e-9, V.len(XYZ(mid.D1V)));
  let { UMin: u0, UMax: u1, VMin: v0, VMax: v1 } = b;
  if (Math.abs(e.UMin - e.UMax) < tol && Math.abs(e.UMin - b.UMin) < tol) u0 -= du;
  else if (Math.abs(e.UMin - e.UMax) < tol && Math.abs(e.UMax - b.UMax) < tol) u1 += du;
  else if (Math.abs(e.VMin - e.VMax) < tol && Math.abs(e.VMin - b.VMin) < tol) v0 -= dv;
  else if (Math.abs(e.VMin - e.VMax) < tol && Math.abs(e.VMax - b.VMax) < tol) v1 += dv;
  else return null;
  const nat = S.Bounds(0, 0, 0, 0);
  if (S.IsUPeriodic() && u1 - u0 > S.UPeriod()) return null;
  if (!S.IsUPeriodic() && (u0 < nat.U1 - tol || u1 > nat.U2 + tol)) return null;
  if (!S.IsVPeriodic() && (v0 < nat.V1 - tol || v1 > nat.V2 + tol)) return null;
  const mk = new O.BRepBuilderAPI_MakeFace(S, u0, u1, v0, v1, 1e-7);
  if (!mk.IsDone()) { mk.delete(); return null; }
  let out = R.cast(mk.Face());
  mk.delete();
  if (face.wrapped.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED) out = R.cast(out.wrapped.Reversed());
  return out;
}

export function extend(ctx) {
  const f = ctx.f;
  if (!(f.d > 0)) throw new Error('Extend Distance must be greater than zero');
  const by = new Map();
  for (const ref of f.edges || []) {
    const r = ctx.ref.tryEdge ? ctx.ref.tryEdge(ref) : ctx.ref.edge(ref);
    if (!r) continue;
    if (!isSurface(ctx.state.body(r.bodyId))) throw new Error('Extend carries on the open edges of surface bodies');
    if (!by.has(r.bodyId)) by.set(r.bodyId, []);
    by.get(r.bodyId).push(r.edge);
  }
  if (!by.size) throw new Error('Select open edges of a surface');
  const type = ['natural', 'tangent', 'perpendicular'].includes(f.extType) ? f.extType : 'natural';
  for (const [id, edges] of by) {
    const rec = ctx.state.body(id);
    const free = freeEdges(rec.shape);
    const swap = new Map(), extra = [];
    for (const edge of edges) {
      if (!free.some((x) => x.wrapped.IsSame(edge.wrapped))) throw new Error('Extend carries on open edges only (an edge where two faces meet is not one)');
      const faces = facesOfEdge(rec.shape, edge);
      const face = faces[0];
      const i = rec.shape.faces.findIndex((x) => x.wrapped.IsSame(face.wrapped));
      if (type === 'natural' && face.geomType !== 'PLANE') {
        const cur = swap.get(i) || face;
        const nat = naturalExtend(cur, swap.has(i) ? matchEdge(cur, edge) : edge, f.d);
        if (nat) { swap.set(i, nat); continue; }
        ctx.warnings.push('An edge could not carry on along its own surface (a trimmed face): it was extended tangent');
      }
      const fr = edgeFrames(face, edge, SAMPLES);
      const far = fr.map((q) => V.add(q.p, V.mul(type === 'perpendicular' ? q.nf : q.out, f.d)));
      extra.push(stripOf(edge, far).faces[0].wrapped);
    }
    rebuildBody(ctx, id, swap, extra);
  }
}
/** The edge of a rebuilt face that lies where an old edge did (its middle on it). */
function matchEdge(face, old) {
  const m = pt(old.pointAt(0.5));
  let best = null, bd = 1e9;
  for (const e of face.edges) { const d = distTo(e, m); if (d < bd) { bd = d; best = e; } }
  return best;
}

// ------------------------------------------------------------------ MODIFY: Stitch / Unstitch / Reverse Normal
/** Faces of bodies `ids` (and extra faces) sewn: the first body keeps the result; a closed one becomes a solid. */
function stitchInto(ctx, ids, extra, tol, solid) {
  const faces = [...ids.flatMap((id) => rawFaces(ctx.state.body(id).shape)), ...extra];
  const pieces = sewPieces(faces, tol);
  if (!pieces.length) throw new Error('Nothing to stitch');
  const first = ctx.state.body(ids[0]);
  for (const id of ids) { ctx.state.removeBody(id); if (id !== ids[0]) ctx.result.removed.push(id); }
  let made = 0;
  pieces.forEach((p, k) => {
    const bid = k === 0 ? ids[0] : `${ids[0]}~${String(ctx.f.id).slice(-4)}${k}`;
    let shape = p.shape, kind = SURFACE;
    if (solid && p.free === 0 && shape.constructor?.name === 'Shell') {
      const s = solidFromShell(shape);
      if (s) { shape = s; kind = 'solid'; made++; }
    }
    ctx.state.setBody(bid, { ...first, shape, kind });
    (k === 0 ? ctx.result.modified : ctx.result.created).push(bid);
  });
  if (solid && !made) {
    const free = pieces.reduce((a, p) => a + p.free, 0);
    if (free) ctx.warnings.push(`The stitched surface is still open (${free} open edge${free === 1 ? '' : 's'}): it stays a surface`);
  }
  if (pieces.length > 1) ctx.warnings.push(`The surfaces did not all meet within the tolerance: ${pieces.length} pieces`);
}

export function stitch(ctx) {
  const f = ctx.f;
  const ids = [...new Set(f.bodies || [])].filter((b) => isSurface(ctx.state.body(b)));
  if (!ids.length) throw new Error('Select the surfaces to stitch');
  const tol = Number.isFinite(f.tol) && f.tol > 0 ? f.tol : 0.001;
  stitchInto(ctx, ids, [], tol, f.solid !== false);
}

export function unstitch(ctx) {
  const f = ctx.f;
  const each = f.each !== false;
  let any = 0;
  for (const id of f.bodies || []) {
    const rec = ctx.state.body(id);
    if (!rec) continue;
    any++;
    const faces = rec.shape.faces;
    if (!each) { setShape(ctx, id, sewPieces(rawFaces(rec.shape))[0]?.shape || rec.shape, SURFACE); continue; }
    ctx.state.removeBody(id);
    faces.forEach((fc, k) => {
      const bid = k === 0 ? id : `${id}~u${k}`;
      // (0.118.1 B9) the pieces of a body named by its name hint (an inserted file, a converted mesh) are told apart
      // as a split's parts are: "io", "io (2)" ... (App.js), not all called "io"
      ctx.state.setBody(bid, { ...rec, shape: R.cast(fc.wrapped), kind: SURFACE, meta: rec.nameHint ? { pieceOf: rec.nameHint } : {} });
      (k === 0 ? ctx.result.modified : ctx.result.created).push(bid);
    });
  }
  // faces picked off a body: each a surface of its own, the rest of the body a surface
  if ((f.faces || []).length) {
    const by = facesByBody(ctx, f.faces, 'faces');
    for (const [id, picked] of by) {
      const rec = ctx.state.body(id);
      any++;
      const rest = rec.shape.faces.filter((_, i) => !picked.has(i));
      [...picked.values()].forEach((fc, k) => {
        const bid = `${id}~u${ctx.f.id.slice(-4)}${k}`;
        ctx.state.setBody(bid, { ...rec, shape: R.cast(fc.wrapped), kind: SURFACE, meta: {}, nameHint: null });
        ctx.result.created.push(bid);
      });
      if (rest.length) {
        const keep = sewPieces(rest.map((x) => x.wrapped));
        keep.forEach((p, k) => {
          const bid = k === 0 ? id : `${id}~r${ctx.f.id.slice(-4)}${k}`;
          ctx.state.setBody(bid, { ...rec, shape: p.shape, kind: SURFACE });
          (k === 0 ? ctx.result.modified : ctx.result.created).push(bid);
        });
      }
      else { ctx.state.removeBody(id); ctx.result.removed.push(id); }
    }
  }
  if (!any) throw new Error('Select bodies (or faces) to unstitch');
}

export function reverseNormal(ctx) {
  const f = ctx.f;
  const ids = (f.bodies || []).filter((b) => isSurface(ctx.state.body(b)));
  if (!ids.length) throw new Error('Select surface bodies to reverse');
  for (const id of ids) setShape(ctx, id, R.cast(ctx.state.body(id).shape.wrapped.Reversed()));
}

// ------------------------------------------------------------------ MODIFY: Delete Face
export function deleteFace(ctx) {
  const f = ctx.f;
  const by = facesByBody(ctx, f.faces, 'faces to delete');
  const O = oc();
  for (const [id, picked] of by) {
    const rec = ctx.state.body(id);
    const rest = rec.shape.faces.filter((_, i) => !picked.has(i));
    if (!rest.length) { ctx.state.removeBody(id); ctx.result.removed.push(id); continue; }
    if (!f.heal) { rebuildBody(ctx, id, new Map([...picked.keys()].map((i) => [i, null]))); continue; }
    // 0.116.0 m116: a solid whose deleted faces are bordered by flat faces only (a fillet or chamfer on a block, a boss's
    // round between flats) heals as it was before them: the flat faces round them carried on until they meet (the sharp
    // edge of the box back: a 4 in cube's filleted edge healed is the 64 in3 cube with 6 faces, not a bulging patch)
    if (rec.kind !== SURFACE) {
      const healed = healByNeighbours(rec.shape, picked);
      if (healed) { setShape(ctx, id, healed); continue; }
    }
    // Heal: each opening the faces leave is filled by a patch kept tangent to the faces round it, the body closed again
    const open = sewPieces(rest.map((x) => x.wrapped));
    if (open.length !== 1) throw new Error('Heal cannot close the body: the faces left fall apart (delete without Heal)');
    const shell = open[0].shape;
    const loops = groupEdges(freeEdges(shell));
    const patches = [];
    for (const loop of loops) {
      // an opening that lies in one plane is closed flat (its neighbours carried on to it); any other by a patch
      const flat = planeNormal(loop.flatMap((e) => [0, 0.25, 0.5, 0.75, 1].map((t) => pt(e.pointAt(t)))));
      if (flat) {
        try {
          const w = R.assembleWire(loop.map((e) => R.cast(O.TopoDS.Edge(e.wrapped))));
          const mk = new O.BRepBuilderAPI_MakeFace(O.TopoDS.Wire(w.wrapped), true);
          if (mk.IsDone()) { patches.push(mk.Face()); mk.delete(); continue; }
          mk.delete();
        } catch (e) { if (isFatal(e)) throw e; }
      }
      const fill = new O.BRepOffsetAPI_MakeFilling(3, 15, 2, false, 1e-5, 1e-4, 0.01, 0.1, 8, 9);
      try {
        for (const e of loop) {
          const sup = facesOfEdge(shell, e)[0];
          if (sup) fill.Add(O.TopoDS.Edge(e.wrapped), O.TopoDS.Face(sup.wrapped), O.GeomAbs_Shape.GeomAbs_G1, true);
          else fill.Add(O.TopoDS.Edge(e.wrapped), O.GeomAbs_Shape.GeomAbs_C0, true);
        }
        fill.Build(range());
        if (!fill.IsDone()) throw new Error('nothing');
        patches.push(fill.Shape());
      } catch (e) {
        if (isFatal(e)) throw e;
        throw new Error('Heal cannot fill the opening the faces leave (delete without Heal, or Patch it)');
      } finally { fill.delete(); }
    }
    const sewn = sewPieces([...rest.map((x) => x.wrapped), ...patches], 1e-4);
    const solid = sewn.length === 1 && sewn[0].free === 0 && rec.kind !== SURFACE ? solidFromShell(sewn[0].shape) : null;
    if (rec.kind !== SURFACE && !solid) throw new Error('Heal could not close the body again (delete without Heal, or Patch the opening)');
    setShape(ctx, id, solid || sewn[0].shape, solid ? null : SURFACE);
  }
}
/**
 * The deleted faces' place filled the way the flat faces round them meet: the corner region R (the deleted faces' box,
 * a little larger, on the deleted faces' side of each neighbouring plane) added to the solid where the solid mostly
 * fills it (a convex round or chamfer: the corner put back) or taken off where it mostly does not (a concave round: the
 * inside corner made sharp). Null when a neighbour is not flat or the result is not one valid solid (the patch heals it).
 */
export function healByNeighbours(shape, picked) {
  const faces = shape.faces;
  const del = [...picked.keys()].map((i) => faces[i]).filter(Boolean);
  if (!del.length) return null;
  const nb = [];
  for (const d of del) for (const e of d.edges) for (const g of facesOfEdge(shape, e)) {
    if (del.some((x) => x.wrapped.IsSame(g.wrapped)) || nb.some((x) => x.wrapped.IsSame(g.wrapped))) continue;
    nb.push(g);
  }
  if (!nb.length || nb.some((g) => g.geomType !== 'PLANE')) return null;
  const centreOf = (fc) => { const p = R.measureShapeSurfaceProperties(fc); const c = [p.centerOfMass[0], p.centerOfMass[1], p.centerOfMass[2]]; p.delete?.(); return c; };
  // a point of the deleted faces (their middle when they are one face: on it)
  const cs = del.map(centreOf), c = [0, 1, 2].map((k) => cs.reduce((a, q) => a + q[k], 0) / cs.length);
  let bb = null;
  for (const d of del) bb = bboxUnion(bb, bboxOf(d));
  const grow = 0.1 * bboxDiag(bb) + 1e-4;
  const lo = bb.min.map((x) => x - grow), hi = bb.max.map((x) => x + grow);
  const L = 10 * (bboxDiag(bb) + 1);
  let region = R.makeBox(lo, hi);
  try {
    for (const g of nb) {
      const n = pt(g.normalAt()), p = centreOf(g);
      const side = V.dot(V.sub(c, p), n);
      if (Math.abs(side) < 1e-9) return null; // the deleted face lies in a neighbour's plane: nothing to carry on
      // the half-space on the other side of the plane from the deleted faces is taken out of the region
      const d = V.norm(V.mul(n, side > 0 ? -1 : 1));
      const ax = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = V.norm(V.cross(d, ax)), w = V.cross(d, u);
      const m = [u[0], u[1], u[2], 0, w[0], w[1], w[2], 0, d[0], d[1], d[2], 0, p[0], p[1], p[2], 1];
      const half = transformShape(R.makeBox([-L, -L, 0], [L, L, L]), m);
      region = region.cut(half);
    }
    const vR = volumeOf(region);
    if (!(vR > 1e-12)) return null;
    const vIn = volumeOf(shape.clone().intersect(region.clone()));
    const add = vIn > 0.5 * vR;
    // what changes (the corner added, or the round taken off) must be closed off by the neighbouring planes, not by the
    // region's own box: a deleted face with nothing meeting beyond it (a box's top) is the patch's to close
    const change = add ? region.clone().cut(shape.clone()) : region.clone().intersect(shape.clone());
    if (volumeOf(change) > 1e-12) {
      const cb = bboxOf(change), m2 = grow / 2;
      if ([0, 1, 2].some((k) => cb.min[k] <= lo[k] + m2 || cb.max[k] >= hi[k] - m2)) return null;
    }
    let out = add ? shape.clone().fuse(region) : shape.clone().cut(region);
    try { out = out.simplify(); } catch (e) { if (isFatal(e)) throw e; }
    const solids = explodeSolids(out);
    if (solids.length !== 1 || !isValidShape(solids[0]) || !(volumeOf(solids[0]) > 1e-12)) return null;
    return solids[0];
  } catch (e) {
    if (isFatal(e)) throw e;
    return null;
  }
}
/** Edges grouped by their ends into connected runs (the edges themselves, not copies). */
function groupEdges(edges) {
  const items = edges.map((e) => ({ e, p: ends(e), g: -1 }));
  let g = 0;
  for (const it of items) {
    if (it.g >= 0) continue;
    it.g = g;
    const stack = [it];
    while (stack.length) {
      const a = stack.pop();
      for (const b of items) if (b.g < 0 && a.p.some((p) => b.p.some((q) => V.dist(p, q) < 1e-6))) { b.g = g; stack.push(b); }
    }
    g++;
  }
  return [...Array(g)].map((_, k) => items.filter((it) => it.g === k).map((it) => it.e));
}

// ------------------------------------------------------------------ Flat Development
/**
 * A face's points laid flat: (u, v) on its surface -> the flat (x, y). Exact for a plane (u, v), a cylinder (r u, v)
 * and a cone (rolled about its apex: slant s = v + R / sin a at angle u sin a). Null for any other surface.
 */
function flatMap(face) {
  const O = oc();
  const ad = new O.BRepAdaptor_Surface(O.TopoDS.Face(face.wrapped), false);
  const t = face.geomType;
  try {
    if (t === 'PLANE') return { kind: 'plane', at: (u, v) => [u, v] };
    if (t === 'CYLINDRE') { const r = ad.Cylinder().Radius(); return { kind: 'cylinder', r, at: (u, v) => [r * u, v] }; }
    if (t === 'CONE') {
      // (this build has no binding for the cone's own numbers) the radius at v runs straight: R + v sin a, read off
      // the surface's u-derivative at the face's two ends in v
      const F = O.TopoDS.Face(face.wrapped);
      const S = O.BRep_Tool.Surface(F);
      const b = O.BRepTools.UVBounds(F, 0, 0, 0, 0);
      const rad = (v) => V.len(XYZ(S.EvalD1(b.UMin, v).D1U));
      const sa = (rad(b.VMax) - rad(b.VMin)) / (b.VMax - b.VMin);
      const R0 = rad(b.VMin) - b.VMin * sa;
      if (Math.abs(sa) < 1e-12) return null;
      return { kind: 'cone', at: (u, v) => { const s = v + R0 / sa, phi = u * sa; return [s * Math.cos(phi), s * Math.sin(phi)]; } };
    }
    return null;
  } finally { ad.delete(); }
}

/**
 * One face laid flat: each loop's edges as point lists in the flat (mirrored when the face is reversed, so every face
 * reads from its outside), with the 3D points at each list's two ends (to match an edge shared with another face).
 */
function developFace(face) {
  const O = oc();
  const map = flatMap(face);
  if (!map) return null;
  const F = O.TopoDS.Face(face.wrapped);
  const S = O.BRep_Tool.Surface(F);
  const mirror = face.wrapped.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1;
  const loops = [];
  for (const w of [outerOf(face), ...holesOf(face)]) {
    const segs = [];
    for (const e of wireEdges(w)) {
      const c2 = new O.BRepAdaptor_Curve2d(O.TopoDS.Edge(e.wrapped), F);
      const a = c2.FirstParameter(), b = c2.LastParameter();
      const n = e.geomType === 'LINE' && map.kind !== 'cone' ? 1 : 64;
      const pts = [], uvs = [];
      for (let i = 0; i <= n; i++) {
        const q = c2.Value(a + ((b - a) * i) / n);
        const [x, y] = map.at(q.X(), q.Y());
        pts.push([x * mirror, y]); uvs.push([q.X(), q.Y()]);
        q.delete?.();
      }
      c2.delete();
      const at3 = (uv) => { const p = S.Value(uv[0], uv[1]); const out = XYZ(p); p.delete?.(); return out; };
      segs.push({ e, pts, q0: at3(uvs[0]), q1: at3(uvs[uvs.length - 1]) });
    }
    loops.push(segs);
  }
  return { loops, kind: map.kind };
}

/** The rigid move (turn + shift, no mirror) taking 2D points a0, a1 onto b0, b1. */
function rigid2(a0, a1, b0, b1) {
  const ang = Math.atan2(b1[1] - b0[1], b1[0] - b0[0]) - Math.atan2(a1[1] - a0[1], a1[0] - a0[0]);
  const c = Math.cos(ang), s = Math.sin(ang);
  return (p) => { const x = p[0] - a0[0], y = p[1] - a0[1]; return [b0[0] + c * x - s * y, b0[1] + s * x + c * y]; };
}

/**
 * Lay a body's faces out flat: [{ dev, m }] (each face's development and the 2D move that puts it in the layout). The
 * first face stays where it develops, each next face is turned and moved so the edge it shares with one already laid
 * lands on that edge (exact: these surfaces roll out without stretching). Throws naming the faces that cannot develop.
 */
export function layOutFlat(shape, { layout = 'cross' } = {}) {
  const faces = shape.faces;
  const devs = faces.map(developFace);
  const bad = faces.map((fc, i) => (devs[i] ? null : fc.geomType)).filter(Boolean);
  if (bad.length) throw new Error(`Only flat, cylindrical and conical faces lay out flat exactly; this one has ${[...new Set(bad)].map((t) => SURF_WORDS[t] || t.toLowerCase()).join(', ')} faces`);
  // 0.116.0 m116: the layout starts from the largest face (a flat one first: a tray's bottom). 'cross' hangs every face
  // off the first laid face it meets (breadth first: a tray's sides all fold up from its bottom, its corners are cut:
  // the cross a shop cuts); 'strip' carries on from the last face laid (depth first: the sides roll round the corners
  // in one band, one seam, the bottom off the first side)
  const area = faces.map((fc) => { try { return areaOf(fc); } catch (e) { if (isFatal(e)) throw e; return 0; } });
  // (a step saved before 0.116.0 has no layout: it lays out from its first face, breadth first, as it always did)
  let root = 0;
  for (let i = 1; i < faces.length && layout !== 'legacy'; i++) {
    const better = (devs[i].kind === 'plane') - (devs[root].kind === 'plane') || area[i] - area[root];
    if (better > 1e-9) root = i;
  }
  const placed = new Map([[root, (p) => p]]);
  const attach = (i, sa, j, sb) => {
    // the shared edge's two ends in face i's layout, and in face j's own flat
    const A0 = placed.get(i)(sa.pts[0]), A1 = placed.get(i)(sa.pts[sa.pts.length - 1]);
    const same = V.dist(sb.q0, sa.q0) < V.dist(sb.q0, sa.q1);
    const B0 = same ? sb.pts[0] : sb.pts[sb.pts.length - 1], B1 = same ? sb.pts[sb.pts.length - 1] : sb.pts[0];
    placed.set(j, rigid2(B0, B1, A0, A1));
  };
  const nextOf = (i) => {
    const out = [];
    for (const sa of devs[i].loops.flat()) for (let j = 0; j < faces.length; j++) {
      if (placed.has(j) || out.some((x) => x.j === j)) continue;
      const sb = devs[j].loops.flat().find((x) => x.e.wrapped.IsSame(sa.e.wrapped));
      if (sb) out.push({ j, sa, sb });
    }
    return out;
  };
  if (layout === 'strip') {
    // depth first: from each face laid, the next one round (not back through the first face) before any other
    // (0.118.1 B9) the first face's neighbour the band starts from is the one it shares its LONGEST edge with (a tray's
    // bottom hangs off a long side: 14 x 5 for a 4 x 3 x 2 tray whichever way it was drawn; the faces' order picked a
    // short side when the tray was drawn 3 x 4, and it came out 14 x 6)
    const edgeLen = (sa) => { let L = 0; for (let k = 1; k < sa.pts.length; k++) L += Math.hypot(sa.pts[k][0] - sa.pts[k - 1][0], sa.pts[k][1] - sa.pts[k - 1][1]); return L; };
    const walk = (i) => {
      const next = nextOf(i);
      if (i === root) next.sort((a, b) => edgeLen(b.sa) - edgeLen(a.sa));
      for (const { j, sa, sb } of next) {
        if (placed.has(j)) continue;
        if (i === root && placed.size > 1) continue; // the first face takes one neighbour: the band goes round from it
        attach(i, sa, j, sb);
        walk(j);
      }
    };
    walk(root);
  }
  const queue = [...placed.keys()];
  while (queue.length) {
    const i = queue.shift();
    for (const { j, sa, sb } of nextOf(i)) {
      if (placed.has(j)) continue;
      attach(i, sa, j, sb);
      queue.push(j);
    }
  }
  if (placed.size < faces.length) throw new Error('The faces do not all join edge to edge: lay out one connected surface at a time');
  return faces.map((_, i) => ({ dev: devs[i], m: placed.get(i) }));
}

/**
 * Flat Development: a surface (or a solid's faces) of flat, cylindrical and conical faces laid out in one flat piece (see
 * layOutFlat), as a new surface body on the picked plane (else the XY plane, beside the model). Its faces keep the lines
 * where the faces met (where a piece bends or rolls); its open edges are the cut outline.
 */
export function developSurface(ctx) {
  const f = ctx.f;
  const rec = ctx.state.body(f.body);
  if (!rec) throw new Error('Select the surface to lay flat');
  const lay = layOutFlat(rec.shape, { layout: f.layout === 'strip' || f.layout === 'cross' ? f.layout : 'legacy' });
  const fr = f.plane ? ctx.ref.plane(f.plane) : { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
  let lo = [Infinity, Infinity];
  for (const { dev, m } of lay) for (const s of dev.loops.flat()) for (const p of s.pts) { const q = m(p); lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; }
  // beside the model: to the right of everything, two inches clear (on a picked plane: at its origin)
  const box = modelBox(ctx);
  let ox = -lo[0], oy = -lo[1];
  if (!f.plane && box) { ox += box.max[0] + 2; oy += box.min[1]; }
  ox += f.dx || 0; oy += f.dy || 0;
  const to3 = (q) => V.add(V.add(fr.o, V.mul(fr.x, q[0] + ox)), V.mul(fr.y, q[1] + oy));
  const O = oc();
  const flatFaces = [];
  for (const { dev, m } of lay) {
    const wires = dev.loops.map((loop) => chainWires(loop.map((s) => flatCurve(s.pts.map((p) => m(p)), to3, fr.n))));
    const mk = new O.BRepBuilderAPI_MakeFace(O.TopoDS.Wire(wires[0][0].wrapped), true);
    for (const w of wires.slice(1)) mk.Add(O.TopoDS.Wire(w[0].wrapped));
    if (!mk.IsDone()) { mk.delete(); throw new Error('A face could not be laid flat'); }
    let face = R.cast(mk.Face()); mk.delete();
    try { const fx = new O.ShapeFix_Face(O.TopoDS.Face(face.wrapped)); fx.Perform(); face = R.cast(fx.Face()); fx.delete(); } catch (e) { if (isFatal(e)) throw e; }
    // its front up the plane's normal (the side the piece was seen from outside)
    try { if (V.dot(pt(face.normalAt()), fr.n) < 0) face = R.cast(face.wrapped.Reversed()); } catch (e) { if (isFatal(e)) throw e; }
    flatFaces.push(face.wrapped);
  }
  const kinds = [...new Set(lay.map((l) => l.dev.kind))];
  const pieces = sewPieces(flatFaces, 1e-5);
  putSurfaces(ctx, f.id, pieces.length === 1 ? pieces[0].shape : R.compoundShapes(pieces.map((p) => p.shape)), { op: 'new', sew: false, meta: { flat: { of: f.body, kinds, frame: { o: fr.o, x: fr.x, y: fr.y, n: fr.n } } } });
}
/** A circle through 2D points (least squares) and the points' largest distance from it: {c, r, dev} or null. */
export function fitCircle2(pts) {
  const n = pts.length;
  if (n < 3) return null;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p[0]; my += p[1]; }
  mx /= n; my /= n;
  let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const p of pts) { const u = p[0] - mx, v = p[1] - my; suu += u * u; suv += u * v; svv += v * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
  const det = suu * svv - suv * suv;
  if (!(Math.abs(det) > 1e-18)) return null;
  const b1 = (suuu + suvv) / 2, b2 = (svvv + svuu) / 2;
  const uc = (b1 * svv - b2 * suv) / det, vc = (suu * b2 - suv * b1) / det;
  const c = [mx + uc, my + vc], r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  let dev = 0;
  for (const p of pts) dev = Math.max(dev, Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r));
  return { c, r, dev };
}
/** A flat piece's edge through 2D points: a line, a true arc or circle where the points lie on one, else a spline. */
function flatCurve(pts2, to3, normal) {
  const a = pts2[0], b = pts2[pts2.length - 1];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const span = pts2.reduce((m, p) => Math.max(m, Math.hypot(p[0] - a[0], p[1] - a[1])), 0);
  const straight = L > 1e-9 && pts2.every((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / L < 1e-7);
  if (straight) return R.makeLine(to3(a), to3(b));
  const fit = pts2.length >= 5 ? fitCircle2(pts2) : null;
  if (fit && fit.r < 1e4 && fit.dev < Math.max(1e-6, 1e-7 * fit.r)) {
    if (L < 1e-7 * Math.max(1, span)) return R.makeCircle(fit.r, to3(fit.c), normal);
    return R.makeThreePointArc(to3(a), to3(pts2[Math.floor(pts2.length / 2)]), to3(b));
  }
  return curveThrough(pts2.map(to3));
}
const SURF_WORDS = { BSPLINE_SURFACE: 'freeform', BEZIER_SURFACE: 'freeform', SPHERE: 'spherical', TORUS: 'torus', REVOLUTION_SURFACE: 'revolved', EXTRUSION_SURFACE: 'extruded freeform', OFFSET_SURFACE: 'offset' };

export const SURFACE_FEATURES = {
  surfExtrude, surfRevolve, surfSweep, surfLoft, patch, ruled, offsetSurf, boundaryFill,
  trim, untrim, extend, stitch, unstitch, reverseNormal, deleteFace, developSurface,
};
