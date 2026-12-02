// GENERATIVE DESIGN: one outcome (one material with one manufacturing method) from start to end, built on the shape
// optimizer (simp.js) and its shape (shape.js): the design space meshed (the preserve geometry, the space between it or a
// starting shape, the obstacles cut out and kept clear by their offset), the load cases found on the preserve faces,
// the optimizer run under the method's map (mfg.js) toward the objective (the least mass that keeps a safety factor, or
// the stiffest part at a mass), the outcome's shape made (a smooth surface; a 2-axis cut's fitted profile made a plate),
// and that shape studied again by static stress, case by case, for the numbers the gallery shows. Pure numbers: the sim
// worker runs it (src/sim/worker.js), the tests run it in Node.
//
// runGenerativeJob(job, {onProgress, onIteration}) -> outcome
//   job = {
//     type: 'generative',
//     bodies: [{id, name, positions, indices, faceRanges, faceTypes, role: 'preserve' | 'obstacle' | 'start'}]
//     material: {key, name, E, nu, Fy, density}                         (psi, lb/in³)
//     cases: [{name, supports: [as src/sim/solid/job.js], loads: [force | pressure | {kind: 'moment', faces, M: [x, y, z]}
//             (in·lbf)], gravity: true | false}]                    faces: [{body (index), face}]
//     objective: {kind: 'minMass', sf} | {kind: 'maxStiffness', mass (lb)}, disp: inches | null (a limit, optional)
//     method: {kind: 'unrestricted' | 'additive' | 'mill25' | 'mill3' | 'cut2', dir, dirs, overhang, tool, thickness}
//     symmetry: [{point, normal}], obstacleOffset (in), size (in; 0 = from the resolution), resolution: 'coarse' |
//     'medium' | 'fine', iterations
//   }
//   outcome = {numbers: {mass, volume, maxVm, leastSf, maxMove, compliance}, surface: {positions, indices}, profile?,
//              snapshots: [Uint8Array a tet], history, lite: {nodes, tets, faces, normals} (to cut any step again),
//              check: {ok, kind, bad}, size, iterations, converged, seconds, ...}
import { meshBodies, pointsInside, boxOf } from '../solid/mesher.js';
import { supportsInto, loadsInto, facesOf, axisOfFaces } from '../solid/job.js';
import { solveStaticModel } from '../solid/solve.js';
import { FACES } from '../solid/fea.js';
import { optimizeShape, tetCentres } from './simp.js';
import { manufacturingMap, dirOf, brickTable, columnsOf, extrusionCheck, undercutCheck, overhangCheck } from './mfg.js';
import { shapeSurface, meshStats, thresholdFor } from './shape.js';
import { traceLoops, fitProfile, prismOf, profileCounts, sectionOf, snapProfile } from './profile.js';

export const RESOLUTIONS = Object.freeze({ coarse: { label: 'Coarse', bricks: 1200 }, medium: { label: 'Medium', bricks: 2500 }, fine: { label: 'Fine', bricks: 5000 } });
export const OBJECTIVES = Object.freeze({ minMass: 'Minimize Mass', maxStiffness: 'Maximize Stiffness' });
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A box as the kernel's display tessellation (six flat faces). */
export function boxSurface([x0, y0, z0], [x1, y1, z1]) {
  const P = [], I = [], ranges = [], types = [];
  const quad = (a, b, c, d) => { const s = I.length, base = P.length / 3; P.push(...a, ...b, ...c, ...d); I.push(base, base + 1, base + 2, base, base + 2, base + 3); ranges.push(s, 6); types.push('PLANE'); };
  quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I), faceRanges: Int32Array.from(ranges), faceTypes: types };
}

/** The design space: what is meshed (preserves first, obstacles cut out, then the space) and where a 2-axis plate is. */
export function designSpace(job) {
  const bodies = job.bodies || [];
  const pres = bodies.map((b, i) => ({ b, i })).filter((x) => x.b.role === 'preserve');
  const obst = bodies.map((b, i) => ({ b, i })).filter((x) => x.b.role === 'obstacle');
  const start = bodies.map((b, i) => ({ b, i })).find((x) => x.b.role === 'start') || null;
  if (!pres.length && !start) throw new Error('Add Preserve Geometry: the bodies the part must keep (where it mounts and where the loads go on)');
  const method = job.method || { kind: 'unrestricted' };
  const src = pres.length ? pres.map((x) => x.b) : [start.b];
  const box = boxOf(start ? [start.b, ...pres.map((x) => x.b)] : src);
  const m = job.margin > 0 ? job.margin : 0;
  const lo = box.lo.map((v) => v - m), hi = box.hi.map((v) => v + m);
  let slab = null;
  if (method.kind === 'cut2') {
    const { axis } = dirOf(method.dir || '+z');
    const t = method.thickness;
    if (!(t > 0)) throw new Error('2-Axis Cutting: give the plate thickness');
    const pb = boxOf(src);
    // the plate sits on the preserve geometry's low side along the cut (a plate of their thickness: on them exactly)
    slab = { axis, s0: pb.lo[axis], s1: pb.lo[axis] + t };
    lo[axis] = slab.s0; hi[axis] = slab.s1;
    // (0.116.0 m116) every preserve body must reach into the plate: one off it can never be joined (said at Generate)
    for (const x of pres) {
      const bb = boxOf([x.b]);
      if (bb.hi[axis] <= slab.s0 + 1e-6 || bb.lo[axis] >= slab.s1 - 1e-6) throw new Error(`2-Axis Cutting: ${x.b.name || 'a preserve body'} is off the plate (the plate runs ${'xyz'[axis]} ${Math.round(slab.s0 * 1000) / 1000} to ${Math.round(slab.s1 * 1000) / 1000} in, its thickness from the lowest preserve body along the cut): move it into the plate, or give the plate more thickness`);
    }
  }
  const space = start ? start.b : boxSurface(lo, hi);
  // the mesh's bodies: [preserves..., obstacles (take no bricks: cut out), the space, (a 2-axis plate's faces as grid lines)]
  const list = [...pres.map((x) => ({ ...x.b, material: 0 })), ...obst.map((x) => ({ ...x.b, material: 0, keep: false })), { ...space, material: 0, name: 'design space' }];
  if (slab && start) list.push({ ...boxSurface(lo, hi), material: 0, keep: false });
  const index = new Map(); // job body index -> mesh body index
  pres.forEach((x, k) => index.set(x.i, k));
  obst.forEach((x, k) => index.set(x.i, pres.length + k));
  if (start) index.set(start.i, pres.length + obst.length);
  return { list, index, pres: pres.length, obst: obst.map((x) => x.b), slab, lo, hi, spaceIndex: pres.length + obst.length };
}

/** The element size for a resolution: the design space's volume split in about that many bricks (a plate: two through it at least). */
export function sizeFor(job, ds) {
  if (job.size > 0) return job.size;
  const N = (RESOLUTIONS[job.resolution] || RESOLUTIONS.medium).bricks;
  const span = ds.lo.map((v, k) => ds.hi[k] - v);
  const h = Math.cbrt((span[0] * span[1] * span[2]) / N);
  // a plate: two bricks through its thickness at least
  return ds.slab ? Math.min(h, (ds.slab.s1 - ds.slab.s0) / 2) : h;
}

/** The point on triangle (a, b, c) nearest p, and its distance. */
function triDist(p, a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  const at = (u, v) => Math.hypot(p[0] - (a[0] + u * ab[0] + v * ac[0]), p[1] - (a[1] + u * ab[1] + v * ac[1]), p[2] - (a[2] + u * ab[2] + v * ac[2]));
  if (d1 <= 0 && d2 <= 0) return at(0, 0);
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]], d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0);
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return at(1 - w, w); }
  const den = 1 / (va + vb + vc);
  return at(vb * den, vc * den);
}
const triOf = (b, t) => [0, 1, 2].map((k) => { const v = b.indices[3 * t + k]; return [b.positions[3 * v], b.positions[3 * v + 1], b.positions[3 * v + 2]]; });

/**
 * The mesh's faces of body faces, the faces between bodies too (a preserve face the design space covers is still
 * where its support or load goes): outside faces of the face, and the tet faces of the body that sit on it. -> a finder
 * as src/sim/solid/job.js's facesOf takes.
 */
export function faceFinder(mesh, bodies, h) {
  const ne = mesh.tets.length / 10;
  let between = null;
  const cache = new Map();
  const P = (n) => [mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2]];
  const inner = () => {
    if (between) return between;
    const seen = new Map();
    for (let e = 0; e < ne; e++) for (const f of FACES) {
      const c = f.c.map((k) => mesh.tets[10 * e + k]);
      const key = [...c].sort((x, y) => x - y).join(',');
      const was = seen.get(key);
      if (was === undefined) seen.set(key, { e, f });
      else if (was && mesh.body[was.e] !== mesh.body[e]) { seen.set(key, null); (between ||= []).push(was, { e, f }); }
      else seen.set(key, null);
    }
    between ||= [];
    return between;
  };
  const faceOfTet = ({ e, f }) => {
    const c = f.c.map((k) => mesh.tets[10 * e + k]), m = f.m.map((k) => mesh.tets[10 * e + k]);
    const [a, b, q] = c.map(P);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n) || 1;
    return { n: [...c, ...m], area: L / 2, normal: n.map((x) => x / L), centre: [0, 1, 2].map((k) => (a[k] + b[k] + q[k]) / 3), body: mesh.body[e] };
  };
  const find = (body, face) => {
    const key = `${body}:${face}`;
    if (cache.has(key)) return cache.get(key);
    const out = mesh.faces.filter((f) => f.body === body && f.face === face);
    const b = bodies[body], R = b?.faceRanges;
    if (R && R[2 * face] >= 0) {
      const s = R[2 * face] / 3, cnt = R[2 * face + 1] / 3;
      const tris = [];
      for (let t = s; t < s + cnt; t++) tris.push(triOf(b, t));
      for (const it of inner()) {
        if (mesh.body[it.e] !== body) continue;
        const f = faceOfTet(it);
        let best = Infinity;
        for (const T of tris) { const d = triDist(f.centre, T[0], T[1], T[2]); if (d < best) best = d; }
        if (best <= 0.3 * h) out.push(f);
      }
    }
    cache.set(key, out);
    return out;
  };
  return (m, list, what) => {
    const out = [];
    for (const x of list || []) out.push(...find(x.body, x.face));
    if ((list || []).length && !out.length) throw new Error(`${what}: its faces are not on the meshed part (a finer resolution may reach them)`);
    return out;
  };
}

// (0.116.0 m116: momentLoads / momentAt moved to src/sim/solid/moment.js, shared with SIMULATION's solid studies)
export { momentLoads, momentAt } from '../solid/moment.js';
import { momentLoads, momentAt } from '../solid/moment.js';

/** A load case on a mesh: {name, fixed, springs, loads, gravity} (the optimizer's and the static solve's form). */
function caseModel(mesh, cs, find) {
  const m = {};
  if (!(cs.supports || []).length) throw new Error(`${cs.name || 'A load case'}: add a support (a Fixed, Pin or Frictionless constraint)`);
  supportsInto(mesh, cs.supports, m, find);
  const loads = loadsInto(mesh, (cs.loads || []).filter((l) => l.kind !== 'moment'), find);
  for (const l of cs.loads || []) if (l.kind === 'moment') loads.push(...momentLoads(mesh, find(mesh, l.faces, 'A moment'), l.M));
  if (!loads.length && !cs.gravity) throw new Error(`${cs.name || 'A load case'}: add a force, a pressure, a moment or gravity`);
  return { name: cs.name, fixed: m.fixed, springs: m.springs, loads, gravity: cs.gravity ? [0, 0, -1] : null };
}

/** Quantized densities (0..255) of one step: what the gallery's iteration slider cuts again. */
const quantize = (xp) => { const q = new Uint8Array(xp.length); for (let e = 0; e < xp.length; e++) q[e] = Math.max(0, Math.min(255, Math.round(xp[e] * 255))); return q; };

/** The corner nodes and tets, and the outside faces' corners and normals: enough to cut the shape at any step. */
export function liteMesh(mesh) {
  const ne = mesh.tets.length / 10, map = new Map(), nodes = [];
  const id = (n) => { let k = map.get(n); if (k === undefined) { k = nodes.length / 3; map.set(n, k); nodes.push(mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2]); } return k; };
  const tets = new Uint32Array(4 * ne);
  for (let e = 0; e < ne; e++) for (let a = 0; a < 4; a++) tets[4 * e + a] = id(mesh.tets[10 * e + a]);
  const faces = new Uint32Array(3 * mesh.faces.length), normals = new Float32Array(3 * mesh.faces.length);
  mesh.faces.forEach((f, i) => { for (let a = 0; a < 3; a++) faces[3 * i + a] = id(f.n[a]); normals.set(f.normal, 3 * i); });
  return { nodes: Float32Array.from(nodes), tets, faces, normals };
}
/** A lite mesh back as shapeSurface takes it (10-node stride, the faces' corners and normals). */
export function fromLite(lite) {
  const ne = lite.tets.length / 4, tets = new Uint32Array(10 * ne);
  for (let e = 0; e < ne; e++) for (let a = 0; a < 4; a++) tets[10 * e + a] = lite.tets[4 * e + a];
  const faces = [];
  for (let i = 0; i < lite.faces.length / 3; i++) faces.push({ n: [lite.faces[3 * i], lite.faces[3 * i + 1], lite.faces[3 * i + 2]], normal: [lite.normals[3 * i], lite.normals[3 * i + 1], lite.normals[3 * i + 2]] });
  return { mesh: { nodes: lite.nodes, tets }, faces };
}
/** The surface of one step's densities (the iteration slider; 0..255 or 0..1 values). */
export function stepSurface(lite, dens, { smooth = 4, share = null } = {}) {
  const { mesh, faces } = fromLite(lite);
  const d = dens instanceof Uint8Array ? Float64Array.from(dens, (x) => x / 255) : dens;
  // a step still grey is cut where it keeps its own mass share
  const threshold = share > 0 ? Math.min(0.6, Math.max(0.3, thresholdFor(mesh, d, share))) : 0.5;
  return shapeSurface(mesh, d, { threshold, faces, smooth, pinOutside: true });
}

/**
 * The faces of an outcome's surface for its static check: each triangle on one of the load cases' preserve faces
 * (within tol of it, facing its way) takes that face; the rest are a flat face for each plane (c1181s: as the exported
 * Solid Body has them). -> a body in the kernel's form and the map from the job's {body, face} to its face.
 */
export function transferFaces(surf, bodies, wanted, tol) {
  const P = surf.positions, I = surf.indices, nt = I.length / 3;
  const want = [...new Map(wanted.map((x) => [`${x.body}:${x.face}`, x])).values()];
  const src = new Int32Array(nt).fill(-1);
  const tris = want.map((x) => {
    const b = bodies[x.body], R = b.faceRanges, s = R[2 * x.face] / 3, cnt = R[2 * x.face + 1] / 3, out = [];
    for (let t = s; t < s + cnt; t++) {
      const T = triOf(b, t);
      const u = T[1].map((v, k) => v - T[0][k]), w = T[2].map((v, k) => v - T[0][k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n) || 1;
      out.push({ T, n: n.map((v) => v / L) });
    }
    return out;
  });
  const tri = (t) => {
    const A = [0, 1, 2].map((k) => [P[3 * I[3 * t + k]], P[3 * I[3 * t + k] + 1], P[3 * I[3 * t + k] + 2]]);
    const c = [0, 1, 2].map((k) => (A[0][k] + A[1][k] + A[2][k]) / 3);
    const u = A[1].map((v, k) => v - A[0][k]), w = A[2].map((v, k) => v - A[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n) || 1;
    return { c, n: n.map((v) => v / L) };
  };
  // c1181s: the triangles that lie on the face itself (a cut plate's ends, a pad's face) are the face, as the person
  // picks it on the exported body; only a face the shape has none on (a smoothed surface near it) takes the triangles
  // within tol of it facing its way (a sloped strip next to a support's face, fixed too, made the check stiffer)
  const exact = new Array(want.length).fill(0);
  for (let t = 0; t < nt; t++) {
    const { c, n } = tri(t);
    for (let k = 0; k < want.length && src[t] < 0; k++) for (const q of tris[k]) {
      if (Math.abs(n[0] * q.n[0] + n[1] * q.n[1] + n[2] * q.n[2]) < 0.9999) continue;
      if (triDist(c, q.T[0], q.T[1], q.T[2]) <= 1e-4) { src[t] = k; exact[k]++; break; }
    }
  }
  for (let t = 0; t < nt; t++) {
    if (src[t] >= 0) continue;
    const { c, n } = tri(t);
    for (let k = 0; k < want.length && src[t] < 0; k++) {
      if (exact[k]) continue;
      for (const q of tris[k]) {
        if (Math.abs(n[0] * q.n[0] + n[1] * q.n[1] + n[2] * q.n[2]) < 0.8) continue;
        if (triDist(c, q.T[0], q.T[1], q.T[2]) <= tol) { src[t] = k; break; }
      }
    }
  }
  // regroup the triangles face by face. c1181s: as Export Outcome > Solid Body makes the shape (each triangle a flat face,
  // the flat ones on one plane merged), so the check meshes it as SIMULATION meshes the exported body: every face flat,
  // the rest split plane by plane (a plate's top and sides are faces the mesh keeps; one free face called round left
  // them to the pull and gave the check a safety factor 0.055 where Static Stress of the export gave 2.09)
  const planeOf = new Array(nt).fill(null), groups = new Map();
  for (let t = 0; t < nt; t++) {
    if (src[t] >= 0) continue;
    const a = 3 * I[3 * t], b = 3 * I[3 * t + 1], c = 3 * I[3 * t + 2];
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n) || 1;
    const nu = n.map((v) => v / L), d = nu[0] * P[a] + nu[1] * P[a + 1] + nu[2] * P[a + 2];
    const key = `${nu.map((v) => Math.round(v * 1e4)).join(',')}|${Math.round(d * 1e4)}`;
    planeOf[t] = key;
    if (!groups.has(key)) groups.set(key, groups.size);
  }
  // face 0: the first free plane; 1..n: the wanted faces; then the other free planes
  const faceOf = (t) => (src[t] >= 0 ? src[t] + 1 : groups.get(planeOf[t]) === 0 ? 0 : want.length + groups.get(planeOf[t]));
  const nf = want.length + Math.max(1, groups.size);
  const lists = Array.from({ length: nf }, () => []);
  for (let t = 0; t < nt; t++) lists[faceOf(t)].push(t);
  const order = [], ranges = [], types = [];
  for (const l of lists) { ranges.push(order.length, 3 * l.length); for (const t of l) order.push(I[3 * t], I[3 * t + 1], I[3 * t + 2]); types.push('PLANE'); }
  const map = new Map(want.map((x, k) => [`${x.body}:${x.face}`, k + 1]));
  return { body: { positions: Float32Array.from(P), indices: Uint32Array.from(order), faceRanges: Int32Array.from(ranges), faceTypes: types }, map, found: want.map((x, k) => ranges[2 * (k + 1) + 1] > 0) };
}

/** The nodes of a mesh on (or within tol of) a body face's triangles, each with that face's normal there. */
export function nodesNear(mesh, body, face, tol) {
  const R = body.faceRanges, s = R[2 * face] / 3, cnt = R[2 * face + 1] / 3, tris = [];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let t = s; t < s + cnt; t++) {
    const T = triOf(body, t);
    const u = T[1].map((v, k) => v - T[0][k]), w = T[2].map((v, k) => v - T[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n) || 1;
    tris.push({ T, n: n.map((v) => v / L), area: L / 2 });
    for (const P of T) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[k]); hi[k] = Math.max(hi[k], P[k]); }
  }
  const out = [];
  const N = mesh.nodes;
  for (let i = 0; i < N.length / 3; i++) {
    const p = [N[3 * i], N[3 * i + 1], N[3 * i + 2]];
    if (p.some((v, k) => v < lo[k] - tol || v > hi[k] + tol)) continue;
    let best = Infinity, bn = null;
    for (const q of tris) { const d = triDist(p, q.T[0], q.T[1], q.T[2]); if (d < best) { best = d; bn = q.n; } }
    if (best <= tol) out.push({ n: i, normal: bn });
  }
  return { nodes: out, area: tris.reduce((x, q) => x + q.area, 0), tris };
}

/**
 * A load case on the outcome's own mesh: each constraint and load on its faces where the outcome's surface has them
 * (as SIMULATION's static stress puts them), else on the mesh's nodes on the preserve face where the outcome covers it
 * (the load goes into the preserve geometry wherever its face ends up).
 */
export function caseOnShape(mesh, cs, bodies, faceMap, tol) {
  const model = { fixed: new Map(), springs: [], loads: [] };
  const hold = (n, ch) => { const was = model.fixed.get(n) || ''; if (!was.includes(ch)) model.fixed.set(n, was + ch); };
  const along = (n, d) => { const k = [0, 1, 2].findIndex((a) => Math.abs(Math.abs(d[a]) - 1) < 1e-6); if (k >= 0) hold(n, 'xyz'[k]); else model.springs.push({ node: n, n: d }); };
  const where = (list, what) => {
    const faces = [], nodes = [];
    let area = 0;
    for (const x of list || []) {
      const k = faceMap.get(`${x.body}:${x.face}`);
      const on = k !== undefined ? mesh.faces.filter((f) => f.face === k) : [];
      if (on.length) { faces.push(...on); continue; }
      const nn = nodesNear(mesh, bodies[x.body], x.face, tol);
      nodes.push(...nn.nodes); area += nn.area;
    }
    if (!faces.length && !nodes.length) throw Object.assign(new Error(`The outcome comes apart: ${what.toLowerCase()}'s faces are not on its shape (nothing joins them to the rest)`), { apart: true });
    return { faces, nodes, area };
  };
  for (const s of cs.supports || []) {
    const W = where(s.faces, 'A support');
    if (W.faces.length) { const m = {}; supportsInto(mesh, [{ ...s, faces: [] }], m, () => W.faces); for (const [n, d] of m.fixed) for (const ch of d) hold(n, ch); model.springs.push(...m.springs); }
    if (!W.nodes.length) continue;
    if (s.kind === 'fixed') for (const x of W.nodes) hold(x.n, 'xyz');
    else if (s.kind === 'frictionless') for (const x of W.nodes) along(x.n, x.normal);
    else {
      const pseudo = W.nodes.map((x) => ({ area: 1, normal: x.normal, centre: [mesh.nodes[3 * x.n], mesh.nodes[3 * x.n + 1], mesh.nodes[3 * x.n + 2]] }));
      const ax = axisOfFaces(pseudo);
      for (const x of W.nodes) {
        const p = [mesh.nodes[3 * x.n], mesh.nodes[3 * x.n + 1], mesh.nodes[3 * x.n + 2]];
        const rel = p.map((v, k) => v - ax.point[k]), t = rel[0] * ax.dir[0] + rel[1] * ax.dir[1] + rel[2] * ax.dir[2];
        const rad = rel.map((v, k) => v - t * ax.dir[k]), rl = Math.hypot(...rad) || 1, r = rad.map((v) => v / rl);
        const tan = [ax.dir[1] * r[2] - ax.dir[2] * r[1], ax.dir[2] * r[0] - ax.dir[0] * r[2], ax.dir[0] * r[1] - ax.dir[1] * r[0]];
        if (s.radial !== false) along(x.n, r);
        if (s.axial !== false) along(x.n, ax.dir);
        if (s.tangential) along(x.n, tan);
      }
    }
  }
  for (const l of cs.loads || []) {
    const W = where(l.faces, 'A load');
    if (W.faces.length && l.kind !== 'moment') model.loads.push(...loadsInto(mesh, [{ ...l, faces: [] }], () => W.faces));
    if (W.faces.length && l.kind === 'moment') model.loads.push(...momentLoads(mesh, W.faces, l.M));
    if (!W.nodes.length) continue;
    const k = W.nodes.length;
    if (l.kind === 'moment') { model.loads.push(...momentAt(mesh, new Map(W.nodes.map((x) => [x.n, 1])), l.M)); continue; }
    for (const x of W.nodes) {
      let F;
      if (l.kind === 'pressure') F = x.normal.map((v) => (-v * l.psi * W.area) / k);
      else if (l.normal !== undefined) F = x.normal.map((v) => (-v * l.normal) / k);
      else F = l.F.map((v) => v / k);
      model.loads.push({ node: x.n, F });
    }
  }
  if (!model.fixed.size && !model.springs.length) throw new Error('A load case\'s supports are not on the outcome\'s shape');
  return model;
}

/**
 * The pieces of the check's mesh no support holds. 0.116.0 m116: a piece that carries a load of the study is the outcome
 * come apart (the load has no way to the supports): refused (an Error naming the case), never held still - holding it
 * gave a bracket whose load pad hung free in the air a safety factor of 308. A piece that carries nothing (a sliver the
 * remeshing left apart) is held still, which leaves it out of the numbers (no strain, no stress) as if it were not there.
 */
function holdLoosePieces(mesh, m, csName = 'A load case') {
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10;
  const up = new Int32Array(nn).map((_, i) => i);
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let e = 0; e < ne; e++) { const a = root(mesh.tets[10 * e]); for (let k = 1; k < 10; k++) { const b = root(mesh.tets[10 * e + k]); if (b !== a) up[b] = a; } }
  const held = new Set([...m.fixed.keys(), ...m.springs.map((s) => s.node)].map(root));
  for (const l of m.loads || []) {
    const nodes = l.node !== undefined ? [l.node] : (l.faces || []).flatMap((f) => f.n);
    if (nodes.some((n) => !held.has(root(n)))) throw Object.assign(new Error(`The outcome comes apart: ${csName}'s load is on a piece not joined to the supports`), { apart: true });
  }
  let loose = 0;
  for (let n = 0; n < nn; n++) if (!held.has(root(n))) { m.fixed.set(n, 'xyz'); loose++; }
  return loose;
}

/** The outcome's shape studied by static stress, case by case: the gallery's numbers. */
export function checkShape(body, faceMap, cases, material, h, { bodies = [], onProgress, solver = null } = {}) {
  const mesh = meshBodies([{ ...body, material: 0 }], { size: h, curvature: true }, {});
  let leastSf = Infinity, maxVm = 0, maxMove = 0, sfAt = null, worstCase = null;
  const per = [];
  cases.forEach((cs, ci) => {
    onProgress?.(`Checking ${cs.name || 'the load case'}`, ci / cases.length);
    const m = caseOnShape(mesh, cs, bodies, faceMap, 0.45 * h);
    holdLoosePieces(mesh, m, cs.name || 'A load case');
    const model = { mesh, materials: [material], pairs: [], gravity: cs.gravity ? [0, 0, -1] : null, ...m };
    // (0.116.0 m116) conjugate gradients on the two-level V-cycle: 3 to 6 times faster than the factor or block SSOR here
    const r = solveStaticModel(model, { solver: solver || { method: 'iterative', precond: 'amg', nodes: mesh.nodes, tol: 1e-9 } });
    per.push({ name: cs.name, leastSf: r.leastSf, maxVm: r.maxVm, maxMove: r.maxMove });
    if (r.leastSf < leastSf) { leastSf = r.leastSf; sfAt = r.sfAt >= 0 ? [mesh.nodes[3 * r.sfAt], mesh.nodes[3 * r.sfAt + 1], mesh.nodes[3 * r.sfAt + 2]] : null; worstCase = cs.name; }
    maxVm = Math.max(maxVm, r.maxVm); maxMove = Math.max(maxMove, r.maxMove);
  });
  return { leastSf, maxVm, maxMove, sfAt, worstCase, per, elements: mesh.tets.length / 10 };
}

export function runGenerativeJob(job, { onProgress, onIteration } = {}) {
  const t0 = now();
  const prog = (stage, share, extra) => onProgress?.(stage, share, extra);
  const mat = job.material;
  if (!mat?.E) throw new Error('The outcome has no material');
  const obj = job.objective || { kind: 'minMass', sf: 2 };
  if (obj.kind === 'minMass' && !(mat.Fy > 0)) throw new Error(`${mat.name}: no yield strength, so no safety factor: use Maximize Stiffness, or another material`);
  if (!(job.cases || []).length) throw new Error('Add a load case with supports and loads');
  const method = job.method || { kind: 'unrestricted' };
  prog('Meshing the design space', 0);
  const ds = designSpace(job);
  const presNames = (job.bodies || []).filter((b) => b.role === 'preserve').map((b, k) => b.name || `Preserve body ${k + 1}`);
  const h = sizeFor(job, ds);
  const mesh = meshBodies(ds.list, { size: h, curvature: true }, { onProgress: (s, x) => prog(`Meshing: ${s.toLowerCase()}`, x) });
  const ne = mesh.tets.length / 10;
  const meshSec = (now() - t0) / 1000;
  // the cases' faces are on the job's bodies: on the mesh's
  const toMesh = (list) => (list || []).map((x) => ({ body: ds.index.get(x.body), face: x.face })).filter((x) => x.body !== undefined);
  const cases = job.cases.map((cs, k) => ({
    name: cs.name || `Load case ${k + 1}`, gravity: !!cs.gravity,
    supports: (cs.supports || []).map((s) => ({ ...s, faces: toMesh(s.faces) })),
    loads: (cs.loads || []).map((l) => ({ ...l, faces: toMesh(l.faces) })),
  }));
  const find = faceFinder(mesh, ds.list, h);
  const models = cases.map((cs) => caseModel(mesh, cs, find));
  // kept and empty: the preserve bodies' tets and the tets on load and support faces; the obstacles' offset, a plate's outside
  const keep = new Uint8Array(ne), empty = new Uint8Array(ne);
  for (let e = 0; e < ne; e++) if (mesh.body[e] < ds.pres) keep[e] = 1;
  const bcNodes = new Set();
  for (const cs of cases) for (const it of [...cs.supports, ...cs.loads]) for (const f of find(mesh, it.faces, 'A load')) for (const n of f.n) bcNodes.add(n);
  for (let e = 0; e < ne; e++) if (!keep[e]) for (let a = 0; a < 10; a++) if (bcNodes.has(mesh.tets[10 * e + a])) { keep[e] = 1; break; }
  const supNodes = new Set();
  for (const cs of cases) for (const it of cs.supports) for (const f of find(mesh, it.faces, 'A support')) for (const n of f.n) supNodes.add(n);
  const supTets = new Uint8Array(ne);
  for (let e = 0; e < ne; e++) for (let a = 0; a < 10; a++) if (supNodes.has(mesh.tets[10 * e + a])) { supTets[e] = 1; break; }
  const { c } = tetCentres(mesh);
  const off = job.obstacleOffset > 0 ? job.obstacleOffset : 0;
  for (const ob of ds.obst) {
    // inside the obstacle (a brick that slipped in) or within its offset of its surface
    const pts = [];
    for (let e = 0; e < ne; e++) pts.push([c[3 * e], c[3 * e + 1], c[3 * e + 2]]);
    const ins = pointsInside(ob, pts);
    const bb = boxOf([ob]);
    const nt = ob.indices.length / 3;
    for (let e = 0; e < ne; e++) {
      if (keep[e]) continue;
      if (ins[e]) { empty[e] = 1; continue; }
      if (!off) continue;
      const p = pts[e];
      if (p.some((v, k) => v < bb.lo[k] - off || v > bb.hi[k] + off)) continue;
      for (let t = 0; t < nt; t++) { const T = triOf(ob, t); if (triDist(p, T[0], T[1], T[2]) <= off) { empty[e] = 1; break; } }
    }
  }
  if (ds.slab) for (let e = 0; e < ne; e++) { const v = c[3 * e + ds.slab.axis]; if (v < ds.slab.s0 - 1e-9 || v > ds.slab.s1 + 1e-9) { empty[e] = 1; keep[e] = 0; } }
  const post = manufacturingMap(mesh, ds.slab ? { ...method, slab: ds.slab } : method, { keep, empty });
  // the objective: a target mass share moved toward the safety factor (and the displacement limit), or held at the mass asked
  const Vall = tetCentres(mesh).v.reduce((s, x) => s + x, 0);
  // the share of the space the preserve geometry already fills and the share kept empty: the target counts the first
  const vt = tetCentres(mesh).v;
  let keptV = 0, emptyV = 0;
  for (let e = 0; e < ne; e++) { if (keep[e]) keptV += vt[e]; else if (empty[e]) emptyV += vt[e]; }
  const keptShare = keptV / Vall, freeShare = Math.max(1e-6, 1 - keptShare - emptyV / Vall);
  let target = keptShare + 0.3 * freeShare;
  if (obj.kind === 'maxStiffness') {
    if (!(obj.mass > 0)) throw new Error('Maximize Stiffness: give the target mass');
    target = obj.mass / (Vall * mat.density);
    if (target >= 0.97) throw new Error(`Maximize Stiffness: ${obj.mass} lb is more than the design space weighs in ${mat.name}`);
    if (target <= keptShare + 0.01) throw new Error(`Maximize Stiffness: the preserve geometry alone weighs ${Math.round(keptV * mat.density * 1000) / 1000} lb in ${mat.name}: give a larger mass target`);
  }
  // the optimizer starts with the free space at the density that meets the target (not over it)
  const startAt = (t) => Math.min(0.95, Math.max(0.05, (t - keptShare) / freeShare));
  const floor = keptShare + 0.02 * freeShare;
  const sfWant = obj.kind === 'minMass' ? obj.sf : null, dispWant = job.disp > 0 ? job.disp : null;
  const symmetry = job.symmetry || [];
  const meanSize = Math.cbrt((Vall / ne) * 6);
  const radius = Math.max(1.5 * meanSize, method.kind.startsWith('mill') && method.tool > 0 ? method.tool / 2 : 0);
  const snapshots = [];
  let lite = null;
  const base = {
    preserve: keep, obstacle: empty, symmetry, cases: models, post, radius, stress: true, dropVoid: true, looseEarly: true,
    // 0.116.0 m116: conjugate gradients started from the last step's answer, never a fresh factor each step (the
    // profile of an outcome: 111 of its loop's 117 s went to factoring the same-shaped matrix 30 times)
    // and preconditioned by the two-level V-cycle (amg.js: 46 steps where block SSOR took 467, 3 to 6 times faster)
    solver: job.solver || { method: 'iterative', precond: 'amg', nodes: mesh.nodes },
    onProgress: (s, x, d) => prog(s, x, d),
    // each step's densities; the first step's message carries the mesh to cut them on (the live shape on the page)
    onIteration: (it, xp, st) => { const q = quantize(xp); snapshots.push(q); onIteration?.(snapshots.length, q, { ...st, it: snapshots.length }, lite ? null : (lite = liteMesh(mesh))); },
  };
  const its = job.iterations || 40;
  let r = optimizeShape({ mesh, materials: [mat] }, { ...base, target, start: startAt(target), iterations: its, betaEvery: Math.max(4, Math.round(its / 5)) });
  const history = [...r.history];
  // the outcome's shape and its static check; a safety factor (or a displacement) off the one asked moves the mass and
  // the optimizer goes on from where it stopped: a search on the free mass share (nextMassTry, 0.116.0 m116) that steps
  // by the need until a try is over and a try is under the ask, then halves that bracket, until the safety factor is
  // within 2% of the ask or the mass is known to 2%; the lightest try that meets the ask is the outcome
  // (0.116.0 m116) the tets beside each tet (sharing a face) and each tet's column along a 2-axis plate's cut, made once
  let nbrs = null, colOf = null, colTets = null;
  const neighbours = () => {
    if (nbrs) return nbrs;
    const byFace = new Map();
    nbrs = Array.from({ length: ne }, () => []);
    for (let e = 0; e < ne; e++) for (const f of FACES) {
      const key = f.c.map((k) => mesh.tets[10 * e + k]).sort((x, y) => x - y).join(',');
      const o = byFace.get(key);
      if (o === undefined) byFace.set(key, e); else { nbrs[e].push(o); nbrs[o].push(e); }
    }
    return nbrs;
  };
  const columns = () => {
    if (colOf) return colOf;
    const T = brickTable(mesh), p = (ds.slab.axis + 1) % 3, q = (ds.slab.axis + 2) % 3, key = new Map();
    colOf = new Int32Array(ne); colTets = [];
    for (let e = 0; e < ne; e++) { const b = T.of[e], kk = `${T.ijk[3 * b + p]},${T.ijk[3 * b + q]}`; let c = key.get(kk); if (c === undefined) { c = colTets.length; key.set(kk, c); colTets.push([]); } colOf[e] = c; colTets[c].push(e); }
    return colOf;
  };
  /**
   * (0.116.0 m116) A preserve body the cut leaves apart joined back: the cheapest way through the field (the tets the
   * optimizer made densest, never through an obstacle or out of a plate) from the piece the supports hold to it, made
   * solid a tet wider each side - and on a 2-axis plate through its whole thickness (a member the plate's profile keeps).
   * The run had not joined it yet (few steps, a grey field); the joined shape is then checked like any other.
   */
  function joinPreserves(dens, kept, lostK, th) {
    const nb = neighbours(), out = Float64Array.from(dens);
    const dist = new Float64Array(ne).fill(Infinity), prev = new Int32Array(ne).fill(-1), done = new Uint8Array(ne);
    const heap = [];
    const push = (e, d) => { heap.push([d, e]); let i = heap.length - 1; while (i > 0) { const pi = (i - 1) >> 1; if (heap[pi][0] <= heap[i][0]) break; [heap[pi], heap[i]] = [heap[i], heap[pi]]; i = pi; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    for (let e = 0; e < ne; e++) if (kept[e] >= th) { dist[e] = 0; push(e, 0); }
    const want = new Set(lostK);
    const reached = new Map();
    while (heap.length && reached.size < want.size) {
      const [d, e] = pop();
      if (done[e]) continue;
      done[e] = 1;
      if (want.has(mesh.body[e]) && !reached.has(mesh.body[e])) reached.set(mesh.body[e], e);
      for (const f of nb[e]) {
        if (done[f] || empty[f]) continue;
        const c = d + vt[f] * (Math.max(0, 1 - dens[f]) + 1e-3);
        if (c < dist[f]) { dist[f] = c; prev[f] = e; push(f, c); }
      }
    }
    const path = new Set();
    for (const e0 of reached.values()) for (let e = e0; e >= 0 && dist[e] > 0; e = prev[e]) path.add(e);
    const wide = new Set(path);
    for (const e of path) for (const f of nb[e]) if (!empty[f]) wide.add(f);
    if (ds.slab) { const col = columns(); for (const e of [...wide]) for (const f of colTets[col[e]]) if (!empty[f]) wide.add(f); }
    for (const e of wide) out[e] = 1;
    return { density: out, joined: [...reached.keys()] };
  }
  const lostOf = (dens, th) => {
    const has = new Uint8Array(ds.pres);
    for (let e = 0; e < ne; e++) if (mesh.body[e] < ds.pres && dens[e] >= th) has[mesh.body[e]] = 1;
    return [...has.keys()].filter((k) => !has[k]);
  };
  const wanted = [];
  for (const cs of job.cases) for (const it of [...(cs.supports || []), ...(cs.loads || [])]) wanted.push(...(it.faces || []));
  let made = null;
  const tries = [];
  for (let pass = 0; ; pass++) {
    prog('Making the shape', 0.97);
    made = finishShape(r);
    const n = made.numbers;
    // how far off the asks it is (1 = right on; over 1 = it needs more material)
    let need = null;
    if (obj.kind === 'maxStiffness') need = null; // its mass is the ask; a displacement over the limit is said, not chased
    else if (made.checkError) need = 1.4; // the shape came apart (a load lost its way to the supports): more material
    else if (sfWant && !Number.isFinite(n.leastSf)) need = 1.4; // no stress anywhere: the load found no way through it either
    else {
      if (sfWant && n.leastSf > 0) need = sfWant / n.leastSf;
      if (dispWant && n.maxMove > 0) need = Math.max(need ?? 0, n.maxMove / dispWant);
    }
    tries.push({ free: r.massShare - keptShare, need, err: !!made.checkError, r, made, snaps: snapshots.length, hist: history.length });
    const next = nextMassTry(tries, { minFree: floor - keptShare, maxFree: 0.95 - keptShare });
    if (next.done) break;
    const t2 = Math.min(0.95, Math.max(floor, keptShare + next.free));
    prog(`${sfWant ? `Safety factor ${n.leastSf ? Math.round(n.leastSf * 100) / 100 : 'not met'}: adjusting the mass` : 'Adjusting the mass'} (try ${pass + 2})`, 0.9);
    // started from the try whose mass is nearest the one asked now (the bracket's near end), not only the last one
    const from = tries.filter((t) => !t.err && t.r?.design).reduce((a, t) => (!a || Math.abs(t.free - next.free) < Math.abs(a.free - next.free) ? t : a), null);
    r = optimizeShape({ mesh, materials: [mat] }, { ...base, target: t2, iterations: Math.max(6, Math.round(its / 3)), x0: (from?.r || r).design, betaStart: 8, betaEvery: 3 });
    for (const h2 of r.history) history.push({ ...h2, it: history.length + 1 });
  }
  let failed = null, targetMissed = null;
  {
    // the outcome is the best try: its steps end there (the iteration slider shows how that shape came about)
    const best = bestMassTry(tries);
    made = best.made; r = best.r;
    snapshots.length = best.snaps; history.length = best.hist;
    // 0.116.0 m116: an outcome that cannot carry the loads (it came apart in every try, or its check could not be
    // made) is marked failed with why and given no numbers; a safety factor off the ask says why it was not reached
    if (made.checkError) failed = made.checkError;
    else if (sfWant) targetMissed = massMissWhy(tries, best, { sf: sfWant, minFree: floor - keptShare, maxFree: 0.95 - keptShare, mat });
  }
  const { numbers, check, checkError, surf, profile, checked } = made;
  if (failed) Object.assign(numbers, { leastSf: null, maxVm: null, maxMove: null, sfAt: null, worstCase: null, perCase: null, estimated: false, failed });
  if (targetMissed) numbers.targetMissed = targetMissed;
  if (obj.kind === 'maxStiffness') numbers.massAsked = obj.mass; // (c1181s) what the mass is checked against
  // 0.116.0 m116: the outcome's numbers on a finer mesh too (a third smaller elements): the gallery shows the finer
  // one's and both sizes, so SIMULATION at that element size on the exported shape gives the same numbers, and a
  // number that still moves with the mesh says so (convergence: how far the two meshes' safety factors are apart)
  let checkSize = 0.7 * h;
  if (!failed && checked) {
    const fine = checkSize / 1.5;
    try {
      prog('Checking on a finer mesh', 0.99);
      const tf = transferFaces(surf, job.bodies, wanted, Math.max(0.02, 0.6 * h));
      const res = checkShape(tf.body, tf.map, job.cases, mat, fine, { bodies: job.bodies });
      const coarse = { size: checkSize, leastSf: numbers.leastSf, maxVm: numbers.maxVm, maxMove: numbers.maxMove };
      Object.assign(numbers, { leastSf: res.leastSf, maxVm: res.maxVm, maxMove: res.maxMove, sfAt: res.sfAt, worstCase: res.worstCase, perCase: res.per, coarse, meshSpread: Math.abs(res.leastSf - coarse.leastSf) / Math.max(res.leastSf, 1e-9) });
      checkSize = fine;
      if (sfWant) {
        const f2 = (v) => Math.round(v * 100) / 100, in3 = (v) => Math.round(v * 1000) / 1000;
        if (Math.abs(sfWant / res.leastSf - 1) <= MASS_TOL) delete numbers.targetMissed;
        else if (numbers.meshSpread > 0.05) numbers.targetMissed = `SF ${f2(res.leastSf)} on ${in3(fine)} in elements, SF ${f2(coarse.leastSf)} on the ${in3(coarse.size)} in elements the search used (the most stress is not settled at this mesh: a sharp inside corner)${targetMissed ? `; ${targetMissed}` : ''}`;
      }
    } catch (e) { numbers.fineError = e.message || String(e); }
  }
  numbers.checkSize = checkSize;
  function finishShape(rr0) {
    // the cut that keeps the optimizer's own mass share (a field not fully settled still gives the part it means); a
    // shape that comes apart there (a thin member lost) is cut again lower, once
    const th0 = Math.min(0.6, Math.max(0.3, thresholdFor(mesh, rr0.density, rr0.massShare)));
    const first = finishAt(rr0, th0);
    if (!first.checkError) return first;
    // (0.116.0 m116) cut lower step by step while it comes apart (a field not settled yet joins its pieces lower down);
    // the first cut that holds together is the shape, else the first one, failed
    for (const k of [0.7, 0.5, 0.35]) {
      const th = Math.max(0.12, k * th0);
      const again = finishAt(rr0, th, th / th0);
      if (!again.checkError) return again;
      if (th <= 0.12) break;
    }
    return first;
  }
  function finishAt(rrIn, th, lower = 1) {
    // solid islands no support reaches are left out (they would float free in the check, and in the shop)
    let rr0 = rrIn;
    let rr = { ...rr0, density: keepConnected(mesh, rr0.density, supTets, th) };
    // 0.116.0 m116: the outcome is one piece joining every preserve region to the supports: a preserve body the cut
    // left apart is joined back through the field (joinPreserves); one that cannot be (an obstacle all round it) makes
    // this try one that came apart
    let joined = [];
    let lostK = lostOf(rr.density, th);
    if (lostK.length) {
      const j = joinPreserves(rr0.density, rr.density, lostK, th);
      rr0 = { ...rr0, density: j.density };
      rr = { ...rr0, density: keepConnected(mesh, j.density, supTets, th) };
      joined = j.joined.map((k) => presNames[k]);
      lostK = lostOf(rr.density, th);
    }
    const lost = lostK.map((k) => presNames[k]);
    // the manufacturing check on the final densities
    let ck = { ok: true, kind: method.kind };
    if (method.kind === 'cut2') { const x = extrusionCheck(mesh, rr0.density, method.dir, { tol: 1e-6, slab: ds.slab }); ck = { ok: x.ok, kind: 'cut2', worst: x.worst }; }
    else if (method.kind.startsWith('mill')) { const x = undercutCheck(mesh, rr.density, method.dirs?.length ? method.dirs : ['+z'], { skip: or(keep, empty) }); ck = { ok: x.ok, kind: method.kind, bad: x.bad.length }; }
    else if (method.kind === 'additive') { const x = overhangCheck(mesh, rr.density, method.dir || '+z', method.overhang ?? 45, { skip: keep }); ck = { ok: x.ok, kind: 'additive', bad: x.bad.length }; }
    // the shape: a 2-axis cut's fitted profile made a plate; the others the smoothed surface (2.5-axis: flat floors, unsmoothed)
    let sf2, pr = null;
    if (method.kind === 'cut2') {
      pr = plateProfile(mesh, rr.density, ds.slab, h, 0.5 * lower);
      if (!pr.loops.some((l) => l.outer)) throw new Error('The optimizer kept nothing of the plate: ease the safety factor or raise the mass target');
      // 0.116.0 m116: the preserve geometry exact (its edges and holes as modelled) and the plate inside its box
      { const p0 = (ds.slab.axis + 1) % 3, q0 = (ds.slab.axis + 2) % 3; pr = snapProfile(pr, plateTargets(job, ds), { tol: Math.max(0.02, 0.6 * h), box: [ds.lo[p0], ds.lo[q0], ds.hi[p0], ds.hi[q0]] }); }
      const body = prismOf(pr, ds.slab);
      sf2 = { positions: body.positions, indices: body.indices, ...meshStats(body.positions, body.indices) };
      pr.counts = profileCounts(pr);
    } else {
      sf2 = shapeSurface(mesh, rr.density, { threshold: th, faces: mesh.faces, smooth: method.kind === 'mill25' ? 0 : 6, pinOutside: true });
    }
    const supFaces = job.cases.flatMap((cs) => (cs.supports || []).flatMap((x) => x.faces || []));
    sf2 = dropFloating(sf2, job.bodies, supFaces, 0.6 * h);
    const nums = { mass: sf2.volume * mat.density, volume: sf2.volume, compliance: rr.compliance, massShare: rr.massShare, ...(joined.length ? { joined } : {}) };
    let ok = null, err = null;
    try {
      if (lost.length) throw Object.assign(new Error(`The outcome comes apart: ${lost.join(' and ')} ${lost.length === 1 ? 'is' : 'are'} not joined to the supports`), { apart: true });
      const tf = transferFaces(sf2, job.bodies, wanted, Math.max(0.02, 0.6 * h));
      const res = checkShape(tf.body, tf.map, job.cases, mat, 0.7 * h, { bodies: job.bodies, onProgress: (s2, x) => prog(s2, 0.97 + 0.03 * x) });
      ok = res;
      Object.assign(nums, { leastSf: res.leastSf, maxVm: res.maxVm, maxMove: res.maxMove, sfAt: res.sfAt, worstCase: res.worstCase, perCase: res.per });
    } catch (e) {
      err = e.message || String(e);
      // the optimizer's own numbers (the solid tets' middles), said as such
      const most = Math.max(...(rr.stress || [0]));
      Object.assign(nums, { leastSf: most > 0 ? mat.Fy / most : null, maxVm: most || null, maxMove: Math.max(...(rr.move || [0])), estimated: true });
    }
    return { numbers: nums, check: ck, checkError: err, surf: sf2, profile: pr, checked: ok };
  }
  prog('Done', 1);
  return {
    ok: true, type: 'generative', method: { ...method }, material: { key: mat.key, name: mat.name, density: mat.density, Fy: mat.Fy },
    numbers, check, checkError, surface: { positions: Float32Array.from(surf.positions), indices: Uint32Array.from(surf.indices) },
    profile: profile ? { ...profile, axis: ds.slab.axis, s0: ds.slab.s0, s1: ds.slab.s1 } : null,
    snapshots, history, lite: lite || liteMesh(mesh), density: quantize(r.density), size: h, checkSize, elements: ne,
    iterations: history.length, converged: r.converged, target: r.target, meshSeconds: meshSec, seconds: (now() - t0) / 1000,
    designMass: Vall * mat.density, checked: !!checked, objective: obj, disp: dispWant,
    failed, tries: tries.map((t) => ({ mass: t.made?.numbers?.mass ?? null, sf: t.made?.numbers?.leastSf ?? null, apart: t.err ? t.made?.checkError : null })),
  };
}

/** A closed surface with the pieces that touch none of the support faces left out (they would float free). */
export function dropFloating(surf, bodies, faces, tol) {
  const P = surf.positions, I = surf.indices, nv = P.length / 3;
  const up = new Int32Array(nv).map((_, i) => i);
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let t = 0; t < I.length; t += 3) { const a = root(I[t]); for (const k of [I[t + 1], I[t + 2]]) { const b = root(k); if (b !== a) up[b] = a; } }
  const roots = new Set();
  for (let t = 0; t < I.length; t += 3) roots.add(root(I[t]));
  if (roots.size < 2) return surf;
  const tris = [];
  for (const x of faces) { const b = bodies[x.body], R = b?.faceRanges; if (!R) continue; for (let t = R[2 * x.face] / 3; t < (R[2 * x.face] + R[2 * x.face + 1]) / 3; t++) tris.push(triOf(b, t)); }
  const held = new Set();
  for (let i = 0; i < nv; i++) {
    const r = root(i);
    if (held.has(r)) continue;
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    for (const T of tris) if (triDist(p, T[0], T[1], T[2]) <= tol) { held.add(r); break; }
  }
  if (!held.size) return surf;
  const keep = [];
  for (let t = 0; t < I.length; t += 3) if (held.has(root(I[t]))) keep.push(I[t], I[t + 1], I[t + 2]);
  const indices = Uint32Array.from(keep);
  return { ...surf, indices, ...meshStats(P, indices) };
}

/** The densities with every solid piece (tets at 0.5 or over, joined by a corner) that holds none of the seed tets emptied. */
export function keepConnected(mesh, density, seeds, threshold = 0.5) {
  const ne = mesh.tets.length / 10, nn = mesh.nodes.length / 3;
  const up = new Int32Array(nn).map((_, i) => i);
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let e = 0; e < ne; e++) {
    if (density[e] < threshold) continue;
    const a = root(mesh.tets[10 * e]);
    for (let k = 1; k < 4; k++) { const b = root(mesh.tets[10 * e + k]); if (b !== a) up[b] = a; }
  }
  const held = new Set();
  for (let e = 0; e < ne; e++) if (seeds[e] && density[e] >= threshold) held.add(root(mesh.tets[10 * e]));
  const out = Float64Array.from(density);
  for (let e = 0; e < ne; e++) if (out[e] >= threshold && !held.has(root(mesh.tets[10 * e]))) out[e] = 0;
  return out;
}

const maskOut = (d, empty) => { const o = Float64Array.from(d); for (let e = 0; e < o.length; e++) if (empty[e]) o[e] = 0; return o; };
const or = (a, b) => { const o = new Uint8Array(a.length); for (let e = 0; e < a.length; e++) o[e] = a[e] || b[e] ? 1 : 0; return o; };

/** A 2-axis plate's column densities traced and fitted (lines, arcs, circles): the profile the table cuts. */
export function plateProfile(mesh, density, slab, h, threshold = 0.5) {
  const T = brickTable(mesh), g = mesh.grid;
  const lines = [g.gx, g.gy, g.gz];
  const p = (slab.axis + 1) % 3, q = (slab.axis + 2) % 3;
  const gu = lines[p], gv = lines[q], nu = gu.length - 1, nv = gv.length - 1;
  const vals = new Float64Array(nu * nv), cnt = new Float64Array(nu * nv);
  for (let b = 0; b < T.nb; b++) {
    const z = T.mid[3 * b + slab.axis];
    if (z < slab.s0 || z > slab.s1) continue;
    let s = 0;
    for (const e of T.tets[b]) s += density[e];
    const k = T.ijk[3 * b + p] + nu * T.ijk[3 * b + q];
    vals[k] += s / T.tets[b].length; cnt[k]++;
  }
  for (let k = 0; k < vals.length; k++) if (cnt[k]) vals[k] /= cnt[k];
  const loops = traceLoops({ gu, gv }, vals, threshold);
  return fitProfile(loops, { tol: Math.max(0.01, 0.06 * h), smooth: 6, minArea: 0.25 * h * h });
}

/** What a 2-axis plate's profile is snapped to: the preserve bodies' sections at the plate's middle and the box's sides. */
export function plateTargets(job, ds) {
  const axis = ds.slab.axis, s = (ds.slab.s0 + ds.slab.s1) / 2;
  const p = (axis + 1) % 3, q = (axis + 2) % 3;
  const lines = [], circles = [];
  for (const b of (job.bodies || []).filter((x) => x.role === 'preserve')) { const sec = sectionOf(b, { axis, s }); lines.push(...sec.lines); circles.push(...sec.circles); }
  const [u0, v0, u1, v1] = [ds.lo[p], ds.lo[q], ds.hi[p], ds.hi[q]];
  lines.push({ a: [u0, v0], b: [u1, v0] }, { a: [u1, v0], b: [u1, v1] }, { a: [u1, v1], b: [u0, v1] }, { a: [u0, v1], b: [u0, v0] });
  return { lines, circles };
}

/** Everything an outcome holds that can move to the page without a copy. */
export function generativeTransferables(o) {
  const out = [];
  const add = (a) => { if (a?.buffer && !out.includes(a.buffer)) out.push(a.buffer); };
  add(o.surface?.positions); add(o.surface?.indices); add(o.density);
  for (const s of o.snapshots || []) add(s);
  for (const v of Object.values(o.lite || {})) add(v);
  return out;
}
export { columnsOf };

// --- 0.116.0 m116 --- Minimize Mass's search on the mass (was three secant steps to within 10%)
export const MASS_TOL = 0.02;     // the safety factor within 2% of the ask, or the mass known to 2%
export const MASS_TRIES = 8;      // the most re-optimizations after the first
/**
 * The next try of the mass search. tries: [{free, need, err}] (free = the free mass share tried; need = how far off the
 * asks it came out: over 1 it needs more material, null = nothing to chase). -> {done: true} or {free} (the next share).
 * No bracket yet: a step by the need (the secant of the last two good tries; at most double, at least half). Once a try
 * is under the ask and a lighter one over it: bisection of that bracket, done when it is within MASS_TOL of its top.
 */
export function nextMassTry(tries, { tol = MASS_TOL, most = MASS_TRIES, minFree = 1e-4, maxFree = Infinity } = {}) {
  const last = tries[tries.length - 1];
  if (!last || last.need === null || last.need === undefined) return { done: true };
  if (Math.abs(last.need - 1) <= tol) return { done: true };
  if (tries.length > most) return { done: true };
  const under = tries.filter((t) => t.need > 1), over = tries.filter((t) => t.need !== null && t.need <= 1);
  const lo = under.length ? Math.max(...under.map((t) => t.free)) : null;   // the most material still short of the ask
  const hi = over.length ? Math.min(...over.map((t) => t.free)) : null;     // the least material that meets it
  if (lo !== null && hi !== null && hi > lo) {
    if (hi - lo <= tol * hi) return { done: true };
    return { free: (lo + hi) / 2 };
  }
  if (last.need > 1 && last.free >= maxFree - 1e-9) return { done: true };  // all the space and still short
  if (last.need < 1 && last.free <= minFree + 1e-9) return { done: true };  // the least it may keep and still over
  let f2 = last.free * last.need ** 1.2;
  const ok = tries.filter((t) => t.need !== null && !t.err);
  if (ok.length >= 2) {
    const [p1, p2] = ok.slice(-2);
    if (Math.abs(p2.need - p1.need) > 1e-6 && Math.abs(p2.free - p1.free) > 1e-6) f2 = p2.free + ((1 - p2.need) * (p2.free - p1.free)) / (p2.need - p1.need);
  }
  f2 = Math.min(last.free * 2, Math.max(last.free * 0.5, f2));
  return { free: Math.min(maxFree, Math.max(minFree, f2)) };
}
/**
 * Why the search's outcome is not within MASS_TOL of the safety factor asked (null when it is): the words the gallery
 * shows after "Target SF <n> not reached: ". tries: the search's tries ({free, need, err, made}); best: the one kept.
 */
export function massMissWhy(tries, best, { sf, tol = MASS_TOL, most = MASS_TRIES, minFree = 1e-4, maxFree = Infinity, mat = null } = {}) {
  if (!best || !Number.isFinite(best.need)) return null;
  if (Math.abs(best.need - 1) <= tol) return null;
  const sfOf = (t) => t.made?.numbers?.leastSf;
  const lb = (t) => (Number.isFinite(t.made?.numbers?.mass) ? `${Math.round(t.made.numbers.mass * 1000) / 1000} lb` : 'that mass');
  const fmt = (v) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '?');
  if (best.need > 1 + tol) {
    if (best.free >= maxFree - 1e-9) return `even the whole design space comes out at SF ${fmt(sfOf(best))}${mat?.name ? ` in ${mat.name}` : ''}: ease the safety factor, use a stronger material or give it more room`;
    return `no try held it to SF ${sf} (the strongest: SF ${fmt(sfOf(best))} at ${lb(best)})${tries.length > most ? ` in the ${tries.length} tries it may take` : ''}`;
  }
  // it holds with room to spare: lighter was not reached
  if (best.free <= minFree + 1e-9) return `SF ${fmt(sfOf(best))} at the least it may keep (the preserve geometry and the paths to the loads alone are this strong)`;
  const lighter = tries.filter((t) => t.free < best.free && (t.err || t.need > 1 + tol));
  if (lighter.length) {
    const near = lighter.reduce((a, t) => (t.free > a.free ? t : a));
    if (near.err) return `SF ${fmt(sfOf(best))} at ${lb(best)}; a little lighter the shape comes apart (${near.made?.checkError ? near.made.checkError.replace(/^The outcome comes apart: /, '') : 'a member is lost'})`;
    return `SF ${fmt(sfOf(best))} at ${lb(best)}; a little lighter it drops to SF ${fmt(sfOf(near))} at ${lb(near)} (a member thins out: the shape changes in a step, not smoothly)`;
  }
  if (tries.length > most) return `SF ${fmt(sfOf(best))} at ${lb(best)} after the ${tries.length} tries it may take`;
  return `SF ${fmt(sfOf(best))} at ${lb(best)}`;
}
/** The outcome of the search: the lightest try that meets the ask (need within MASS_TOL over 1 counts), else the last. */
export function bestMassTry(tries, { tol = MASS_TOL } = {}) {
  const meets = tries.filter((t) => Number.isFinite(t.need) && t.need > 0 && t.need <= 1 + tol && !t.err);
  if (!meets.length) return tries[tries.length - 1];
  return meets.reduce((a, b) => (b.free < a.free ? b : a));
}
// --- end 0.116.0 m116 ---

// --- c1181s --- an outcome that does not do what was asked, said (the gallery, the panel's tree, the AI's answers): a
// Maximize Stiffness shape whose mass came out off the target (asked 1.2 lb, made 1.854 lb), and any outcome whose
// safety factor is under 1 (it yields under the loads: SF 0.058, moving 0.33 in, went by without a word)
export const MASS_MISS = 0.1;   // a Maximize Stiffness outcome more than 10% off the mass asked
/**
 * What is wrong with an outcome as made: [{key: 'yields' | 'mass', words}] (empty when nothing). numbers: the outcome's
 * (src/gen/run.js keeps them); objective: the study's when the numbers do not say what was asked (older outcomes).
 */
export function outcomeWarnings(numbers, objective = null) {
  const n = numbers || {}, out = [];
  if (n.failed) return out; // a failed outcome says so on its own (it has no numbers)
  const r3 = (v) => String(Math.round(v * 1000) / 1000);
  const sig = (v) => String(Number(v.toPrecision(3)));
  if (Number.isFinite(n.leastSf) && n.leastSf < 1) {
    const fix = (n.massAsked ?? (objective?.kind === 'maxStiffness' ? objective.mass : null)) ? 'raise the mass target' : 'raise the safety factor';
    out.push({ key: 'yields', words: `SF ${Math.round(n.leastSf * 1000) / 1000} is under 1: it yields under ${n.worstCase || 'the loads'}${Number.isFinite(n.maxMove) ? ` (moves ${sig(n.maxMove)} in)` : ''}. Do not make it as is: ${fix} or use a finer resolution` });
  }
  const asked = n.massAsked ?? (objective?.kind === 'maxStiffness' && objective.mass > 0 ? objective.mass : null);
  if (asked > 0 && Number.isFinite(n.mass) && Math.abs(n.mass / asked - 1) > MASS_MISS) {
    const pct = Math.round(Math.abs(n.mass / asked - 1) * 100);
    out.push({ key: 'mass', words: `${r3(n.mass)} lb, ${pct}% ${n.mass > asked ? 'over' : 'under'} the ${r3(asked)} lb asked: the shape cut from the optimizer's field ${n.mass > asked ? 'kept more' : 'kept less'} than the target (more steps or a finer resolution settle the field)` });
  }
  return out;
}
