// (c120m) Convert Mesh, method Prismatic: a closed mesh made a solid of true flat and round faces. The mesh's face
// groups (made by angle when it has none) are fitted one by one: a plane when every corner lies on one, a cylinder
// when the triangles' normals all lie square to one axis and the corners on one radius; a group that is neither stays
// faceted (a flat face per triangle). Corners are moved onto the surfaces they belong to, the edges between two flat
// faces become straight lines, between a flat face square to a cylinder's axis and the cylinder a circle (or its
// arc), and the faces are sewn into one solid. A cylinder whose edges are not circles square to its axis or lines along
// it stays faceted. The faceted Convert Mesh (kernel/features/meshes.js) is untouched.
import { R } from '../occ.js';
import { sewFaces } from '../exchange.js';
import { faceGroups } from '../../mesh/tools.js';
import { triNormal, triArea, edgeTris, diagOf } from '../../mesh/core.js';
import { meshStats } from '../../io/meshops.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Eigen pairs of a symmetric 3 x 3 (Jacobi): [{ value, vector }] smallest first. */
export function eigen3(A0) {
  const A = A0.map((r) => r.slice());
  const Vm = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = Math.abs(A[0][1]) + Math.abs(A[0][2]) + Math.abs(A[1][2]);
    if (off < 1e-15) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(A[p][q]) < 1e-18) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = Vm[k][p], vkq = Vm[k][q]; Vm[k][p] = c * vkp - s * vkq; Vm[k][q] = s * vkp + c * vkq; }
    }
  }
  return [0, 1, 2].map((i) => ({ value: A[i][i], vector: [Vm[0][i], Vm[1][i], Vm[2][i]] })).sort((a, b) => a.value - b.value);
}

/**
 * The surface each face group fits: { kind: 'plane', n, d } | { kind: 'cyl', axis, c (a point on it), r, inward }
 * | { kind: 'facet' }. tol: how far a corner may lie off the surface.
 */
export function fitGroups(m, groups, count, tol) {
  const tris = Array.from({ length: count }, () => []);
  for (let t = 0; t < groups.length; t++) tris[groups[t]].push(t);
  const P = (v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
  return tris.map((list) => {
    const verts = [...new Set(list.flatMap((t) => [m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]]))];
    const pts = verts.map(P);
    let nsum = [0, 0, 0];
    const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const t of list) {
      const n = triNormal(m, t), a = triArea(m, t);
      nsum = add(nsum, n, a);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += a * n[i] * n[j];
    }
    // a plane: every corner on one within tol, every triangle facing its way
    const n = unit(nsum);
    const d = pts.reduce((s, p) => s + dot(p, n), 0) / pts.length;
    if (pts.every((p) => Math.abs(dot(p, n) - d) <= tol) && list.every((t) => dot(triNormal(m, t), n) > Math.cos(Math.PI / 18))) return { kind: 'plane', n, d, tris: list };
    // a cylinder: the normals square to one axis (the covariance's least direction), the corners round it on one radius
    if (list.length >= 4) {
      const [e0, e1] = eigen3(M);
      const axis = unit(e0.vector);
      if (e0.value < 1e-3 * (e1.value + 1e-30) && list.every((t) => Math.abs(dot(triNormal(m, t), axis)) < 0.1)) {
        const [U, V] = basis(axis);
        // circle fit (least squares on x^2 + y^2 + D x + E y + F = 0)
        const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
        for (const p of pts) {
          const x = dot(p, U), y = dot(p, V), row = [x, y, 1], rhs = -(x * x + y * y);
          for (let i = 0; i < 3; i++) { b[i] += row[i] * rhs; for (let j = 0; j < 3; j++) S[i][j] += row[i] * row[j]; }
        }
        const sol = solve3(S, b);
        if (sol) {
          const cx = -sol[0] / 2, cy = -sol[1] / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - sol[2]));
          const c = add([U[0] * cx, U[1] * cx, U[2] * cx], V, cy);
          const off = (p) => { const q = sub(p, c); const h = dot(q, axis); return Math.hypot(...sub(q, [axis[0] * h, axis[1] * h, axis[2] * h])); };
          if (r > tol && pts.every((p) => Math.abs(off(p) - r) <= tol)) {
            // which way the triangles face: away from the axis (a boss) or toward it (a hole)
            let out = 0;
            for (const t of list) { const ct = [0, 1, 2].map((k) => P(m.idx[t * 3 + k])).reduce((s, p) => add(s, p, 1 / 3), [0, 0, 0]); const q = sub(ct, c); const h = dot(q, axis); out += dot(triNormal(m, t), sub(q, [axis[0] * h, axis[1] * h, axis[2] * h])) > 0 ? 1 : -1; }
            return { kind: 'cyl', axis, c, r, inward: out < 0, tris: list };
          }
        }
      }
    }
    return { kind: 'facet', tris: list };
  });
}
function basis(n) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const U = unit(crs(n, a));
  return [U, crs(n, U)];
}
function solve3(A, b) {
  const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(A);
  if (Math.abs(D) < 1e-30) return null;
  return [0, 1, 2].map((i) => det(A.map((r, k) => r.map((x, j) => (j === i ? b[k] : x)))) / D);
}

/** A point moved onto the surfaces of its groups (projected onto each in turn till it settles). */
function snapPoint(p, fits) {
  let q = p.slice();
  const surf = fits.filter((f) => f.kind !== 'facet');
  if (!surf.length) return q;
  for (let it = 0; it < 40; it++) {
    for (const f of surf) {
      if (f.kind === 'plane') q = add(q, f.n, f.d - dot(q, f.n));
      else {
        const v = sub(q, f.c), h = dot(v, f.axis), rad = sub(v, [f.axis[0] * h, f.axis[1] * h, f.axis[2] * h]), l = Math.hypot(...rad) || 1;
        q = add(add(f.c, f.axis, h), rad, f.r / l);
      }
    }
  }
  return q;
}

/**
 * A closed mesh as a solid of fitted faces. -> { shape, planes, cylinders, facets } or throws in words.
 */
export function prismaticSolid(rec, { angle = 20, tolFrac = 2e-4 } = {}) {
  const st = meshStats(rec);
  if (!st.closed) throw new Error(`${rec.name} is open (${st.holes} hole${st.holes === 1 ? '' : 's'}): only a closed mesh makes a solid. Repair or Make Closed Mesh first`);
  const size = diagOf(rec);
  const tol = Math.max(1e-5, size * tolFrac);
  let groups = rec.groups && rec.groups.length === rec.idx.length / 3 ? rec.groups : null;
  let count;
  if (!groups) { const g = faceGroups(rec, { angle: (angle * Math.PI) / 180, minSize: 3 }); groups = g.groups; count = g.count; } else count = Math.max(...groups) + 1;
  const fits = fitGroups(rec, groups, count, tol);
  const et = edgeTris(rec);
  const nv1 = rec.pos.length / 3 + 1;
  // which groups meet which, along which edges
  const pairs = new Map();
  for (const [key, l] of et) {
    if (l.length !== 2) throw new Error(`${rec.name} has edges on more than two triangles: it cannot be one solid`);
    const ga = groups[l[0]], gb = groups[l[1]];
    if (ga === gb) continue;
    const pk = ga < gb ? `${ga},${gb}` : `${gb},${ga}`;
    if (!pairs.has(pk)) pairs.set(pk, []);
    pairs.get(pk).push(key);
  }
  // a cylinder stays round only where its every edge is a circle square to its axis or a line along it
  const meetOk = (a, b) => {
    const A = fits[a], B = fits[b];
    if (A.kind === 'cyl' && B.kind === 'cyl') return false;
    if (A.kind === 'facet' || B.kind === 'facet') return A.kind !== 'cyl' && B.kind !== 'cyl';
    if (A.kind === 'cyl' || B.kind === 'cyl') { const cyl = A.kind === 'cyl' ? A : B, pl = A.kind === 'cyl' ? B : A; const c = Math.abs(dot(cyl.axis, pl.n)); return c > Math.cos(Math.PI / 180) || c < Math.sin(Math.PI / 180); }
    return true;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const pk of pairs.keys()) {
      const [a, b] = pk.split(',').map(Number);
      if (meetOk(a, b)) continue;
      for (const g of [a, b]) if (fits[g].kind === 'cyl') { fits[g] = { kind: 'facet', tris: fits[g].tris }; changed = true; }
    }
  }
  // corners moved onto their surfaces
  const nv = rec.pos.length / 3;
  const vg = Array.from({ length: nv }, () => new Set());
  for (let t = 0; t < groups.length; t++) for (let k = 0; k < 3; k++) vg[rec.idx[t * 3 + k]].add(groups[t]);
  const snapped = new Float64Array(nv * 3);
  for (let v = 0; v < nv; v++) { const q = snapPoint([rec.pos[v * 3], rec.pos[v * 3 + 1], rec.pos[v * 3 + 2]], [...vg[v]].map((g) => fits[g])); snapped.set(q, v * 3); }
  const SP = (v) => [snapped[v * 3], snapped[v * 3 + 1], snapped[v * 3 + 2]];
  const corner = (v) => vg[v].size >= 3;
  const oc = R.getOC();
  const gpP = (p) => new oc.gp_Pnt(p[0], p[1], p[2]);
  const gpD = (d) => new oc.gp_Dir(d[0], d[1], d[2]);
  const vtx = new Map();
  const V = (v) => { let x = vtx.get(v); if (!x) { const mk = new oc.BRepBuilderAPI_MakeVertex(gpP(SP(v))); x = mk.Vertex(); vtx.set(v, x); } return x; };
  const edges = new Map(); // run key -> { edge, from }
  const facetOf = (g) => fits[g].kind === 'facet';
  /** The edge for a run of a group's boundary (vertices in the order the group runs them), shared with the neighbour. */
  const runEdges = (g, nb, run, closed) => {
    const out = [];
    if (facetOf(g) || facetOf(nb)) {
      for (let i = 0; i + 1 < run.length; i++) {
        const a = run[i], b = run[i + 1], key = `e${Math.min(a, b)},${Math.max(a, b)}`;
        let e = edges.get(key);
        if (!e) { const mk = new oc.BRepBuilderAPI_MakeEdge(V(a), V(b)); if (!mk.IsDone()) throw new Error('an edge of no length'); e = { edge: mk.Edge(), from: a }; edges.set(key, e); }
        out.push(e.from === a ? e.edge : oc.TopoDS.Edge(e.edge.Reversed()));
      }
      return out;
    }
    const a = run[0], b = run[run.length - 1];
    const key = closed ? `c${Math.min(g, nb)},${Math.max(g, nb)},${Math.min(...run)}` : `r${Math.min(g, nb)},${Math.max(g, nb)},${Math.min(a, b)},${Math.max(a, b)},${run.length}`;
    let e = edges.get(key);
    if (e) return [e.from === a ? e.edge : oc.TopoDS.Edge(e.edge.Reversed())];
    const A = fits[g], B = fits[nb];
    const cyl = A.kind === 'cyl' ? A : B.kind === 'cyl' ? B : null;
    let mk;
    if (cyl && Math.abs(dot(cyl.axis, (A.kind === 'plane' ? A : B).n)) > 0.5) {
      // a circle (or an arc of it) where the flat face crosses the cylinder
      const p0 = SP(a);
      const h = dot(sub(p0, cyl.c), cyl.axis);
      const cen = add(cyl.c, cyl.axis, h);
      // the circle runs the way the run goes round the axis
      const mid = SP(run[Math.floor(run.length / 2)]);
      const p1 = SP(run[1]);
      const turn = dot(crs(sub(p0, cen), sub(closed ? p1 : mid, cen)), cyl.axis) >= 0 ? 1 : -1;
      const dir = turn > 0 ? cyl.axis : cyl.axis.map((x) => -x);
      const circ = new oc.gp_Circ(new oc.gp_Ax2(gpP(cen), gpD(dir), gpD(unit(sub(p0, cen)))), cyl.r);
      mk = closed ? new oc.BRepBuilderAPI_MakeEdge(circ, V(a), V(a)) : new oc.BRepBuilderAPI_MakeEdge(circ, V(a), V(b));
    } else {
      if (closed) throw new Error('a closed edge between two flat faces');
      mk = new oc.BRepBuilderAPI_MakeEdge(V(a), V(b));
    }
    if (!mk.IsDone()) throw new Error('an edge between two fitted faces could not be made');
    e = { edge: mk.Edge(), from: a };
    edges.set(key, e);
    return [e.edge];
  };
  // each group's boundary loops: its half-edges whose other triangle is in another group, chained
  const faces = [];
  let planes = 0, cylinders = 0, facets = 0;
  const otherTri = (t, a, b) => { const l = et.get(a < b ? a * nv1 + b : b * nv1 + a); return l[0] === t ? l[1] : l[0]; };
  for (let g = 0; g < count; g++) {
    const fit = fits[g];
    if (!fit.tris.length) continue;
    if (fit.kind === 'facet') {
      for (const t of fit.tris) {
        const vs = [rec.idx[t * 3], rec.idx[t * 3 + 1], rec.idx[t * 3 + 2]];
        const mw = new oc.BRepBuilderAPI_MakeWire();
        for (let k = 0; k < 3; k++) {
          const a = vs[k], b = vs[(k + 1) % 3];
          const nb = groups[otherTri(t, a, b)];
          for (const e of (nb === g ? facetEdge(a, b) : runEdges(g, nb, [a, b], false))) mw.Add(e);
        }
        const P0 = SP(vs[0]), n = unit(crs(sub(SP(vs[1]), P0), sub(SP(vs[2]), P0)));
        const mf = new oc.BRepBuilderAPI_MakeFace(new oc.gp_Pln(gpP(P0), gpD(n)), mw.Wire(), true);
        if (!mf.IsDone()) throw new Error('a faceted face could not be made');
        faces.push(mf.Face());
      }
      facets++;
      continue;
    }
    const next = new Map(); // a -> [{ b, nb }]
    for (const t of fit.tris) for (let k = 0; k < 3; k++) {
      const a = rec.idx[t * 3 + k], b = rec.idx[t * 3 + ((k + 1) % 3)];
      const nb = groups[otherTri(t, a, b)];
      if (nb === g) continue;
      if (!next.has(a)) next.set(a, []);
      next.get(a).push({ b, nb });
    }
    const loops = [];
    while (next.size) {
      const start = next.keys().next().value;
      const loop = [];
      let cur = start, guard = 0;
      do {
        const l = next.get(cur);
        const h = l.shift();
        if (!l.length) next.delete(cur);
        loop.push({ a: cur, b: h.b, nb: h.nb });
        cur = h.b;
      } while (cur !== start && next.has(cur) && guard++ < 1e6);
      loops.push(loop);
    }
    const wires = [];
    for (const loop of loops) {
      // runs: a new run where the neighbour changes or at a corner of three groups
      let s = loop.findIndex((h, i) => h.nb !== loop[(i + loop.length - 1) % loop.length].nb || corner(h.a));
      const closedRun = s < 0;
      if (s < 0) s = 0;
      const hs = loop.slice(s).concat(loop.slice(0, s));
      const runs = [];
      for (const h of hs) {
        const last = runs[runs.length - 1];
        if (last && last.nb === h.nb && !corner(h.a)) last.v.push(h.b); else runs.push({ nb: h.nb, v: [h.a, h.b] });
      }
      const mw = new oc.BRepBuilderAPI_MakeWire();
      for (const r of runs) for (const e of runEdges(g, r.nb, r.v, closedRun && runs.length === 1)) mw.Add(e);
      if (!mw.IsDone()) throw new Error(`the edges round a ${fit.kind === 'plane' ? 'flat' : 'round'} face do not close`);
      // the loop's area seen along the face's normal: the outer loop is the biggest
      const pts = loop.map((h) => SP(h.a));
      const nrm = fit.kind === 'plane' ? fit.n : fit.axis;
      let ar = 0;
      const [U, W] = basis(nrm);
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; ar += dot(p, U) * dot(q, W) - dot(q, U) * dot(p, W); }
      // a hole's loops run the other way round its axis: turned, so the face is made facing out, then turned back
      const w = fit.kind === 'cyl' && fit.inward ? oc.TopoDS.Wire(mw.Wire().Reversed()) : mw.Wire();
      wires.push({ wire: w, area: Math.abs(ar) });
    }
    wires.sort((a, b) => b.area - a.area);
    let mf;
    if (fit.kind === 'plane') {
      mf = new oc.BRepBuilderAPI_MakeFace(new oc.gp_Pln(gpP(add([0, 0, 0], fit.n, fit.d)), gpD(fit.n)), wires[0].wire, true);
      planes++;
    } else {
      const [X] = basis(fit.axis);
      const surf = new oc.Geom_CylindricalSurface(new oc.gp_Ax3(gpP(fit.c), gpD(fit.axis), gpD(X)), fit.r);
      mf = new oc.BRepBuilderAPI_MakeFace(surf, wires[0].wire, true);
      cylinders++;
    }
    for (const w of wires.slice(1)) mf.Add(w.wire);
    if (!mf.IsDone()) throw new Error(`a ${fit.kind === 'plane' ? 'flat' : 'round'} face could not be made`);
    const fix = new oc.ShapeFix_Face(mf.Face());
    fix.Perform(new oc.Message_ProgressRange());
    let face = fix.Face();
    // a hole's cylinder faces in toward its axis
    if (fit.kind === 'cyl' && fit.inward) face = oc.TopoDS.Face(face.Reversed());
    faces.push(face);
  }
  function facetEdge(a, b) {
    const key = `e${Math.min(a, b)},${Math.max(a, b)}`;
    let e = edges.get(key);
    if (!e) { const mk = new oc.BRepBuilderAPI_MakeEdge(V(a), V(b)); e = { edge: mk.Edge(), from: a }; edges.set(key, e); }
    return [e.from === a ? e.edge : oc.TopoDS.Edge(e.edge.Reversed())];
  }
  const shape = sewFaces(faces, tol * 2);
  return { shape, planes, cylinders, facets };
}
