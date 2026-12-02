// Sheet metal topology helpers: oriented face geometry (plane / cylinder), edge geometry and sampling,
// face adjacency through shared edges, and point-on-face tests. All vectors are plain [x,y,z] arrays.
import { R, V, OC } from '../occ.js';

const EPS = 1e-9;

/** Unit vector of a replicad Vector (and free it). */
function vecOf(v) { const a = [v.x, v.y, v.z]; v.delete?.(); return a; }

/**
 * Oriented geometry of a face: {type:'plane', o, n} or {type:'cyl', o (axis point), ax, r, convex}.
 * `n` / `convex` follow the face's material orientation (outward from the solid).
 */
export function faceGeom(face) {
  const ad = new OC.BRepAdaptor_Surface(face.wrapped, true);
  const t = ad.GetType();
  let g = { type: 'other' };
  try {
    if (t === OC.GeomAbs_SurfaceType.GeomAbs_Plane) {
      const pl = ad.Plane();
      const a = pl.Axis();
      const loc = a.Location(), dir = a.Direction();
      const o = [loc.X(), loc.Y(), loc.Z()];
      let n = [dir.X(), dir.Y(), dir.Z()];
      // orientation: compare with the material normal at the face's middle
      const mn = V.norm(vecOf(face.normalAt()));
      if (V.dot(mn, n) < 0) n = V.mul(n, -1);
      g = { type: 'plane', o, n: V.norm(n) };
    } else if (t === OC.GeomAbs_SurfaceType.GeomAbs_Cylinder) {
      const cy = ad.Cylinder();
      const a = cy.Axis();
      const loc = a.Location(), dir = a.Direction();
      const o = [loc.X(), loc.Y(), loc.Z()];
      const ax = V.norm([dir.X(), dir.Y(), dir.Z()]);
      const r = cy.Radius();
      // convex when the material normal points away from the axis
      const c = face.center; const cp = [c.x, c.y, c.z]; c.delete?.();
      const mn = vecOf(face.normalAt());
      // radial direction at the face middle: use the point on surface at mid uv
      const pm = midPoint(face);
      const q = V.sub(pm, o);
      const rad = V.norm(V.sub(q, V.mul(ax, V.dot(q, ax))));
      g = { type: 'cyl', o, ax, r, convex: V.dot(mn, rad) > 0, center: cp };
    }
  } finally {
    ad.delete?.();
  }
  return g;
}

/** A point on the face's surface at the middle of its UV bounds (may lie outside a trimmed face). */
export function midPoint(face) {
  return vecOf(face.pointOnSurface(0.5, 0.5));
}

/** Material normal of a face at a 3D point (unit). */
export function normalAt(face, p) {
  return V.norm(vecOf(face.normalAt(p)));
}

/** Distance from a point to a shape (face / edge / solid). */
export function distTo(shape, p) {
  const v = R.makeVertex(p);
  const dt = new R.DistanceTool();
  try { return dt.distanceBetween(v, shape); } finally { v.delete?.(); dt.delete?.(); }
}

/** Point lies on the face (inside its boundary) within tolerance. */
export function onFace(face, p, tol) { return distTo(face, p) < tol; }

/**
 * Geometry of an edge: {type, hash, a, b (endpoints), closed, len, circle?:{c, r, ax}, line?:{d}}.
 * `sample(n)` returns n+1 points along the edge.
 */
export function edgeGeom(edge) {
  const type = edge.geomType;
  const sp = edge.startPoint, ep = edge.endPoint;
  const g = { type, hash: edge.hashCode, a: [sp.x, sp.y, sp.z], b: [ep.x, ep.y, ep.z], closed: false, len: 0 };
  sp.delete?.(); ep.delete?.();
  try { g.closed = !!edge.isClosed; } catch { /* */ }
  try { g.len = edge.length; } catch { g.len = V.dist(g.a, g.b); }
  if (type === 'LINE') g.line = { d: V.norm(V.sub(g.b, g.a)) };
  if (type === 'CIRCLE') {
    const ad = new OC.BRepAdaptor_Curve(edge.wrapped);
    try {
      const c = ad.Circle();
      const ax = c.Axis();
      const loc = ax.Location(), dir = ax.Direction();
      g.circle = { c: [loc.X(), loc.Y(), loc.Z()], r: c.Radius(), ax: V.norm([dir.X(), dir.Y(), dir.Z()]) };
    } finally { ad.delete?.(); }
  }
  g.sample = (n) => {
    const out = [];
    for (let i = 0; i <= n; i++) { const p = edge.pointAt(i / n); out.push([p.x, p.y, p.z]); p.delete?.(); }
    return out;
  };
  g.mid = () => { const p = edge.pointAt(0.5); const a = [p.x, p.y, p.z]; p.delete?.(); return a; };
  return g;
}

/**
 * Topology table of a solid: faces (with geometry), edges (by hash) and adjacency.
 * Returns {faces:[{face, g, edges:[hash]}], edges: Map(hash -> {edge, g, faces:[faceIdx]})}.
 * Callers must call `dispose()` when done.
 */
export function topology(shape) {
  const faces = shape.faces;
  const fl = [];
  const edges = new Map();
  faces.forEach((face, i) => {
    const g = faceGeom(face);
    const eh = [];
    for (const e of face.edges) {
      const h = e.hashCode;
      eh.push(h);
      let rec = edges.get(h);
      if (!rec) { rec = { edge: e, g: null, faces: [] }; edges.set(h, rec); } else e.delete?.();
      if (!rec.faces.includes(i)) rec.faces.push(i);
    }
    fl.push({ face, g, edges: eh, index: i });
  });
  for (const rec of edges.values()) rec.g = edgeGeom(rec.edge);
  return {
    faces: fl,
    edges,
    dispose() {
      for (const f of fl) f.face.delete?.();
      for (const e of edges.values()) e.edge.delete?.();
    },
  };
}

/** Area of a face. */
export function faceArea(face) {
  try { const p = R.measureShapeSurfaceProperties(face); const a = p.area; p.delete?.(); return a; } catch { return 0; }
}

/** Rotate vector v about unit axis k by angle (radians). */
export function rotVec(v, k, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const kv = V.cross(k, v), kd = V.dot(k, v);
  return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
}
/** Rotate point p about the axis (o, k) by angle (radians). */
export function rotPt(p, o, k, ang) { return V.add(o, rotVec(V.sub(p, o), k, ang)); }

/** Planar quad face from 4 points (convex, in order). */
export function quad(p0, p1, p2, p3) { return R.makePolygon([p0, p1, p2, p3]); }

/**
 * Oriented box: origin corner `o`, unit axes ex, ey, ez and sizes sx, sy, sz (sizes may be negative).
 */
export function box(o, ex, ey, ez, sx, sy, sz) {
  const p0 = o, p1 = V.add(o, V.mul(ex, sx)), p2 = V.add(p1, V.mul(ey, sy)), p3 = V.add(o, V.mul(ey, sy));
  const f = quad(p0, p1, p2, p3);
  return R.basicFaceExtrusion(f, new R.Vector(V.mul(ez, sz)));
}

/** Simplify (unify same-domain faces/edges) but never fail. */
export function tidy(shape) {
  try { return shape.simplify(); } catch { return shape; }
}

export { EPS };
