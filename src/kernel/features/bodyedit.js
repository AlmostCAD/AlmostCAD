// Body and face edits of 0.113.0 (worker side): Split Body, Split Face, Scale, Draft, Offset Face, Replace Face.
//
// - Split Body: the bodies cut in pieces by a plane, a face (its surface carried on past its edges with Extend) or
//   sketch curves pushed square to their sketch both ways; every piece is kept as a body (the first keeps the body's
//   id). OpenCascade's splitter does the cutting.
// - Split Face: the picked faces cut in pieces by the same tools; the body stays one body, its faces in more pieces
//   (each face split by the splitter, the body sewn up again from its faces).
// - Scale: about a point, uniform (one factor, a true scale) or non-uniform (X, Y, Z of the design). A non-uniform
//   scale has no transform in this OpenCascade build: each face is rebuilt on its surface with the surface's poles
//   moved (a B-spline's shape follows its poles exactly under an affine map) and its edges laid on it from their
//   curves on the face, flat faces on their new plane, and the body sewn up again.
// - Draft: faces tilted Angle about where they cross the fixed plane, the pull direction its normal (flipped with
//   Flip). Two Sides / Symmetric: the body split at the plane, each side drafted its own way, joined again.
// - Offset Face: each picked face moved along its normals (flat or round), the body grown or cut to it: the slab
//   between the face and its offset joined (a positive distance, out of the body) or cut (negative).
// - Replace Face: the picked faces (with the faces tangent to them, Tangent Chain) carried to a target plane or face:
//   the body is grown out to it (the faces pushed along the target's normal past it) and what lies past the target in
//   the column over the faces is cut off.
import { R, V, volumeOf, isValidShape, cleanedCopy, isFatal, explodeSolids, bboxOf, bboxUnion, bboxDiag } from '../occ.js';
import { compBodies } from './comps.js';
import { adjacency } from './edgeplus.js';

const DEG = Math.PI / 180;
const oc = () => R.getOC();
const pt = (v) => { const p = [v.x, v.y, v.z]; v.delete?.(); return p; };
const gpP = (p) => new (oc().gp_Pnt)(p[0], p[1], p[2]);
const gpD = (d) => new (oc().gp_Dir)(d[0], d[1], d[2]);
const list = (arr) => { const l = new (oc().NCollection_List_TopoDS_Shape)(); for (const s of arr) l.Append(s); return l; };

function modelSize(ctx) {
  let bb = null;
  for (const rec of ctx.prev.bodies.values()) { try { bb = bboxUnion(bb, bboxOf(rec.shape)); } catch { /* skip */ } }
  return bb ? bboxDiag(bb) : 100;
}
/** A valid solid or null (cleaned of loose internal edges when that makes it valid). */
function good(shape) {
  try {
    if (!(volumeOf(shape) > 1e-12)) return null;
    if (isValidShape(shape)) return shape;
    const c = cleanedCopy(shape);
    if (c && isValidShape(c)) return c;
  } catch (e) { if (isFatal(e)) throw e; }
  return null;
}
const orient = (s) => (volumeOf(s) < 0 ? R.cast(s.wrapped.Reversed()) : s);

// ------------------------------------------------------------------ splitting tools
/** A big flat face on a frame { o, n, x, y }, `size` each way. */
function planeFace(fr, size) {
  const O = oc();
  const pln = new O.gp_Pln(gpP(fr.o), gpD(fr.n));
  const mk = new O.BRepBuilderAPI_MakeFace(pln, -size, size, -size, size);
  const f = mk.Face(); mk.delete(); pln.delete();
  return f;
}

/** A face's surface carried past its edges (Extend): a plane -> a big flat face; a cylinder -> its whole round, long. */
function extendedFace(face, size) {
  const g = face.geomType;
  if (g === 'PLANE') {
    const n = V.norm(pt(face.normalAt()));
    return planeFace({ o: pt(face.center), n }, size);
  }
  if (g === 'CYLINDRE') {
    const O = oc();
    const ad = new O.BRepAdaptor_Surface(face.wrapped, false);
    const cyl = ad.Cylinder();
    const mk = new O.BRepBuilderAPI_MakeFace(cyl, 0, 2 * Math.PI, -size, size);
    const f = mk.Face(); mk.delete(); ad.delete();
    return f;
  }
  return face.wrapped;
}

/** The splitting tool of a Split Body / Split Face as raw OCCT shapes. tool: { kind: 'plane', plane } | { kind: 'face', ref } | { kind: 'curves', curves, n }. */
function splitTools(ctx, tool, extend) {
  const size = modelSize(ctx) * 2 + 10;
  if (!tool) throw new Error('Select the splitting tool');
  if (tool.kind === 'plane') return [planeFace(ctx.ref.plane(tool.plane), size)];
  if (tool.kind === 'face') {
    const r = ctx.ref.face(tool.ref);
    // 0.113.0 c118f: a face of a surface body splits with the whole surface
    const own = ctx.state.body(r.bodyId);
    if (own?.kind === 'surface' && own.shape.faces.length > 1) return [own.shape.wrapped];
    return [extend ? extendedFace(r.face, size) : r.face.wrapped];
  }
  if (tool.kind === 'curves') {
    const out = [];
    const O = oc();
    for (const c of tool.curves || []) {
      const n = V.norm(c.n || tool.n);   // each curve pushed square to its own sketch
      let e;
      if (c.type === 'line') e = R.makeLine(c.a, c.b);
      else if (c.type === 'arc') e = R.makeThreePointArc(c.s, c.m, c.e);
      else if (c.type === 'circle') e = R.makeCircle(c.r, c.c, n);
      else continue;
      // a line carried on past its ends with Extend (a cut across the whole body)
      if (extend && c.type === 'line') {
        const t = V.norm(V.sub(c.b, c.a));
        e.delete?.();
        e = R.makeLine(V.sub(c.a, V.mul(t, size)), V.add(c.b, V.mul(t, size)));
      }
      const moved = e.clone().translate(-n[0] * size, -n[1] * size, -n[2] * size);
      const v = new O.gp_Vec(n[0] * 2 * size, n[1] * 2 * size, n[2] * 2 * size);
      const mk = new O.BRepPrimAPI_MakePrism(moved.wrapped, v, false, true);
      out.push(mk.Shape()); mk.delete(); v.delete(); e.delete?.();
    }
    if (!out.length) throw new Error('The sketch curves give nothing to split with (lines, arcs and circles split)');
    return out;
  }
  throw new Error('Unknown splitting tool');
}

function splitWith(objects, tools) {
  const O = oc();
  const sp = new O.BRepAlgoAPI_Splitter();
  sp.SetArguments(list(objects));
  sp.SetTools(list(tools));
  sp.Build();
  if (!sp.IsDone() || sp.HasErrors()) { sp.delete(); throw new Error('The split could not be worked out'); }
  const out = R.cast(sp.Shape());
  sp.delete();
  return out;
}

// ------------------------------------------------------------------ Split Body
export function splitbody(ctx) {
  const f = ctx.f;
  const ids = (f.bodies || []).filter((b) => ctx.state.body(b));
  if (!ids.length) throw new Error('Select the body to split');
  const tools = splitTools(ctx, f.tool, f.extend !== false);
  let split = 0;
  for (const id of ids) {
    const rec = ctx.state.body(id);
    const res = splitWith([rec.shape.wrapped], tools);
    const pieces = explodeSolids(res).filter((p) => volumeOf(p) > 1e-12);
    if (pieces.length < 2) { ctx.warnings.push(`${rec.nameHint || id}: the tool does not cut it in two`); continue; }
    split++;
    ctx.state.removeBody(id);
    pieces.forEach((p, k) => {
      const bid = k === 0 ? id : `${id}~${String(f.id).slice(-4)}${k}`;
      ctx.state.setBody(bid, { ...rec, shape: p });
      (k === 0 ? ctx.result.modified : ctx.result.created).push(bid);
    });
  }
  if (!split) throw new Error(ids.length === 1 ? 'The splitting tool does not cut the body in two' : 'The splitting tool does not cut any of the bodies in two');
}

// ------------------------------------------------------------------ Split Face
/** A solid sewn from faces (raw OCCT faces), or null. */
function sewSolid(faces) {
  const O = oc();
  const sew = new O.BRepBuilderAPI_Sewing(1e-6, true, true, true, false);
  for (const fc of faces) sew.Add(fc);
  sew.Perform();
  const sh = sew.SewedShape();
  sew.delete();
  const ex = new O.TopExp_Explorer(sh, O.TopAbs_ShapeEnum.TopAbs_SHELL, O.TopAbs_ShapeEnum.TopAbs_SHAPE);
  if (!ex.More()) { ex.delete(); return null; }
  const shell = O.TopoDS.Shell(ex.Current());
  ex.delete();
  const fix = new O.ShapeFix_Solid();
  const solid = fix.SolidFromShell(shell);
  fix.delete();
  return orient(R.cast(solid));
}

export function splitface(ctx) {
  const f = ctx.f;
  ctx.picks = { of: (f.faces || []).length, kind: 'face', verb: 'split' };
  const by = new Map();
  for (const ref of f.faces || []) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, new Set());
    by.get(r.bodyId).add(r.index);
  }
  if (!by.size) {
    if (ctx.lost.length) throw Object.assign(new Error('The faces are gone'), { lostAll: ctx.lost.map((x) => ({ ...x })) });
    throw new Error('Select the faces to split');
  }
  const tools = splitTools(ctx, f.tool, f.extend !== false);
  let any = 0;
  for (const [bid, idx] of by) {
    const rec = ctx.state.body(bid);
    const faces = rec.shape.faces;
    const picked = faces.filter((_, i) => idx.has(i));
    const res = splitWith(picked.map((x) => x.wrapped), tools);
    const pieces = res.faces;
    if (pieces.length <= picked.length) { ctx.warnings.push(`${rec.nameHint || bid}: the tool does not cross the picked faces`); continue; }
    const rest = faces.filter((_, i) => !idx.has(i));
    const solid = sewSolid([...rest.map((x) => x.wrapped), ...pieces.map((x) => x.wrapped)]);
    const v0 = volumeOf(rec.shape);
    const ok = solid && Math.abs(volumeOf(solid) - v0) <= 1e-6 * Math.max(1, v0) ? good(solid) : null;
    if (!ok) throw new Error('The faces could not be split here (the body did not close up again)');
    any++;
    ctx.state.setBody(bid, { ...rec, shape: ok });
    ctx.result.modified.push(bid);
  }
  if (!any) throw new Error('The splitting tool does not cross the picked faces');
}

// ------------------------------------------------------------------ Scale
/** The affine map p -> c + S (p - c) with S = diag(sx, sy, sz). */
const affine = (c, s) => (p) => [c[0] + s[0] * (p[0] - c[0]), c[1] + s[1] * (p[1] - c[1]), c[2] + s[2] * (p[2] - c[2])];

/** An edge's 3D curve under the map, as a new edge (read through the adaptor: an edge's placement included). */
function scaledEdge(e, map) {
  const O = oc();
  const ad = new O.BRepAdaptor_Curve(e);
  const T = O.GeomAbs_CurveType;
  const type = ad.GetType();
  const first = ad.FirstParameter(), last = ad.LastParameter();
  let ne;
  try {
    if (type === T.GeomAbs_Line) {
      const a = ad.Value(first), b = ad.Value(last);
      const mk = new O.BRepBuilderAPI_MakeEdge(gpP(map([a.X(), a.Y(), a.Z()])), gpP(map([b.X(), b.Y(), b.Z()])));
      ne = mk.Edge(); mk.delete();
    } else if (type === T.GeomAbs_Circle) {
      ne = circleArcEdge(e, first, last, map);
    } else if (type === T.GeomAbs_BSplineCurve || type === T.GeomAbs_BezierCurve) {
      const src = type === T.GeomAbs_BSplineCurve ? ad.BSpline() : O.GeomConvert.CurveToBSplineCurve(ad.Bezier(), O.Convert_ParameterisationType.Convert_TgtThetaOver2);
      const tc = new O.Geom_TrimmedCurve(src, first, last, true, true);
      const bs = O.GeomConvert.CurveToBSplineCurve(tc, O.Convert_ParameterisationType.Convert_TgtThetaOver2);
      for (let i = 1; i <= bs.NbPoles(); i++) {
        const p = bs.Pole(i);
        const g = gpP(map([p.X(), p.Y(), p.Z()]));
        bs.SetPole(i, g); g.delete();
      }
      const mk = new O.BRepBuilderAPI_MakeEdge(bs);
      ne = mk.Edge(); mk.delete();
    } else {
      throw new Error('an edge that is not straight, round or a spline (an ellipse, a helix) can only be scaled the same in X, Y and Z (Uniform)');
    }
  } finally { ad.delete(); }
  return e.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED ? O.TopoDS.Edge(ne.Reversed()) : ne;
}

/** Edges put in an order where each meets the one before (the wire maker takes them so). */
function chainOrder(edges) {
  const ends = edges.map((e) => { const w = new R.Edge(e); const a = pt(w.startPoint), b = pt(w.endPoint); return { e, a, b }; });
  if (ends.length < 3) return edges;
  const out = [ends.shift()];
  const near = (p, q) => V.dist(p, q) < 1e-6;
  while (ends.length) {
    const last = out[out.length - 1], first = out[0];
    let k = ends.findIndex((x) => near(x.a, last.b) || near(x.b, last.b) || near(x.a, last.a) || near(x.b, last.a) || near(x.a, first.a) || near(x.b, first.a));
    if (k < 0) k = 0;
    out.push(ends.splice(k, 1)[0]);
  }
  return out.map((x) => x.e);
}

const ad0IsCircle = (e) => { const O = oc(); const ad = new O.BRepAdaptor_Curve(e); const c = ad.GetType() === O.GeomAbs_CurveType.GeomAbs_Circle; ad.delete(); return c; };

/** An arc of a circle from parameter a to b as an exact rational B-spline (quarter turns at most a span), its poles moved. */
function circleArcEdge(e, a, b, map) {
  const O = oc();
  const ad = new O.BRepAdaptor_Curve(e);
  const c = ad.Circle();
  const pos = c.Position();
  const L = pos.Location(), X = pos.XDirection(), Y = pos.YDirection();
  const loc = [L.X(), L.Y(), L.Z()], x = [X.X(), X.Y(), X.Z()], y = [Y.X(), Y.Y(), Y.Z()], r = c.Radius();
  ad.delete();
  const k = Math.max(1, Math.ceil((b - a) / (Math.PI / 2) - 1e-9));
  const du = (b - a) / k;
  const n = 2 * k + 1;
  const poles = new O.NCollection_Array1_gp_Pnt(1, n), ws = new O.NCollection_Array1_double(1, n);
  for (let i = 0; i < n; i++) {
    const mid = i % 2 === 1;
    const u = i === n - 1 ? b : a + du * Math.floor(i / 2) + (mid ? du / 2 : 0);
    const rr = mid ? r / Math.cos(du / 2) : r;
    const p = V.add(loc, V.mul(V.add(V.mul(x, Math.cos(u)), V.mul(y, Math.sin(u))), rr));
    const g = gpP(map(p)); poles.SetValue(i + 1, g); g.delete();
    ws.SetValue(i + 1, mid ? Math.cos(du / 2) : 1);
  }
  const kn = new O.NCollection_Array1_double(1, k + 1), mu = new O.NCollection_Array1_int(1, k + 1);
  for (let i = 0; i <= k; i++) { kn.SetValue(i + 1, a + du * i); mu.SetValue(i + 1, i === 0 || i === k ? 3 : 2); }
  const bs = new O.Geom_BSplineCurve(poles, ws, kn, mu, 2, false, true);
  const mk = new O.BRepBuilderAPI_MakeEdge(bs);
  const ne = mk.Edge(); mk.delete();
  return ne;
}

/** A round face whose edges are all circles square to its axis or straight lines along it. */
function isoBounded(face) {
  const ax = face.geomType === 'CYLINDRE' ? (() => { const ad = new (oc().BRepAdaptor_Surface)(face.wrapped, false); const d = ad.Cylinder().Axis().Direction(); const v = [d.X(), d.Y(), d.Z()]; ad.delete(); return v; })() : null;
  if (!ax) return false;
  return face.edges.every((e) => {
    const t = e.geomType;
    let ok = false;
    if (t === 'LINE') { const a = pt(e.startPoint), b = pt(e.endPoint); ok = Math.abs(Math.abs(V.dot(V.norm(V.sub(b, a)), ax)) - 1) < 1e-7; }
    else if (t === 'CIRCLE') { const ad = new (oc().BRepAdaptor_Curve)(e.wrapped); const d = ad.Circle().Axis().Direction(); ok = Math.abs(Math.abs(d.X() * ax[0] + d.Y() * ax[1] + d.Z() * ax[2]) - 1) < 1e-7; ad.delete(); }
    e.delete?.();
    return ok;
  });
}

/** A round (cylinder) face's patch as an exact rational B-spline over its own bounds. */
function cylinderPatch(raw) {
  const O = oc();
  const ad = new O.BRepAdaptor_Surface(raw, true);
  const cyl = ad.Cylinder();
  const pos = cyl.Position();
  const L = pos.Location(), X = pos.XDirection(), Y = pos.YDirection(), Z = pos.Direction();
  const loc = [L.X(), L.Y(), L.Z()], x = [X.X(), X.Y(), X.Z()], y = [Y.X(), Y.Y(), Y.Z()], z = [Z.X(), Z.Y(), Z.Z()];
  const r = cyl.Radius();
  const b = O.BRepTools.UVBounds(raw, 0, 0, 0, 0);
  ad.delete();
  const u1 = b.UMin, u2 = b.UMax, v1 = b.VMin, v2 = b.VMax;
  const k = Math.max(1, Math.ceil((u2 - u1) / (Math.PI / 2) - 1e-9));
  const du = (u2 - u1) / k;
  const nu = 2 * k + 1;
  const poles = new O.NCollection_Array2_gp_Pnt(1, nu, 1, 2);
  const ws = new O.NCollection_Array2_double(1, nu, 1, 2);
  const at = (u, rr, v) => V.add(V.add(loc, V.mul(V.add(V.mul(x, Math.cos(u)), V.mul(y, Math.sin(u))), rr)), V.mul(z, v));
  for (let i = 0; i < nu; i++) {
    const seg = Math.floor(i / 2), mid = i % 2 === 1;
    const u = u1 + du * seg + (mid ? du / 2 : 0) + (i === nu - 1 ? 0 : 0);
    const uu = i === nu - 1 ? u2 : u;
    const rr = mid ? r / Math.cos(du / 2) : r;
    const w = mid ? Math.cos(du / 2) : 1;
    [v1, v2].forEach((v, j) => { const g = gpP(at(uu, rr, v)); poles.SetValue(i + 1, j + 1, g); g.delete(); ws.SetValue(i + 1, j + 1, w); });
  }
  const uk = new O.NCollection_Array1_double(1, k + 1), um = new O.NCollection_Array1_int(1, k + 1);
  for (let i = 0; i <= k; i++) { uk.SetValue(i + 1, u1 + du * i); um.SetValue(i + 1, i === 0 || i === k ? 3 : 2); }
  const vk = new O.NCollection_Array1_double(1, 2), vm = new O.NCollection_Array1_int(1, 2);
  vk.SetValue(1, v1); vk.SetValue(2, v2); vm.SetValue(1, 2); vm.SetValue(2, 2);
  return new O.Geom_BSplineSurface(poles, ws, uk, vk, um, vm, 2, 1, false, false);
}

/** One face rebuilt under a non-uniform scale: its surface moved (a plane's plane, a cylinder or B-spline by its poles), its edges' curves moved. */
function scaledFace(face, map) {
  const O = oc();
  const raw = face.wrapped;
  const g = face.geomType;
  const reversed = raw.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED;
  // the face's topology is copied as it lies on its surface (FORWARD), and turned as the old one was at the end
  const fwd = O.TopoDS.Face(raw.Oriented(O.TopAbs_Orientation.TopAbs_FORWARD));
  let surf = null, pln = null, planeN = null;
  if (g === 'PLANE') {
    const n0 = V.mul(V.norm(pt(face.normalAt())), reversed ? -1 : 1);   // the plane's own normal
    const c0 = pt(face.center);
    const ux = V.norm(Math.abs(n0[0]) < 0.9 ? V.cross(n0, [1, 0, 0]) : V.cross(n0, [0, 1, 0]));
    const uy = V.cross(n0, ux);
    const a = map(c0), b = map(V.add(c0, ux)), c = map(V.add(c0, uy));
    let n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    const tip = map(V.add(c0, n0));
    if (V.dot(n, V.sub(tip, a)) < 0) n = V.mul(n, -1);
    pln = true; planeN = n;
  } else if (g === 'CYLINDRE' || g === 'BSPLINE_SURFACE' || g === 'BEZIER_SURFACE') {
    surf = g === 'CYLINDRE' ? cylinderPatch(raw) : O.GeomConvert.SurfaceToBSplineSurface(O.BRep_Tool.Surface(raw));
    for (let i = 1; i <= surf.NbUPoles(); i++) for (let j = 1; j <= surf.NbVPoles(); j++) {
      const p = surf.Pole(i, j);
      const q = gpP(map([p.X(), p.Y(), p.Z()]));
      surf.SetPole(i, j, q); q.delete();
    }
  } else {
    throw new Error(`a ${String(g).toLowerCase().replace('cylindre', 'cylinder')} face can only be scaled the same in X, Y and Z (Uniform)`);
  }
  // a round face bounded by its own circles and straight lines along it: the patch's own bounds (its edges then are
  // the patch's iso lines, exactly the moved circles and lines of the faces beside it)
  if (g === 'CYLINDRE' && isoBounded(face)) {
    const b = O.BRepTools.UVBounds(raw, 0, 0, 0, 0);
    const mk = new O.BRepBuilderAPI_MakeFace(surf, b.UMin, b.UMax, b.VMin, b.VMax, 1e-7);
    let out = mk.Face(); mk.delete();
    if (raw.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED) out = O.TopoDS.Face(out.Reversed());
    return out;
  }
  const wires = [];
  const wex = new O.TopExp_Explorer(fwd, O.TopAbs_ShapeEnum.TopAbs_WIRE, O.TopAbs_ShapeEnum.TopAbs_SHAPE);
  while (wex.More()) {
    const w = O.TopoDS.Wire(wex.Current());
    const mw = new O.BRepBuilderAPI_MakeWire();
    const eex = new O.TopExp_Explorer(w, O.TopAbs_ShapeEnum.TopAbs_EDGE, O.TopAbs_ShapeEnum.TopAbs_SHAPE);
    const got = [];
    while (eex.More()) {
      const e = O.TopoDS.Edge(eex.Current());
      if (!O.BRep_Tool.Degenerated(e)) got.push(scaledEdge(e, map));
      eex.Next();
    }
    eex.delete();
    for (const e of chainOrder(got)) mw.Add(e);
    if (!mw.IsDone()) { mw.delete(); wex.delete(); throw new Error('a face\'s edges did not join up again'); }
    wires.push(mw.Wire());
    mw.delete();
    wex.Next();
  }
  wex.delete();
  // a flat face: its plane worked out from its outer edges (the edges' own way round), the side it faces put right after
  const mf = pln ? new O.BRepBuilderAPI_MakeFace(wires[0], true) : new O.BRepBuilderAPI_MakeFace(surf, wires[0], true);
  for (const w of wires.slice(1)) mf.Add(w);
  if (!mf.IsDone()) { mf.delete(); throw new Error('a face could not be rebuilt'); }
  const out = mf.Face();
  mf.delete();
  const fix = new O.ShapeFix_Face(out);
  fix.Perform();
  let fixed = fix.Face();
  fix.delete();
  if (pln) {
    const want = V.mul(planeN, reversed ? -1 : 1);   // the outward normal the moved face must have
    const nf = new R.Face(fixed);
    const have = V.norm(pt(nf.normalAt()));
    return V.dot(have, want) < 0 ? O.TopoDS.Face(fixed.Reversed()) : fixed;
  }
  return reversed ? O.TopoDS.Face(fixed.Reversed()) : fixed;
}

/** A shape scaled about c by s = [sx, sy, sz] (equal = a true scale). */
export function scaleShape(shape, c, s) {
  const O = oc();
  if (Math.abs(s[0] - s[1]) < 1e-12 && Math.abs(s[0] - s[2]) < 1e-12) {
    const tr = new O.gp_Trsf();
    tr.SetScale(gpP(c), s[0]);
    const mk = new O.BRepBuilderAPI_Transform(shape.wrapped, tr, true);
    const out = R.cast(mk.Shape());
    mk.delete(); tr.delete();
    return out;
  }
  const map = affine(c, s);
  const faces = shape.faces.map((fc) => { try { return scaledFace(fc, map); } finally { fc.delete?.(); } });
  const solid = sewSolid(faces);
  if (!solid) throw new Error('The scaled body did not close up');
  return solid;
}

export function scale(ctx) {
  const f = ctx.f;
  const s = f.uniform !== false ? [f.s, f.s, f.s] : [f.sx, f.sy, f.sz];
  if (!s.every((x) => x > 0 && Number.isFinite(x))) throw new Error(f.uniform !== false ? 'Scale Factor must be greater than zero' : 'Each scale factor must be greater than zero');
  const ids = [...new Set([...(f.bodies || []), ...(f.comps?.length ? compBodies(ctx.state, f.comps) : [])])].filter((b) => ctx.state.body(b));
  if (!ids.length) throw new Error('Select the bodies or components to scale');
  const c = f.point || [0, 0, 0];
  const v = s[0] * s[1] * s[2];
  for (const id of ids) {
    const rec = ctx.state.body(id);
    const v0 = volumeOf(rec.shape);
    let out;
    try { out = scaleShape(rec.shape, c, s); } catch (e) { if (isFatal(e)) throw e; throw new Error(`${rec.nameHint || id} could not be scaled: ${e.message || e}`); }
    const ok = good(out);
    // (the volume of rational B-spline faces is read about a percent off by the default integration: a loose check)
    if (!ok || Math.abs(volumeOf(ok) - v0 * v) > 0.02 * Math.max(1e-6, v0 * v)) throw new Error(`${rec.nameHint || id} could not be scaled this way (it did not come out a whole body)`);
    ctx.state.setBody(id, { ...rec, shape: ok });
    ctx.result.modified.push(id);
  }
}

// ------------------------------------------------------------------ Draft
function draftOne(shape, faces, dir, angle, pln) {
  const O = oc();
  const dr = new O.BRepOffsetAPI_DraftAngle(shape.wrapped);
  try {
    for (const fc of faces) {
      dr.Add(fc, gpD(dir), angle, pln, true);
      if (!dr.AddDone()) return { why: 'a face cannot take the draft here (does it cross the fixed plane, or run along the pull direction?)' };
    }
    dr.Build();
    if (!dr.IsDone()) return { why: 'the draft could not be worked out' };
    return { shape: R.cast(dr.Shape()) };
  } catch (e) { if (isFatal(e)) throw e; return { why: 'a face cannot take the draft here' }; } finally { dr.delete(); }
}

export function draft(ctx) {
  const f = ctx.f;
  const a1 = (f.angle || 0) * DEG, a2 = (f.side === 'symmetric' ? f.angle : f.angle2 || 0) * DEG;
  if (!(Math.abs(a1) > 1e-9) || Math.abs(f.angle) >= 89) throw new Error('Angle: more than 0° and less than 89°');
  if (f.side === 'two' && (!(Math.abs(a2) > 1e-9) || Math.abs(f.angle2) >= 89)) throw new Error('Angle 2: more than 0° and less than 89°');
  const fr = ctx.ref.plane(f.plane);
  const n = V.mul(V.norm(fr.n), f.flip ? -1 : 1);
  ctx.picks = { of: (f.faces || []).length, kind: 'face', verb: 'drafted' };
  const by = new Map();
  for (const ref of f.faces || []) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, []);
    by.get(r.bodyId).push(r);
  }
  if (!by.size) {
    if (ctx.lost.length) throw Object.assign(new Error('The faces are gone'), { lostAll: ctx.lost.map((x) => ({ ...x })) });
    throw new Error('Select the faces to draft');
  }
  const O = oc();
  const pln = new O.gp_Pln(gpP(fr.o), gpD(n));
  try {
    for (const [bid, rs] of by) {
      const rec = ctx.state.body(bid);
      let out;
      if (f.side === 'two' || f.side === 'symmetric') {
        // each side of the fixed plane drafted its own way, away from the plane
        const size = modelSize(ctx) * 2 + 10;
        const halves = explodeSolids(splitWith([rec.shape.wrapped], [planeFace({ o: fr.o, n }, size)]));
        if (halves.length < 2) throw new Error('Two Sides: the fixed plane does not cross the body');
        const parts = [];
        for (const h of halves) {
          const bb = bboxOf(h);
          const above = V.dot(V.sub(V.mul(V.add(bb.min, bb.max), 0.5), fr.o), n) > 0;
          const hf = h.faces.filter((x) => rs.some((r) => sameSurfaceSide(x, r.face))).map((x) => x.wrapped);
          if (!hf.length) { parts.push(h); continue; }
          const r = draftOne(h, hf, above ? n : V.mul(n, -1), above ? a1 : a2, new O.gp_Pln(gpP(fr.o), gpD(above ? n : V.mul(n, -1))));
          if (r.why) throw new Error(`Draft failed: ${r.why}`);
          parts.push(r.shape);
        }
        out = parts.reduce((acc, p) => (acc ? acc.fuse(p) : p), null);
        try { out = out.simplify ? out.simplify() : out; } catch { /* keep */ }
      } else {
        const r = draftOne(rec.shape, rs.map((x) => x.face.wrapped), n, a1, pln);
        if (r.why) throw new Error(`Draft failed: ${r.why}`);
        out = r.shape;
      }
      const ok = good(out);
      if (!ok) throw new Error('Draft failed: the body did not come out whole (a smaller angle?)');
      ctx.state.setBody(bid, { ...rec, shape: ok });
      ctx.result.modified.push(bid);
    }
  } finally { pln.delete(); }
}

/** A piece of a split face that lies on the picked face (same surface, overlapping): by a point of the piece on the face. */
function sameSurfaceSide(piece, face) {
  try {
    const p = pt(piece.pointOnSurface(0.5, 0.5));
    const O = oc();
    const v = new O.BRepBuilderAPI_MakeVertex(gpP(p));
    const ds = new O.BRepExtrema_DistShapeShape(v.Vertex(), face.wrapped, 1e-7);
    const d = ds.IsDone() ? ds.Value() : Infinity;
    ds.delete(); v.delete();
    return d < 1e-6;
  } catch { return false; }
}

// ------------------------------------------------------------------ Offset Face
export function offsetface(ctx) {
  const f = ctx.f;
  if (!(Math.abs(f.d) > 1e-9)) throw new Error('Distance is zero');
  ctx.picks = { of: (f.faces || []).length, kind: 'face', verb: 'offset' };
  const by = new Map();
  for (const ref of f.faces || []) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, []);
    by.get(r.bodyId).push(r);
  }
  if (!by.size) {
    if (ctx.lost.length) throw Object.assign(new Error('The faces are gone'), { lostAll: ctx.lost.map((x) => ({ ...x })) });
    throw new Error('Select the faces to offset');
  }
  const O = oc();
  for (const [bid, rs] of by) {
    const rec = ctx.state.body(bid);
    let acc = rec.shape;
    for (const r of rs) {
      const ts = new O.BRepOffsetAPI_MakeThickSolid();
      let slab;
      try {
        ts.MakeThickSolidBySimple(r.face.wrapped, f.d);
        ts.Build();
        if (!ts.IsDone()) throw new Error('no');
        slab = orient(R.cast(ts.Shape()));
      } catch (e) {
        if (isFatal(e)) throw e;
        throw new Error('Offset Face failed: a face cannot be offset that far (a round face offset past its center?)');
      } finally { ts.delete(); }
      try { acc = f.d > 0 ? acc.fuse(slab) : acc.cut(slab); } catch (e) { if (isFatal(e)) throw e; throw new Error('Offset Face failed'); }
    }
    try { acc = acc.simplify ? acc.simplify() : acc; } catch { /* keep */ }
    const ok = good(acc);
    if (!ok) throw new Error('Offset Face failed: the body did not come out whole');
    const pieces = explodeSolids(ok);
    ctx.state.setBody(bid, { ...rec, shape: pieces.length === 1 ? pieces[0] : ok });
    ctx.result.modified.push(bid);
  }
}

// ------------------------------------------------------------------ Replace Face
/** The picked faces with every face joined to them across a smooth edge (Tangent Chain), by index. */
function tangentChain(shape, start) {
  const adj = adjacency(shape);
  try {
    const out = new Set(start), todo = [...start];
    while (todo.length) {
      const fi = todo.pop();
      for (const k of adj.faceEdges[fi]) {
        const fs = adj.edgeFaces[k];
        if (fs.length !== 2) continue;
        const other = fs[0] === fi ? fs[1] : fs[0];
        if (out.has(other)) continue;
        const e = adj.edges[k];
        const p = pt(e.pointAt(0.5));
        const n1 = V.norm(pt(adj.faces[fi].normalAt(p))), n2 = V.norm(pt(adj.faces[other].normalAt(p)));
        if (V.dot(n1, n2) > 1 - 1e-6) { out.add(other); todo.push(other); }
      }
    }
    return out;
  } finally { adj.free(); }
}

export function replaceface(ctx) {
  const f = ctx.f;
  ctx.picks = { of: (f.faces || []).length, kind: 'face', verb: 'replaced' };
  const by = new Map();
  for (const ref of f.faces || []) {
    const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, new Set());
    by.get(r.bodyId).add(r.index);
  }
  if (!by.size) {
    if (ctx.lost.length) throw Object.assign(new Error('The faces are gone'), { lostAll: ctx.lost.map((x) => ({ ...x })) });
    throw new Error('Select the faces to replace');
  }
  if (!f.target) throw new Error('Select the target plane or face');
  const size = modelSize(ctx) * 2 + 10;
  // the target: a plane (an origin or construction plane, or a flat face) -> its frame; another face -> its own surface
  let tgt, tn, to;
  if (f.target.kind === 'face') {
    const r = ctx.ref.face(f.target.ref || f.target);
    if (r.face.geomType === 'PLANE') { tn = V.norm(pt(r.face.normalAt())); to = pt(r.face.center); tgt = planeFace({ o: to, n: tn }, size); }
    else if (ctx.state.body(r.bodyId)?.kind === 'surface') return replaceToSurface(ctx, f, by, ctx.state.body(r.bodyId).shape); // 0.113.0 c118f
    else throw new Error('Replace Face: pick a flat face, a plane or a surface as the target');
  } else {
    const fr = ctx.ref.plane(f.target);
    tn = V.norm(fr.n); to = fr.o; tgt = planeFace({ o: to, n: tn }, size);
  }
  const O = oc();
  for (const [bid, idx] of by) {
    const rec = ctx.state.body(bid);
    const chain = f.tangentChain !== false ? tangentChain(rec.shape, [...idx]) : idx;
    const faces = rec.shape.faces;
    // (a face of the chain that does not look toward the target, the side of a block a round runs into, stays put)
    const picked = faces.filter((fc, i) => {
      if (!chain.has(i)) return false;
      if (idx.has(i)) return true;
      const p = pt(fc.pointOnSurface(0.5, 0.5));
      return Math.abs(V.dot(V.norm(pt(fc.normalAt(p))), tn)) > 1e-3;
    });
    // which side of the target the faces look out to: their outward normals against the target's normal
    let side = 0;
    for (const fc of picked) {
      const p = pt(fc.pointOnSurface(0.5, 0.5));
      side += V.dot(V.norm(pt(fc.normalAt(p))), tn);
    }
    if (Math.abs(side) < 1e-9) throw new Error('Replace Face: the faces run along the target: pick a target across them');
    const d = side > 0 ? tn : V.mul(tn, -1);   // from the body out through the faces, square to the target
    // each face pushed along d both ways: the column over the faces
    const col = [], out = [];
    for (const fc of picked) {
      const back = fc.clone().translate(-d[0] * size, -d[1] * size, -d[2] * size);
      const v = new O.gp_Vec(d[0] * 2 * size, d[1] * 2 * size, d[2] * 2 * size);
      const mk = new O.BRepPrimAPI_MakePrism(back.wrapped, v, false, true);
      col.push(orient(R.cast(mk.Shape()))); mk.delete(); v.delete();
      const v2 = new O.gp_Vec(d[0] * size, d[1] * size, d[2] * size);
      const mk2 = new O.BRepPrimAPI_MakePrism(fc.wrapped, v2, false, true);
      out.push(orient(R.cast(mk2.Shape()))); mk2.delete(); v2.delete();
    }
    // past the target (the side d points to)
    const hs = new O.BRepPrimAPI_MakeHalfSpace(O.TopoDS.Face(tgt), gpP(V.add(to, V.mul(d, size))));
    const beyond = R.cast(hs.Solid());
    hs.delete();
    let acc = rec.shape;
    try {
      for (const p of out) acc = acc.fuse(p);
      let column = col[0];
      for (const c of col.slice(1)) column = column.fuse(c);
      const cutAway = column.intersect(beyond);
      acc = acc.cut(cutAway);
      try { acc = acc.simplify ? acc.simplify() : acc; } catch { /* keep */ }
    } catch (e) { if (isFatal(e)) throw e; throw new Error('Replace Face failed'); }
    const pieces = explodeSolids(acc).filter((p) => volumeOf(p) > 1e-12);
    const ok = pieces.length === 1 ? good(pieces[0]) : null;
    if (!ok) throw new Error('Replace Face failed: the body did not come out whole (is the target across the faces?)');
    ctx.state.setBody(bid, { ...rec, shape: ok });
    ctx.result.modified.push(bid);
  }
}

// --- 0.113.0 c118f ---
/**
 * Replace Face to a surface body: each picked face pushed far along its outward normal (the column over it); the body
 * grows by what of the column lies between the face and the surface, and loses what of itself lies past the surface in
 * that column. The surface must cross the column all round (else the body does not come out whole).
 */
function replaceToSurface(ctx, f, by, surf) {
  const size = modelSize(ctx) * 2 + 10;
  const O = oc();
  for (const [bid, idx] of by) {
    const rec = ctx.state.body(bid);
    const faces = rec.shape.faces.filter((_, i) => idx.has(i));
    let acc = rec.shape;
    try {
      for (const fc of faces) {
        const c = pt(fc.pointOnSurface(0.5, 0.5));
        const d = V.norm(pt(fc.normalAt(c)));
        const prism = (from, len) => {
          const v = new O.gp_Vec(d[0] * len, d[1] * len, d[2] * len);
          const mk = new O.BRepPrimAPI_MakePrism(from.wrapped, v, false, true);
          const out = orient(R.cast(mk.Shape())); mk.delete(); v.delete();
          return out;
        };
        // a point in a solid: a speck of a cube round it shares volume with it (the distance tool cannot say inside)
        const on = (q, shape) => {
          const e = 2e-5;
          const b = bboxOf(shape);
          if ([0, 1, 2].some((k) => q[k] < b.min[k] - 1e-9 || q[k] > b.max[k] + 1e-9)) return false;
          const speck = R.makeBox([q[0] - e, q[1] - e, q[2] - e], [q[0] + e, q[1] + e, q[2] + e]);
          try { return volumeOf(shape.intersect(speck)) > 1e-18; } catch (err) { if (isFatal(err)) throw err; return false; }
        };
        // the whole column through the body, cut by the surface: the piece holding a point far back behind the face is
        // the body's side (kept); the rest lies past the surface (cut off)
        const whole = explodeSolids(splitWith([prism(fc.clone().translate(-d[0] * size, -d[1] * size, -d[2] * size), 2 * size).wrapped], [surf.wrapped]));
        if (whole.length < 2) throw new Error('The target surface does not cross over the face: extend the surface or pick another face');
        const deep = V.sub(c, V.mul(d, size * 0.9)), outside = V.add(c, V.mul(d, 1e-3));
        const near = whole.find((p) => on(deep, p));
        if (!near) throw new Error('Replace Face failed');
        // grown: the column out from the face up to the surface, when the surface lies out past the face
        if (on(outside, near)) {
          const out = explodeSolids(splitWith([prism(fc.clone(), size).wrapped], [surf.wrapped]));
          const grow = out.find((p) => on(outside, p));
          if (grow) acc = acc.fuse(grow);
        }
        for (const p of whole) if (p !== near) acc = acc.cut(p);
      }
      try { acc = acc.simplify ? acc.simplify() : acc; } catch { /* keep */ }
    } catch (e) { if (isFatal(e)) throw e; throw new Error(e.message?.startsWith('The target') ? e.message : 'Replace Face failed'); }
    const pieces = explodeSolids(acc).filter((p) => volumeOf(p) > 1e-12);
    const ok = pieces.length === 1 ? good(pieces[0]) : null;
    if (!ok) throw new Error('Replace Face failed: the body did not come out whole (does the surface cross over the faces all round?)');
    ctx.state.setBody(bid, { ...rec, shape: ok });
    ctx.result.modified.push(bid);
  }
}
// --- end 0.113.0 c118f ---
