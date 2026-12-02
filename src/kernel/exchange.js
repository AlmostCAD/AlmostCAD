// (0.113.0 c114i) CAD files besides STEP's single part, in the geometry engine: IGES read and written (src/io/iges.js
// parses and writes the text; here the entities become OpenCascade faces sewn into solids, and solids become trimmed
// B-spline surfaces), BREP (OpenCascade's own text format, read and written by the engine itself), and STEP
// assemblies brought in as components with their names and placements (src/io/stepAssembly.js finds the tree; each
// part is read once and placed as often as it is used).
//
// The Insert / Open feature stays type 'import' (saves before 0.113 are STEP with no `format`, and read exactly as before).
//   format 'step' | 'iges' | 'brep'; units 'file' (the file's own) or in / mm / cm / m / ft (IGES with none, BREP);
//   assembly: true = a STEP assembly's tree as components (set by Insert when the tree reads right).
import { R, V, isValidShape, transformShape, massProps, bboxOf, keepShapes, isFatal } from './occ.js';
import { readStep } from './step.js';
import { importStep } from './features/solid.js';
import { parseIges, igesCurve, igesSurface, igesWriter } from '../io/iges.js';
import { knotMults, lineNurbs, arcNurbs, reverseCurve, revolveNurbs, extrudeNurbs, planeNurbs, recognizeCurve, recognizeSurface, curvePoint, surfacePoint, circleThrough } from '../io/nurbs.js';
import { readStepAssembly, assemblyCounts, mulMat4 } from '../io/stepAssembly.js';
import { unitScale, isUnit } from '../io/formats.js';

const oc = () => R.getOC();

// ------------------------------------------------------------------ OpenCascade from NURBS
function bsplineCurve(c) {
  const o = oc();
  const { knots, mults } = knotMults(c.knots);
  const P = new o.NCollection_Array1_gp_Pnt(1, c.poles.length);
  c.poles.forEach((p, i) => P.SetValue(i + 1, new o.gp_Pnt(p[0], p[1], p[2])));
  const W = new o.NCollection_Array1_double(1, c.weights.length);
  c.weights.forEach((w, i) => W.SetValue(i + 1, w));
  const K = new o.NCollection_Array1_double(1, knots.length);
  knots.forEach((k, i) => K.SetValue(i + 1, k));
  const M = new o.NCollection_Array1_int(1, mults.length);
  mults.forEach((m, i) => M.SetValue(i + 1, m));
  return new o.Geom_BSplineCurve(P, W, K, M, c.deg, false, true);
}

function bsplineSurface(s) {
  const o = oc();
  const nu = s.poles.length, nv = s.poles[0].length;
  const P = new o.NCollection_Array2_gp_Pnt(1, nu, 1, nv);
  const W = new o.NCollection_Array2_double(1, nu, 1, nv);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const p = s.poles[i][j]; P.SetValue(i + 1, j + 1, new o.gp_Pnt(p[0], p[1], p[2])); W.SetValue(i + 1, j + 1, s.weights[i][j]); }
  const ku = knotMults(s.knotsU), kv = knotMults(s.knotsV);
  const arr = (xs, T) => { const a = new T(1, xs.length); xs.forEach((x, i) => a.SetValue(i + 1, x)); return a; };
  return new o.Geom_BSplineSurface(P, W, arr(ku.knots, o.NCollection_Array1_double), arr(kv.knots, o.NCollection_Array1_double), arr(ku.mults, o.NCollection_Array1_int), arr(kv.mults, o.NCollection_Array1_int), s.degU, s.degV, false, false);
}

/** A recognized surface (nurbs.js recognizeSurface) as the kernel's own kind of surface; null for none (planes: faceOf). */
function analyticSurface(k) {
  if (!k || k.plane) return null;
  const o = oc();
  const ax = (q) => new o.gp_Ax3(new o.gp_Pnt(...q.o), new o.gp_Dir(...q.z), new o.gp_Dir(...q.x));
  try {
    if (k.cylinder) return new o.Geom_CylindricalSurface(ax(k.cylinder), k.cylinder.r);
    if (k.cone && Math.abs(k.cone.angle) > 1e-9 && Math.abs(k.cone.angle) < Math.PI / 2 - 1e-9 && k.cone.r >= 0) return new o.Geom_ConicalSurface(ax(k.cone), k.cone.angle, k.cone.r);
    if (k.sphere) return new o.Geom_SphericalSurface(ax(k.sphere), k.sphere.r);
  } catch (e) { if (isFatal(e)) throw e; }
  return null;
}
/** A NURBS piece as an edge (only its range when it carries one): a line or a circle when it is one. */
function edgeOf(c) {
  const o = oc();
  const k = recognizeCurve(c);
  const P = (p) => new o.gp_Pnt(p[0], p[1], p[2]);
  if (k?.line) { const mk = new o.BRepBuilderAPI_MakeEdge(P(k.line[0]), P(k.line[1])); return mk.IsDone() ? mk.Edge() : null; }
  if (k?.circle) {
    const q = k.circle;
    const circ = new o.gp_Circ(new o.gp_Ax2(P(q.c), new o.gp_Dir(...q.n), new o.gp_Dir(...q.x)), q.r);
    const mk = q.full ? new o.BRepBuilderAPI_MakeEdge(circ) : new o.BRepBuilderAPI_MakeEdge(circ, P(q.a), P(q.b));
    if (mk.IsDone()) return mk.Edge();
  }
  const g = bsplineCurve(c);
  const a = c.range ? c.range[0] : c.knots[0], b = c.range ? c.range[1] : c.knots[c.knots.length - 1];
  const mk = new o.BRepBuilderAPI_MakeEdge(g, a, b);
  if (!mk.IsDone()) return null;
  return mk.Edge();
}

/** Edges in a closed loop as a wire (in the order given; an edge that does not join is left out and counted). */
function wireOf(edges) {
  const o = oc();
  const mw = new o.BRepBuilderAPI_MakeWire();
  let missed = 0;
  for (const e of edges) { if (!e) { missed++; continue; } mw.Add(e); if (!mw.IsDone()) missed++; }
  if (!mw.IsDone()) return null;
  return { wire: mw.Wire(), missed };
}

/**
 * An untrimmed patch as a face: the patch itself (exact, and only as far as it goes: a dome is not a whole ball).
 */
function naturalFace(nurbs) {
  const o = oc();
  try { const f = turnedFace(nurbs); if (f) return f; } catch (e) { if (isFatal(e)) throw e; }
  return new o.BRepBuilderAPI_MakeFace(bsplineSurface(nurbs), 1e-7);
}

/**
 * A patch turned about an axis (a ball, a ring, a dome, a cone, a tube): its first edge across the turn turned by the
 * engine, so it comes back as the engine's own sphere, torus, cone or cylinder with its seams and points where they
 * belong. -> a { Face(), IsDone() } maker, or null when the patch is not one turned about an axis.
 */
function turnedFace(s) {
  const o = oc();
  const u0 = s.knotsU[0], u1 = s.knotsU.at(-1), v0 = s.knotsV[0], v1 = s.knotsV.at(-1);
  const N = 12;
  for (const turnU of [true, false]) {
    // the turning lines (one per value across): circles about one axis
    const line = (w) => Array.from({ length: N + 1 }, (_, i) => (turnU ? surfacePoint(s, u0 + (u1 - u0) * i / N, w) : surfacePoint(s, w, v0 + (v1 - v0) * i / N)));
    const [a0, a1] = turnU ? [v0, v1] : [u0, u1];
    const lines = [0.13, 0.5, 0.87].map((k) => line(a0 + (a1 - a0) * k));
    const circles = lines.map((ps) => circleThrough(ps[0], ps[N >> 1], ps[N]) || circleThrough(ps[0], ps[N >> 2], ps[(3 * N) >> 2]));
    if (circles.some((c) => !c)) continue;
    const size = Math.max(...circles.map((c) => c.r), 1e-9);
    const A = circles[0].n;
    if (!circles.every((c, k) => Math.abs(Math.abs(V.dot(c.n, A)) - 1) < 1e-7 && V.len(cross3(V.sub(c.c, circles[0].c), A)) < 1e-7 * size
      && lines[k].every((p) => Math.abs(V.len(V.sub(p, c.c)) - c.r) < 1e-7 * size))) continue;
    // how far it turns, measured along the first line (the way the patch runs)
    const C = circles[0].c, ps = lines[0];
    let ang = 0;
    for (let i = 1; i <= N; i++) {
      const a = V.sub(ps[i - 1], V.add(C, V.mul(A, V.dot(V.sub(ps[i - 1], C), A)))), b = V.sub(ps[i], V.add(C, V.mul(A, V.dot(V.sub(ps[i], C), A))));
      ang += Math.atan2(V.dot(cross3(a, b), A), V.dot(a, b));
    }
    if (!(Math.abs(ang) > 1e-9)) return null;
    const full = Math.abs(Math.abs(ang) - 2 * Math.PI) < 1e-7;
    // the first edge across the turn, exactly (a clamped patch's first row of poles)
    const row = turnU ? { deg: s.degV, knots: s.knotsV, poles: s.poles[0], weights: s.weights[0] }
      : { deg: s.degU, knots: s.knotsU, poles: s.poles.map((r) => r[0]), weights: s.weights.map((r) => r[0]) };
    const e = edgeOf(row);
    if (!e) return null;
    const axis = new o.gp_Ax1(new o.gp_Pnt(...C), new o.gp_Dir(...(ang < 0 ? V.mul(A, -1) : A)));
    const mk = full ? new o.BRepPrimAPI_MakeRevol(e, axis, false) : new o.BRepPrimAPI_MakeRevol(e, axis, Math.abs(ang), false);
    if (!mk.IsDone()) return null;
    const faces = [];
    const ex = new o.TopExp_Explorer(mk.Shape(), o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; ex.More(); ex.Next()) faces.push(o.TopoDS.Face(ex.Current()));
    if (faces.length !== 1) return null;
    return { IsDone: () => true, Face: () => faces[0], Add: () => {}, turned: true };
  }
  return null;
}

/** A face on a surface ({nurbs} or {plane}) bounded by wires (the first the outside); fixed up by the kernel's healer. */
function faceOf(surf, wires) {
  const o = oc();
  let mf;
  if (surf.nurbs && wires.length) {
    const k = recognizeSurface(surf.nurbs);
    if (k?.plane) surf = { plane: k.plane };
  }
  if (surf.plane) {
    if (!wires.length) return null;
    const pln = new o.gp_Pln(new o.gp_Pnt(...surf.plane.o), new o.gp_Dir(...surf.plane.n));
    mf = new o.BRepBuilderAPI_MakeFace(pln, wires[0], true);
  } else {
    if (wires.length) mf = new o.BRepBuilderAPI_MakeFace(analyticSurface(recognizeSurface(surf.nurbs)) || bsplineSurface(surf.nurbs), wires[0], true);
    else mf = naturalFace(surf.nurbs);
  }
  for (const w of wires.slice(1)) mf.Add(w);
  if (!mf.IsDone()) return null;
  // the engine's own turned face is right as it is (the healer cuts a ring's seams apart)
  if (mf.turned) return mf.Face();
  const fix = new o.ShapeFix_Face(mf.Face());
  try { fix.Perform(new o.Message_ProgressRange()); } catch (e) { if (isFatal(e)) throw e; }
  return fix.Face();
}

/** Every edge of the face a seam of it or a point: it closes on itself. */
function closedOnItself(face) {
  const o = oc();
  const ex = new o.TopExp_Explorer(face, o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
  let n = 0;
  for (; ex.More(); ex.Next()) {
    const e = o.TopoDS.Edge(ex.Current());
    if (!o.BRep_Tool.Degenerated(e) && !o.BRep_Tool.IsClosed(e, face)) return false;
    n++;
  }
  return n > 0;
}

/** A closed shell as a valid solid with its inside in, else null (the fixer only when it needs one: it spoils a ring). */
function solidOf(sh) {
  const o = oc();
  const ms = new o.BRepBuilderAPI_MakeSolid(sh);
  if (!ms.IsDone()) return null;
  const good = (s) => { const v = massProps(s).volume; return Number.isFinite(v) && Math.abs(v) > 1e-12 && isValidShape(s) ? (v < 0 ? R.cast(s.wrapped.Reversed()) : s) : null; };
  const plain = good(R.cast(ms.Solid()));
  if (plain) return plain;
  const fx = new o.ShapeFix_Solid(ms.Solid());
  fx.Perform(new o.Message_ProgressRange());
  return good(R.cast(fx.Solid()));
}

/** Faces sewn into shells, closed shells made solids. -> one shape (a compound when there are several). */
export function sewFaces(faces, tol) { // (c120m: exported for Convert Mesh's Prismatic method)
  const o = oc();
  if (!faces.length) throw new Error('No surfaces could be read');
  const out = [];
  // a face closed on itself (every edge a seam or a point: a ball, a ring) is a solid alone, kept out of the sewing
  // (which cuts a ring's two seams apart)
  const rest = [];
  for (const f of faces) {
    let solid = null;
    if (closedOnItself(f)) {
      try {
        const b = new o.TopoDS_Builder();
        const sh = new o.TopoDS_Shell();
        b.MakeShell(sh);
        b.Add(sh, f);
        solid = solidOf(sh);
      } catch (e) { if (isFatal(e)) throw e; }
    }
    if (solid) out.push(solid); else rest.push(f);
  }
  if (!rest.length) return out.length === 1 ? out[0] : R.compoundShapes(out);
  const sew = new o.BRepBuilderAPI_Sewing(tol, true, true, true, false);
  for (const f of rest) sew.Add(f);
  sew.Perform(new o.Message_ProgressRange());
  const sewn = sew.SewedShape();
  const shells = [];
  const ex = new o.TopExp_Explorer(sewn, o.TopAbs_ShapeEnum.TopAbs_SHELL, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) shells.push(o.TopoDS.Shell(ex.Current()));
  for (const sh of shells) {
    let solid = null;
    try { solid = solidOf(sh); } catch (e) { if (isFatal(e)) throw e; }
    out.push(solid || R.cast(sh));
  }
  // faces that joined no shell
  const fx2 = new o.TopExp_Explorer(sewn, o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHELL);
  for (; fx2.More(); fx2.Next()) out.push(R.cast(fx2.Current()));
  return out.length === 1 ? out[0] : R.compoundShapes(out);
}

// ------------------------------------------------------------------ IGES in
/**
 * An IGES file as one shape in inches: trimmed surfaces (144), bounded ones (143), solids (186 with its shells, faces,
 * loops and edges) and B-spline surfaces standing alone, sewn into solids where they close. units: 'file' (the file's
 * own) or a unit to read its numbers in instead. -> { shape, read, skipped }.
 */
export function readIges(text, { units = 'file' } = {}) {
  const file = parseIges(text);
  if (units !== 'file' && isUnit(units)) file.global.unitScale = unitScale(units) / (file.global.modelScale || 1);
  const E = file.entities;
  const faces = [];
  let skipped = 0, read = 0;
  const curveEdges = (de, reversed = false) => {
    const pieces = igesCurve(file, de);
    if (!pieces) return null;
    const list = reversed ? pieces.slice().reverse().map(reverseCurve) : pieces;
    return list.map(edgeOf);
  };
  const boundaryEdges = (de, surf) => {
    // 142: a curve on the surface: its model-space curve (CPTR) when it has one, else its parameter-space curve
    // (BPTR) carried onto a B-spline surface, point by point
    const b = E.get(de);
    if (!b) return null;
    if (b.type !== 142) return curveEdges(de);
    const cptr = b.params[3];
    if (cptr) return curveEdges(cptr);
    const bptr = b.params[2];
    if (!bptr || !surf?.nurbs) return null;
    const pieces = igesCurve(file, bptr, 0, { param: true });
    if (!pieces) return null;
    return pieces.map((c) => {
      const a = c.range ? c.range[0] : c.knots[0], z = c.range ? c.range[1] : c.knots[c.knots.length - 1];
      const n = c.deg === 1 && c.poles.length === 2 ? 1 : 48;
      const poles = [];
      for (let i = 0; i <= n; i++) { const uv = curvePoint(c, a + (z - a) * i / n); poles.push(surfacePoint(surf.nurbs, uv[0], uv[1])); }
      return edgeOf({ deg: 1, knots: [0, ...poles.map((_, i) => i / n), 1], poles, weights: poles.map(() => 1) });
    });
  };
  const tryFace = (surfDe, loopDes, natural = false) => {
    try {
      const surf = igesSurface(file, surfDe);
      if (!surf) { skipped++; return; }
      const wires = [];
      for (const ld of loopDes) {
        const edges = boundaryEdges(ld, surf);
        if (!edges) { skipped++; return; }
        const w = wireOf(edges);
        if (!w) { skipped++; return; }
        wires.push(w.wire);
      }
      if (!wires.length && (!natural || surf.plane)) { skipped++; return; }
      const f = faceOf(surf, wires);
      if (f) { faces.push(f); read++; } else skipped++;
    } catch (e) {
      if (isFatal(e)) throw e;
      skipped++;
    }
  };
  for (const e of E.values()) {
    if (e.dependent && e.type !== 186) continue;
    if (e.type === 144) {
      const [pts, n1, n2, pto, ...pti] = e.params;
      tryFace(pts, [...(n1 ? [pto] : []), ...pti.slice(0, n2 || 0)], !n1);
    } else if (e.type === 143) {
      const [, sptr, n, ...bdes] = e.params;
      // 141 boundaries: model-space curves listed in each
      const loops = bdes.slice(0, n).map((b) => {
        const bb = E.get(b);
        if (!bb || bb.type !== 141) return null;
        const [, , , cnt, ...rest] = bb.params;
        const edges = [];
        let k = 0;
        for (let i = 0; i < cnt; i++) {
          const cde = rest[k], sense = rest[k + 1], k2 = rest[k + 2];
          k += 3 + (k2 || 0);
          const es = curveEdges(cde, sense === 2);
          if (!es) return null;
          edges.push(...es);
        }
        return edges;
      });
      try {
        const surf = igesSurface(file, sptr);
        const wires = loops.map((l) => (l ? wireOf(l)?.wire : null));
        if (!surf || wires.some((w) => !w)) { skipped++; continue; }
        const f = faceOf(surf, wires);
        if (f) { faces.push(f); read++; } else skipped++;
      } catch (err) { if (isFatal(err)) throw err; skipped++; }
    } else if (e.type === 128 && !e.dependent) {
      tryFace(e.de, [], true);
    } else if (e.type === 186) {
      // manifold solid: its shell's faces (510), each face's loops (508) of edges (504)
      const shell = E.get(e.params[0]);
      if (!shell || shell.type !== 514) { skipped++; continue; }
      const nf = shell.params[0];
      for (let i = 0; i < nf; i++) {
        const face = E.get(shell.params[1 + i * 2]);
        if (!face || face.type !== 510) { skipped++; continue; }
        const [sde, nl, , ...lds] = face.params;
        try {
          const surf = igesSurface(file, sde);
          if (!surf) { skipped++; continue; }
          const wires = [];
          let bad = false;
          for (const ld of lds.slice(0, nl)) {
            const loop = E.get(ld);
            if (!loop || loop.type !== 508) { bad = true; break; }
            const p = loop.params;
            const n = p[0];
            const edges = [];
            let k = 1;
            for (let j = 0; j < n && !bad; j++) {
              const [type, list, ndx, orient, k2] = p.slice(k, k + 5);
              k += 5 + (k2 || 0) * 2;
              if (type !== 0) continue; // a vertex loop
              const el = E.get(list);
              if (!el || el.type !== 504) { bad = true; break; }
              const cde = el.params[1 + (ndx - 1) * 5];
              const es = curveEdges(cde, orient === 0);
              if (!es) { bad = true; break; }
              edges.push(...es);
            }
            const w = !bad ? wireOf(edges) : null;
            if (!w) { bad = true; break; }
            wires.push(w.wire);
          }
          if (bad || !wires.length) { skipped++; continue; }
          const f = faceOf(surf, wires);
          if (f) { faces.push(f); read++; } else skipped++;
        } catch (err) { if (isFatal(err)) throw err; skipped++; }
      }
    }
  }
  if (!faces.length) throw new Error(skipped ? `No surfaces of this IGES file could be read (${skipped} left out)` : 'This IGES file has no surfaces or solids in it (only curves or drawing items)');
  // sewn at ten times the file's own resolution, between 0.00001" and 0.001"
  const tol = Math.min(1e-3, Math.max(1e-5, (file.global.resolution || 1e-6) * file.global.unitScale * 10));
  const unit = { IN: 'in', MM: 'mm', FT: 'ft', M: 'm', CM: 'cm', UM: 'um' }[file.global.unitName] || null;
  return { shape: sewFaces(faces, tol), read, skipped, unit };
}

// ------------------------------------------------------------------ IGES out
const pnt = (p) => [p.X(), p.Y(), p.Z()];
const dir = (d) => [d.X(), d.Y(), d.Z()];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** An Adaptor3d curve between u0 and u1 as exact NURBS (lines, circles, ellipses, B-splines), else a fine polyline. */
function curveNurbs(ad, u0, u1) {
  const o = oc();
  const T = o.GeomAbs_CurveType;
  const t = ad.GetType();
  if (t === T.GeomAbs_Line) return lineNurbs(pnt(ad.Value(u0)), pnt(ad.Value(u1)));
  if (t === T.GeomAbs_Circle || t === T.GeomAbs_Ellipse) {
    const isC = t === T.GeomAbs_Circle;
    const g = isC ? ad.Circle() : ad.Ellipse();
    const ax = g.Position();
    const X = dir(ax.XDirection()), Y = dir(ax.YDirection()), c = pnt(g.Location());
    return isC ? arcNurbs(c, X, Y, g.Radius(), u0, u1) : arcNurbs(c, X, Y, g.MajorRadius(), u0, u1, g.MinorRadius());
  }
  if (t === T.GeomAbs_BSplineCurve) {
    let b = ad.BSpline();
    if (b.IsPeriodic()) { b = new o.Geom_BSplineCurve(b); b.SetNotPeriodic(); }
    const poles = [], weights = [], knots = [];
    for (let i = 1; i <= b.NbPoles(); i++) { poles.push(pnt(b.Pole(i))); weights.push(b.Weight(i)); }
    for (let i = 1; i <= b.NbKnots(); i++) for (let m = 0; m < b.Multiplicity(i); m++) knots.push(b.Knot(i));
    return { deg: b.Degree(), knots, poles, weights, range: [u0, u1] };
  }
  // anything else: 64 straight pieces along it
  const n = 64, poles = [];
  for (let i = 0; i <= n; i++) poles.push(pnt(ad.Value(u0 + (u1 - u0) * i / n)));
  const knots = [0, ...poles.map((_, i) => i / n), 1];
  return { deg: 1, knots, poles, weights: poles.map(() => 1) };
}

/**
 * Where a surface turned about an axis has its axis, from points on it (the bindings have no torus or cone of their
 * own to ask): the circle at v through u = 0, a quarter and a half turn. -> { C (on the axis), A (the axis, the way u
 * turns) } or null when that circle has no size (a cone's tip).
 */
function turnAxis(ad, v) {
  const P = (u) => pnt(ad.Value(u, v));
  const p0 = P(0), p1 = P(Math.PI / 2), p2 = P(Math.PI);
  const C = V.mul(V.add(p0, p2), 0.5);
  const a = V.sub(p0, C), b = V.sub(p1, C);
  const n = cross3(a, b);
  const l = V.len(n);
  if (!(V.len(a) > 1e-9) || !(l > 1e-12)) return null;
  return { C, A: V.mul(n, 1 / l) };
}

/** A face's surface over its own bounds as exact NURBS where the kind allows, else a fine grid. exact: the patch is the
 * face's whole parameter box (so a face that covers its box can be written as the patch alone). */
function surfaceNurbs(face) {
  const o = oc();
  const ad = new o.BRepAdaptor_Surface(face, true);
  const S = o.GeomAbs_SurfaceType;
  const t = ad.GetType();
  const { UMin: u0, UMax: u1, VMin: v0, VMax: v1 } = o.BRepTools.UVBounds(face, 0, 0, 0, 0);
  const frame = (ax) => {
    const X = dir(ax.XDirection()), Y = dir(ax.YDirection()), O = pnt(ax.Location());
    return { O, X, Y, A: cross3(X, Y) };
  };
  const exact = (s) => ({ ...s, exact: true });
  const revolve = (O, A, X, merid) => exact(revolveNurbs(merid, O, A, u0, u1));
  try {
    if (t === S.GeomAbs_Plane) { const f = frame(ad.Plane().Position()); return exact(planeNurbs(f.O, f.X, f.Y, u0, u1, v0, v1)); }
    if (t === S.GeomAbs_Cylinder) {
      const c = ad.Cylinder(), f = frame(c.Position()), r = c.Radius();
      const Z = dir(c.Position().Direction());
      const at = (v) => V.add(V.add(f.O, V.mul(f.X, r)), V.mul(Z, v));
      return revolve(f.O, f.A, f.X, lineNurbs(at(v0), at(v1)));
    }
    if (t === S.GeomAbs_Cone) {
      // a cone is a straight line turned: its axis from a circle on it (its tip has none, so a second one is tried)
      const ax = turnAxis(ad, 0) || turnAxis(ad, 1) || turnAxis(ad, -1);
      if (ax) return revolve(ax.C, ax.A, null, lineNurbs(pnt(ad.Value(0, v0)), pnt(ad.Value(0, v1))));
    }
    if (t === S.GeomAbs_Sphere) {
      const s = ad.Sphere(), f = frame(s.Position()), r = s.Radius();
      const Z = dir(s.Position().Direction());
      return { ...revolve(f.O, f.A, f.X, arcNurbs(f.O, f.X, Z, r, v0, v1)), kind: 'sphere' };
    }
    if (t === S.GeomAbs_Torus) {
      // a circle turned about the axis: the axis from the outside circle (v = 0), the tube's circle from u = 0
      const ax = turnAxis(ad, 0);
      if (ax) {
        const out = pnt(ad.Value(0, 0)), inn = pnt(ad.Value(0, Math.PI));
        const c = V.mul(V.add(out, inn), 0.5), r = V.len(V.sub(out, inn)) / 2;
        const X = V.mul(V.sub(out, inn), 1 / (2 * r));
        return { ...revolve(ax.C, ax.A, X, arcNurbs(c, X, ax.A, r, v0, v1)), kind: 'torus' };
      }
    }
    if (t === S.GeomAbs_SurfaceOfRevolution) {
      const ax = ad.AxeOfRevolution();
      const basis = ad.BasisCurve();
      // the whole basis curve turned: the face's own edges trim it
      const { range, ...curve } = curveNurbs(basis, v0, v1);
      return revolveNurbs(curve, pnt(ax.Location()), dir(ax.Direction()), u0, u1);
    }
    if (t === S.GeomAbs_SurfaceOfExtrusion) {
      const D = dir(ad.Direction());
      const { range, ...curve } = curveNurbs(ad.BasisCurve(), u0, u1);
      return extrudeNurbs(curve, D, v0, v1);
    }
    if (t === S.GeomAbs_BSplineSurface) {
      let b = ad.BSpline();
      if (b.IsUPeriodic() || b.IsVPeriodic()) { b = new o.Geom_BSplineSurface(b); if (b.IsUPeriodic()) b.SetUNotPeriodic(); if (b.IsVPeriodic()) b.SetVNotPeriodic(); }
      const nu = b.NbUPoles(), nv = b.NbVPoles();
      const poles = [], weights = [];
      for (let i = 1; i <= nu; i++) { const pr = [], wr = []; for (let j = 1; j <= nv; j++) { pr.push(pnt(b.Pole(i, j))); wr.push(b.Weight(i, j)); } poles.push(pr); weights.push(wr); }
      const knots = (n, k, m) => { const out = []; for (let i = 1; i <= n; i++) for (let r = 0; r < m(i); r++) out.push(k(i)); return out; };
      const s = { degU: b.UDegree(), degV: b.VDegree(), knotsU: knots(b.NbUKnots(), (i) => b.UKnot(i), (i) => b.UMultiplicity(i)), knotsV: knots(b.NbVKnots(), (i) => b.VKnot(i), (i) => b.VMultiplicity(i)), poles, weights };
      const whole = Math.abs(s.knotsU[0] - u0) < 1e-9 && Math.abs(s.knotsU.at(-1) - u1) < 1e-9 && Math.abs(s.knotsV[0] - v0) < 1e-9 && Math.abs(s.knotsV.at(-1) - v1) < 1e-9;
      return whole ? exact(s) : s;
    }
  } catch (e) {
    // a kind of surface the engine cannot describe exactly here: written as the fine grid below, never not at all
    if (isFatal(e)) throw e;
  }
  // anything else (offset, Bezier...): a 24 x 24 grid of flat pieces through points on it
  const n = 24, poles = [], weights = [];
  for (let i = 0; i <= n; i++) {
    const pr = [];
    for (let j = 0; j <= n; j++) pr.push(pnt(ad.Value(u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * j / n)));
    poles.push(pr); weights.push(pr.map(() => 1));
  }
  const k = [0, ...Array.from({ length: n + 1 }, (_, i) => i / n), 1];
  return { degU: 1, degV: 1, knotsU: k, knotsV: k, poles, weights };
}

/**
 * A face that is its surface's whole parameter box with a point or a second seam on its edge (a ball, a ring, a dome,
 * a cone to its tip): its edges in model space (a seam there and back, a point left out) cannot say which side of them
 * the face is, so it is written as its untrimmed patch.
 */
function isNatural(face, patch) {
  if (!patch.exact) return false;
  const round = patch.kind === 'sphere' || patch.kind === 'torus';
  const o = oc();
  let degenerate = false, seams = 0;
  const ex = new o.TopExp_Explorer(face, o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const e = o.TopoDS.Edge(ex.Current());
    if (o.BRep_Tool.Degenerated(e)) degenerate = true;
    else if (o.BRep_Tool.IsClosed(e, face)) seams++;
  }
  // a seam is met twice; two seams (a ring) = four; a ball's or a ring's seam alone is enough (no surface of their kind
  // is read back from a trimmed patch)
  if (!degenerate && seams < 4 && !(round && seams >= 2)) return false;
  try {
    const { UMin: u0, UMax: u1, VMin: v0, VMax: v1 } = o.BRepTools.UVBounds(face, 0, 0, 0, 0);
    const mk = new o.BRepBuilderAPI_MakeFace(o.BRep_Tool.Surface(face), u0, u1, v0, v1, 1e-7);
    if (!mk.IsDone()) return false;
    const area = (f) => { const p = R.measureShapeSurfaceProperties(R.cast(f)); const a = p.area; p.delete?.(); return a; };
    const a = area(face), b = area(mk.Face());
    return Math.abs(a - b) <= 1e-6 * Math.max(a, b, 1e-12);
  } catch (e) { if (isFatal(e)) throw e; return false; }
}

/** Edges of a wire in the order they join, each as the wire runs it. */
function orderedEdges(wire) {
  const o = oc();
  const list = [];
  const ex = new o.TopExp_Explorer(wire, o.TopAbs_ShapeEnum.TopAbs_EDGE, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const e = o.TopoDS.Edge(ex.Current());
    if (o.BRep_Tool.Degenerated(e)) continue;
    const ad = new o.BRepAdaptor_Curve(e);
    const u0 = ad.FirstParameter(), u1 = ad.LastParameter();
    let c = curveNurbs(ad, u0, u1);
    const rev = e.Orientation() === o.TopAbs_Orientation.TopAbs_REVERSED;
    if (rev) c = c.range ? { ...reverseCurve(c), range: [c.knots[0] + c.knots[c.knots.length - 1] - c.range[1], c.knots[0] + c.knots[c.knots.length - 1] - c.range[0]] } : reverseCurve(c);
    const a = pnt(ad.Value(rev ? u1 : u0)), b = pnt(ad.Value(rev ? u0 : u1));
    list.push({ c, a, b });
  }
  // chain them end to start
  if (list.length < 2) return list;
  const out = [list.shift()];
  while (list.length) {
    const end = out[out.length - 1].b;
    let k = list.findIndex((x) => V.len(V.sub(x.a, end)) < 1e-5);
    if (k < 0) k = 0;
    out.push(list.splice(k, 1)[0]);
  }
  return out;
}

/** Bodies [{shape, name}] (inches) as IGES text: each face a trimmed surface. unit: 'in' | 'mm' for the file. */
export function writeIges(bodies, { unit = 'in', name = 'AlmostCAD' } = {}) {
  const o = oc();
  const w = igesWriter({ name, unit });
  let faces = 0;
  bodies.forEach((b, bi) => {
    const ex = new o.TopExp_Explorer(b.shape.wrapped, o.TopAbs_ShapeEnum.TopAbs_FACE, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; ex.More(); ex.Next()) {
      const face = o.TopoDS.Face(ex.Current());
      try { faces += writeFace(w, face, b, bi); } catch (e) {
        if (isFatal(e)) throw e;
        throw new Error(`A face of ${b.name || `body ${bi + 1}`} could not be written as IGES (${e.message || e}): export it as STEP instead`);
      }
    }
  });
  if (!faces) throw new Error('Nothing to export');
  return w.text();
}

/** One face as a trimmed surface (or, covering its whole patch, the patch alone). -> 1, or 0 when it has no edges. */
function writeFace(w, face, b, bi) {
  const o = oc();
  const patch = surfaceNurbs(face);
  const label = String(b.name || `BODY${bi + 1}`).replace(/[^\w-]/g, '').slice(0, 8);
  if (isNatural(face, patch)) { w.surface(patch, { alone: true, label, subscript: bi + 1 }); return 1; }
  const sde = w.surface(patch);
  const outer = o.BRepTools.OuterWire(face);
  const loops = [];
  const wx = new o.TopExp_Explorer(face, o.TopAbs_ShapeEnum.TopAbs_WIRE, o.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; wx.More(); wx.Next()) {
    const wire = o.TopoDS.Wire(wx.Current());
    const edges = orderedEdges(wire);
    if (!edges.length) continue;
    const cdes = edges.map((x) => w.curve(x.c, { range: x.c.range || null }));
    const comp = w.composite(cdes);
    if (wire.IsSame(outer)) loops.unshift(comp); else loops.push(comp);
  }
  if (!loops.length) return 0;
  w.trimmed(sde, loops[0], loops.slice(1), { label, subscript: bi + 1 });
  return 1;
}

// ------------------------------------------------------------------ BREP
/** A BREP text as one shape in inches (BREP carries no unit: `units` says what its numbers are, millimeters by default). */
export function readBrep(text, { units = 'mm' } = {}) {
  const o = oc();
  let raw;
  try { raw = o.BRepToolsWrapper.Read(String(text)); } catch (e) { if (isFatal(e)) throw e; raw = null; }
  if (!raw || raw.IsNull()) throw new Error('Not a readable BREP file');
  const s = unitScale(units === 'file' ? 'mm' : units);
  const shape = R.cast(raw);
  return s === 1 ? shape : transformShape(shape, [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
}

/** Bodies as a BREP text, in millimeters (what BREP files are read as unless told otherwise). */
export function writeBrep(shapes) {
  const scaled = shapes.map((s) => transformShape(s, [25.4, 0, 0, 0, 0, 25.4, 0, 0, 0, 0, 25.4, 0, 0, 0, 0, 1]));
  const comp = scaled.length === 1 ? scaled[0] : R.compoundShapes(scaled);
  return oc().BRepToolsWrapper.Write(comp.wrapped);
}

// ------------------------------------------------------------------ STEP assemblies
const PARTS = new Map(); // the parts of an assembly read once: text key -> Map(part key -> [solids])
const solidsOf = (shape) => {
  const s = shape.solids || [];
  return s.length ? s : [shape];
};

/** A STEP assembly's parts read and placed: [{ path: [node names], comp (k), name, shape }] and the components. */
export function stepAssemblyShapes(text, key = null) {
  const tree = readStepAssembly(text);
  if (!tree) return null;
  let parts = key ? PARTS.get(key) : null;
  if (!parts) {
    parts = new Map();
    for (const [k, p] of tree.parts) {
      const shape = readStep(p.text, { units: 'file' });
      const list = solidsOf(shape);
      list.forEach((x) => keepShapes.add(x));
      parts.set(k, list);
    }
    if (key) { PARTS.set(key, parts); if (PARTS.size > 6) PARTS.delete(PARTS.keys().next().value); }
  }
  const s = tree.scale;
  const comps = [];
  const bodies = [];
  const taken = new Map();
  const unique = (n) => { const k = (taken.get(n) || 0) + 1; taken.set(n, k); return k > 1 ? `${n} (${k})` : n; };
  const walk = (node, T, parent) => {
    const k = comps.length;
    // the placement in inches
    const Tin = T.slice();
    Tin[12] *= s; Tin[13] *= s; Tin[14] *= s;
    comps.push({ k, name: unique(node.name || 'Part'), parent, m: Tin });
    if (node.part && parts.has(node.part)) {
      const list = parts.get(node.part);
      list.forEach((sh, i) => bodies.push({ comp: k, name: list.length > 1 ? `${node.name} (${i + 1})` : node.name, shape: sh, m: Tin }));
    }
    for (const ch of node.children) walk(ch.node, mulMat4(T, ch.T), k);
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of tree.roots) walk(r, I, null);
  return { comps, bodies, counts: assemblyCounts(tree) };
}

/**
 * The Insert / Open feature: a STEP (one shape, or with `assembly` its tree as components), an IGES or a BREP file.
 */
export async function importCad(ctx) {
  const f = ctx.f;
  const fmt = f.format || 'step';
  if (fmt === 'step' && !f.assembly) return importStep(ctx);
  if (!f.data) throw new Error(`The ${fmt.toUpperCase()} file of this import is missing from the design`);
  const st = ctx.state;
  const owner = f.comp && st.comps.has(f.comp) ? f.comp : null;
  if (fmt === 'step') {
    const a = stepAssemblyShapes(f.data, f.akey || null);
    if (!a) return importStep(ctx);
    // each product a component (the file's top one in the active component), each part's solids in its own
    const ids = a.comps.map((c) => `${f.id}#${c.k}`);
    for (const c of a.comps) st.comps.set(ids[c.k], { id: ids[c.k], name: c.name, parent: c.parent === null ? owner : ids[c.parent], m: c.m });
    a.bodies.forEach((b, i) => {
      const id = i === 0 ? f.id : `${f.id}~${i}`;
      ctx.state.setBody(id, { shape: transformShape(b.shape, b.m), kind: 'solid', meta: { imported: b.name }, nameHint: b.name, comp: ids[b.comp] });
      ctx.result.created.push(id);
    });
    return;
  }
  const shape = fmt === 'iges' ? readIges(f.data, { units: f.units || 'file' }).shape : readBrep(f.data, { units: f.units && f.units !== 'file' ? f.units : 'mm' });
  const solids = shape.solids?.length ? shape.solids : [];
  const list = solids.length ? solids : [shape];
  list.forEach((s, k) => {
    const id = k === 0 ? f.id : `${f.id}~${k}`;
    ctx.state.setBody(id, { shape: s, kind: 'solid', meta: { imported: f.fileName || f.name }, nameHint: list.length > 1 ? `${f.fileName || f.name} (${k + 1})` : (f.fileName || f.name) });
    ctx.result.created.push(id);
  });
  if (fmt === 'iges' && !solids.length) ctx.warnings.push('The IGES surfaces did not close into a solid: they came in as surfaces (export solids, or check the file)');
}

export const EXCHANGE_FEATURES = { import: importCad };

// ------------------------------------------------------------------ handlers
export function addExchangeHandlers(handlers, stateAt) {
  const bodiesAt = (index, ids) => {
    const st = stateAt(index);
    const out = [];
    for (const [id, rec] of st.bodies) if (!rec.gone && (!ids || ids.includes(id))) out.push({ id, shape: rec.shape, name: rec.nameHint || id });
    if (!out.length) throw new Error('Nothing to export');
    return out;
  };
  handlers.exportIGES = ({ index, ids = null, unit = 'in', name = 'AlmostCAD', names = null }) => {
    const list = bodiesAt(index, ids).map((b) => ({ ...b, name: names?.[b.id] || b.name }));
    return { text: writeIges(list, { unit, name }) };
  };
  handlers.exportBREP = ({ index, ids = null }) => ({ text: writeBrep(bodiesAt(index, ids).map((b) => b.shape)) });

  /**
   * A CAD file checked before it goes in: { solids, bbox, assembly: {parts, instances, components} | null, read,
   * skipped }. A STEP assembly's tree is kept only when the parts placed come to what the whole file reads as.
   */
  handlers.inspectCad = async ({ text, format = 'step', units = 'file' }) => {
    if (format === 'iges') {
      const r = readIges(text, { units });
      return { solids: r.shape.solids?.length ?? 0, bbox: bboxOf(r.shape), read: r.read, skipped: r.skipped, unit: r.unit };
    }
    if (format === 'brep') {
      const s = readBrep(text, { units: units === 'file' ? 'mm' : units });
      return { solids: s.solids?.length ?? 0, bbox: bboxOf(s) };
    }
    const whole = readStep(text, { units: 'file' });
    const out = { solids: whole.solids?.length ?? 0, bbox: bboxOf(whole), assembly: null };
    let a = null;
    try { a = stepAssemblyShapes(text); } catch (e) { if (isFatal(e)) throw e; a = null; }
    if (a && a.counts.components > 1) {
      // the tree is right when its placed parts fill the same box and volume as the file read whole
      let vol = 0, bb = null;
      for (const b of a.bodies) {
        const s = transformShape(b.shape, b.m);
        try { vol += Math.abs(massProps(s).volume); } catch { /* */ }
        const x = bboxOf(s);
        bb = bb ? { min: bb.min.map((v, i) => Math.min(v, x.min[i])), max: bb.max.map((v, i) => Math.max(v, x.max[i])) } : x;
      }
      let whole0 = 0;
      for (const s of solidsOf(whole)) { try { whole0 += Math.abs(massProps(s).volume); } catch { /* */ } }
      const size = Math.max(1e-9, ...out.bbox.max.map((v, i) => v - out.bbox.min[i]));
      const boxOk = bb && bb.min.every((v, i) => Math.abs(v - out.bbox.min[i]) < 1e-3 * size + 1e-6) && bb.max.every((v, i) => Math.abs(v - out.bbox.max[i]) < 1e-3 * size + 1e-6);
      const volOk = Math.abs(vol - whole0) <= 1e-3 * Math.max(whole0, 1e-9) + 1e-9;
      if (boxOk && volOk) out.assembly = a.counts;
    }
    return out;
  };
}
