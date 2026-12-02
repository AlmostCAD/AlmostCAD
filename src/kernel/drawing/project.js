// Drawing view projection (worker side): exact hidden-line removal (OpenCascade HLRBRep) of bodies onto a view
// plane, section cuts with their hatch regions, and the snap geometry (vertices, edge midpoints, true circles) that
// drawing dimensions attach to. View coordinates are model inches on the view plane: u along the view's screen-right
// direction, v along its screen-up direction (v = dir x u), where `dir` points from the model TOWARD THE VIEWER.
import { R, V, cleanedCopy } from '../occ.js';
import { box } from '../sheet/topo.js';

const EPS = 1e-9;

/** Orthonormal view frame {d, x, y}: d toward the viewer, x screen right, y = d × x screen up. */
export function viewFrame(dir, xDir) {
  const d = V.norm(dir);
  let x = V.sub(xDir || [1, 0, 0], V.mul(d, V.dot(xDir || [1, 0, 0], d)));
  if (V.len(x) < 1e-9) {
    const alt = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    x = V.cross(alt, d);
  }
  x = V.norm(x);
  return { d, x, y: V.cross(d, x) };
}

/** World point -> view [u, v]. */
export const toView = (fr, p) => [V.dot(p, fr.x), V.dot(p, fr.y)];

// ------------------------------------------------------------------ HLR
const r5 = (v) => Math.round(v * 1e5) / 1e5;

/** Edges of an HLR output compound (replicad Edges), [] when the compound is empty. */
function edgesOf(oc, topo) {
  if (!topo || topo.IsNull()) return [];
  const s = R.cast(topo);
  const out = s.edges;
  return out;
}

/**
 * Sample one projected edge into a flat [u, v, ...] polyline. HLR output lives in the projector's local frame
 * (x = screen right, y = screen up, z = 0), so the 3D points are already view coordinates.
 * Circles report {c, r, a0, a1} for snapping; chords stay within `tol` inches of the true curve.
 */
function sampleEdge(e, tol, circles) {
  const t = e.geomType;
  let rec = null;
  if (t === 'LINE') {
    const a = e.startPoint, b = e.endPoint;
    const out = [a.x, a.y, b.x, b.y];
    a.delete?.(); b.delete?.();
    return out;
  }
  let n = 16;
  if (t === 'CIRCLE') {
    try {
      const ad = e._geomAdaptor();
      const c = ad.Circle();
      const l = c.Location();
      const r = c.Radius();
      const span = Math.abs(ad.LastParameter() - ad.FirstParameter());
      rec = { c: [l.X(), l.Y()], r, span };
      circles.push(rec);
      // chord sagitta r(1 - cos(da/2)) <= tol
      const da = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / Math.max(r, tol))));
      n = Math.max(2, Math.min(720, Math.ceil(span / Math.max(da, 1e-3))));
      ad.delete?.();
    } catch { n = 48; }
  } else {
    let len = 1;
    try { len = e.length; } catch { /* keep */ }
    n = Math.max(8, Math.min(400, Math.ceil(len / Math.max(8 * tol, 1e-3))));
  }
  const out = [];
  for (let i = 0; i <= n; i++) {
    const p = e.pointAt(i / n);
    out.push(p.x, p.y);
    p.delete?.();
  }
  // the part of the circle it covers (start, middle, end): arcs on one circle are whole only if they go all round
  if (rec && out.length >= 6) {
    const k = 2 * Math.floor(out.length / 4);
    rec.arc = viewSpan2(rec.c, [out[0], out[1]], [out[k], out[k + 1]], [out[out.length - 2], out[out.length - 1]], rec.span);
  }
  return out;
}

/**
 * Hidden-line projection of a shape. Returns flat polylines in view coordinates:
 * {visible, hidden, tangent, circles: [{c, r, span}]}.
 *   visible = sharp + silhouette edges in view; hidden = sharp + silhouette edges behind material;
 *   tangent = smooth (G1) edges in view (bend tangents, fillet boundaries).
 */
export function hlrProject(shape, fr, { hidden = true, tangent = true, tol = 0.002 } = {}) {
  const oc = R.getOC();
  // an invalid body (see cleanedCopy) stops the engine in Update below: its cleaned copy is projected, the body is not touched
  const copy = cleanedCopy(shape);
  const algo = new oc.HLRBRep_Algo();
  const ax2 = new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(fr.d[0], fr.d[1], fr.d[2]), new oc.gp_Dir(fr.x[0], fr.x[1], fr.x[2]));
  const projector = new oc.HLRAlgo_Projector(ax2);
  const out = { visible: [], hidden: [], tangent: [], circles: [] };
  let toShape = null;
  try {
    algo.Add((copy || shape).wrapped, 0);
    algo.Projector(projector);
    algo.Update();
    algo.Hide();
    toShape = new oc.HLRBRep_HLRToShape(algo);
    const take = (topo, list, circles) => {
      for (const e of edgesOf(oc, topo)) {
        try {
          oc.BRepLib.BuildCurves3d(e.wrapped);
          const p = sampleEdge(e, tol, circles);
          if (p.length >= 4) list.push(p);
        } catch { /* degenerate edge */ }
        e.delete?.();
      }
    };
    take(toShape.VCompound(), out.visible, out.circles);
    take(toShape.OutLineVCompound(), out.visible, out.circles);
    if (tangent) take(toShape.Rg1LineVCompound(), out.tangent, out.circles);
    if (hidden) {
      const hc = [];
      take(toShape.HCompound(), out.hidden, hc);
      take(toShape.OutLineHCompound(), out.hidden, hc);
      for (const c of hc) out.circles.push({ ...c, hidden: true });
    }
  } finally {
    toShape?.delete?.();
    projector.delete?.();
    ax2.delete?.();
    algo.delete?.();
    copy?.delete?.();
  }
  out.circles = dedupeCircles(out.circles);
  return out;
}

/**
 * One record per circle in the view. Whole when its arcs together go all the way round: the same arc drawn twice (a
 * plate's front edge in sight, its back edge hidden behind it) does not make a round end a whole circle.
 */
function dedupeCircles(list) {
  const seen = new Map();
  for (const c of list) {
    const k = `${r5(c.c[0])},${r5(c.c[1])},${r5(c.r)}`;
    const o = seen.get(k);
    const arc = c.arc || (c.span >= 2 * Math.PI - 1e-3 ? [0, 2 * Math.PI] : null);
    if (!o) seen.set(k, { c: c.c, r: c.r, span: c.span, hidden: !!c.hidden, arcs: arc ? [arc] : [] });
    else { o.span = Math.min(2 * Math.PI, o.span + c.span); if (!c.hidden) o.hidden = false; if (arc) o.arcs.push(arc); }
  }
  return [...seen.values()].map(({ arcs, ...c }) => ({ ...c, full: coversCircle(arcs) }));
}

/** [from, to] (radians, from in [0, 2π), to > from) of an arc about c through the view points p0, pm, p1. */
function viewSpan2(c, p0, pm, p1, span) {
  if (span >= 2 * Math.PI - 1e-3) return [0, 2 * Math.PI];
  const norm = (a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const ang = (p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
  const a0 = norm(ang(p0)), am = norm(ang(pm) - a0), ae = norm(ang(p1) - a0);
  // counter-clockwise from the start: the middle comes before the end, else the arc runs the other way round
  return am <= ae ? [a0, a0 + ae] : [norm(a0 + ae), norm(a0 + ae) + (2 * Math.PI - ae)];
}

// ------------------------------------------------------------------ sections
/** Corners of a bbox. */
const corners = (b) => {
  const out = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
  return out;
};

/**
 * Cut shapes by a section plane. plane = {o, n}: material on the +n side (toward the section viewer) is removed.
 * Returns {kept: replicad shapes (one per input that still has material), faces: section faces (on the plane)}.
 */
export function sectionCut(shapes, plane, bbox) {
  const n = V.norm(plane.n);
  const o = plane.o;
  const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = V.norm(V.cross(a, n));
  const w = V.cross(n, u);
  let L = 10;
  for (const c of corners(bbox)) L = Math.max(L, V.dist(c, o));
  L = L * 2 + 10;
  const corner = V.add(V.add(o, V.mul(u, -L)), V.mul(w, -L));
  const tool = box(corner, u, w, n, 2 * L, 2 * L, L);
  const kept = [];
  const faces = [];
  for (const s of shapes) {
    let c;
    try { c = s.cut(tool); } catch { continue; }
    if (!c || !c.faces?.length) continue;
    kept.push(c);
    for (const f of c.faces) {
      let on = false;
      try {
        if (f.geomType === 'PLANE') {
          const nm = f.normalAt(); const fn = V.norm([nm.x, nm.y, nm.z]); nm.delete?.();
          const ce = f.center; const fc = [ce.x, ce.y, ce.z]; ce.delete?.();
          on = V.dot(fn, n) > 0.9999 && Math.abs(V.dot(V.sub(fc, o), n)) < 1e-5;
        }
      } catch { on = false; }
      if (on) faces.push(f); else f.delete?.();
    }
  }
  tool.delete?.();
  return { kept, faces };
}

/** Section faces -> hatch polygons (flat [u, v, ...] loops: outer and holes, filled even-odd) in view coordinates. */
export function hatchLoops(faces, fr, tol = 0.002) {
  const loops = [];
  for (const f of faces) {
    for (const wire of f.wires || []) {
      const pts = [];
      for (const e of wire.edges) {
        let seg;
        try { seg = sample3d(e, tol); } catch { seg = []; }
        // orient the segment to continue the loop
        if (pts.length >= 2 && seg.length >= 2) {
          const last = pts[pts.length - 1];
          if (V.dist(last, seg[seg.length - 1]) < V.dist(last, seg[0])) seg.reverse();
        }
        for (const p of seg) {
          if (pts.length && V.dist(pts[pts.length - 1], p) < 1e-7) continue;
          pts.push(p);
        }
        e.delete?.();
      }
      if (pts.length >= 3) loops.push(pts.flatMap((p) => toView(fr, p)));
      wire.delete?.();
    }
  }
  return loops;
}

function sample3d(e, tol) {
  const t = e.geomType;
  if (t === 'LINE') {
    const a = e.startPoint, b = e.endPoint;
    const out = [[a.x, a.y, a.z], [b.x, b.y, b.z]];
    a.delete?.(); b.delete?.();
    return out;
  }
  let len = 1;
  try { len = e.length; } catch { /* keep */ }
  const n = Math.max(8, Math.min(400, Math.ceil(len / Math.max(8 * tol, 1e-3))));
  const out = [];
  for (let i = 0; i <= n; i++) { const p = e.pointAt(i / n); out.push([p.x, p.y, p.z]); p.delete?.(); }
  return out;
}

// ------------------------------------------------------------------ snaps
/**
 * Snap geometry of one body from its 3D edges (with their signatures from the naming module):
 * pts: flat [u, v, edgeIndex, code] with code 0 = start, 1 = end, 2 = mid, 3 = centre, 4-7 extremes, 8 = an arc's mid;
 * circles: flat [u, v, r, index, full, kind] for circular edges whose axis is along the view direction (true circles,
 * kind 0: index is the edge's) and for round walls along it that no such edge shows (a cross hole through a round tube
 * breaks out in 3D curves: kind 1, index is the face's — faces: their signatures, optional);
 * full = 1 for a whole circle, 0 for an arc (fillets, bends: those take a radius dimension).
 */
/** Snap codes 4-7 (and the `at` of an anchor on such a point): the point of a circle edge farthest toward the view's right, left, up, down. */
export const EXTREMES = ['u+', 'u-', 'v+', 'v-'];
export function circleExtreme(sig, at, fr) {
  if (!sig.cc || !sig.ax || !(sig.r > 0)) return null;
  const w = at[0] === 'u' ? fr.x : fr.y;
  const t = V.sub(w, V.mul(sig.ax, V.dot(w, sig.ax)));
  const l = V.len(t);
  return l < 1e-6 ? null : V.add(sig.cc, V.mul(t, (at[1] === '+' ? 1 : -1) * sig.r / l));
}

/** True when a point of an arc's circle lies on the arc itself (from its start through its middle to its end). */
function onArc(sig, p) {
  if (!sig.s || !sig.e || !sig.m || !sig.cc || !sig.ax) return false;
  const a = V.norm(sig.ax);
  const u = V.norm(V.sub(sig.s, sig.cc));
  const w = V.cross(a, u);
  const ang = (q) => { const d = V.sub(q, sig.cc); let t = Math.atan2(V.dot(d, w), V.dot(d, u)); if (t < 0) t += 2 * Math.PI; return t; };
  const te = ang(sig.e) || 2 * Math.PI, tm = ang(sig.m), tp = ang(p), eps = 1e-6;
  // the arc runs from 0 to te one way round: the way its middle lies
  return tm < te ? tp <= te + eps || tp >= 2 * Math.PI - eps : tp >= te - eps || tp <= eps;
}

/**
 * The point of a circle edge farthest toward the view's right, left, up or down (`at`, one of EXTREMES) when the edge
 * reaches it: a whole circle always does, an arc only when the point lies on it (a tang's round end reaches its tip, a
 * corner round does not reach the far side of its circle). Null otherwise: a dimension held there is orphaned when the
 * model changes so the arc no longer gets round to it.
 */
export function edgeExtreme(sig, at, fr) {
  const p = circleExtreme(sig, at, fr);
  if (!p) return null;
  const whole = !sig.s || !sig.e || V.dist(sig.s, sig.e) < 1e-6 * Math.max(1, sig.r);
  return whole || onArc(sig, p) ? p : null;
}

/**
 * (0.118.0 c118d) The axis of a round face (a cylinder or cone: a post, a pipe, a hole's wall, a lifting eye's hole) as a
 * line between where the face starts and ends along it: { a, b } (3D, a toward -ax, ax made to point its largest way +,
 * so a face built again the other way round still runs the same way), or null. Its extent comes from the edges that
 * bound the face (`adj`: the faces each edge joins), else a length of the face's diameter round its centre.
 */
export function canonicalAxis(ax) {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(ax[i]) > Math.abs(ax[m]) + 1e-9 ? i : m), 0);
  return (ax[k] < 0 ? [-ax[0], -ax[1], -ax[2]] : [ax[0], ax[1], ax[2]]).map((x) => x + 0);
}
export function faceAxis(face, fi, edges = [], adj = []) {
  if (!face || (face.t !== 'CYLINDRE' && face.t !== 'CONE') || !face.ax || !face.ap) return null;
  const ax = canonicalAxis(V.norm(face.ax));
  // the point of the axis nearest the face's centre (a cone's apex frame point can lie far off the face)
  const base = V.add(face.ap, V.mul(ax, V.dot(V.sub(face.c || face.ap, face.ap), ax)));
  let t0 = Infinity, t1 = -Infinity;
  adj.forEach((fs, k) => {
    if (!fs || !fs.includes(fi)) return;
    const e = edges[k];
    if (!e) return;
    for (const p of [e.s, e.e, e.m, e.cc]) {
      if (!Array.isArray(p)) continue;
      const t = V.dot(V.sub(p, base), ax);
      if (t < t0) t0 = t;
      if (t > t1) t1 = t;
    }
  });
  if (!(t1 > t0 + 1e-9)) { const h = Math.max(face.r || 0.1, 0.05); t0 = -h; t1 = h; }
  return { a: V.add(base, V.mul(ax, t0)), b: V.add(base, V.mul(ax, t1)), ax, r: face.r || 0 };
}

/** (0.118.0 c118d) The 3D point a fraction t (0 at a, 1 at b) along a round face's axis (faceAxis). */
export const axisPoint = (A, t = 0.5) => V.add(A.a, V.mul(V.sub(A.b, A.a), Number.isFinite(t) ? t : 0.5));

export function bodySnaps(sigs, fr, faces = [], adj = []) {
  const pts = [];
  const circles = [];
  const axes = [];
  const seen = new Set();
  const add = (p3, i, code) => {
    const [u, v] = toView(fr, p3);
    const k = `${r5(u)},${r5(v)},${code === 2 || code === 8 ? 'm' : code === 3 ? 'c' : 'v'}`;
    if (seen.has(k)) return;
    seen.add(k);
    pts.push(u, v, i, code);
  };
  const found = [];
  const others = [];
  sigs.forEach((s, i) => {
    if (!s) return;
    add(s.s, i, 0);
    add(s.e, i, 1);
    if (s.t === 'LINE') add(s.m, i, 2);
    // (0.118.0 c118d) an arc's middle (an open round edge: a lifting eye's round top, a corner round) is a snap too
    // (code 8: an arc's middle, anchored 'm' as a line's; the GUI's first click there picks the arc itself; an arc seen
    // edge-on has its outline points instead, below)
    else if (s.t === 'CIRCLE' && s.m && s.s && s.e && V.dist(s.s, s.e) > 1e-6 * Math.max(1, s.r || 1) && !(s.ax && Math.abs(V.dot(s.ax, fr.d)) < 1e-6)) add(s.m, i, 8);
    if (s.t === 'CIRCLE' && s.cc) {
      add(s.cc, i, 3);
      if (s.ax && Math.abs(V.dot(s.ax, fr.d)) > 0.9999) {
        const [u, v] = toView(fr, s.cc);
        found.push({ u, v, r: s.r, i, s });
        return;
      }
      // A whole circle seen edge-on (a tube's or ring's end, a boss's tip) is a line in the view whose two ends are corners of the
      // part's outline. The outline of a round part (the silhouette of its wall) is no edge of the body, so these are the only model
      // points on it: without them a hole's position is measured from whatever vertex lies lowest (a cross hole's seam, 0.035 in inside).
      // An arc seen edge-on (a tang's round end) has those of its points that lie on it: the far end of a round end is the part's
      // outline there.
      if (s.ax && Math.abs(V.dot(s.ax, fr.d)) < 1e-6) {
        EXTREMES.forEach((at, k) => { const p = edgeExtreme(s, at, fr); if (p) add(p, i, 4 + k); });
      }
    }
    // (a degenerate edge — a pole where a face closes to a point — has no length and lies on nothing)
    if (s.t !== 'LINE' && s.s && s.e && s.m && V.dist(s.s, s.m) > 1e-9) others.push(s);
  });
  // One circle in the view is whole when what lies on it goes all the way round. Arcs that close a circle together
  // count (a round end split at seams, like a lofted duct transition), and so do other edges on the circle: a cross
  // hole where a flat face meets a round one is half a circle on the flat and a 3D curve on the round, and the curve
  // lies on the hole's wall, so it shows on the same circle. The same arc on a plate's front and back face covers
  // the same part of the circle: an ear's round end stays an arc (a radius) however many faces show it.
  const groups = [];
  const groupAt = (u, v, r) => {
    const tl = 1e-5 * Math.max(1, Math.abs(u), Math.abs(v), r);
    return groups.find((x) => Math.abs(x.u - u) <= tl && Math.abs(x.v - v) <= tl && Math.abs(x.r - r) <= tl);
  };
  for (const c of found) {
    let g = groupAt(c.u, c.v, c.r);
    if (!g) { g = { u: c.u, v: c.v, r: c.r, spans: [], edges: 0 }; groups.push(g); }
    g.spans.push(viewSpan(fr, c.s, g));
    g.edges++;
  }
  // round walls seen end-on: a circle of their own when no circular edge shows them
  faces.forEach((f, fi) => {
    if (!f || f.t !== 'CYLINDRE' || !f.ax || !f.ap || !(f.r > 0) || Math.abs(V.dot(f.ax, fr.d)) < 0.9999) return;
    const [u, v] = toView(fr, f.ap);
    if (!groupAt(u, v, f.r)) groups.push({ u, v, r: f.r, spans: [], edges: 0, face: fi });
  });
  for (const g of groups) {
    const tr = 2e-4 * Math.max(1, g.r);
    for (const s of others) {
      const on = [s.s, s.m, s.e].every((p) => { const [u, v] = toView(fr, p); return Math.abs(Math.hypot(u - g.u, v - g.v) - g.r) <= tr; });
      if (on) g.spans.push(viewSpan(fr, s, g));
    }
    g.full = coversCircle(g.spans);
  }
  for (const c of found) circles.push(c.u, c.v, c.r, c.i, groupAt(c.u, c.v, c.r).full ? 1 : 0, 0);
  for (const g of groups) if (!g.edges && g.spans.length) circles.push(g.u, g.v, g.r, g.face, g.full ? 1 : 0, 1);
  // (0.118.0 c118d) the axes of round faces seen from the side (a post, a pipe, a hole's wall): flat [u0, v0, u1, v1,
  // faceIndex, r], each running as far as its face does; one line where faces share an axis and its reach (the halves of
  // one wall, a pipe's outside and inside): the first face's
  const lines = [];
  faces.forEach((f, fi) => {
    if (!f || !f.ax || Math.abs(V.dot(V.norm(f.ax), fr.d)) > 1e-6) return;
    const A = faceAxis(f, fi, sigs, adj);
    if (!A) return;
    const a = toView(fr, A.a), b = toView(fr, A.b);
    if (!(Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6)) return;
    const tl = 1e-5 * Math.max(1, Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]));
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tl;
    if (lines.some((x) => near(x.a, a) && near(x.b, b))) return;
    lines.push({ a, b, fi, r: A.r });
  });
  for (const l of lines) axes.push(l.a[0], l.a[1], l.b[0], l.b[1], l.fi, l.r);
  return { pts, circles, axes };
}

/**
 * The part of a view circle (centre g.u, g.v) an edge covers, as [from, to] angles (radians, from in [0, 2π), to >
 * from, up to from + 2π): from its start round through its middle to its end. A closed edge covers it all.
 */
function viewSpan(fr, s, g) {
  // a closed edge (a whole circle, a cross hole's breakout loop) goes all the way round
  if (V.dist(s.s, s.e) < 1e-6 * Math.max(1, g.r)) return [0, 2 * Math.PI];
  const c = [g.u, g.v], p0 = toView(fr, s.s), pm = toView(fr, s.m), p1 = toView(fr, s.e);
  // its two ends at one place in the view, apart in the model: it runs out to its middle and back the same way (a
  // breakout curve seen side-on), covering only the arc between
  if (Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) < 1e-6 * Math.max(1, g.r)) {
    const T = 2 * Math.PI, norm = (a) => ((a % T) + T) % T;
    const a0 = norm(Math.atan2(p0[1] - c[1], p0[0] - c[0])), am = norm(Math.atan2(pm[1] - c[1], pm[0] - c[0]));
    const d = norm(am - a0);
    return d <= Math.PI ? [a0, a0 + d] : [am, am + (T - d)];
  }
  return viewSpan2(c, p0, pm, p1, 0);
}

/** True when the spans together go all the way round (gaps under a thousandth of a radian close). */
function coversCircle(spans) {
  const T = 2 * Math.PI, gap = 1e-3;
  const parts = [];
  for (const [a, b] of spans) {
    if (b - a >= T - gap) return true;
    if (b <= T) parts.push([a, b]);
    else { parts.push([a, T]); parts.push([0, b - T]); }
  }
  parts.sort((p, q) => p[0] - q[0]);
  let reach = 0;
  for (const [a, b] of parts) {
    if (a > reach + gap) return false;
    reach = Math.max(reach, b);
  }
  return reach >= T - gap;
}

/** 3D point of an anchor on an edge signature: at = 's' | 'e' | 'm' | 'c'. `swap` exchanges start and end. */
export function anchorPoint(sig, at, swap = false, fr = null) {
  if (fr && EXTREMES.includes(at)) return edgeExtreme(sig, at, fr);
  if (at === 'c') return sig.cc || sig.m;
  if (at === 'm') return sig.m; // (a line's middle, or an arc's)
  if (at === 's') return swap ? sig.e : sig.s;
  if (at === 'e') return swap ? sig.s : sig.e;
  return null;
}

/** True when a matched edge runs the other way round than the stored signature. */
export function swapped(want, have) {
  if (!want?.s || !have?.s) return false;
  const same = V.dist(want.s, have.s) + V.dist(want.e, have.e);
  const other = V.dist(want.s, have.e) + V.dist(want.e, have.s);
  return other + EPS < same;
}

// ------------------------------------------------------------------ balloon targets
/**
 * A point of each body that is VISIBLE in the view, for balloon leaders: among the body's edge midpoints and
 * vertices, the one nearest the body's projected centre that lies on a visible output polyline.
 */
export function visibleTargets(bodies, visible, tol) {
  // grid of visible segments
  const cell = Math.max(tol * 20, 0.25);
  const grid = new Map();
  const key = (i, j) => `${i},${j}`;
  for (const pl of visible) {
    for (let k = 0; k + 3 < pl.length; k += 2) {
      const x0 = Math.min(pl[k], pl[k + 2]), x1 = Math.max(pl[k], pl[k + 2]);
      const y0 = Math.min(pl[k + 1], pl[k + 3]), y1 = Math.max(pl[k + 1], pl[k + 3]);
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
        for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
          const kk = key(i, j);
          let l = grid.get(kk);
          if (!l) { l = []; grid.set(kk, l); }
          l.push(pl[k], pl[k + 1], pl[k + 2], pl[k + 3]);
        }
      }
    }
  }
  const onVisible = (u, v) => {
    const l = grid.get(key(Math.floor(u / cell), Math.floor(v / cell)));
    if (!l) return false;
    for (let k = 0; k < l.length; k += 4) if (segDist(u, v, l[k], l[k + 1], l[k + 2], l[k + 3]) <= tol) return true;
    return false;
  };
  const out = {};
  for (const b of bodies) {
    const [cu, cv] = b.center;
    let best = null, bd = Infinity;
    for (let k = 0; k < b.snaps.pts.length; k += 4) {
      const u = b.snaps.pts[k], v = b.snaps.pts[k + 1];
      const code = b.snaps.pts[k + 3];
      if (code === 3 || code >= 4) continue;
      const d = Math.hypot(u - cu, v - cv) + (code === 2 ? 0 : 0.25 * Math.hypot(u - cu, v - cv));
      if (d < bd && onVisible(u, v)) { bd = d; best = [u, v]; }
    }
    // no visible edge point (silhouette-only bodies: transitions, round work): the visible polyline vertex
    // inside the body's projected box nearest its centre
    if (!best && b.bbox) {
      const [x0, y0, x1, y1] = b.bbox;
      for (const pl of visible) {
        for (let k = 0; k + 1 < pl.length; k += 2) {
          const u = pl[k], v = pl[k + 1];
          if (u < x0 - tol || u > x1 + tol || v < y0 - tol || v > y1 + tol) continue;
          const d = Math.hypot(u - cu, v - cv);
          if (d < bd) { bd = d; best = [u, v]; }
        }
      }
    }
    out[b.id] = best;
  }
  return out;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 2D bbox [minu, minv, maxu, maxv] of flat polylines (null when empty). */
export function bbox2(lists) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const list of lists) for (const pl of list) for (let k = 0; k + 1 < pl.length; k += 2) {
    const u = pl[k], v = pl[k + 1];
    if (u < a) a = u; if (u > c) c = u; if (v < b) b = v; if (v > d) d = v;
  }
  return a <= c ? [a, b, c, d] : null;
}
