// (0.113.0 c118f) The kernel's answers for surface analysis and surface tools (worker side, no state of their own):
// - curvatureMesh: a body's display mesh with each point's two principal curvatures (from the face's own surface: the
//   first and second fundamental forms at the point's (u, v)), for the Curvature Map and Minimum Radius;
// - isoCurves: lines of constant u and v on each face, cut to the face (Isocurve analysis);
// - curveComb: points along edges with the curvature there, square to the edge toward its center (Curvature Comb);
// - minRadius: the tightest bend of faces (1 / the largest curvature) and where it is;
// - flatOutline: a Flat Development's cut outline and the lines where its faces met, in the plane's own 2D (DXF).
import { R, V, isFatal } from './occ.js';
import { meshBody } from './mesh.js';

const oc = () => R.getOC();
const XYZ = (p) => [p.X(), p.Y(), p.Z()];
const pt = (v) => { const p = [v.x, v.y, v.z]; v.delete?.(); return p; };

/** The principal curvatures of surface S at (u, v): [k1, k2] with |k1| >= |k2| (signed along the face's normal). */
function principal(S, u, v, sign) {
  const r = S.EvalD2(u, v);
  const Su = XYZ(r.D1U), Sv = XYZ(r.D1V), Suu = XYZ(r.D2U), Svv = XYZ(r.D2V), Suv = XYZ(r.D2UV);
  const E = V.dot(Su, Su), F = V.dot(Su, Sv), G = V.dot(Sv, Sv);
  const nn = V.cross(Su, Sv), ln = V.len(nn);
  if (ln < 1e-14) return [0, 0];
  const N = V.mul(nn, sign / ln);
  const L = V.dot(Suu, N), M = V.dot(Suv, N), Nn = V.dot(Svv, N);
  const den = E * G - F * F;
  if (Math.abs(den) < 1e-18) return [0, 0];
  const K = (L * Nn - M * M) / den, H = (E * Nn - 2 * F * M + G * L) / (2 * den);
  const d = Math.sqrt(Math.max(0, H * H - K));
  const a = H + d, b = H - d;
  return Math.abs(a) >= Math.abs(b) ? [a, b] : [b, a];
}

/** A face's curvature at points of it: { k1, k2 } arrays (planes 0, cylinders and spheres exact; others by projection). */
function faceCurvatures(face, points) {
  const O = oc();
  const t = face.geomType;
  const n = points.length;
  const k1 = new Float32Array(n), k2 = new Float32Array(n);
  if (t === 'PLANE' || !n) return { k1, k2 };
  const F = O.TopoDS.Face(face.wrapped);
  const sign = face.wrapped.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED ? -1 : 1;
  const S = O.BRep_Tool.Surface(F);
  const b = O.BRepTools.UVBounds(F, 0, 0, 0, 0);
  const proj = new O.GeomAPI_ProjectPointOnSurf();
  try {
    proj.Init(S, b.UMin, b.UMax, b.VMin, b.VMax, O.Extrema_ExtAlgo.Extrema_ExtAlgo_Grad);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const g = new O.gp_Pnt(p[0], p[1], p[2]);
      try {
        proj.Perform(g);
        if (!proj.IsDone() || proj.NbPoints() < 1) continue;
        const uv = proj.LowerDistanceParameters(0, 0);
        const [a, c] = principal(S, uv.U, uv.V, sign);
        k1[i] = a; k2[i] = c;
      } catch (e) { if (isFatal(e)) throw e; } finally { g.delete(); }
    }
  } finally { proj.delete(); }
  return { k1, k2 };
}

/**
 * A body's mesh (positions, normals, indices, faceRanges) with every point's principal curvatures k1 (the larger in
 * size) and k2, and the smallest radius found (1 / the largest |k|) with its point.
 */
export function curvatureMesh(shape, quality = 1) {
  const m = meshBody(shape, quality);
  const nv = m.positions.length / 3;
  const k1 = new Float32Array(nv), k2 = new Float32Array(nv);
  const faces = shape.faces;
  const fr = m.faceRanges;
  let best = { k: 0, at: null, face: -1 };
  for (let fi = 0; fi < faces.length; fi++) {
    const s = fr[fi * 2], c = fr[fi * 2 + 1];
    if (s < 0) continue;
    const ids = new Set();
    for (let t = s; t < s + c; t++) ids.add(m.indices[t]);
    const list = [...ids];
    const pts = list.map((i) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]]);
    const k = faceCurvatures(faces[fi], pts);
    list.forEach((vi, j) => {
      k1[vi] = k.k1[j]; k2[vi] = k.k2[j];
      if (Math.abs(k.k1[j]) > best.k) best = { k: Math.abs(k.k1[j]), at: pts[j], face: fi };
    });
  }
  return { mesh: { positions: m.positions, normals: m.normals, indices: m.indices, faceRanges: m.faceRanges }, k1, k2, minRadius: best.k > 1e-9 ? { r: 1 / best.k, at: best.at, face: best.face } : null };
}

/** The tightest radius over faces (at the points of the body's mesh), or null when all are flat. */
export function minRadius(shape, quality = 1) {
  return curvatureMesh(shape, quality).minRadius;
}

/** Lines of constant u and v on each face (nu and nv of each, evenly across the face), cut to the face: [[x, y, z]...]. */
export function isoCurves(shape, nu = 8, nv = 8, dir = 'both') {
  const O = oc();
  const out = [];
  for (const face of shape.faces) {
    const F = O.TopoDS.Face(face.wrapped);
    const S = O.BRep_Tool.Surface(F);
    const b = O.BRepTools.UVBounds(F, 0, 0, 0, 0);
    const lines = [];
    if (dir !== 'v') for (let k = 1; k <= nu; k++) lines.push({ c: S.UIso(b.UMin + ((b.UMax - b.UMin) * k) / (nu + 1)), a: b.VMin, z: b.VMax });
    if (dir !== 'u') for (let k = 1; k <= nv; k++) lines.push({ c: S.VIso(b.VMin + ((b.VMax - b.VMin) * k) / (nv + 1)), a: b.UMin, z: b.UMax });
    for (const L of lines) {
      let mk = null;
      try {
        mk = new O.BRepBuilderAPI_MakeEdge(L.c, L.a, L.z);
        if (!mk.IsDone()) continue;
        const edge = R.cast(mk.Edge());
        const bld = new O.BRepAlgoAPI_Common(edge.wrapped, face.wrapped);
        bld.Build(new O.Message_ProgressRange());
        const inside = bld.IsDone() ? R.cast(bld.Shape()) : null;
        bld.delete();
        for (const e of inside?.edges || []) out.push(sampleEdge(e, 24));
      } catch (e) { if (isFatal(e)) throw e; } finally { mk?.delete(); }
    }
  }
  return out;
}
function sampleEdge(e, n) {
  const pts = [];
  const N = e.geomType === 'LINE' ? 1 : n;
  for (let i = 0; i <= N; i++) pts.push(pt(e.pointAt(i / N)));
  return pts;
}

/**
 * A curve's comb: n + 1 points along it, each with the curvature k there and the unit direction toward its center;
 * a straight piece has k 0. edge: a replicad edge.
 */
export function edgeComb(edge, n = 40) {
  const O = oc();
  const ca = new O.BRepAdaptor_Curve(O.TopoDS.Edge(edge.wrapped));
  const out = [];
  try {
    const t0 = ca.FirstParameter(), t1 = ca.LastParameter();
    for (let i = 0; i <= n; i++) {
      const r = ca.EvalD2(t0 + ((t1 - t0) * i) / n);
      const p = XYZ(r.Point), d1 = XYZ(r.D1), d2 = XYZ(r.D2);
      const sp = V.len(d1);
      const c = V.cross(d1, d2);
      const k = sp > 1e-12 ? V.len(c) / (sp * sp * sp) : 0;
      let nrm = [0, 0, 0];
      if (k > 1e-12) nrm = V.norm(V.cross(c, d1));
      out.push({ p, k, n: nrm });
    }
  } finally { ca.delete(); }
  return out;
}

/**
 * A Flat Development's lines in its plane's 2D (x along frame.x, y along frame.y): the outline (open edges: what is
 * cut) and the lines where its faces meet (bends or roll lines), each a point list.
 */
export function flatOutline(shape, frame) {
  const faces = shape.faces;
  const all = [];
  for (const f of faces) for (const e of f.edges) {
    const hit = all.find((x) => x.e.wrapped.IsSame(e.wrapped));
    if (hit) hit.n++; else all.push({ e, n: 1 });
  }
  const to2 = (p) => { const d = V.sub(p, frame.o); return [V.dot(d, frame.x), V.dot(d, frame.y)]; };
  const outline = [], bends = [], entities = [];
  for (const { e, n } of all) {
    const pts = sampleEdge(e, 64).map(to2);
    (n === 1 ? outline : bends).push(pts);
    entities.push({ ...flatEntity(pts), layer: n === 1 ? 'CUT' : 'BEND' });
  }
  return { outline, bends, entities };
}
// --- 0.116.0 m116 --- a flat piece's edges as the DXF entities a cutting table reads: LINE, ARC, CIRCLE (true arcs,
// not point chains); a curve that is neither stays a polyline
/** One edge's 2D points as a DXF entity: {type: 'LINE', a, b} | {type: 'ARC', c, r, start, end} (degrees, CCW) |
 * {type: 'CIRCLE', c, r} | {type: 'POLYLINE', pts}. */
export function flatEntity(pts) {
  const a = pts[0], b = pts[pts.length - 1];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (pts.length === 2 || (L > 1e-9 && pts.every((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / L < 1e-6))) return { type: 'LINE', a, b };
  const fit = circleFit(pts);
  if (fit && fit.r < 1e4 && fit.dev < Math.max(1e-5, 1e-6 * fit.r)) {
    const span = pts.reduce((m, p) => Math.max(m, Math.hypot(p[0] - a[0], p[1] - a[1])), 0);
    if (L < 1e-6 * Math.max(1, span)) return { type: 'CIRCLE', c: fit.c, r: fit.r };
    // the turn from start to end, followed point by point: counterclockwise as it runs, else the other way round
    const ang = pts.map((p) => Math.atan2(p[1] - fit.c[1], p[0] - fit.c[0]));
    let sweep = 0;
    for (let i = 1; i < ang.length; i++) { let d = ang[i] - ang[i - 1]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; sweep += d; }
    const deg = (x) => (x * 180) / Math.PI;
    const s0 = sweep >= 0 ? ang[0] : ang[ang.length - 1];
    return { type: 'ARC', c: fit.c, r: fit.r, start: deg(s0), end: deg(s0 + Math.abs(sweep)) };
  }
  return { type: 'POLYLINE', pts, closed: false };
}
function circleFit(pts) {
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
// --- end 0.116.0 m116 ---

/** An edge's points (for drawing a sketch curve's or edge's comb on the app side as well). */
export { sampleEdge };
