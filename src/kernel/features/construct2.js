// (0.113.0) More construction: Tangent Plane (on a round face at an angle from a reference plane), Plane Along Path (at
// a proportion or a distance along it), Plane Through Two Edges, Construction Points (at a vertex, where two edges
// meet, at the center of a circle, sphere or torus, where an edge or axis meets a plane) and Axis Perpendicular at
// Point (square to a face through a point on it). Planes go in state.planes, points in state.points, axes in
// state.axes, as the construction before them did.
import { R, V, frameFromNormal, bboxOf } from '../occ.js';
import { cplane as basePlane, caxis as baseAxis } from './solid.js';
import { compOrigin } from './comps.js';
import { measurePath } from '../pathlen.js';
import { pathSegs } from './patterns.js';

const DEG = Math.PI / 180;

/** A point reference read where it is now: xyz, a construction point, an origin, a body corner or round-edge center. */
export function pointOf(ctx, p, what = 'point') {
  if (!p) throw new Error(`Select the ${what}`);
  if (p.kind === 'xyz') return p.p.slice(0, 3);
  if (p.kind === 'cpoint') {
    const q = ctx.state.points.get(p.id);
    if (!q) throw new Error(`The ${what} (a construction point) is missing`);
    return q.slice();
  }
  if (p.kind === 'corigin') return compOrigin(ctx.state, p.comp, 'point');
  if (p.kind === 'origin') return p.comp ? compOrigin(ctx.state, p.comp, 'point') : [0, 0, 0];
  if (p.kind === 'vertex' || p.kind === 'center') {
    let s;
    try { s = ctx.ref.edgeInfo(p.ref || p).sig; } catch { throw new Error(`The ${what} was lost (its part changed)`); }
    if (p.kind === 'center') {
      if (!s.cc) throw new Error(`The ${what} is no longer the center of a round edge`);
      return s.cc.slice(0, 3);
    }
    return (p.at === 'e' ? s.e : s.s).slice(0, 3);
  }
  throw new Error(`The ${what} cannot be read`);
}

/** A straight edge or an axis as a line { o, d } (a round edge is refused). */
function lineOf(ctx, a, what) {
  if (a?.kind === 'edge') {
    const s = ctx.ref.edgeInfo(a.ref || a).sig;
    if (s.t !== 'LINE') throw new Error(`The ${what} must be a straight edge`);
    return { o: s.s, d: V.norm(V.sub(s.e, s.s)) };
  }
  const ax = ctx.ref.axisOf(a);
  return { o: ax.o, d: V.norm(ax.d) };
}

/** The closest points of two lines: { p, q, gap } (null when they are parallel). */
function closest(l1, l2) {
  const w = V.sub(l1.o, l2.o);
  const b = V.dot(l1.d, l2.d), d = V.dot(l1.d, w), e = V.dot(l2.d, w);
  const den = 1 - b * b;
  if (den < 1e-12) return null;
  const s = (b * e - d) / den, t = (e - b * d) / den;
  const p = V.add(l1.o, V.mul(l1.d, s)), q = V.add(l2.o, V.mul(l2.d, t));
  return { p, q, gap: V.dist(p, q) };
}

/** Where a line meets a plane (null when it runs along it). */
function linePlane(l, pl) {
  const den = V.dot(l.d, pl.n);
  if (Math.abs(den) < 1e-12) return null;
  return V.add(l.o, V.mul(l.d, V.dot(V.sub(pl.o, l.o), pl.n) / den));
}

/** The point on a face along a ray from o in direction r (the face's own normal there with it). */
function faceAlong(face, o, r, reach) {
  const oc = R.getOC();
  const e = R.makeLine(o, V.add(o, V.mul(r, reach)));
  const ds = new oc.BRepExtrema_DistShapeShape(e.wrapped, face.wrapped, 1e-7);
  try {
    if (!ds.IsDone() || ds.NbSolution() < 1 || ds.Value() > 1e-6) return null;
    const pt = ds.PointOnShape2(1);
    const p = [pt.X(), pt.Y(), pt.Z()];
    pt.delete?.();
    const n = face.normalAt(p);
    const out = { p, n: V.norm([n.x, n.y, n.z]) };
    n.delete?.();
    return out;
  } finally { ds.delete(); e.delete?.(); }
}

export function cplane(ctx) {
  const f = ctx.f;
  let frame;
  if (f.mode === 'tangent') {
    const r = ctx.ref.face(f.face);
    const sig = r.sig;
    if (!sig.ax || (sig.t !== 'CYLINDRE' && sig.t !== 'CONE')) throw new Error('Select a cylindrical or conical face');
    const a = V.norm(sig.ax);
    // angle 0 lies toward the reference plane's normal (else a direction square to the axis), turned about the axis
    let r0 = f.ref ? ctx.ref.plane(f.ref).n : frameFromNormal(sig.ap, a).x;
    r0 = V.sub(r0, V.mul(a, V.dot(r0, a)));
    if (V.len(r0) < 1e-9) throw new Error('The reference plane is square to the face\'s axis: pick a plane along the axis');
    r0 = V.norm(r0);
    const ang = (f.angle || 0) * DEG;
    const rr = V.add(V.mul(r0, Math.cos(ang)), V.mul(V.cross(a, r0), Math.sin(ang)));
    // out along rr from the axis to the face itself: at the face's middle height, else the nearest height it is there
    // (a face cut short on that side by something joined to it)
    const bb = bboxOf(r.face);
    const hs = [];
    for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) hs.push(V.dot(V.sub([x, y, z], sig.ap), a));
    const h0 = Math.min(...hs), h1 = Math.max(...hs);
    let hit = null;
    for (const k of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9, 0.02, 0.98]) {
      hit = faceAlong(r.face, V.add(sig.ap, V.mul(a, h0 + (h1 - h0) * k)), rr, (sig.r || 1) * 4 + 100);
      if (hit) break;
    }
    if (!hit) throw new Error('The face does not reach round to that angle: pick another angle');
    const n = V.dot(hit.n, rr) < 0 ? V.mul(hit.n, -1) : hit.n;
    const y = V.norm(V.sub(a, V.mul(n, V.dot(a, n))));
    frame = { o: hit.p, x: V.cross(y, n), y, n };
  } else if (f.mode === 'path') {
    const P = measurePath(pathSegs(ctx, f));
    const d = f.atType === 'distance' ? f.at : (f.at || 0) * P.length;
    if (d < -1e-9 || d > P.length + 1e-9) throw new Error('That distance is off the path: it is shorter');
    const here = P.at(d);
    frame = frameFromNormal(here.p, here.t);
  } else if (f.mode === '2edges') {
    const [e1, e2] = f.edges || [];
    if (!e1 || !e2) throw new Error('Select two straight edges');
    const l1 = lineOf(ctx, e1, 'first edge'), l2 = lineOf(ctx, e2, 'second edge');
    let n = V.cross(l1.d, l2.d);
    if (V.len(n) < 1e-9) n = V.cross(l1.d, V.sub(l2.o, l1.o));
    if (V.len(n) < 1e-9) throw new Error('The two edges lie on one line: pick edges that span a plane');
    n = V.norm(n);
    if (Math.abs(V.dot(V.sub(l2.o, l1.o), n)) > 1e-5) throw new Error('The two edges do not lie in one plane: pick edges that meet or run side by side');
    frame = { o: l1.o, x: l1.d, y: V.cross(n, l1.d), n };
  } else { basePlane(ctx); return; }
  ctx.state.planes.set(f.id, frame);
}

export function caxis(ctx) {
  const f = ctx.f;
  if (f.mode !== 'perpPoint') { baseAxis(ctx); return; }
  const r = ctx.ref.face(f.face);
  const p = pointOf(ctx, f.point, 'point');
  // the point dropped onto the face, the face's normal there
  const oc = R.getOC();
  const v = new oc.BRepBuilderAPI_MakeVertex(new oc.gp_Pnt(p[0], p[1], p[2]));
  const ds = new oc.BRepExtrema_DistShapeShape(v.Vertex(), r.face.wrapped, 1e-7);
  let q = p;
  try { if (ds.IsDone() && ds.NbSolution()) { const pt = ds.PointOnShape2(1); q = [pt.X(), pt.Y(), pt.Z()]; pt.delete?.(); } } finally { ds.delete(); v.delete(); }
  const n = r.face.normalAt(q);
  const d = V.norm([n.x, n.y, n.z]);
  n.delete?.();
  ctx.state.axes.set(f.id, { o: q, d });
}

export function cpoint(ctx) {
  const f = ctx.f;
  let p;
  if (f.mode === 'vertex') p = pointOf(ctx, f.point, 'vertex');
  else if (f.mode === '2edges') {
    const [a, b] = f.edges || [];
    if (!a || !b) throw new Error('Select two edges or axes that meet');
    const c = closest(lineOf(ctx, a, 'first edge'), lineOf(ctx, b, 'second edge'));
    if (!c) throw new Error('The two edges run side by side: they never meet');
    if (c.gap > 1e-4) throw new Error('The two edges do not meet (they pass each other): pick edges that cross or touch');
    p = V.lerp(c.p, c.q, 0.5);
  } else if (f.mode === 'center') {
    if (f.edge) {
      const s = ctx.ref.edgeInfo(f.edge.ref || f.edge).sig;
      if (!s.cc) throw new Error('Select a circular edge');
      p = s.cc.slice(0, 3);
    } else if (f.face) {
      const s = ctx.ref.faceInfo(f.face.ref || f.face).sig;
      if (s.t !== 'SPHERE' && s.t !== 'TORUS') throw new Error('Select a circular edge, or a spherical or torus face');
      p = s.ap.slice(0, 3);
    } else throw new Error('Select a circular edge, or a spherical or torus face');
  } else if (f.mode === 'edgePlane') {
    if (!f.axis || !f.plane) throw new Error('Select a straight edge or axis and a plane');
    const pl = ctx.ref.plane(f.plane);
    p = linePlane(lineOf(ctx, f.axis, 'edge'), pl);
    if (!p) throw new Error('The edge runs along the plane: it never goes through it');
  } else throw new Error('Unknown point type');
  ctx.state.points.set(f.id, p);
}

export const CONSTRUCT_FEATURES = { cplane, caxis, cpoint };
