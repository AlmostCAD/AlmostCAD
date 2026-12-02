// Edge features of 0.113.0 (worker side): the Chamfer's Two Distances and Distance and Angle types, the Fillet's
// Asymmetric radius type and the Rule Fillet (all edges of faces or bodies, or the edges between two sets of faces,
// rounds and / or fillets by topology).
//
// - Two Distances / Distance and Angle go through OpenCascade's chamfer maker (Add(d1, d2, E, F) / AddDA(d, a, E, F):
//   the first distance, and the distance of Distance and Angle, are measured on F). Where the maker refuses (a bevel
//   as deep as the whole face beside it: a weld prep that leaves no land) the bevel is cut as a cross-section tool
//   instead (below).
// - Asymmetric has no maker in OpenCascade (its fillet has one radius on both sides): the round is a cross-section
//   tool. In the plane square to the edge the section is the corner O, the point P1 on face 1 at distance 1, the point
//   P2 on face 2 at distance 2 and the conic from P1 to P2 tangent to both faces (a rational quadratic with O as its
//   middle pole, weight sin(a / 2) for the angle a between the faces: a circle when the distances are equal, a quarter
//   ellipse on a square edge). It is pushed along a straight edge (faces flat, or round along the edge) or turned round
//   a round edge (flat faces square to its axis, round faces on its axis), then cut off an outside edge or joined into
//   an inside one. Anything else is refused in words.
// - Rule Fillet finds its edges again at every rebuild from the faces and bodies picked, so edges a later change adds
//   to them are rounded too; tangent edges (no corner) are left out. The edges then go through the Fillet's own
//   builder (fillet.js filletBodies): a failure names the edges that broke it.
import { R, V, volumeOf, isValidShape, cleanedCopy, isFatal, areaOf } from '../occ.js';
import { faceIndex } from '../history.js';
import { SOLID_FEATURES, edgesByBody, allGone } from './solid.js';
import { filletBodies, faultError } from './fillet.js';
import { roundAxis } from './threadfeat.js';

const DEG = Math.PI / 180;
const oc = () => R.getOC();

// ------------------------------------------------------------------ small geometry
const pt = (v) => { const p = [v.x, v.y, v.z]; v.delete?.(); return p; };

/** Distance from a point to a shape (a face): 0 on it. */
export function distTo(raw, p) {
  const O = oc();
  const pnt = new O.gp_Pnt(p[0], p[1], p[2]);
  const mv = new O.BRepBuilderAPI_MakeVertex(pnt);
  const v = mv.Vertex();
  const ds = new O.BRepExtrema_DistShapeShape(v, raw, 1e-7);
  const d = ds.IsDone() ? ds.Value() : Infinity;
  ds.delete?.(); v.delete?.(); mv.delete?.(); pnt.delete?.();
  return d;
}

/**
 * A body's faces and edges and which faces meet at each edge: { faces, edges, faceEdges: [[edge index]],
 * edgeFaces: [[face index]] } (replicad objects in the body's own order; free() lets them go).
 */
export function adjacency(shape) {
  const faces = shape.faces, edges = shape.edges;
  const all = faceIndex(shape.wrapped, 'EDGE');
  const faceEdges = faces.map((f) => {
    const fe = faceIndex(f.wrapped, 'EDGE');
    try { return [...new Set(fe.list.map((e) => all.index(e)).filter((k) => k >= 0))]; } finally { fe.free(); }
  });
  all.free();
  const edgeFaces = edges.map(() => []);
  faceEdges.forEach((list, fi) => { for (const k of list) if (edgeFaces[k] && !edgeFaces[k].includes(fi)) edgeFaces[k].push(fi); });
  return { faces, edges, faceEdges, edgeFaces, free: () => { faces.forEach((f) => f.delete?.()); edges.forEach((e) => e.delete?.()); } };
}

/**
 * Where an edge's two faces meet: at the edge's start S (its tangent t), each face's outward normal n and the
 * direction u in the face square to the edge pointing into the face; convex (an outside edge: material between the
 * faces) or not; the angle between u1 and u2. Null where the faces run smoothly into each other (no corner).
 */
export function edgeCorner(edge, f1, f2) {
  const at = (s) => {
    const p = pt(edge.pointAt(s)), t = V.norm(pt(edge.tangentAt(s)));
    const n1 = V.norm(pt(f1.normalAt(p))), n2 = V.norm(pt(f2.normalAt(p)));
    return { p, t, n1, n2 };
  };
  const m = at(0.5);
  const L = edge.length;
  const eps = Math.max(1e-5, Math.min(1e-3, L * 1e-3));
  const sideOf = (n, face) => {
    const u = V.norm(V.cross(n, m.t));
    const a = distTo(face.wrapped, V.add(m.p, V.mul(u, eps))), b = distTo(face.wrapped, V.add(m.p, V.mul(u, -eps)));
    return a <= b ? 1 : -1;
  };
  const s1 = sideOf(m.n1, f1), s2 = sideOf(m.n2, f2);
  const S = at(0);
  const u1 = V.mul(V.norm(V.cross(S.n1, S.t)), s1), u2 = V.mul(V.norm(V.cross(S.n2, S.t)), s2);
  const cosN = V.dot(S.n1, S.n2);
  if (cosN > 1 - 1e-6) return null;  // the faces' normals agree: tangent faces, no corner
  const convex = V.dot(S.n1, u2) < 0;
  const alpha = Math.acos(Math.max(-1, Math.min(1, V.dot(u1, u2))));
  return { S: S.p, t: S.t, n1: S.n1, n2: S.n2, u1, u2, convex, alpha, L };
}

/** An outside (convex, a round) or inside (concave, a fillet) edge of the body, or null for a smooth one. */
export function edgeTopology(edge, f1, f2) {
  try {
    const c = edgeCorner(edge, f1, f2);
    return c ? (c.convex ? 'round' : 'fillet') : null;
  } catch (e) { if (isFatal(e)) throw e; return null; }
}

// ------------------------------------------------------------------ the cross-section tool
const gpP = (p) => new (oc().gp_Pnt)(p[0], p[1], p[2]);
function lineEdge(a, b) { return R.makeLine(a, b); }
function conicEdge(p1, o, p2, w) {
  const O = oc();
  const poles = new O.NCollection_Array1_gp_Pnt(1, 3);
  [p1, o, p2].forEach((p, k) => { const g = gpP(p); poles.SetValue(k + 1, g); g.delete(); });
  const ws = new O.NCollection_Array1_double(1, 3);
  ws.SetValue(1, 1); ws.SetValue(2, w); ws.SetValue(3, 1);
  const curve = new O.Geom_BezierCurve(poles, ws);
  const mk = new O.BRepBuilderAPI_MakeEdge(curve);
  const e = new R.Edge(mk.Edge());
  mk.delete(); poles.delete(); ws.delete();
  return e;
}

/** How a section at the edge's start is carried along it: { kind: 'prism', v } or { kind: 'revol', c, a, angle }, or a reason. */
function sweepOf(edge, f1, f2, c) {
  const isLine = edge.geomType === 'LINE';
  const isCircle = edge.geomType === 'CIRCLE';
  const along = (face) => {
    const g = face.geomType;
    if (g === 'PLANE') return true;
    if (g === 'CYLINDRE' && isLine) {
      const ad = new (oc().BRepAdaptor_Surface)(face.wrapped, false);
      const cy = ad.Cylinder(); const ax = cy.Axis().Direction();
      const d = [ax.X(), ax.Y(), ax.Z()];
      ad.delete();
      return Math.abs(Math.abs(V.dot(d, c.t)) - 1) < 1e-6;
    }
    return false;
  };
  if (isLine) {
    if (!along(f1) || !along(f2)) return { why: 'the faces beside it are not flat (or round along it)' };
    return { kind: 'prism', v: V.mul(c.t, c.L) };
  }
  if (isCircle) {
    const ad = new (oc().BRepAdaptor_Curve)(edge.wrapped);
    const circ = ad.Circle();
    const loc = circ.Location(), dir = circ.Axis().Direction();
    const cc = [loc.X(), loc.Y(), loc.Z()], ax = [dir.X(), dir.Y(), dir.Z()], r = circ.Radius();
    ad.delete();
    const onAxis = (face) => {
      const g = face.geomType;
      if (g === 'PLANE') { const n = V.norm(pt(face.normalAt(c.S))); return Math.abs(Math.abs(V.dot(n, ax)) - 1) < 1e-6; }
      if (g === 'CYLINDRE' || g === 'CONE') {
        const A = roundAxis(face);
        if (!A) return false;
        const dd = A.ax, ll = A.ap;
        const off = V.sub(cc, ll);
        const perp = V.sub(off, V.mul(dd, V.dot(off, dd)));
        return Math.abs(Math.abs(V.dot(dd, ax)) - 1) < 1e-6 && V.len(perp) < 1e-6;
      }
      return false;
    };
    if (!onAxis(f1) || !onAxis(f2)) return { why: 'the faces beside it are not flat or round about its center' };
    const angle = Math.min(2 * Math.PI, c.L / r);
    const sense = V.dot(V.cross(ax, V.sub(c.S, cc)), c.t) >= 0 ? 1 : -1;
    return { kind: 'revol', c: cc, a: V.mul(ax, sense), angle };
  }
  return { why: 'it is neither straight nor round' };
}

/**
 * The tool of one edge: { tool, cut } (cut an outside edge, join an inside one), or { why } when this edge cannot take
 * it. sizes: [d1, d2] (d1 on face 1, d2 on face 2) or a function of the corner (edgeCorner) giving them; round = the
 * conic, else the flat of a chamfer.
 */
export function sectionTool(edge, f1, f2, sizes, round) {
  const c = edgeCorner(edge, f1, f2);
  if (!c) return { why: 'its faces run smoothly into each other: there is no corner' };
  const sw = sweepOf(edge, f1, f2, c);
  if (sw.why) return { why: sw.why };
  const ds = typeof sizes === 'function' ? sizes(c) : sizes;
  if (!ds) return { why: 'the angle does not fit the corner between its faces' };
  const [d1, d2] = ds;
  // each leg ends on its own face (at both ends of a straight edge): a bigger size runs off the face
  const tol = Math.max(1e-6, Math.min(d1, d2) * 1e-4);
  const ends = sw.kind === 'prism' ? [[0, 0, 0], sw.v] : [[0, 0, 0]];
  for (const off of ends) {
    if (distTo(f1.wrapped, V.add(V.add(c.S, off), V.mul(c.u1, d1))) > tol || distTo(f2.wrapped, V.add(V.add(c.S, off), V.mul(c.u2, d2))) > tol) {
      return { why: 'the size is bigger than the faces beside it allow', tooBig: true };
    }
  }
  const O = c.S, P1 = V.add(O, V.mul(c.u1, d1)), P2 = V.add(O, V.mul(c.u2, d2));
  // a hair past the faces (into the open for a cut, into the material for a join): no face of the tool lies on the body's
  const eps = Math.min(d1, d2) * 1e-3;
  const s = c.convex ? 1 : -1;
  const A1 = V.add(P1, V.mul(c.n1, s * eps)), A2 = V.add(P2, V.mul(c.n2, s * eps));
  const AO = V.add(O, V.mul(V.add(c.n1, c.n2), s * eps));
  const edges = [lineEdge(P2, A2), lineEdge(A2, AO), lineEdge(AO, A1), lineEdge(A1, P1)];
  edges.push(round ? conicEdge(P1, O, P2, Math.sin(c.alpha / 2)) : lineEdge(P1, P2));
  const face = R.makeFace(R.assembleWire(edges));
  const Oc = oc();
  let raw;
  if (sw.kind === 'prism') {
    const v = new Oc.gp_Vec(sw.v[0], sw.v[1], sw.v[2]);
    const mk = new Oc.BRepPrimAPI_MakePrism(face.wrapped, v, false, true);
    raw = mk.Shape(); mk.delete(); v.delete();
  } else {
    const ax = new Oc.gp_Ax1(gpP(sw.c), new Oc.gp_Dir(sw.a[0], sw.a[1], sw.a[2]));
    const mk = new Oc.BRepPrimAPI_MakeRevol(face.wrapped, ax, sw.angle, false);
    raw = mk.Shape(); mk.delete(); ax.delete();
  }
  face.delete?.();
  let tool = R.cast(raw);
  if (volumeOf(tool) < 0) { const rv = R.cast(tool.wrapped.Reversed()); tool.delete?.(); tool = rv; }
  return { tool, cut: c.convex };
}

/**
 * The two faces of a body at edge i: [face 1, face 2] or null. Face 1 (where a chamfer's Distance / Distance 1 and an
 * asymmetric fillet's Distance 1 are measured, and the angle from) is the narrower face at the edge (its smaller
 * area): a plate's edge face against its top, a tube's end against its side, a disc's rim against its face - however
 * the body was made or its faces numbered. Equal faces: the one facing most up (+Z), then +Y, then +X. Flip swaps them.
 */
export function sidesOf(adj, i, flip) {
  const fs = (adj.edgeFaces[i] || []).slice();
  if (fs.length !== 2) return null;
  const pair = fs.map((k) => adj.faces[k]);
  const key = pair.map((face) => {
    let a = 0, n = [0, 0, 0];
    try { a = areaOf(face); } catch (e) { if (isFatal(e)) throw e; }
    try { const p = adj.edges[i].pointAt(0.5); const v = face.normalAt(p); n = [v.x, v.y, v.z]; v.delete?.(); p.delete?.(); } catch (e) { if (isFatal(e)) throw e; }
    return { a, n };
  });
  const [A, B] = key;
  let first = 0;
  if (Math.abs(A.a - B.a) > 1e-6 * Math.max(A.a, B.a, 1e-9)) first = A.a < B.a ? 0 : 1;
  else for (const k of [2, 1, 0]) { if (Math.abs(A.n[k] - B.n[k]) > 1e-6) { first = A.n[k] > B.n[k] ? 0 : 1; break; } }
  const out = first ? [pair[1], pair[0]] : pair;
  return flip ? out.reverse() : out;
}

/** A result a body can be: a valid solid (cleaned of loose internal edges if that makes it valid), else null. */
function goodSolid(shape) {
  try {
    if (!(volumeOf(shape) > 1e-12)) return null;
    if (isValidShape(shape)) return shape;
    const clean = cleanedCopy(shape);
    if (clean && isValidShape(clean)) return clean;
  } catch (e) { if (isFatal(e)) throw e; }
  return null;
}

/** Cut the outside edges' tools off the body and join the inside ones': the new shape, or null when it is no good. */
function applyTools(shape, tools) {
  let acc = shape;
  try {
    const joins = tools.filter((t) => !t.cut), cuts = tools.filter((t) => t.cut);
    for (const t of joins) acc = acc.fuse(t.tool);
    for (const t of cuts) acc = acc.cut(t.tool);
  } catch (e) { if (isFatal(e)) throw e; return null; }
  return goodSolid(acc);
}

/**
 * The edges of each body built with section tools (Asymmetric, and chamfers the maker refuses): edges that cannot take
 * it are named. sizes: as sectionTool's.
 */
function sectionBodies(ctx, groups, { round, flip, sizes, what }) {
  const fails = [], done = [];
  let why = '';
  for (const [bid, list] of groups) {
    const rec = ctx.state.body(bid);
    const adj = adjacency(rec.shape);
    try {
      const tools = [];
      for (const { i } of list) {
        const sides = sidesOf(adj, i, flip);
        const e = adj.edges[i];
        if (!sides) { fails.push({ body: bid, i }); why ||= 'it is not between two faces'; continue; }
        let r;
        try { r = sectionTool(e, sides[0], sides[1], sizes, round); } catch (err) { if (isFatal(err)) throw err; r = { why: `the ${what} is bigger than the faces beside it allow` }; }
        if (r.why) { fails.push({ body: bid, i }); why ||= r.why; continue; }
        tools.push({ ...r, i });
      }
      if (fails.length) { tools.forEach((t) => t.tool.delete?.()); continue; }
      const out = applyTools(rec.shape, tools);
      if (out) { done.push([bid, rec, out]); tools.forEach((t) => t.tool.delete?.()); continue; }
      // which edges break it: each alone
      for (const t of tools) {
        const one = applyTools(rec.shape, [t]);
        if (!one) fails.push({ body: bid, i: t.i }); else one.delete?.();
      }
      if (!fails.length) for (const t of tools) fails.push({ body: bid, i: t.i });
      why ||= `the ${what} is bigger than the faces beside ${tools.length === 1 ? 'it' : 'them'} allow`;
      tools.forEach((t) => t.tool.delete?.());
    } finally { adj.free(); }
  }
  if (fails.length) {
    for (const [, , s] of done) s.delete?.();
    const n = fails.length;
    throw faultError(`${n === 1 ? 'This edge' : `These ${n} edges`} can't take the ${what}: ${why}`, fails);
  }
  for (const [bid, rec, shape] of done) {
    ctx.state.setBody(bid, { ...rec, shape });
    ctx.result.modified.push(bid);
  }
}

/**
 * Where a chamfer's Distance (Distance 1) lands on an edge, for its dialog's arrow: { p: the edge's middle, dir: the
 * way into face 1 square to the edge }, face 1 as sidesOf picks it (flip: the other face).
 */
export function edgeSide(o, rs) {
  const info = rs.edgeInfo(o.ref);
  const adj = adjacency(info.rec.shape);
  try {
    const sides = sidesOf(adj, info.index, !!o.flip);
    if (!sides) return null;
    const e = adj.edges[info.index];
    const pt = (v) => { const q = [v.x, v.y, v.z]; v.delete?.(); return q; };
    const p = pt(e.pointAt(0.5)), t = V.norm(pt(e.tangentAt(0.5)));
    const n = V.norm(pt(sides[0].normalAt(p)));
    let u = V.norm(V.cross(n, t));
    const eps = Math.max(1e-5, Math.min(1e-3, e.length * 1e-3));
    if (distTo(sides[0].wrapped, V.add(p, V.mul(u, eps))) > distTo(sides[0].wrapped, V.add(p, V.mul(u, -eps)))) u = V.mul(u, -1);
    return { p, dir: u };
  } finally { adj.free(); }
}

// ------------------------------------------------------------------ chamfer: Two Distances, Distance and Angle
/** The chamfer's numbers checked: { type, d, d2, angle (radians) }. */
export function chamferSpec(f) {
  const type = f.chamferType === 'two' || f.chamferType === 'angle' ? f.chamferType : 'equal';
  if (!(f.d > 0)) throw new Error(type === 'two' ? 'Distance 1 must be greater than zero' : 'Distance must be greater than zero');
  if (type === 'two' && !(f.d2 > 0)) throw new Error('Distance 2 must be greater than zero');
  if (type === 'angle' && !(f.angle > 0 && f.angle < 90)) throw new Error('Angle: more than 0° and less than 90°');
  return { type, d: f.d, d2: f.d2, angle: (f.angle || 0) * DEG };
}

/** Distance and Angle's two legs: d on face 1, the other on face 2 from the angle between face 1 and the bevel. */
export function angleLegs(d, angle, alpha) {
  const third = Math.PI - alpha - angle;
  if (third <= 1e-6) return null;
  return [d, d * Math.sin(angle) / Math.sin(third)];
}

function makerTry(shape, picks, spec, flip, adj) {
  const O = oc();
  const mk = new O.BRepFilletAPI_MakeChamfer(shape.wrapped);
  try {
    for (const p of picks) {
      const sides = sidesOf(adj, p.i, flip);
      if (!sides) return null;
      if (spec.type === 'two') mk.Add(spec.d, spec.d2, adj.edges[p.i].wrapped, sides[0].wrapped);
      else mk.AddDA(spec.d, spec.angle, adj.edges[p.i].wrapped, sides[0].wrapped);
    }
    mk.Build();
    if (!mk.IsDone()) return null;
    const raw = mk.Shape();
    const out = R.cast(raw);
    raw.delete();
    return goodSolid(out);
  } catch (e) { if (isFatal(e)) throw e; return null; } finally { mk.delete(); }
}

export function chamferPlus(ctx) {
  const f = ctx.f;
  const spec = chamferSpec(f);
  if (spec.type === 'equal') return SOLID_FEATURES.chamfer(ctx);
  ctx.picks = { of: (f.edges || []).length, kind: 'edge', verb: 'chamfered' };
  const by = edgesByBody(ctx, f.edges, { drop: true });
  if (!by.size) { if (ctx.lost.length) throw allGone(ctx, 'edge'); throw new Error('Select edges to chamfer'); }
  const rest = new Map();
  for (const [bid, list] of by) {
    const rec = ctx.state.body(bid);
    const adj = adjacency(rec.shape);
    let out = null;
    try { out = makerTry(rec.shape, list, spec, !!f.flip, adj); } finally { adj.free(); }
    if (out) { ctx.state.setBody(bid, { ...rec, shape: out }); ctx.result.modified.push(bid); } else rest.set(bid, list);
  }
  if (!rest.size) return;
  // what the maker refused: the bevel cut as a section (a bevel the whole depth of the face beside it)
  sectionBodies(ctx, rest, {
    round: false, flip: !!f.flip, what: spec.type === 'two' ? 'chamfer' : 'chamfer at that angle',
    sizes: spec.type === 'two' ? [spec.d, spec.d2] : (c) => angleLegs(spec.d, spec.angle, c.alpha),
  });
}

// ------------------------------------------------------------------ fillet: Asymmetric and Rule Fillet
/** The edges a Rule Fillet rounds, by body: Map(bodyId -> [{ edge, i }]) and how many were left out by topology. */
export function ruleEdges(ctx, f) {
  const rule = f.rule === 'between' ? 'between' : 'all';
  const topo = f.topology === 'rounds' || f.topology === 'fillets' ? f.topology : 'both';
  const sets = (refs) => {
    const by = new Map();
    for (const ref of refs || []) {
      const r = ctx.ref.tryFace ? ctx.ref.tryFace(ref) : ctx.ref.face(ref);
      if (!r) continue;
      if (!by.has(r.bodyId)) by.set(r.bodyId, new Set());
      by.get(r.bodyId).add(r.index);
      r.face.delete?.();
    }
    return by;
  };
  const A = sets(f.faces), B = rule === 'between' ? sets(f.faces2) : new Map();
  const bodies = rule === 'all' ? (f.bodies || []).filter((b) => ctx.state.body(b)) : [];
  const ids = new Set([...A.keys(), ...bodies]);
  const groups = new Map();
  let skipped = 0;
  for (const bid of ids) {
    const rec = ctx.state.body(bid);
    if (!rec) continue;
    const adj = adjacency(rec.shape);
    try {
      const whole = bodies.includes(bid);
      const a = A.get(bid) || new Set(), b = B.get(bid) || new Set();
      const list = [];
      adj.edges.forEach((e, i) => {
        const fs = adj.edgeFaces[i];
        if (fs.length !== 2) return;
        const take = rule === 'all' ? whole || fs.some((x) => a.has(x)) : (a.has(fs[0]) && b.has(fs[1])) || (a.has(fs[1]) && b.has(fs[0]));
        if (!take) return;
        const kind = edgeTopology(e, adj.faces[fs[0]], adj.faces[fs[1]]);
        if (!kind) return;   // smooth: no corner to round
        if ((topo === 'rounds' && kind !== 'round') || (topo === 'fillets' && kind !== 'fillet')) { skipped++; return; }
        list.push(i);
      });
      if (list.length) {
        const es = rec.shape.edges;
        groups.set(bid, list.map((i) => ({ edge: es[i], i })));
        es.forEach((e, k) => { if (!list.includes(k)) e.delete?.(); });
      }
    } finally { adj.free(); }
  }
  return { groups, skipped, rule, topo };
}

function ruleFillet(ctx) {
  const f = ctx.f;
  if (!(f.r > 0)) throw new Error('Radius must be greater than zero');
  const nFaces = (f.faces || []).length + (f.faces2 || []).length + (f.bodies || []).length;
  ctx.picks = { of: (f.faces || []).length + (f.faces2 || []).length, kind: 'face', verb: 'filleted' };
  if (!nFaces) throw new Error(f.rule === 'between' ? 'Select the faces of both sets' : 'Select faces or bodies');
  if (f.rule === 'between' && (!(f.faces || []).length || !(f.faces2 || []).length)) throw new Error('Select faces in both sets (Faces 1 and Faces 2)');
  const { groups, skipped, topo } = ruleEdges(ctx, f);
  if (!groups.size) {
    if (ctx.lost.length && !(f.bodies || []).length) throw allGone(ctx, 'face');
    const which = topo === 'rounds' ? 'outside edges (rounds)' : topo === 'fillets' ? 'inside edges (fillets)' : 'edges with a corner';
    throw new Error(f.rule === 'between' ? `The two sets of faces share no ${which}` : `The picks have no ${which}`);
  }
  filletBodies(ctx, groups, { op: 'fillet', kind: 'constant', r: f.r });
}

function asymFillet(ctx) {
  const f = ctx.f;
  if (!(f.r > 0)) throw new Error('Distance 1 must be greater than zero');
  if (!(f.r2 > 0)) throw new Error('Distance 2 must be greater than zero');
  ctx.picks = { of: (f.edges || []).length, kind: 'edge', verb: 'filleted' };
  const by = edgesByBody(ctx, f.edges, { drop: true });
  if (!by.size) { if (ctx.lost.length) throw allGone(ctx, 'edge'); throw new Error('Select edges to fillet'); }
  sectionBodies(ctx, by, { round: true, flip: !!f.flip, what: 'fillet', sizes: [f.r, f.r2] });
}

export function filletPlus(ctx) {
  const f = ctx.f;
  if (f.filletType === 'rule') return ruleFillet(ctx);
  if (f.radiusType === 'asymmetric') return asymFillet(ctx);
  return SOLID_FEATURES.fillet(ctx);
}
