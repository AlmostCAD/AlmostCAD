// SIMULATION for parts: one solve from start to end — the bodies meshed, the study's supports and loads found on the
// mesh's faces, solved for its type, and packed for the view (what the canvas draws and the panel says). Pure numbers:
// the worker (src/sim/worker.js) runs it off the page's thread; the tests run it in Node.
//
// runSolidJob(job, {onProgress}) -> result
//   job = {
//     type: 'static' | 'modal' | 'thermal' | 'thermalStress' | 'buckling' | 'shape',
//     bodies: [{id, name, positions, indices, faceRanges, faceTypes, material (index), keep?: false (an obstacle)}]
//     materials: [{key, name, E, nu, Fy, density, k, alpha}]           (psi, lb/in³, BTU/hr·in·°F, 1/°F)
//     mesh: {size, curvature, refine: [{faces, size}]}, contacts: [{a, b, kind}] (body indices)
//     supports: [{kind: 'fixed' | 'pin' | 'frictionless', faces: [{body, face}], radial?, axial?, tangential?}]
//     loads: [{kind: 'force', faces, F: [x, y, z] | normal: lb} | {kind: 'pressure', faces, psi} | {kind: 'moment', faces, M: [x, y, z] (in·lbf)}]
//     gravity: [x, y, z] | null
//     thermal: [{kind: 'temperature', faces, T} | {kind: 'convection', faces, h (BTU/hr·in²·°F), ambient} |
//               {kind: 'heat', faces, Q (BTU/hr)} | {kind: 'internal', bodies, Q} | {kind: 'radiation', faces, emissivity, ambient}]
//     ref: the stress-free temperature (°F) of a thermal stress study
//     modes, free (modal: no supports)
//     shape: {target, iterations, preserve: [{faces, thick} | {bodies}], obstacles: [body index], symmetry: [{point, normal}]}
//   }
//   result = {type, mesh: {nodes, tri, faceOf, info}, fields: {...}, modes?, summary, seconds, method, dofs, shape?}
import { meshBodies, pointsInside, autoSize } from './mesher.js';
import { solveStaticModel, solveThermalModel, solveModalModel, solveBucklingModel } from './solve.js';
import { optimizeShape, tetCentres } from '../topo/simp.js';
import { shapeSurface, thresholdFor } from '../topo/shape.js';
import { momentLoads } from './moment.js';
import { facesArea } from './fea.js';

const keyOf = (b, f) => `${b}:${f}`;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** The mesh's outside faces of the given body faces. */
function facesOf(mesh, list, what) {
  const want = new Set((list || []).map((x) => keyOf(x.body, x.face)));
  const out = mesh.faces.filter((f) => want.has(keyOf(f.body, f.face)));
  if (want.size && !out.length) throw new Error(`${what}: its faces are not on the meshed part (a smaller element size may reach them)`);
  return out;
}
const nodesOfFaces = (faces) => { const s = new Set(); for (const f of faces) for (const n of f.n) s.add(n); return [...s]; };

/** A round face's axis from its outside triangles (their normals lie square to it): {point, dir}. */
export function axisOfFaces(faces) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const f of faces) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += f.area * f.normal[i] * f.normal[j];
  // the least direction of Σ n nᵀ (power iteration on trace - A)
  const tr = A[0][0] + A[1][1] + A[2][2];
  const B = A.map((r, i) => r.map((v, j) => (i === j ? tr : 0) - v));
  let d = [0.3, 0.5, 0.8];
  for (let k = 0; k < 200; k++) {
    const n = B.map((r) => r[0] * d[0] + r[1] * d[1] + r[2] * d[2]);
    const l = Math.hypot(...n) || 1;
    d = n.map((v) => v / l);
  }
  // a point on it: Σ (I - n nᵀ - d dᵀ)(c - p) = 0, with d dᵀ added back so it solves
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  for (const f of faces) {
    const n = f.normal, p = f.centre;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const P = (i === j ? 1 : 0) - n[i] * n[j] - d[i] * d[j];
      M[i][j] += f.area * P;
      b[i] += f.area * P * p[j];
    }
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += d[i] * d[j];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  const c = [0, 1, 2].map((k) => det(M.map((r, i) => r.map((v, j) => (j === k ? b[i] : v)))) / (D || 1));
  return { point: c, dir: d };
}

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const axisOf = (n) => AXES.findIndex((a) => Math.abs(Math.abs(a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) - 1) < 1e-6);

/** Supports into held directions (exact along an axis) and springs (any other direction). */
function supportsInto(mesh, supports, model, facesFor = facesOf) {
  const fixed = new Map(), springs = [];
  const hold = (n, ch) => { const was = fixed.get(n) || ''; if (!was.includes(ch)) fixed.set(n, was + ch); };
  const along = (n, dir) => {
    const k = axisOf(dir);
    if (k >= 0) hold(n, 'xyz'[k]); else springs.push({ node: n, n: dir });
  };
  for (const s of supports || []) {
    const faces = facesFor(mesh, s.faces, 'A support');
    const nodes = nodesOfFaces(faces);
    if (s.kind === 'fixed') { for (const n of nodes) hold(n, 'xyz'); continue; }
    if (s.kind === 'frictionless') {
      // held along each node's own normal (the mean of its faces')
      const nrm = new Map();
      for (const f of faces) for (const n of f.n) { const v = nrm.get(n) || [0, 0, 0]; nrm.set(n, v.map((x, k) => x + f.area * f.normal[k])); }
      for (const [n, v] of nrm) { const l = Math.hypot(...v) || 1; along(n, v.map((x) => x / l)); }
      continue;
    }
    if (s.kind === 'pin') {
      const ax = axisOfFaces(faces);
      const N = mesh.nodes;
      for (const n of nodes) {
        const p = [N[3 * n], N[3 * n + 1], N[3 * n + 2]];
        const rel = p.map((v, k) => v - ax.point[k]);
        const t = rel[0] * ax.dir[0] + rel[1] * ax.dir[1] + rel[2] * ax.dir[2];
        const rad = rel.map((v, k) => v - t * ax.dir[k]), rl = Math.hypot(...rad) || 1;
        const r = rad.map((v) => v / rl);
        const tan = [ax.dir[1] * r[2] - ax.dir[2] * r[1], ax.dir[2] * r[0] - ax.dir[0] * r[2], ax.dir[0] * r[1] - ax.dir[1] * r[0]];
        if (s.radial !== false) along(n, r);
        if (s.axial !== false) along(n, ax.dir);
        if (s.tangential) along(n, tan);
      }
      continue;
    }
    throw new Error(`A support is fixed, pin or frictionless, not "${s.kind}"`);
  }
  model.fixed = fixed;
  model.springs = springs;
}

function loadsInto(mesh, loads, facesFor = facesOf) {
  const out = [];
  for (const l of loads || []) {
    const faces = facesFor(mesh, l.faces, 'A load');
    if (l.kind === 'pressure') out.push({ faces, pressure: l.psi });
    else if (l.kind === 'force') {
      if (l.normal !== undefined) {
        // a force square to the faces, pushing in: the same as a pressure of F / A
        const A = facesArea(mesh.nodes, faces) || 1;
        out.push({ faces, pressure: l.normal / A });
      } else out.push({ faces, F: l.F });
    } else if (l.kind === 'moment') out.push(...momentLoads(mesh, faces, l.M)); // (0.116.0 m116)
    else throw new Error(`A load is a force, a pressure or a moment, not "${l.kind}"`);
  }
  return out;
}

function thermalInto(mesh, job) {
  const m = { temps: [], convection: [], flux: [], internal: [], radiation: [] };
  for (const t of job.thermal || []) {
    if (t.kind === 'internal') {
      const want = new Set(t.bodies || []);
      const tets = [];
      for (let e = 0; e < mesh.tets.length / 10; e++) if (!want.size || want.has(mesh.body[e])) tets.push(e);
      m.internal.push({ tets, Q: t.Q });
      continue;
    }
    const faces = facesOf(mesh, t.faces, 'A thermal load');
    if (t.kind === 'temperature') m.temps.push({ nodes: nodesOfFaces(faces), T: t.T });
    else if (t.kind === 'convection') m.convection.push({ faces, h: t.h, ambient: t.ambient });
    else if (t.kind === 'heat') m.flux.push({ faces, q: t.Q });
    else if (t.kind === 'radiation') m.radiation.push({ faces, emissivity: t.emissivity, ambient: t.ambient });
    else throw new Error(`Unknown thermal load "${t.kind}"`);
  }
  return m;
}

/** The view's triangles: each outside 6-node face as 4 triangles over its corner and edge-middle nodes. */
function displayTriangles(faces) {
  const tri = new Uint32Array(faces.length * 12), faceOf = new Int32Array(faces.length * 4), bodyOf = new Int32Array(faces.length * 4);
  faces.forEach((f, i) => {
    const [a, b, c, ab, bc, ca] = f.n;
    tri.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], 12 * i);
    for (let k = 0; k < 4; k++) { faceOf[4 * i + k] = f.face; bodyOf[4 * i + k] = f.body; }
  });
  return { tri, faceOf, bodyOf };
}

const f32 = (a) => (a ? Float32Array.from(a) : null);
const magnitudes = (u) => { const n = u.length / 3, m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = Math.hypot(u[3 * i], u[3 * i + 1], u[3 * i + 2]); return m; };

export function runSolidJob(job, { onProgress } = {}) {
  const t0 = now();
  const prog = (stage, share, extra) => onProgress?.(stage, share, extra);
  const bodies = job.bodies || [];
  if (!bodies.filter((b) => b.keep !== false).length) throw new Error('No solid bodies to study: the study needs at least one body');
  const materials = job.materials;
  prog('Meshing', 0);
  // a shape study solves the part again at every step: its automatic elements are half again as big (a third the nodes)
  const meshSet = { ...(job.mesh || {}) };
  if (job.type === 'shape' && !(meshSet.size > 0)) meshSet.size = autoSize(bodies.filter((b) => b.keep !== false)) * 1.5;
  const mesh = meshBodies(bodies, { ...meshSet, refine: refineBoxes(bodies, job.mesh?.refine), contacts: job.contacts || [] }, { onProgress: (s, x) => prog(`Meshing: ${s.toLowerCase()}`, x) });
  const meshSec = (now() - t0) / 1000;
  const model = { mesh, materials, pairs: mesh.pairs, gravity: job.gravity || null };
  const type = job.type || 'static';
  const needsSupport = type !== 'thermal' && !(type === 'modal' && job.free);
  if (needsSupport || (type === 'modal' && (job.supports || []).length)) supportsInto(mesh, job.supports, model);
  if (type !== 'thermal' && type !== 'modal') model.loads = loadsInto(mesh, job.loads);
  const { tri, faceOf, bodyOf } = displayTriangles(mesh.faces);
  const out = {
    type, mesh: { nodes: f32(mesh.nodes), tri, faceOf, bodyOf, info: { ...mesh.info, seconds: meshSec } }, fields: {}, summary: {},
    materials: materials.map((m) => ({ key: m.key, name: m.name, density: m.density })),
  };
  const relay = (label) => (s, x, d) => prog(label ? `${label}: ${s.toLowerCase()}` : s, x, d);
  if (type === 'static' || type === 'thermalStress') {
    if (type === 'thermalStress') {
      const th = solveThermalModel({ ...model, ...thermalInto(mesh, job) }, { onProgress: relay('Heat') });
      model.temperature = { T: th.T, ref: job.ref ?? 70 };
      out.fields.T = f32(th.T);
      out.summary.minT = th.minT; out.summary.maxT = th.maxT;
    }
    if (!model.loads?.length && !model.gravity && !model.temperature) throw new Error('Nothing loads the part: add a force, a pressure or its own weight');
    // (c1181s) the two-level preconditioner on this mesh's nodes when asked for ({precond: 'amg'})
    const solver = job.solver?.precond === 'amg' && !job.solver.nodes ? { method: 'iterative', ...job.solver, nodes: mesh.nodes } : job.solver;
    const r = solveStaticModel(model, { onProgress: relay(''), solver });
    Object.assign(out.fields, { vm: f32(r.vm), sf: f32(r.sf.map((v) => (v === Infinity ? 1e9 : v))), u: f32(r.u), umag: magnitudes(r.u) });
    Object.assign(out.summary, { maxVm: r.maxVm, maxAt: pointOf(mesh, r.at), leastSf: r.leastSf, sfAt: pointOf(mesh, r.sfAt), maxMove: r.maxMove, reactions: r.reactions, weight: r.weight, volume: r.volume, open: r.open, passes: r.passes });
    Object.assign(out, { method: r.method, iterations: r.iterations, dofs: r.dofs });
  } else if (type === 'thermal') {
    const r = solveThermalModel({ ...model, ...thermalInto(mesh, job) }, { onProgress: relay('') });
    Object.assign(out.fields, { T: f32(r.T), flux: f32(r.flux.map((v) => v * 144)) });
    Object.assign(out.summary, { minT: r.minT, maxT: r.maxT, maxFlux: r.maxFlux * 144, heatInside: r.heatInside });
    Object.assign(out, { iterations: r.iterations, dofs: r.dofs, method: 'iterative' });
  } else if (type === 'modal') {
    const r = solveModalModel(model, { modes: job.modes || 8, supports: !job.free, onProgress: relay(''), solver: job.solver });
    out.modes = r.modes.map((m) => ({ hz: m.hz, participation: m.participation, shape: f32(m.shape) }));
    Object.assign(out.summary, { mass: r.mass, weight: r.mass * 386.089, first: r.modes[0]?.hz ?? null });
    Object.assign(out, { iterations: r.iterations, dofs: r.dofs, method: r.method });
  } else if (type === 'buckling') {
    const r = solveBucklingModel(model, { modes: job.modes || 4, onProgress: relay(''), solver: job.solver });
    out.modes = r.modes.map((m) => ({ factor: m.factor, shape: f32(m.shape) }));
    const st = r.static;
    Object.assign(out.fields, { vm: f32(st.vm), sf: f32(st.sf.map((v) => (v === Infinity ? 1e9 : v))), u: f32(st.u), umag: magnitudes(st.u) });
    Object.assign(out.summary, { lowest: r.modes[0]?.factor ?? null, maxVm: st.maxVm, leastSf: st.leastSf, maxMove: st.maxMove });
    Object.assign(out, { iterations: r.iterations, dofs: r.dofs, method: r.method });
  } else if (type === 'shape') {
    if (!model.loads?.length && !model.gravity) throw new Error('Nothing loads the part: add a force, a pressure or its own weight');
    const ne = mesh.tets.length / 10;
    const { preserve, obstacle } = shapeRegions(mesh, job, model);
    const r = optimizeShape(model, {
      target: job.shape?.target ?? 0.4, iterations: job.shape?.iterations ?? 40, preserve, obstacle,
      symmetry: job.shape?.symmetry || [], onProgress: relay(''), solver: job.solver,
    });
    const threshold = thresholdFor(mesh, r.density, r.massShare);
    const surf = shapeSurface(mesh, r.density, { threshold, faces: mesh.faces });
    out.fields.density = f32(nodeMeans(mesh, r.density));
    out.shape = {
      positions: surf.positions, indices: surf.indices, volume: surf.volume, threshold,
      density: f32(r.density), corners: cornerTets(mesh), nodes: f32(mesh.nodes), faces: packFaces(mesh.faces),
    };
    const vol = tetCentres(mesh).v.reduce((s, x) => s + x, 0);
    Object.assign(out.summary, { massShare: r.massShare, target: job.shape?.target ?? 0.4, compliance: r.compliance, first: r.history[0]?.compliance, iterations: r.iterations, converged: r.converged, shapeVolume: surf.volume, designVolume: vol, preserved: preserve.reduce((s, x) => s + x, 0), obstacles: obstacle.reduce((s, x) => s + x, 0), elements: ne });
    Object.assign(out, { iterations: r.iterations, dofs: 3 * mesh.nodes.length / 3, method: 'optimizer', history: r.history });
  } else throw new Error(`Unknown study type "${type}"`);
  out.seconds = (now() - t0) / 1000;
  out.solveSeconds = out.seconds - meshSec;
  prog('Done', 1);
  return out;
}

const pointOf = (mesh, n) => (n >= 0 ? [mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2]] : null);

/** Local Refine: the faces' boxes (from their triangles) at the size asked. */
function refineBoxes(bodies, refine) {
  const out = [];
  for (const r of refine || []) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const { body, face } of r.faces || []) {
      const b = bodies[body];
      const s = b?.faceRanges?.[2 * face], c = b?.faceRanges?.[2 * face + 1];
      if (!(s >= 0)) continue;
      for (let i = s; i < s + c; i++) { const p = 3 * b.indices[i]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.positions[p + k]); hi[k] = Math.max(hi[k], b.positions[p + k]); } }
    }
    if (lo[0] <= hi[0] && r.size > 0) out.push({ lo, hi, size: r.size });
  }
  return out;
}

/** Shape Optimization's kept and empty tets: preserve regions (around faces, or whole bodies), the faces the loads and
 * supports are on (a thin layer, always kept), obstacles (inside an obstacle body). */
function shapeRegions(mesh, job, model) {
  const ne = mesh.tets.length / 10;
  const preserve = new Uint8Array(ne), obstacle = new Uint8Array(ne);
  const { c } = tetCentres(mesh);
  const nodeSet = (faces) => { const s = new Set(); for (const f of faces) for (const n of f.n) s.add(n); return s; };
  // the load and support faces: the tets that touch them
  const bc = new Set();
  for (const l of job.loads || []) for (const n of nodeSet(facesOf(mesh, l.faces, 'A load'))) bc.add(n);
  for (const s of job.supports || []) for (const n of nodeSet(facesOf(mesh, s.faces, 'A support'))) bc.add(n);
  for (let e = 0; e < ne; e++) for (let a = 0; a < 10; a++) if (bc.has(mesh.tets[10 * e + a])) { preserve[e] = 1; break; }
  for (const p of job.shape?.preserve || []) {
    if (p.bodies) { const want = new Set(p.bodies); for (let e = 0; e < ne; e++) if (want.has(mesh.body[e])) preserve[e] = 1; continue; }
    const faces = facesOf(mesh, p.faces, 'A preserve region');
    const pts = [...nodeSet(faces)].map((n) => [mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2]]);
    const t = p.thick > 0 ? p.thick : 0.25;
    for (let e = 0; e < ne; e++) {
      const q = [c[3 * e], c[3 * e + 1], c[3 * e + 2]];
      for (const r of pts) if (Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]) <= t) { preserve[e] = 1; break; }
    }
  }
  for (const bi of job.shape?.obstacles || []) {
    const b = job.bodies[bi];
    if (!b) continue;
    const pts = [];
    for (let e = 0; e < ne; e++) pts.push([c[3 * e], c[3 * e + 1], c[3 * e + 2]]);
    const ins = pointsInside(b, pts);
    for (let e = 0; e < ne; e++) if (ins[e] && !preserve[e]) obstacle[e] = 1;
  }
  return { preserve, obstacle };
}

function nodeMeans(mesh, density) {
  const nn = mesh.nodes.length / 3, ne = mesh.tets.length / 10, s = new Float64Array(nn), c = new Float64Array(nn);
  for (let e = 0; e < ne; e++) for (let a = 0; a < 10; a++) { const n = mesh.tets[10 * e + a]; s[n] += density[e]; c[n]++; }
  for (let n = 0; n < nn; n++) s[n] = c[n] ? s[n] / c[n] : 0;
  return s;
}
/** The 10-node tets kept for the shape's threshold slider (the page cuts the surface again). */
const cornerTets = (mesh) => Uint32Array.from(mesh.tets);
/** The outside faces (6 nodes, the normal) for the page's shape. */
function packFaces(faces) {
  const n = new Uint32Array(faces.length * 6), nr = new Float32Array(faces.length * 3);
  faces.forEach((f, i) => { n.set(f.n, 6 * i); nr.set(f.normal, 3 * i); });
  return { n, normal: nr };
}
/** The faces packed by packFaces, back into what shapeSurface takes. */
export function unpackFaces(p) {
  const out = [];
  for (let i = 0; i < p.n.length / 6; i++) out.push({ n: [...p.n.subarray(6 * i, 6 * i + 6)], normal: [...p.normal.subarray(3 * i, 3 * i + 3)] });
  return out;
}

// --- c117g --- generative design builds its load cases with these (its own face finder: faces between bodies too)
export { supportsInto, loadsInto, facesOf, refineBoxes };
// --- end c117g ---

/** Everything a result holds that can move to the page without a copy. */
export function transferablesOf(r) {
  const out = [];
  const add = (a) => { if (a && a.buffer && !out.includes(a.buffer)) out.push(a.buffer); };
  for (const v of Object.values(r.mesh || {})) add(v);
  for (const v of Object.values(r.fields || {})) add(v);
  for (const m of r.modes || []) add(m.shape);
  if (r.shape) { for (const v of Object.values(r.shape)) add(v); add(r.shape.faces?.n); add(r.shape.faces?.normal); }
  return out;
}
